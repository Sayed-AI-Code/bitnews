"use client";

import { useState } from "react";
import { StoryCard } from "@/components/StoryCard";
import type { Direction, Story } from "@/lib/types";

const DIRECTION_CHIPS: Direction[] = ["bullish", "bearish", "neutral"];

const CHIP_ACTIVE: Record<string, string> = {
  bullish:
    "bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-600 dark:border-emerald-600",
  bearish: "bg-red-600 text-white border-red-600 dark:bg-red-600 dark:border-red-600",
  neutral: "bg-zinc-600 text-white border-zinc-600 dark:bg-zinc-600 dark:border-zinc-600",
  "high impact":
    "bg-amber-500 text-white border-amber-500 dark:bg-amber-500 dark:border-amber-500",
};

const CHIP_IDLE =
  "border-zinc-300 text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800";

export function FilterChips({
  stories,
  tz,
}: {
  stories: Story[];
  tz?: string;
}) {
  const [activeDirections, setActiveDirections] = useState<Direction[]>([]);
  const [highImpactOnly, setHighImpactOnly] = useState(false);

  function toggleDirection(direction: Direction) {
    setActiveDirections((prev) =>
      prev.includes(direction)
        ? prev.filter((d) => d !== direction)
        : [...prev, direction],
    );
  }

  const visible = stories.filter((s) => {
    if (activeDirections.length > 0 && !activeDirections.includes(s.direction)) {
      return false;
    }
    if (highImpactOnly && s.impact !== "high") return false;
    return true;
  });

  return (
    <div>
      <div
        className="mb-4 flex flex-wrap gap-2"
        role="group"
        aria-label="Filter stories"
      >
        {DIRECTION_CHIPS.map((direction) => {
          const active = activeDirections.includes(direction);
          return (
            <button
              key={direction}
              type="button"
              aria-pressed={active}
              onClick={() => toggleDirection(direction)}
              className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors ${
                active ? CHIP_ACTIVE[direction] : CHIP_IDLE
              }`}
            >
              {direction}
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={highImpactOnly}
          onClick={() => setHighImpactOnly((v) => !v)}
          className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors ${
            highImpactOnly ? CHIP_ACTIVE["high impact"] : CHIP_IDLE
          }`}
        >
          high impact
        </button>
      </div>

      {stories.length === 0 ? (
        <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No stories yet — check back after the next poll.
        </p>
      ) : visible.length === 0 ? (
        <p className="py-12 text-center text-sm text-zinc-500 dark:text-zinc-400">
          No stories match the selected filters.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((story) => (
            <li key={story.id}>
              <StoryCard story={story} tz={tz} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}