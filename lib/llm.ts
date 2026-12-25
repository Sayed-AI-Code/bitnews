import type { Classification, Direction, Impact, RawStory } from "./types";

export const UNKNOWN_CLASSIFICATION: Classification = {
  direction: "unknown",
  impact: "low",
  reason: "",
  summary: "",
};

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
const DEFAULT_MODEL = "claude-3-5-haiku-latest";
const BATCH_SIZE = 10;
const MAX_TOKENS = 2000;
export const LLM_TIMEOUT_MS = 30_000;

export function buildPrompt(stories: RawStory[]): string {
  const lines = stories.map((story) => {
    const summary = story.summary.trim() === "" ? "(no summary)" : story.summary;
    return `- url: ${story.url}\n  title: ${story.title}\n  source: ${story.source}\n  summary: ${summary}`;
  });

  return [
    "You are a cryptocurrency news analyst. For each story below, classify its expected impact on the bitcoin price.",
    "",
    "Stories:",
    ...lines,
    "",
    "Reply with ONLY a JSON array, no markdown fences and no extra text. One object per story, in the same order:",
    '[{"url": "<the story url, unchanged>", "direction": "bullish" | "bearish" | "neutral", "impact": "high" | "medium" | "low", "reason": "<at most 120 characters>", "summary": "<1-2 sentence summary>"}]',
  ].join("\n");
}

function coerceDirection(value: unknown): Direction {
  return value === "bullish" || value === "bearish" || value === "neutral" ? value : "unknown";
}

function coerceImpact(value: unknown): Impact {
  return value === "high" || value === "medium" || value === "low" ? value : "low";
}

function coerceClassification(
  entry: Record<string, unknown>,
  allowedUrls: ReadonlySet<string>,
): { url: string; classification: Classification } | null {
  const url = entry.url;
  if (typeof url !== "string" || url === "" || !allowedUrls.has(url)) return null;
  return {
    url,
    classification: {
      direction: coerceDirection(entry.direction),
      impact: coerceImpact(entry.impact),
      reason: typeof entry.reason === "string" ? entry.reason : "",
      summary: typeof entry.summary === "string" ? entry.summary : "",
    },
  };
}

function extractJsonArray(text: string): unknown[] | null {
  const start = text.indexOf("[");
  const end = text.lastIndexOf("]");
  if (start === -1 || end <= start) return null;
  try {
    const parsed: unknown = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function classifyBatch(batch: RawStory[]): Promise<Map<string, Classification> | null> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL ?? DEFAULT_MODEL,
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: buildPrompt(batch) }],
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    if (!response.ok) return null;

    const data = (await response.json()) as { content?: { text?: unknown }[] };
    const text = data.content?.[0]?.text;
    if (typeof text !== "string") return null;

    const items = extractJsonArray(text);
    if (items === null) return null;

    const allowedUrls = new Set(batch.map((story) => story.url));
    const result = new Map<string, Classification>();
    for (const item of items) {
      if (item == null || typeof item !== "object") continue;
      const coerced = coerceClassification(item as Record<string, unknown>, allowedUrls);
      if (coerced !== null) result.set(coerced.url, coerced.classification);
    }
    return result;
  } catch {
    return null;
  }
}

export async function classifyStories(stories: RawStory[]): Promise<Map<string, Classification>> {
  const result = new Map<string, Classification>();
  for (let i = 0; i < stories.length; i += BATCH_SIZE) {
    const batch = stories.slice(i, i + BATCH_SIZE);
    const classified = await classifyBatch(batch);
    if (classified !== null) {
      for (const [url, classification] of classified) result.set(url, classification);
    }
  }
  return result;
}
