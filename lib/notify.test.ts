import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTIFY_TIMEOUT_MS, formatNotification, sendNotification } from "./notify";
import type { Direction, Impact, Story } from "./types";

const NOW = 1_735_000_000_000;

function story(overrides: Partial<Story> = {}): Story {
  return {
    id: "story-1",
    titleHash: "hash-1",
    fetchedAt: NOW,
    notifiedAt: null,
    url: "https://example.com/story-1",
    title: "Bitcoin headline number 1",
    source: "example",
    publishedAt: NOW,
    summary: "A one sentence summary.",
    direction: "bearish",
    impact: "high",
    reason: "Regulatory shock.",
    ...overrides,
  };
}

describe("formatNotification", () => {
  it.each<[Direction, Impact, string, string]>([
    ["bearish", "high", "🔴", "Bearish | High - Bitcoin headline number 1"],
    ["bearish", "medium", "🔴", "Bearish | Medium - Bitcoin headline number 1"],
    ["bearish", "low", "🔴", "Bearish | Low - Bitcoin headline number 1"],
    ["bullish", "high", "🟢", "Bullish | High - Bitcoin headline number 1"],
    ["bullish", "medium", "🟢", "Bullish | Medium - Bitcoin headline number 1"],
    ["bullish", "low", "🟢", "Bullish | Low - Bitcoin headline number 1"],
    ["neutral", "high", "⚪", "Neutral | High - Bitcoin headline number 1"],
    ["neutral", "medium", "⚪", "Neutral | Medium - Bitcoin headline number 1"],
    ["neutral", "low", "⚪", "Neutral | Low - Bitcoin headline number 1"],
  ])("formats %s/%s: ASCII header title, rich body title", (direction, impact, emoji, headerTitle) => {
    const result = formatNotification(story({ direction, impact }));
    expect(result.title).toBe(headerTitle);
    expect(result.title).toMatch(/^[\x20-\x7E]*$/);
    expect(result.body.startsWith(`${emoji} `)).toBe(true);
  });

  it("formats the unknown direction without an impact word", () => {
    const result = formatNotification(story({ direction: "unknown", impact: "low" }));
    expect(result.title).toBe("Unknown - Bitcoin headline number 1");
    expect(result.body.startsWith("⚪ Unknown — Bitcoin headline number 1")).toBe(true);
  });

  it("uses the rich title plus summary plus url as the body", () => {
    const result = formatNotification(story());
    expect(result.body).toBe(
      "🔴 Bearish · High — Bitcoin headline number 1\nA one sentence summary.\nhttps://example.com/story-1",
    );
  });

  it("falls back to (no summary) when the summary is empty", () => {
    const result = formatNotification(story({ summary: "" }));
    expect(result.body).toBe(
      "🔴 Bearish · High — Bitcoin headline number 1\n(no summary)\nhttps://example.com/story-1",
    );
  });

  it.each<[Impact, string]>([
    ["high", "5"],
    ["medium", "3"],
    ["low", "3"],
  ])("sets Priority %s for %s impact", (impact, expected) => {
    const result = formatNotification(story({ impact }));
    expect(result.headers.Priority).toBe(expected);
  });

  it.each<[Direction, string]>([
    ["bearish", "red_circle"],
    ["bullish", "green_circle"],
    ["neutral", "white_circle"],
    ["unknown", "white_circle"],
  ])("sets Tags to %s for %s", (direction, expected) => {
    const result = formatNotification(story({ direction }));
    expect(result.headers.Tags).toBe(expected);
  });

  it("does not set Markdown", () => {
    const result = formatNotification(story());
    expect(result.headers.Markdown).toBeUndefined();
    expect("Markdown" in result.headers).toBe(false);
  });
});

describe("sendNotification", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    process.env.NTFY_TOPIC = "bit-news";
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.NTFY_TOPIC;
  });

  it("posts to the topic from the environment with formatted headers", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));

    await sendNotification(story());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://ntfy.sh/bit-news");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Title).toBe("Bearish | High - Bitcoin headline number 1");
    expect(headers.Priority).toBe("5");
    expect(headers.Tags).toBe("red_circle");
    expect(headers.Markdown).toBeUndefined();
    expect(init.body).toBe(
      "🔴 Bearish · High — Bitcoin headline number 1\nA one sentence summary.\nhttps://example.com/story-1",
    );
  });

  it("passes a 10s abort timeout signal to fetch", async () => {
    expect(NOTIFY_TIMEOUT_MS).toBe(10_000);
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));

    await sendNotification(story());

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("posts to an explicit topic when given", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));

    await sendNotification(story(), "custom-topic");

    const [url] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://ntfy.sh/custom-topic");
  });

  it("uses an injected fetch implementation", async () => {
    const injected = vi.fn().mockResolvedValue(new Response("", { status: 200 }));

    await sendNotification(story(), "bit-news", injected);

    expect(injected).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns true when the response is ok", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 200 }));

    await expect(sendNotification(story())).resolves.toBe("sent");
  });

  it("returns failed when the response is a server error", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 500 }));

    await expect(sendNotification(story())).resolves.toBe("failed");
  });

  it("returns ratelimited on HTTP 429", async () => {
    fetchMock.mockResolvedValue(new Response("", { status: 429 }));

    await expect(sendNotification(story())).resolves.toBe("ratelimited");
  });

  it("returns failed instead of throwing on a network error", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));

    await expect(sendNotification(story())).resolves.toBe("failed");
  });
});