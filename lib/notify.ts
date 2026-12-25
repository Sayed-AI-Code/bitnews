import type { Direction, Impact, Story } from "./types";

const NTFY_BASE_URL = "https://ntfy.sh";
export const NOTIFY_TIMEOUT_MS = 10_000;

const DIRECTION_EMOJI: Record<Direction, string> = {
  bullish: "🟢",
  bearish: "🔴",
  neutral: "⚪",
  unknown: "⚪",
};

const DIRECTION_TAGS: Record<Direction, string> = {
  bullish: "green_circle",
  bearish: "red_circle",
  neutral: "white_circle",
  unknown: "white_circle",
};

const DIRECTION_WORD: Record<Direction, string> = {
  bullish: "Bullish",
  bearish: "Bearish",
  neutral: "Neutral",
  unknown: "Unknown",
};

const IMPACT_WORD: Record<Impact, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
};

export function formatNotification(story: Story): {
  title: string;
  body: string;
  headers: Record<string, string>;
} {
  const richTitle =
    story.direction === "unknown"
      ? `⚪ Unknown — ${story.title}`
      : `${DIRECTION_EMOJI[story.direction]} ${DIRECTION_WORD[story.direction]} · ${IMPACT_WORD[story.impact]} — ${story.title}`;

  // HTTP header values must be ASCII; ntfy rejects (and fetch throws on)
  // emoji/unicode in the Title header. Keep the header title ASCII and put
  // the rich title at the top of the body instead.
  const title = richTitle
    .replace(/[·—]/g, (ch) => (ch === "·" ? "|" : "-"))
    .replace(/[^\x20-\x7E]/g, "")
    .trim();

  const summary = story.summary.trim() === "" ? "(no summary)" : story.summary;
  const body = `${richTitle}\n${summary}\n${story.url}`;

  return {
    title,
    body,
    headers: {
      Priority: story.impact === "high" ? "5" : "3",
      Tags: DIRECTION_TAGS[story.direction],
    },
  };
}

export type NotifyResult = "sent" | "ratelimited" | "failed";

export async function sendNotification(
  story: Story,
  topic?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<NotifyResult> {
  const resolvedTopic = topic ?? process.env.NTFY_TOPIC;
  const { title, body, headers } = formatNotification(story);

  try {
    const res = await fetchImpl(`${NTFY_BASE_URL}/${resolvedTopic}`, {
      method: "POST",
      body,
      headers: {
        ...headers,
        Title: title,
      },
      signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
    });
    if (res.status === 429) {
      console.warn(`[notify] ntfy rate-limited (429) for ${resolvedTopic}`);
      return "ratelimited";
    }
    if (!res.ok) {
      console.warn(`[notify] ntfy responded HTTP ${res.status} for ${resolvedTopic}`);
      return "failed";
    }
    return "sent";
  } catch (err) {
    console.warn(`[notify] push error: ${err instanceof Error ? err.message : String(err)}`);
    return "failed";
  }
}
