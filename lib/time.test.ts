import { describe, expect, it } from "vitest";
import { endOfDayInZone, getTodayInZone, startOfDayInZone } from "./time";

describe("getTodayInZone", () => {
  it("returns the local date in the zone when the UTC day has not rolled over yet", () => {
    // 2026-12-21T04:30:00Z is 2026-12-20T23:30 in Detroit (UTC-5 in December)
    expect(getTodayInZone("America/Detroit", new Date("2026-12-21T04:30:00Z"))).toBe("2026-12-20");
  });

  it("returns the local date when the UTC and local days agree", () => {
    expect(getTodayInZone("America/Detroit", new Date("2026-12-21T20:00:00Z"))).toBe("2026-12-21");
  });

  it("defaults to the current time when no date is given", () => {
    expect(getTodayInZone("America/Detroit")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("startOfDayInZone", () => {
  it("returns midnight local time as epoch ms", () => {
    expect(startOfDayInZone("2026-12-21", "America/Detroit")).toBe(Date.parse("2026-12-21T05:00:00Z"));
  });
});

describe("endOfDayInZone", () => {
  it("returns the next midnight as the exclusive upper bound", () => {
    expect(endOfDayInZone("2026-12-21", "America/Detroit")).toBe(Date.parse("2026-12-22T05:00:00Z"));
  });

  it("produces a half-open [start, end) window of exactly one day", () => {
    const start = startOfDayInZone("2026-12-21", "America/Detroit");
    const end = endOfDayInZone("2026-12-21", "America/Detroit");
    expect(end - start).toBe(24 * 60 * 60 * 1000);
  });
});

describe("invalid timezone", () => {
  it("throws on an unknown zone", () => {
    expect(() => getTodayInZone("Not/AZone")).toThrow();
    expect(() => startOfDayInZone("2026-12-21", "Not/AZone")).toThrow();
    expect(() => endOfDayInZone("2026-12-21", "Not/AZone")).toThrow();
  });
});
