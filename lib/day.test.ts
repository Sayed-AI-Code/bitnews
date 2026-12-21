import { describe, expect, it } from "vitest";
import { storiesForDay } from "./day";
import type { Story } from "./types";

const TZ = "America/Detroit";

function story(publishedAt: number, over: Partial<Story> = {}): Story {
  return {
    url: `https://example.com/${publishedAt}`,
    title: `story ${publishedAt}`,
    source: "example",
    publishedAt,
    summary: "",
    direction: "unknown",
    impact: "low",
    reason: "",
    id: `id-${publishedAt}`,
    titleHash: `hash-${publishedAt}`,
    fetchedAt: publishedAt,
    notifiedAt: null,
    ...over,
  };
}

describe("storiesForDay", () => {
  // 2026-12-21 in America/Detroit is EST (UTC-5); its start of day is
  // 2026-12-21T05:00:00Z.
  it("keeps a story just before midnight local in the previous day", () => {
    const s = story(Date.parse("2026-12-21T04:59:59Z"));
    expect(storiesForDay([s], "2026-12-20", TZ)).toEqual([s]);
    expect(storiesForDay([s], "2026-12-21", TZ)).toEqual([]);
  });

  it("keeps a story at exactly midnight local in that day", () => {
    const s = story(Date.parse("2026-12-21T05:00:00Z"));
    expect(storiesForDay([s], "2026-12-21", TZ)).toEqual([s]);
    expect(storiesForDay([s], "2026-12-20", TZ)).toEqual([]);
  });

  it("excludes the next day's first instant", () => {
    const s = story(Date.parse("2026-12-22T05:00:00Z"));
    expect(storiesForDay([s], "2026-12-21", TZ)).toEqual([]);
    expect(storiesForDay([s], "2026-12-22", TZ)).toEqual([s]);
  });

  it("filters across a day and returns an empty list when nothing matches", () => {
    const inside1 = story(Date.parse("2026-12-21T14:00:00Z"));
    const inside2 = story(Date.parse("2026-12-21T18:00:00Z"));
    const outside = story(Date.parse("2026-12-20T12:00:00Z"));
    expect(storiesForDay([outside, inside1, inside2], "2026-12-21", TZ)).toEqual([
      inside1,
      inside2,
    ]);
    expect(storiesForDay([], "2026-12-21", TZ)).toEqual([]);
  });
});