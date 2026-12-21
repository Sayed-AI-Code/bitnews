// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StoryCard } from "../components/StoryCard";
import { FilterChips } from "../components/FilterChips";
import type { Story } from "./types";

afterEach(cleanup);

function story(over: Partial<Story> = {}): Story {
  return {
    url: "https://example.com/article",
    title: "Bitcoin ETF approvals surge",
    source: "example.com",
    publishedAt: Date.parse("2026-12-21T14:30:00Z"),
    summary: "Regulators approved new products.",
    direction: "bullish",
    impact: "high",
    reason: "Positive regulatory news typically lifts prices.",
    id: "id-1",
    titleHash: "hash-1",
    fetchedAt: Date.parse("2026-12-21T14:31:00Z"),
    notifiedAt: null,
    ...over,
  };
}

describe("StoryCard", () => {
  it("renders title link, summary, source, badges and reason for a bullish-high story", () => {
    render(<StoryCard story={story()} />);

    const link = screen.getByRole("link", { name: "Bitcoin ETF approvals surge" });
    expect(link).toHaveAttribute("href", "https://example.com/article");
    expect(link).toHaveAttribute("target", "_blank");

    expect(screen.getByText("Regulators approved new products.")).toBeInTheDocument();
    expect(screen.getByText("example.com")).toBeInTheDocument();
    expect(screen.getByText("bullish")).toBeInTheDocument();
    expect(screen.getByText("high")).toBeInTheDocument();
    expect(
      screen.getByText("Positive regulatory news typically lifts prices."),
    ).toBeInTheDocument();
  });

  it("formats time in the given timezone", () => {
    render(<StoryCard story={story()} tz="America/Detroit" />);
    // 14:30 UTC == 09:30 EST
    expect(screen.getByText("9:30 AM")).toBeInTheDocument();
    expect(screen.getByText("Dec 21")).toBeInTheDocument();
  });

  it("renders unknown badge and an em-dash for an unknown story with empty summary and reason", () => {
    render(
      <StoryCard
        story={story({
          direction: "unknown",
          impact: "low",
          summary: "",
          reason: "",
        })}
      />,
    );

    expect(screen.getByText("unknown")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText("bullish")).not.toBeInTheDocument();
    expect(screen.queryByText("high")).not.toBeInTheDocument();
  });
});

describe("FilterChips", () => {
  const bullish = story({
    id: "a",
    title: "Bullish one",
    direction: "bullish",
    impact: "medium",
  });
  const bearish = story({
    id: "b",
    title: "Bearish one",
    direction: "bearish",
    impact: "low",
  });
  const neutralHigh = story({
    id: "c",
    title: "Neutral high",
    direction: "neutral",
    impact: "high",
  });

  it("renders all stories when no chip is active", () => {
    render(<FilterChips stories={[bullish, bearish, neutralHigh]} />);
    expect(screen.getByText("Bullish one")).toBeInTheDocument();
    expect(screen.getByText("Bearish one")).toBeInTheDocument();
    expect(screen.getByText("Neutral high")).toBeInTheDocument();
  });

  it("filters by direction chips (OR within direction)", () => {
    render(<FilterChips stories={[bullish, bearish, neutralHigh]} />);

    fireEvent.click(screen.getByRole("button", { name: "bullish" }));
    expect(screen.getByText("Bullish one")).toBeInTheDocument();
    expect(screen.queryByText("Bearish one")).not.toBeInTheDocument();
    expect(screen.queryByText("Neutral high")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "neutral" }));
    expect(screen.getByText("Bullish one")).toBeInTheDocument();
    expect(screen.getByText("Neutral high")).toBeInTheDocument();
    expect(screen.queryByText("Bearish one")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "bullish" }));
    expect(screen.queryByText("Bullish one")).not.toBeInTheDocument();
    expect(screen.getByText("Neutral high")).toBeInTheDocument();
  });

  it("filters by high-impact chip combined with direction", () => {
    render(<FilterChips stories={[bullish, bearish, neutralHigh]} />);

    fireEvent.click(screen.getByRole("button", { name: "high impact" }));
    expect(screen.getByText("Neutral high")).toBeInTheDocument();
    expect(screen.queryByText("Bullish one")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "neutral" }));
    expect(screen.getByText("Neutral high")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "neutral" }));
    // bullish + high impact: bullish story matches direction but is only
    // medium impact, so it is filtered out and nothing remains.
    fireEvent.click(screen.getByRole("button", { name: "bullish" }));
    expect(screen.queryByText("Bullish one")).not.toBeInTheDocument();
    expect(screen.queryByText("Bearish one")).not.toBeInTheDocument();
    expect(screen.queryByText("Neutral high")).not.toBeInTheDocument();
  });

  it("shows an empty state when there are no stories", () => {
    render(<FilterChips stories={[]} />);
    expect(screen.getByText(/no stories/i)).toBeInTheDocument();
  });
});