import { startOfDayInZone, endOfDayInZone } from "./time";
import type { Story } from "./types";

export function storiesForDay(
  stories: Story[],
  dateStr: string,
  tz: string,
): Story[] {
  const start = startOfDayInZone(dateStr, tz);
  const end = endOfDayInZone(dateStr, tz);
  return stories.filter(
    (s) => s.publishedAt >= start && s.publishedAt < end,
  );
}