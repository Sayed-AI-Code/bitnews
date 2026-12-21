import { describe, expect, it } from "vitest";
import type { RawStory, Story } from "./types";
import { isNewStory, titleHash } from "./dedupe";

const FOURTEEN_DAYS = 14 * 24 * 3600 * 1000;

function makeStory(overrides: Partial<RawStory> = {}): RawStory {
  return {
    url: "https://example.com/story",
    title: "Bitcoin drops",
    source: "example",
    publishedAt: 1_766_300_000_000,
    summary: "A story.",
    ...overrides,
  };
}

function makeExisting(overrides: Partial<Story> = {}): Story {
  return {
    id: "id-1",
    titleHash: titleHash("Bitcoin drops"),
    fetchedAt: 1_766_300_000_000,
    notifiedAt: null,
    direction: "neutral",
    impact: "low",
    reason: "test",
    ...makeStory(),
    ...overrides,
  };
}

describe("titleHash", () => {
  it("matches across case, punctuation and stopwords", () => {
    expect(titleHash("Bitcoin Says...")).toBe(titleHash("bitcoin — says ..."));
  });

  it("drops stopwords so surface filler words do not change the hash", () => {
    expect(titleHash("The Bitcoin drops after the new rally")).toBe(
      titleHash("Bitcoin Drops Rally"),
    );
  });

  it("differs for different headlines", () => {
    expect(titleHash("Bitcoin drops")).not.toBe(titleHash("Bitcoin rallies"));
  });

  it("produces an 8-character base36 hash", () => {
    expect(titleHash("Bitcoin drops")).toMatch(/^[0-9a-z]{8}$/);
  });

  it("does not collapse distinct stopword-only titles into one hash", () => {
    expect(titleHash("New Bitcoin")).not.toBe(titleHash("The bitcoin is new"));
  });

  it("is stable across calls", () => {
    expect(titleHash("Bitcoin drops")).toBe(titleHash("Bitcoin drops"));
  });
});

describe("isNewStory", () => {
  it("returns true when the store is empty", () => {
    expect(isNewStory(makeStory(), [])).toBe(true);
  });

  it("returns false when the URL already exists", () => {
    const existing = [makeExisting({ url: "https://example.com/story" })];
    expect(isNewStory(makeStory({ url: "https://example.com/story" }), existing)).toBe(false);
  });

  it("returns false on titleHash match within the last 14 days", () => {
    const now = 1_766_300_000_000;
    const existing = [makeExisting({ publishedAt: now - 5 * 24 * 3600 * 1000 })];
    expect(isNewStory(makeStory({ url: "https://other.com/story" }), existing, now)).toBe(false);
  });

  it("returns true on titleHash match older than 14 days", () => {
    const now = 1_766_300_000_000;
    const existing = [makeExisting({ publishedAt: now - FOURTEEN_DAYS - 1 })];
    expect(isNewStory(makeStory({ url: "https://other.com/story" }), existing, now)).toBe(true);
  });

  it("returns true for a different title", () => {
    const existing = [makeExisting()];
    expect(isNewStory(makeStory({ url: "https://other.com/story", title: "Bitcoin rallies" }), existing)).toBe(true);
  });
});