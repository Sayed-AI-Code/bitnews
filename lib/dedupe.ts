import type { RawStory, Story } from "./types";

const FOURTEEN_DAYS_MS = 14 * 24 * 3600 * 1000;

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "after",
  "amid",
  "as",
  "at",
  "bitcoin",
  "bitcoins",
  "for",
  "from",
  "in",
  "is",
  "new",
  "of",
  "on",
  "says",
  "said",
  "the",
  "to",
  "with",
]);

export function titleHash(title: string): string {
  const words = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0 && !STOPWORDS.has(word));

  const normalized = words.join(" ");

  // djb2 hash, base36, 8 chars
  let hash = 5381;
  for (let i = 0; i < normalized.length; i++) {
    hash = ((hash << 5) + hash + normalized.charCodeAt(i)) | 0;
  }
  const hash36 = (hash >>> 0).toString(36);
  return hash36.padStart(8, "0").slice(-8);
}

export function isNewStory(story: RawStory, existing: Story[], now?: number): boolean {
  const nowMs = now ?? Date.now();
  const hash = titleHash(story.title);
  const cutoff = nowMs - FOURTEEN_DAYS_MS;

  return !existing.some(
    (candidate) =>
      candidate.url === story.url ||
      (candidate.titleHash === hash && candidate.publishedAt >= cutoff),
  );
}