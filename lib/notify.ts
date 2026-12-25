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
  const title =
    story.direction === "unknown"
      ? `⚪ Unknown — ${story.title}`
      : `${DIRECTION_EMOJI[story.direction]} ${DIRECTION_WORD[story.direction]} · ${IMPACT_WORD[story.impact]} — ${story.title}`;

  const summary = story.summary.trim() === "" ? "(no summary)" : story.summary;
  const body = `${summary}\n${story.url}`;

  return {
    title,
    body,
    headers: {
      Priority: story.impact === "high" ? "5" : "3",
      Tags: DIRECTION_TAGS[story.direction],
    },
  };
}

export async function sendNotification(
  story: Story,
  topic?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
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
    return res.ok;
  } catch {
    return false;
  }
}
