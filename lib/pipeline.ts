import { fetchFeeds } from "./feeds";
import { classifyStories } from "./llm";
import { sendNotification } from "./notify";
import { loadStories, saveStories, upsertNew } from "./store";
import type { Classification } from "./types";

export const FEED_TIMEOUT_MS = 15_000;
export const CLASSIFY_CAP = 50;
export function pushGapMs(): number {
  const raw = process.env.PUSH_GAP_MS;
  const parsed = raw == null ? NaN : Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 250;
}

export interface PipelineDeps {
  fetchFeeds: typeof fetchFeeds;
  loadStories: typeof loadStories;
  saveStories: typeof saveStories;
  classifyStories: typeof classifyStories;
  sendNotification: typeof sendNotification;
  now: () => number;
  topic?: string;
}

export interface PollSummary {
  feedsOk: number;
  feedsFailed: number;
  added: number;
  classified: number;
  notified: number;
  notificationsSkipped: number;
}

export function createFeedFetch(): typeof fetch {
  return (input, init) =>
    fetch(input, { ...init, signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
}

export const defaultPipelineDeps: PipelineDeps = {
  fetchFeeds: (fetchImpl) => fetchFeeds(fetchImpl ?? createFeedFetch()),
  loadStories,
  saveStories,
  classifyStories,
  sendNotification,
  now: () => Date.now(),
};

export async function runPoll(deps: Partial<PipelineDeps> = {}): Promise<PollSummary> {
  const {
    fetchFeeds: fetchFeedsImpl = defaultPipelineDeps.fetchFeeds,
    loadStories: loadStoriesImpl = defaultPipelineDeps.loadStories,
    saveStories: saveStoriesImpl = defaultPipelineDeps.saveStories,
    classifyStories: classifyStoriesImpl = defaultPipelineDeps.classifyStories,
    sendNotification: sendNotificationImpl = defaultPipelineDeps.sendNotification,
    now = defaultPipelineDeps.now,
    topic = process.env.NTFY_TOPIC,
  } = deps;

  const results = await fetchFeedsImpl();
  const feedsOk = results.filter((result) => result.ok).length;
  const feedsFailed = results.filter((result) => !result.ok).length;

  // Upsert per feed so cross-feed duplicates within one run dedupe too.
  let stored = await loadStoriesImpl();
  let added = 0;
  for (const result of results) {
    const upserted = upsertNew(stored, result.stories, now());
    stored = upserted.stored;
    added += upserted.added.length;
  }

  // Classify up to CLASSIFY_CAP unclassified stories, newest first; stories
  // classified in earlier runs keep their direction and are not re-classified.
  const candidates = stored
    .filter((story) => story.direction === "unknown")
    .sort((a, b) => b.publishedAt - a.publishedAt)
    .slice(0, CLASSIFY_CAP);

  let classifications = new Map<string, Classification>();
  if (candidates.length > 0) {
    console.warn(
      `[diag] OPENROUTER_API_KEY present: ${process.env.OPENROUTER_API_KEY != null}, candidates: ${candidates.length}`,
    );
    try {
      classifications = await classifyStoriesImpl(candidates);
    } catch (err) {
      console.warn(`[diag] classify threw: ${err instanceof Error ? err.message : String(err)}`);
      classifications = new Map();
    }
    console.warn(`[diag] classify returned ${classifications.size} classifications`);
  }

  let classified = 0;
  for (const story of candidates) {
    const classification = classifications.get(story.url);
    if (classification === undefined) continue;
    Object.assign(story, classification);
    classified++;
  }

  // Without a topic, a push would target ntfy.sh/undefined; skip pushes and
  // leave notifiedAt null so stories are pushed once a topic is configured.
  const resolvedTopic = topic ?? process.env.NTFY_TOPIC;
  const topicUnset = resolvedTopic == null || resolvedTopic.trim() === "";

  let notified = 0;
  let notificationsSkipped = 0;
  if (topicUnset) {
    notificationsSkipped = stored.filter((story) => story.notifiedAt === null).length;
  } else {
    const timestamp = now();
    for (const story of stored) {
      if (story.notifiedAt !== null) continue;
      // Small gap between pushes: ntfy.sh rate-limits rapid anonymous posts.
      await new Promise((resolve) => setTimeout(resolve, pushGapMs()));
      const sent = await sendNotificationImpl(story, resolvedTopic);
      if (sent === "sent") {
        story.notifiedAt = timestamp;
        notified++;
      } else if (sent === "ratelimited") {
        // Stop for this run; unpushed stories keep notifiedAt null and go
        // out on the next scheduled run (newest-first ordering already applied).
        console.warn("[pipeline] ntfy rate limit hit; deferring remaining pushes to next run");
        break;
      } else {
        if (notified + notificationsSkipped < 3) {
          console.warn(`[diag] first push failures: topic=${resolvedTopic} story=${story.url}`);
        }
        console.warn(`[pipeline] push failed for story: ${story.url}`);
      }
    }
  }

  await saveStoriesImpl(stored);

  return { feedsOk, feedsFailed, added, classified, notified, notificationsSkipped };
}