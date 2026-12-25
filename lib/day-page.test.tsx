// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const { loadStoriesMock, notFoundMock } = vi.hoisted(() => ({
  loadStoriesMock: vi.fn(),
  notFoundMock: vi.fn(() => {
    throw new Error("BITNEWS_NOT_FOUND");
  }),
}));

vi.mock("@/lib/store", () => ({ loadStories: () => loadStoriesMock() }));
vi.mock("next/cache", () => ({ io: async () => {} }));
vi.mock("next/navigation", () => ({ notFound: () => notFoundMock() }));

import DayPage from "../app/day/[date]/page";

beforeEach(() => {
  loadStoriesMock.mockReset();
  notFoundMock.mockClear();
});

// The stories-loading half of the day page runs inside an io()+Suspense
// async boundary, which jsdom render does not flush; that behavior (fresh
// per-request content, distinct load-failure vs empty-day messages) is
// covered by the dev-server smoke test instead. Here we cover the outer
// component's guard, which must 404 before any story load happens.
describe("DayPage date guard", () => {
  it("404s a malformed date without loading stories", async () => {
    await expect(
      DayPage({ params: Promise.resolve({ date: "not-a-date" }) }),
    ).rejects.toThrow("BITNEWS_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalled();
    expect(loadStoriesMock).not.toHaveBeenCalled();
  });

  it.each(["2026-12-21", "0000-00-00", "2026-21-12"])(
    "accepts the %s date format at the guard level",
    async (date) => {
      loadStoriesMock.mockResolvedValue([]);
      await DayPage({ params: Promise.resolve({ date }) });
      expect(notFoundMock).not.toHaveBeenCalled();
    },
  );
});