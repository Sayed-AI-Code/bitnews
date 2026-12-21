import dayjs from "dayjs";
import utc from "dayjs/plugin/utc";
import timezone from "dayjs/plugin/timezone";

dayjs.extend(utc);
dayjs.extend(timezone);

export function getTodayInZone(tz: string, now: Date = new Date()): string {
  return dayjs.tz(now, tz).format("YYYY-MM-DD");
}

export function startOfDayInZone(dateStr: string, tz: string): number {
  return dayjs.tz(dateStr, tz).startOf("day").valueOf();
}

export function endOfDayInZone(dateStr: string, tz: string): number {
  return dayjs.tz(dateStr, tz).add(1, "day").startOf("day").valueOf();
}
