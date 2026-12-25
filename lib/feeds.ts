import { XMLParser } from "fast-xml-parser";
import type { RawStory } from "./types";

export interface Feed {
  name: string;
  url: string;
}

export const FEEDS: Feed[] = [
  { name: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { name: "Cointelegraph", url: "https://cointelegraph.com/rss" },
  { name: "The Block", url: "https://www.theblock.co/rss.xml" },
  { name: "Decrypt", url: "https://decrypt.co/feed" },
  { name: "Bitcoin Magazine", url: "https://bitcoinmagazine.com/feed" },
  {
    name: "Google News",
    url: "https://news.google.com/rss/search?q=bitcoin&hl=en-US&gl=US&ceid=US:en",
  },
];

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseTagValue: false,
});

type XmlObject = Record<string, unknown>;

function toArray(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === "string" && value.trim() !== "") return value;
    if (value != null && typeof value === "object" && "#text" in (value as XmlObject)) {
      const text = (value as XmlObject)["#text"];
      if (typeof text === "string" && text.trim() !== "") return text;
    }
  }
  return "";
}

function stripHtml(text: string): string {
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractLink(item: XmlObject): string | null {
  const link = item.link;
  if (link == null) return null;
  if (typeof link === "string") return link.trim() !== "" ? link.trim() : null;
  const links = toArray(link);
  const hrefs: { rel: string; href: string }[] = [];
  for (const entry of links) {
    if (entry == null || typeof entry !== "object") continue;
    const href = (entry as XmlObject)["@_href"];
    if (typeof href === "string" && href.trim() !== "") {
      const rel = (entry as XmlObject)["@_rel"];
      hrefs.push({ rel: typeof rel === "string" ? rel : "", href: href.trim() });
    }
  }
  const alternate = hrefs.find((h) => h.rel === "alternate");
  return (alternate ?? hrefs[0])?.href ?? null;
}

export function parseFeedXml(xml: string, sourceName: string): RawStory[] {
  let doc: unknown;
  try {
    doc = parser.parse(xml);
  } catch {
    return [];
  }
  if (doc == null || typeof doc !== "object") return [];

  const root = doc as XmlObject;
  const rssChannel = (root.rss as XmlObject | undefined)?.channel as XmlObject | undefined;
  const rssItems = toArray(rssChannel?.item);
  const items = rssItems.length > 0 ? rssItems : toArray((root.feed as XmlObject | undefined)?.entry);

  const stories: RawStory[] = [];
  for (const raw of items) {
    if (raw == null || typeof raw !== "object") continue;
    const item = raw as XmlObject;
    const title = firstString(item.title);
    const url = extractLink(item);
    if (title === "" || url === null) continue;

    const dateText = firstString(item.pubDate, item.published, item.updated);
    const parsedDate = dateText !== "" ? Date.parse(dateText) : NaN;
    const summaryText = firstString(item.description, item.summary, item["content:encoded"], item.content);

    stories.push({
      url,
      title,
      source: sourceName,
      publishedAt: Number.isFinite(parsedDate) ? parsedDate : Date.now(),
      summary: summaryText !== "" ? stripHtml(summaryText) : "",
    });
  }
  return stories;
}

export interface FeedResult {
  feed: string;
  stories: RawStory[];
  ok: boolean;
}

export async function fetchFeeds(fetchImpl: typeof fetch = fetch): Promise<FeedResult[]> {
  return Promise.all(
    FEEDS.map(async ({ name, url }): Promise<FeedResult> => {
      try {
        const response = await fetchImpl(url);
        if (!response.ok) {
          console.warn(`[feeds] ${name}: HTTP ${response.status} for ${url}`);
          return { feed: name, stories: [], ok: false };
        }
        const xml = await response.text();
        return { feed: name, stories: parseFeedXml(xml, name), ok: true };
      } catch (error) {
        console.warn(`[feeds] ${name}: fetch failed for ${url}:`, error);
        return { feed: name, stories: [], ok: false };
      }
    })
  );
}