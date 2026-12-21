import { isNewStory, titleHash } from "./dedupe";
import type { RawStory, Story } from "./types";

const BLOB_PATHNAME = "stories.json";
const MAX_STORIES = 5000;

export async function loadStories(): Promise<Story[]> {
  const { get } = await import("@vercel/blob");
  const result = await get(BLOB_PATHNAME, { access: "public" });
  if (!result || !result.stream) return [];

  const body = await new Response(result.stream).text();
  if (body.trim().length === 0) return [];

  try {
    return JSON.parse(body) as Story[];
  } catch {
    return [];
  }
}

export async function saveStories(stories: Story[]): Promise<void> {
  const { put } = await import("@vercel/blob");
  await put(BLOB_PATHNAME, JSON.stringify(stories), {
    access: "public",
    allowOverwrite: true,
    addRandomSuffix: false,
  });
}

export function upsertNew(
  stories: Story[],
  incoming: RawStory[],
  now?: number,
): { stored: Story[]; added: Story[] } {
  const nowMs = now ?? Date.now();
  const pool = [...stories];
  const added: Story[] = [];

  for (const story of incoming) {
    if (!isNewStory(story, pool, nowMs)) continue;
    const converted: Story = {
      ...story,
      id: crypto.randomUUID(),
      titleHash: titleHash(story.title),
      direction: "unknown",
      impact: "low",
      reason: "",
      notifiedAt: null,
      fetchedAt: nowMs,
    };
    added.push(converted);
    pool.push(converted);
  }

  const stored = pool.sort((a, b) => b.publishedAt - a.publishedAt);
  return { stored: stored.slice(0, MAX_STORIES), added };
}
