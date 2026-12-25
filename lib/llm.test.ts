import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LLM_TIMEOUT_MS, UNKNOWN_CLASSIFICATION, classifyStories } from "./llm";
import type { RawStory } from "./types";

const NOW = 1_735_000_000_000;

function rawStory(index: number, overrides: Partial<RawStory> = {}): RawStory {
  return {
    url: `https://example.com/story-${index}`,
    title: `Bitcoin headline number ${index}`,
    source: "example",
    publishedAt: NOW - index * 1000,
    summary: `Raw summary ${index}.`,
    ...overrides,
  };
}

function stories(count: number): RawStory[] {
  return Array.from({ length: count }, (_, i) => rawStory(i + 1));
}

function openRouterResponse(text: string, init: ResponseInit = { status: 200 }): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { role: "assistant", content: text } }] }),
    {
      status: init.status,
      headers: { "content-type": "application/json" },
    },
  );
}

function classificationText(items: Record<string, unknown>[]): string {
  return JSON.stringify(items);
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "test-api-key";
  delete process.env.LLM_MODEL;
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.LLM_MODEL;
});

describe("UNKNOWN_CLASSIFICATION", () => {
  it("is the safe fallback shape", () => {
    expect(UNKNOWN_CLASSIFICATION).toEqual({ direction: "unknown", impact: "low", reason: "", summary: "" });
  });
});

describe("classifyStories", () => {
  it("calls the OpenRouter chat completions API with the env API key, model, and max_tokens", async () => {
    fetchMock.mockResolvedValue(openRouterResponse(classificationText([])));

    await classifyStories([rawStory(1)]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const headers = init.headers as Record<string, string>;
    expect(headers["authorization"]).toBe("Bearer test-api-key");
    const body = JSON.parse(init.body as string);
    expect(body.model).toBe("nvidia/nemotron-3.5-super-vl:free");
    expect(body.max_tokens).toBe(8000);
    expect(body.messages[0].content).toContain("Bitcoin headline number 1");
    expect(body.messages[0].content).toContain("https://example.com/story-1");
  });

  it("passes a 60s abort timeout signal to fetch", async () => {
    expect(LLM_TIMEOUT_MS).toBe(60_000);
    fetchMock.mockResolvedValue(openRouterResponse(classificationText([])));

    await classifyStories([rawStory(1)]);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("parses array-format message content from reasoning providers", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                role: "assistant",
                reasoning: "thinking...",
                content: [
                  { type: "reasoning", text: "ignore me" },
                  { type: "text", text: classificationText([
                    {
                      url: "https://example.com/story-1",
                      direction: "bullish",
                      impact: "high",
                      reason: "Array content",
                      summary: "Parsed from blocks.",
                    },
                  ]) },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const result = await classifyStories([rawStory(1)]);

    expect(result.get("https://example.com/story-1")).toEqual({
      direction: "bullish",
      impact: "high",
      reason: "Array content",
      summary: "Parsed from blocks.",
    });
  });

  it("honors the LLM_MODEL env override", async () => {
    process.env.LLM_MODEL = "openai/gpt-4o-mini";
    fetchMock.mockResolvedValue(openRouterResponse(classificationText([])));

    await classifyStories([rawStory(1)]);

    const body = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(body.model).toBe("openai/gpt-4o-mini");
  });

  it("parses a 2-story batch into a Map keyed by URL", async () => {
    fetchMock.mockResolvedValue(
      openRouterResponse(
        classificationText([
          {
            url: "https://example.com/story-1",
            direction: "bullish",
            impact: "high",
            reason: "Record ETF inflows",
            summary: "Spot ETFs saw record inflows.",
          },
          {
            url: "https://example.com/story-2",
            direction: "bearish",
            impact: "medium",
            reason: "Regulator opens probe",
            summary: "A regulator opened a probe into an exchange.",
          },
        ]),
      ),
    );

    const result = await classifyStories(stories(2));

    expect(result.size).toBe(2);
    expect(result.get("https://example.com/story-1")).toEqual({
      direction: "bullish",
      impact: "high",
      reason: "Record ETF inflows",
      summary: "Spot ETFs saw record inflows.",
    });
    expect(result.get("https://example.com/story-2")?.direction).toBe("bearish");
  });

  it("coerces invalid enum values instead of failing the batch", async () => {
    fetchMock.mockResolvedValue(
      openRouterResponse(
        classificationText([
          {
            url: "https://example.com/story-1",
            direction: "moony",
            impact: "huge",
            reason: "Unclear signal",
            summary: "The direction is unclear.",
          },
        ]),
      ),
    );

    const result = await classifyStories([rawStory(1)]);

    expect(result.get("https://example.com/story-1")).toEqual({
      direction: "unknown",
      impact: "low",
      reason: "Unclear signal",
      summary: "The direction is unclear.",
    });
  });

  it("omits a malformed-JSON batch while a good batch survives", async () => {
    fetchMock
      .mockResolvedValueOnce(openRouterResponse("This is not JSON at all"))
      .mockResolvedValueOnce(
        openRouterResponse(
          classificationText([
            {
              url: "https://example.com/story-11",
              direction: "neutral",
              impact: "low",
              reason: "Steady day",
              summary: "Prices stayed flat.",
            },
          ]),
        ),
      );

    const result = await classifyStories(stories(11));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.size).toBe(1);
    expect(result.has("https://example.com/story-1")).toBe(false);
    expect(result.get("https://example.com/story-11")).toEqual({
      direction: "neutral",
      impact: "low",
      reason: "Steady day",
      summary: "Prices stayed flat.",
    });
  });

  it("omits a batch on HTTP error without throwing", async () => {
    fetchMock
      .mockResolvedValueOnce(openRouterResponse("rate limited", { status: 429 }))
      .mockResolvedValueOnce(openRouterResponse("boom", { status: 500 }));

    const result = await classifyStories(stories(11));

    expect(result.size).toBe(0);
  });

  it("splits stories into batches of 10", async () => {
    fetchMock.mockResolvedValue(openRouterResponse(classificationText([])));

    await classifyStories(stories(25));

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const sizes = fetchMock.mock.calls.map((call) => {
      const body = JSON.parse(call[1].body as string);
      return (body.messages[0].content.match(/https:\/\/example\.com\/story-/g) ?? []).length;
    });
    expect(sizes).toEqual([10, 10, 5]);
  });

  it("returns an empty Map without calling fetch for zero stories", async () => {
    const result = await classifyStories([]);

    expect(result.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an empty Map when the API key is missing", async () => {
    delete process.env.OPENROUTER_API_KEY;

    const result = await classifyStories([rawStory(1)]);

    expect(result.size).toBe(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops response items whose url was not in the batch input", async () => {
    fetchMock.mockResolvedValue(
      openRouterResponse(
        classificationText([
          {
            url: "https://example.com/story-1",
            direction: "bullish",
            impact: "high",
            reason: "Valid input story",
            summary: "Was in the batch.",
          },
          {
            url: "https://example.com/hallucinated",
            direction: "bearish",
            impact: "high",
            reason: "Made-up story",
            summary: "Was never sent to the model.",
          },
        ]),
      ),
    );

    const result = await classifyStories([rawStory(1)]);

    expect(result.size).toBe(1);
    expect(result.has("https://example.com/story-1")).toBe(true);
    expect(result.has("https://example.com/hallucinated")).toBe(false);
  });

  it("ignores response items whose url is missing or not a string", async () => {
    fetchMock.mockResolvedValue(
      openRouterResponse(
        classificationText([
          { direction: "bullish", impact: "high", reason: "No url", summary: "Missing url." },
          { url: 42, direction: "bullish", impact: "high", reason: "Bad url", summary: "Bad url." },
          {
            url: "https://example.com/story-1",
            direction: "bullish",
            impact: "high",
            reason: "Fine",
            summary: "Ok story.",
          },
        ]),
      ),
    );

    const result = await classifyStories([rawStory(1)]);

    expect(result.size).toBe(1);
    expect(result.has("https://example.com/story-1")).toBe(true);
  });
});