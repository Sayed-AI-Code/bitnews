import { describe, expect, it } from "vitest";
import { parseStoriesJson, upsertNew } from "./store";
import { titleHash } from "./dedupe";
import type { RawStory, Story } from "./types";

const NOW = 1_735_000_000_000;

function rawStory(overrides: Partial<RawStory> = {}): RawStory {
  return {
    url: "https://example.com/a",
    title: "Bitcoin ETF sees record inflow",
    source: "example",
    publishedAt: NOW - 1000,
    summary: "A raw summary.",
    ...overrides,
  };
}

function existingStory(overrides: Partial<Story> = {}): Story {
  return {
    ...rawStory(),
    id: "existing-id",
    titleHash: titleHash(rawStory().title),
    direction: "bullish",
    impact: "high",
    reason: "why",
    summary: "A classified summary.",
    fetchedAt: NOW - 2000,
    notifiedAt: NOW - 1500,
    ...overrides,
  };
}

describe("upsertNew", () => {
  it("splits incoming stories into added vs unchanged", () => {
    const stored = [existingStory()];
    const incoming = [
      rawStory({ url: "https://example.com/a", title: "Bitcoin ETF sees record inflow" }),
      rawStory({ url: "https://example.com/b", title: "Ethereum upgrade ships" }),
    ];

    const result = upsertNew(stored, incoming, NOW);

    expect(result.added).toHaveLength(1);
    expect(result.added[0].url).toBe("https://example.com/b");
    expect(result.stored).toHaveLength(2);
  });

  it("dedupes against existing URLs", () => {
    const stored = [existingStory({ url: "https://example.com/x", title: "Completely different title" })];
    const incoming = [rawStory({ url: "https://example.com/x", title: "Another totally new headline" })];

    const result = upsertNew(stored, incoming, NOW);

    expect(result.added).toHaveLength(0);
    expect(result.stored).toHaveLength(1);
  });

  it("dedupes by titleHash within the 14-day window", () => {
    const stored = [existingStory()];
    const incoming = [rawStory({ url: "https://example.com/copy", title: "BITCOIN ETF SEES RECORD INFLOW" })];

    const result = upsertNew(stored, incoming, NOW);

    expect(result.added).toHaveLength(0);
  });

  it("allows a same-title story older than 14 days", () => {
    const stale = existingStory({ publishedAt: NOW - 15 * 24 * 3600 * 1000 });
    const incoming = [rawStory({ url: "https://example.com/old-again", title: "Bitcoin ETF sees record inflow", publishedAt: NOW - 1000 })];

    const result = upsertNew([stale], incoming, NOW);

    expect(result.added).toHaveLength(1);
  });

  it("populates id, titleHash, and default classification fields", () => {
    const incoming = [rawStory()];

    const result = upsertNew([], incoming, NOW);
    const story = result.added[0];

    expect(story.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(story.titleHash).toBe(titleHash(rawStory().title));
    expect(story.direction).toBe("unknown");
    expect(story.impact).toBe("low");
    expect(story.reason).toBe("");
    expect(story.summary).toBe("A raw summary.");
    expect(story.notifiedAt).toBeNull();
    expect(story.fetchedAt).toBe(NOW);
    expect(story.source).toBe("example");
  });

  it("sorts stored stories by publishedAt descending", () => {
    const stored = [existingStory({ url: "https://example.com/mid", publishedAt: NOW - 5000 })];
    const incoming = [
      rawStory({ url: "https://example.com/old", title: "Old headline", publishedAt: NOW - 10_000 }),
      rawStory({ url: "https://example.com/new", title: "New headline", publishedAt: NOW }),
    ];

    const result = upsertNew(stored, incoming, NOW);

    expect(result.stored.map((s) => s.url)).toEqual([
      "https://example.com/new",
      "https://example.com/mid",
      "https://example.com/old",
    ]);
  });

  it("caps the array at 5000 items, dropping the oldest", () => {
    const stored: Story[] = Array.from({ length: 5000 }, (_, i) =>
      existingStory({
        id: `id-${i}`,
        url: `https://example.com/${i}`,
        title: `Unique headline number ${i}`,
        publishedAt: NOW - (5000 - i) * 1000,
      }),
    );
    const incoming = [
      rawStory({ url: "https://example.com/newest", title: "Brand new headline", publishedAt: NOW }),
      rawStory({ url: "https://example.com/second-newest", title: "Second new headline", publishedAt: NOW - 1 }),
    ];

    const result = upsertNew(stored, incoming, NOW);

    expect(result.added).toHaveLength(2);
    expect(result.stored).toHaveLength(5000);
    expect(result.stored[0].url).toBe("https://example.com/newest");
    expect(result.stored[1].url).toBe("https://example.com/second-newest");
    expect(result.stored.some((s) => s.id === "id-0")).toBe(false);
    expect(result.stored.some((s) => s.id === "id-1")).toBe(false);
    expect(result.stored.some((s) => s.id === "id-2")).toBe(true);
  });

  it("does not mutate the input array", () => {
    const stored = [existingStory()];
    upsertNew(stored, [rawStory({ url: "https://example.com/b" })], NOW);
    expect(stored).toHaveLength(1);
  });
});

describe("parseStoriesJson", () => {
  const goodStory = existingStory();

  it("parses an array of valid stories", () => {
    expect(parseStoriesJson(JSON.stringify([goodStory]))).toEqual([goodStory]);
  });

  it("returns [] for a non-array payload", () => {
    expect(parseStoriesJson(JSON.stringify({ stories: [goodStory] }))).toEqual([]);
    expect(parseStoriesJson(JSON.stringify("stories.json"))).toEqual([]);
    expect(parseStoriesJson(JSON.stringify(null))).toEqual([]);
    expect(parseStoriesJson(JSON.stringify(42))).toEqual([]);
  });

  it("returns [] for malformed JSON", () => {
    expect(parseStoriesJson("<<<not json")).toEqual([]);
    expect(parseStoriesJson("")).toEqual([]);
  });

  it("drops entries that are not story-shaped", () => {
    const payload = [
      goodStory,
      null,
      "a string",
      42,
      { url: "https://example.com/no-date" },
      { publishedAt: NOW },
      { url: 123, publishedAt: NOW },
      { url: "https://example.com/bad-date", publishedAt: "yesterday" },
    ];
    expect(parseStoriesJson(JSON.stringify(payload))).toEqual([goodStory]);
  });
});