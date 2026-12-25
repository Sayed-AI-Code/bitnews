import { describe, expect, it, vi } from "vitest";
import { FEEDS, fetchFeeds, parseFeedXml } from "./feeds";

const RSS_FIXTURE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>CoinDesk</title>
    <item>
      <title>Bitcoin hits $200k</title>
      <link>https://www.coindesk.com/tech/2026/12/21/bitcoin-hits-200k</link>
      <description>&lt;p&gt;Bitcoin surged past &lt;b&gt;$200,000&lt;/b&gt; today.&lt;/p&gt;</description>
      <pubDate>Mon, 21 Dec 2026 09:00:00 GMT</pubDate>
    </item>
    <item>
      <title>No link item</title>
      <description>Missing link should be dropped.</description>
      <pubDate>Mon, 21 Dec 2026 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title></title>
      <link>https://www.coindesk.com/tech/2026/12/21/no-title</link>
      <description>Missing title should be dropped.</description>
      <pubDate>Mon, 21 Dec 2026 11:00:00 GMT</pubDate>
    </item>
    <item>
      <title>No date item</title>
      <link>https://www.coindesk.com/tech/2026/12/21/no-date</link>
      <description>Falls back to now.</description>
    </item>
  </channel>
</rss>`;

const ATOM_FIXTURE = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Decrypt</title>
  <entry>
    <title>Bitcoin ETF inflows climb</title>
    <link href="https://decrypt.co/12345/bitcoin-etf-inflows-climb" />
    <summary>ETFs saw record inflows &lt;i&gt;again&lt;/i&gt;.</summary>
    <updated>2026-12-20T18:30:00Z</updated>
  </entry>
  <entry>
    <title>Entry without link</title>
    <updated>2026-12-20T19:00:00Z</updated>
  </entry>
</feed>`;

describe("parseFeedXml", () => {
  it("parses RSS 2.0 items with title, link, source, publishedAt and strips HTML from summary", () => {
    const stories = parseFeedXml(RSS_FIXTURE, "CoinDesk");
    expect(stories).toHaveLength(2);

    expect(stories[0]).toEqual({
      url: "https://www.coindesk.com/tech/2026/12/21/bitcoin-hits-200k",
      title: "Bitcoin hits $200k",
      source: "CoinDesk",
      publishedAt: Date.parse("Mon, 21 Dec 2026 09:00:00 GMT"),
      summary: "Bitcoin surged past $200,000 today.",
    });

    // Item without a date falls back to roughly now.
    const before = Date.now();
    const fallbackStory = parseFeedXml(RSS_FIXTURE, "CoinDesk").find(
      (s) => s.url === "https://www.coindesk.com/tech/2026/12/21/no-date"
    );
    expect(fallbackStory).toBeDefined();
    expect(fallbackStory!.publishedAt).toBeGreaterThanOrEqual(before);
  });

  it("parses Atom entries", () => {
    const stories = parseFeedXml(ATOM_FIXTURE, "Decrypt");
    expect(stories).toHaveLength(1);
    expect(stories[0]).toEqual({
      url: "https://decrypt.co/12345/bitcoin-etf-inflows-climb",
      title: "Bitcoin ETF inflows climb",
      source: "Decrypt",
      publishedAt: Date.parse("2026-12-20T18:30:00Z"),
      summary: "ETFs saw record inflows again.",
    });
  });

  it("drops items missing a link or title", () => {
    const stories = parseFeedXml(RSS_FIXTURE, "CoinDesk");
    expect(stories.some((s) => s.url.includes("no-link"))).toBe(false);
    expect(stories.some((s) => s.title === "No link item")).toBe(false);
    expect(stories.some((s) => s.title === "")).toBe(false);
    expect(parseFeedXml(ATOM_FIXTURE, "Decrypt").some((s) => s.title === "Entry without link")).toBe(false);
  });

  it("returns [] for malformed XML without throwing", () => {
    expect(() => parseFeedXml("<<<not xml", "CoinDesk")).not.toThrow();
    expect(parseFeedXml("<<<not xml", "CoinDesk")).toEqual([]);
  });

  it("returns [] for an empty string without throwing", () => {
    expect(parseFeedXml("", "CoinDesk")).toEqual([]);
  });
});

describe("FEEDS", () => {
  it("has the six expected named sources", () => {
    expect(FEEDS.map((f) => f.name)).toEqual([
      "CoinDesk",
      "Cointelegraph",
      "The Block",
      "Decrypt",
      "Bitcoin Magazine",
      "Google News",
    ]);
    for (const feed of FEEDS) {
      expect(feed.url).toMatch(/^https:\/\//);
    }
  });
});

describe("fetchFeeds", () => {
  it("maps fetched XML to stories per feed", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      const body = url.includes("google") ? ATOM_FIXTURE : RSS_FIXTURE;
      return { ok: true, status: 200, text: async () => body };
    }) as unknown as typeof fetch;

    const results = await fetchFeeds(fetchImpl);
    expect(results).toHaveLength(FEEDS.length);
    expect(results[0].feed).toBe("CoinDesk");
    expect(results[0].ok).toBe(true);
    expect(results[0].stories.length).toBeGreaterThan(0);
    expect(results[0].stories[0].source).toBe("CoinDesk");
    expect(results[5].feed).toBe("Google News");
    expect(results[5].stories[0].source).toBe("Google News");
  });

  it("degrades gracefully: a failing feed yields ok:false and empty stories without throwing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const fetchImpl = vi.fn(async (url: string) => {
      if (url.includes("coindesk")) throw new Error("network down");
      if (url.includes("cointelegraph")) return { ok: false, status: 500, text: async () => "" };
      return { ok: true, status: 200, text: async () => RSS_FIXTURE };
    }) as unknown as typeof fetch;

    const results = await fetchFeeds(fetchImpl);
    expect(results).toHaveLength(FEEDS.length);
    expect(results[0]).toEqual({ feed: "CoinDesk", stories: [], ok: false });
    expect(results[1]).toEqual({ feed: "Cointelegraph", stories: [], ok: false });
    expect(results[2].ok).toBe(true);
    expect(results[2].stories.length).toBeGreaterThan(0);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it("marks a malformed but fetched feed as ok with empty stories", async () => {
    const fetchImpl = vi.fn(async () => {
      return { ok: true, status: 200, text: async () => "<<<not xml" };
    }) as unknown as typeof fetch;

    const results = await fetchFeeds(fetchImpl);
    expect(results).toHaveLength(FEEDS.length);
    for (const r of results) {
      expect(r.stories).toEqual([]);
      expect(r.ok).toBe(true);
    }
  });
});