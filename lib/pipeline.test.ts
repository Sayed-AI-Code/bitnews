import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLASSIFY_CAP,
  createFeedFetch,
  defaultPipelineDeps,
  runPoll,
  type PipelineDeps,
} from "./pipeline";
import type { Classification, RawStory, Story } from "./types";

const NOW = 1_735_000_000_000;

function rawStory(overrides: Partial<RawStory> = {}): RawStory {
  return {
    url: "https://example.com/story-1",
    title: "Bitcoin hits new milestone",
    source: "Example",
    publishedAt: NOW,
    summary: "A one sentence summary.",
    ...overrides,
  };
}

function storedStory(overrides: Partial<Story> = {}): Story {
  return {
    id: "story-1",
    titleHash: "hash-1",
    fetchedAt: NOW - 86_400_000,
    notifiedAt: NOW - 86_400_000,
    url: "https://example.com/old-story",
    title: "Old bitcoin story",
    source: "Example",
    publishedAt: NOW - 86_400_000,
    summary: "An old summary.",
    direction: "bullish",
    impact: "medium",
    reason: "An old reason.",
    ...overrides,
  };
}

function classification(overrides: Partial<Classification> = {}): Classification {
  return {
    direction: "bullish",
    impact: "high",
    reason: "Reason text.",
    summary: "Summary text.",
    ...overrides,
  };
}

function makeDeps(overrides: Partial<PipelineDeps> = {}): PipelineDeps {
  return {
    fetchFeeds: vi.fn().mockResolvedValue([]),
    loadStories: vi.fn().mockResolvedValue([]),
    saveStories: vi.fn().mockResolvedValue(undefined),
    classifyStories: vi.fn().mockResolvedValue(new Map<string, Classification>()),
    sendNotification: vi.fn().mockResolvedValue("sent"),
    now: vi.fn().mockReturnValue(NOW),
    ...overrides,
  };
}

function feedResult(feed: string, stories: RawStory[], ok = true) {
  return { feed, stories, ok };
}

function savedStories(deps: PipelineDeps): Story[][] {
  return (deps.saveStories as ReturnType<typeof vi.fn>).mock.calls.map(
    (call: unknown[]) => call[0] as Story[],
  );
}

function sentStories(deps: PipelineDeps): Story[] {
  return (deps.sendNotification as ReturnType<typeof vi.fn>).mock.calls.map(
    (call: unknown[]) => call[0] as Story,
  );
}

beforeEach(() => {
  process.env.NTFY_TOPIC = "bit-news";
  process.env.PUSH_GAP_MS = "0";
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.NTFY_TOPIC;
  delete process.env.PUSH_GAP_MS;
});

describe("runPoll", () => {
  it("counts the same story from two feeds only once", async () => {
    const raw = rawStory();
    const deps = makeDeps({
      fetchFeeds: vi
        .fn()
        .mockResolvedValue([feedResult("A", [raw]), feedResult("B", [raw])]),
    });

    const summary = await runPoll(deps);

    expect(summary.added).toBe(1);
    expect(summary.feedsOk).toBe(2);
    expect(summary.feedsFailed).toBe(0);
    expect(savedStories(deps)[0]).toHaveLength(1);
    expect(deps.sendNotification).toHaveBeenCalledTimes(1);
  });

  it("counts an empty-but-successful feed as ok", async () => {
    const deps = makeDeps({
      fetchFeeds: vi
        .fn()
        .mockResolvedValue([feedResult("A", [rawStory()]), feedResult("B", [])]),
    });

    const summary = await runPoll(deps);

    expect(summary.feedsOk).toBe(2);
    expect(summary.feedsFailed).toBe(0);
    expect(summary.added).toBe(1);
  });

  it("counts feedsFailed from the ok flag, not from empty stories", async () => {
    const deps = makeDeps({
      fetchFeeds: vi
        .fn()
        .mockResolvedValue([feedResult("A", [rawStory()]), feedResult("B", [], false)]),
    });

    const summary = await runPoll(deps);

    expect(summary.feedsOk).toBe(1);
    expect(summary.feedsFailed).toBe(1);
    expect(summary.added).toBe(1);
  });

  it("carries the classification into the pushed and stored story", async () => {
    const raw = rawStory({ url: "https://example.com/new-story" });
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [raw])]),
      classifyStories: vi
        .fn()
        .mockResolvedValue(
          new Map([
            ["https://example.com/new-story", classification({ direction: "bearish", impact: "high" })],
          ]),
        ),
    });

    const summary = await runPoll(deps);

    expect(summary.classified).toBe(1);
    const sent = sentStories(deps)[0];
    expect(sent.direction).toBe("bearish");
    expect(sent.impact).toBe("high");
    expect(sent.reason).toBe("Reason text.");
    expect(sent.summary).toBe("Summary text.");
    expect(savedStories(deps)[0][0].direction).toBe("bearish");
  });

  it("pushes and stores unknown direction when the classifier omits the story", async () => {
    const raw = rawStory({ url: "https://example.com/new-story" });
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [raw])]),
      classifyStories: vi.fn().mockResolvedValue(new Map<string, Classification>()),
    });

    const summary = await runPoll(deps);

    expect(summary.classified).toBe(0);
    expect(deps.sendNotification).toHaveBeenCalledTimes(1);
    expect(sentStories(deps)[0].direction).toBe("unknown");
    expect(savedStories(deps)[0][0].direction).toBe("unknown");
    expect(summary.notified).toBe(1);
  });

  it("still stores and pushes stories when the classifier throws", async () => {
    const raw = rawStory();
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [raw])]),
      classifyStories: vi.fn().mockRejectedValue(new Error("openrouter down")),
    });

    const summary = await runPoll(deps);

    expect(summary.classified).toBe(0);
    expect(summary.notified).toBe(1);
    expect(savedStories(deps)[0][0].direction).toBe("unknown");
    expect(sentStories(deps)[0].direction).toBe("unknown");
  });

  it("classifies at most 50 stories, newest first, and pushes them all", async () => {
    const stories = Array.from({ length: 60 }, (_, i) =>
      rawStory({
        url: `https://example.com/story-${i}`,
        title: `Story number ${i} about bitcoin`,
        publishedAt: NOW - i * 1000,
      }),
    );
    const classifyStories = vi.fn().mockResolvedValue(new Map<string, Classification>());
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", stories)]),
      classifyStories,
    });

    const summary = await runPoll(deps);

    expect(summary.added).toBe(60);
    const candidates = (classifyStories as ReturnType<typeof vi.fn>).mock
      .calls[0][0] as RawStory[];
    expect(candidates).toHaveLength(CLASSIFY_CAP);
    expect(candidates[0].publishedAt).toBe(NOW);
    expect(candidates[CLASSIFY_CAP - 1].publishedAt).toBe(NOW - (CLASSIFY_CAP - 1) * 1000);
    expect(deps.sendNotification).toHaveBeenCalledTimes(60);
    expect(summary.notified).toBe(60);
  });

  it("does not re-push stories that were already notified", async () => {
    const existing = storedStory({ notifiedAt: NOW - 1000 });
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([
        feedResult("A", [
          rawStory({
            url: existing.url,
            title: existing.title,
            publishedAt: existing.publishedAt,
          }),
        ]),
      ]),
      loadStories: vi.fn().mockResolvedValue([existing]),
    });

    const summary = await runPoll(deps);

    expect(summary.added).toBe(0);
    expect(summary.notified).toBe(0);
    expect(deps.sendNotification).not.toHaveBeenCalled();
  });

  it("leaves notifiedAt null and warns when the push fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [rawStory()])]),
      sendNotification: vi.fn().mockResolvedValue("failed"),
    });

    const summary = await runPoll(deps);

    expect(summary.notified).toBe(0);
    expect(savedStories(deps)[0][0].notifiedAt).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      "[pipeline] push failed for story: https://example.com/story-1",
    );
    warn.mockRestore();
  });

  it("stops pushing for the run when ntfy rate-limits", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([
        feedResult("A", [
          rawStory({ url: "https://example.com/1", title: "First bitcoin story" }),
          rawStory({ url: "https://example.com/2", title: "Second bitcoin story" }),
          rawStory({ url: "https://example.com/3", title: "Third bitcoin story" }),
        ]),
      ]),
      loadStories: vi.fn().mockResolvedValue([]),
      sendNotification: vi
        .fn()
        .mockResolvedValueOnce("sent")
        .mockResolvedValueOnce("ratelimited"),
    });

    const summary = await runPoll(deps);

    expect(summary.notified).toBe(1);
    const send = deps.sendNotification as ReturnType<typeof vi.fn>;
    expect(send).toHaveBeenCalledTimes(2);
    const stored = savedStories(deps)[0];
    expect(stored.filter((s) => s.notifiedAt !== null)).toHaveLength(1);
    expect(stored.filter((s) => s.notifiedAt === null)).toHaveLength(2);
    expect(warn).toHaveBeenCalledWith(
      "[pipeline] ntfy rate limit hit; deferring remaining pushes to next run",
    );
    warn.mockRestore();
  });

  it("adds everything on the first run", async () => {
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([
        feedResult("A", [
          rawStory({ url: "https://example.com/1", title: "First bitcoin story" }),
          rawStory({ url: "https://example.com/2", title: "Second bitcoin story" }),
          rawStory({ url: "https://example.com/3", title: "Third bitcoin story" }),
        ]),
      ]),
      loadStories: vi.fn().mockResolvedValue([]),
    });

    const summary = await runPoll(deps);

    expect(summary.added).toBe(3);
    expect(summary.notified).toBe(3);
    expect(savedStories(deps)[0]).toHaveLength(3);
    expect(savedStories(deps)[0].every((story) => story.notifiedAt === NOW)).toBe(true);
  });

  it("skips notifications and counts them when no topic is configured", async () => {
    delete process.env.NTFY_TOPIC;
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [rawStory()])]),
    });

    const summary = await runPoll(deps);

    expect(deps.sendNotification).not.toHaveBeenCalled();
    expect(summary.notified).toBe(0);
    expect(summary.notificationsSkipped).toBe(1);
    expect(savedStories(deps)[0][0].notifiedAt).toBeNull();
  });

  it("passes the environment topic to sendNotification", async () => {
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [rawStory()])]),
    });

    await runPoll(deps);

    expect(deps.sendNotification).toHaveBeenCalledWith(sentStories(deps)[0], "bit-news");
  });

  it("prefers an explicit topic from deps over the environment", async () => {
    const deps = makeDeps({
      fetchFeeds: vi.fn().mockResolvedValue([feedResult("A", [rawStory()])]),
      topic: "explicit-topic",
    });

    await runPoll(deps);

    expect(deps.sendNotification).toHaveBeenCalledWith(sentStories(deps)[0], "explicit-topic");
  });
});

describe("createFeedFetch", () => {
  it("forwards a timeout abort signal to fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const wrapped = createFeedFetch();
    await wrapped("https://example.com/feed");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://example.com/feed");
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("wires the timeout fetch as the default feed fetcher", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response("not xml", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const results = await defaultPipelineDeps.fetchFeeds();

    expect(fetchMock).toHaveBeenCalledTimes(results.length);
    for (const call of fetchMock.mock.calls) {
      const init = call[1] as RequestInit | undefined;
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });
});