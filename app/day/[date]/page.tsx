import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { StoryCard } from "@/components/StoryCard";
import { storiesForDay } from "@/lib/day";
import { loadStories } from "@/lib/store";
import type { Impact, Story } from "@/lib/types";

export const instant = false;

const DAY_TZ = process.env.DAY_TIMEZONE ?? "America/Detroit";
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const IMPACT_RANK: Record<Impact, number> = { high: 3, medium: 2, low: 1 };

async function loadDayStories(): Promise<{ stories: Story[]; failed: boolean }> {
  try {
    return { stories: await loadStories(), failed: false };
  } catch {
    return { stories: [], failed: true };
  }
}

async function DayFeed({ date }: { date: string }) {
  await io();
  const { stories: all, failed } = await loadDayStories();

  if (failed) {
    return (
      <p className="py-12 text-center text-sm text-red-600 dark:text-red-400">
        Could not load stories from storage. Please try again later.
      </p>
    );
  }

  const stories = storiesForDay(all, date, DAY_TZ).sort(
    (a, b) => b.publishedAt - a.publishedAt,
  );

  const bullish = stories.filter((s) => s.direction === "bullish").length;
  const bearish = stories.filter((s) => s.direction === "bearish").length;

  let top: Story | null = null;
  for (const s of stories) {
    if (!top || IMPACT_RANK[s.impact] > IMPACT_RANK[top.impact]) top = s;
  }

  const header = `${stories.length} stories · ${bullish} bullish · ${bearish} bearish · top impact: ${
    top ? top.title : "none"
  }`;

  return (
    <>
      <p className="mb-4 text-sm text-zinc-500 dark:text-zinc-400">{header}</p>
      {stories.length === 0 ? (
        <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No stories for this day.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {stories.map((story) => (
            <li key={story.id}>
              <StoryCard story={story} tz={DAY_TZ} />
              <Link
                href="/"
                className="mt-1 inline-block text-xs text-zinc-400 underline-offset-4 hover:underline dark:text-zinc-500"
              >
                ← Back to all stories
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default async function DayPage({
  params,
}: {
  params: Promise<{ date: string }>;
}) {
  const { date } = await params;
  if (!DATE_RE.test(date)) notFound();

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <header className="mb-6">
        <Link
          href="/"
          className="text-sm text-zinc-500 underline-offset-4 hover:underline dark:text-zinc-400"
        >
          ← All stories
        </Link>
        <h1 className="mt-2 text-xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50">
          {date}
        </h1>
      </header>
      <Suspense
        fallback={
          <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Loading stories…
          </p>
        }
      >
        <DayFeed date={date} />
      </Suspense>
    </main>
  );
}