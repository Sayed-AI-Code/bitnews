import type { Classification, Direction, Impact, RawStory } from "./types";

export const UNKNOWN_CLASSIFICATION: Classification = {
  direction: "unknown",
  impact: "low",
  reason: "",
  summary: "",
};

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const DEFAULT_MODEL = "nvidia/nemotron-3.5-super-vl:free";
const BATCH_SIZE = 10;
// Reasoning models burn tokens on hidden thinking before the answer; 2000
// truncates them to finish_reason "length" with empty content.
const MAX_TOKENS = 8000;
export const LLM_TIMEOUT_MS = 60_000;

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
  if (start !== -1 && end > start) {
    try {
      const parsed: unknown = JSON.parse(text.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // fall through to per-object recovery
    }
  }
  // Recovery: models sometimes emit truncated or malformed arrays. Scan for
  // top-level {...} objects (string-aware) and parse each independently;
  // whatever parses cleanly is kept.
  const objects: unknown[] = [];
  let depth = 0;
  let objStart = -1;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") {
      if (depth === 0) objStart = i;
      depth++;
    } else if (ch === "}") {
      if (depth > 0) {
        depth--;
        if (depth === 0 && objStart !== -1) {
          try {
            objects.push(JSON.parse(text.slice(objStart, i + 1)));
          } catch {
            // unparseable object; skip
          }
          objStart = -1;
        }
      }
    }
  }
  return objects.length > 0 ? objects : null;
}

// OpenRouter providers return message content either as a plain string or as
// an array of content blocks ({type: "text", text}); reasoning models also
// prepend a reasoning field we ignore.
function extractMessageText(content: unknown): string | null {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .filter((block) => block != null && typeof block === "object" && (block as { type?: unknown }).type === "text")
      .map((block) => (block as { text?: unknown }).text)
      .filter((text): text is string => typeof text === "string");
    if (parts.length > 0) return parts.join("");
  }
  return null;
}

async function classifyBatch(batch: RawStory[]): Promise<Map<string, Classification> | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) return null;

  try {
    const response = await fetch(OPENROUTER_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL ?? DEFAULT_MODEL,
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: buildPrompt(batch) }],
      }),
      signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.warn(`[diag] openrouter HTTP ${response.status}: ${errBody.slice(0, 200)}`);
      return null;
    }

    const data = (await response.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const text = extractMessageText(data.choices?.[0]?.message?.content);
    if (text === null) {
      console.warn(`[diag] openrouter response had no usable content: ${JSON.stringify(data).slice(0, 300)}`);
      return null;
    }

    const items = extractJsonArray(text);
    if (items === null) {
      console.warn(`[diag] openrouter content was not a JSON array: ${text.slice(0, 150)}`);
      return null;
    }

    const allowedUrls = new Set(batch.map((story) => story.url));
    const result = new Map<string, Classification>();
    for (const item of items) {
      if (item == null || typeof item !== "object") continue;
      const coerced = coerceClassification(item as Record<string, unknown>, allowedUrls);
      if (coerced !== null) result.set(coerced.url, coerced.classification);
    }
    return result;
  } catch (err) {
    console.warn(`[diag] openrouter fetch threw: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function classifyStories(stories: RawStory[]): Promise<Map<string, Classification>> {
  const result = new Map<string, Classification>();
  const batches: RawStory[][] = [];
  for (let i = 0; i < stories.length; i += BATCH_SIZE) {
    batches.push(stories.slice(i, i + BATCH_SIZE));
  }
  // Batches run concurrently (capped) so a slow model doesn't blow the
  // serverless time budget; per-batch failures still omit silently.
  const CONCURRENCY = 5;
  for (let i = 0; i < batches.length; i += CONCURRENCY) {
    const settled = await Promise.allSettled(
      batches.slice(i, i + CONCURRENCY).map((batch) => classifyBatch(batch)),
    );
    for (const outcome of settled) {
      if (outcome.status !== "fulfilled" || outcome.value === null) continue;
      for (const [url, classification] of outcome.value) result.set(url, classification);
    }
  }
  return result;
}
