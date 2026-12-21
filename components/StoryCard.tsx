import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";
import type { Direction, Impact, Story } from "@/lib/types";

dayjs.extend(utc);
dayjs.extend(timezone);

const DEFAULT_TZ = "America/Detroit";

const DIRECTION_STYLES: Record<Direction, string> = {
  bullish:
    "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  bearish: "bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300",
  neutral:
    "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  unknown:
    "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400",
};

const IMPACT_STYLES: Record<Impact, string> = {
  high: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  medium:
    "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  low: "bg-zinc-50 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400",
};

export function StoryCard({
  story,
  tz = DEFAULT_TZ,
}: {
  story: Story;
  tz?: string;
}) {
  const when = dayjs.tz(story.publishedAt, tz);

  return (
    <article className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span
          className={`rounded-full px-2 py-0.5 font-medium ${DIRECTION_STYLES[story.direction]}`}
        >
          {story.direction}
        </span>
        <span
          className={`rounded-full px-2 py-0.5 font-medium ${IMPACT_STYLES[story.impact]}`}
        >
          {story.impact}
        </span>
        <span className="text-zinc-500 dark:text-zinc-400">
          <span>{when.format("MMM D")}</span>
          <span aria-hidden="true"> · </span>
          <span>{when.format("h:mm A")}</span>
        </span>
        <span className="text-zinc-500 dark:text-zinc-400">{story.source}</span>
      </div>
      <h3 className="text-base font-semibold leading-snug">
        <a
          href={story.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-zinc-900 hover:underline dark:text-zinc-50"
        >
          {story.title}
        </a>
      </h3>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        {story.summary.trim().length > 0 ? story.summary : "—"}
      </p>
      {story.reason.trim().length > 0 && (
        <p className="mt-2 border-l-2 border-zinc-200 pl-3 text-xs italic text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
          {story.reason}
        </p>
      )}
    </article>
  );
}