export type Direction = "bullish" | "bearish" | "neutral" | "unknown";

export type Impact = "high" | "medium" | "low";

export interface RawStory {
  url: string;
  title: string;
  source: string;
  publishedAt: number;
  summary: string;
}

export interface Classification {
  direction: Direction;
  impact: Impact;
  reason: string;
  summary: string;
}

export interface Story extends RawStory, Classification {
  id: string;
  titleHash: string;
  fetchedAt: number;
  notifiedAt: number | null;
}
