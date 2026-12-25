import { io } from "next/cache";
import Link from "next/link";
import { Suspense } from "react";
import { FilterChips } from "@/components/FilterChips";
import { loadStories } from "@/lib/store";
import { getTodayInZone } from "@/lib/time";
import type { Story } from "@/lib/types";

const DAY_TZ = process.env.DAY_TIMEZONE ?? "America/Detroit";

async function loadStoriesSafely(): Promise<Story[]> {
  try {
    return await loadStories();
  } catch {
    return [];
  }
}

async function Feed() {
  await io();
  const stories = (await loadStoriesSafely()).sort(
    (a, b) => b.publishedAt - a.publishedAt,
  );
  return <FilterChips stories={stories} tz={DAY_TZ} />;
}

async function DigestLink() {
  await io();
  const today = getTodayInZone(DAY_TZ);
  return (
    <Link
      href={`/day/${today}`}
      className="text-sm text-zinc-500 underline-offset-4 hover:underline dark:text-zinc-400"
    >
      Today&apos;s digest →
    </Link>
  );
}

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-8">
      <header className="mb-6 flex items-baseline justify-between">
        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
          BitNews
        </h1>
        <Suspense fallback={null}>
          <DigestLink />
        </Suspense>
      </header>
      <Suspense
        fallback={
          <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
            Loading stories…
          </p>
        }
      >
        <Feed />
      </Suspense>
    </main>
  );
}