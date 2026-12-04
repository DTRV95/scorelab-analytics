import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MatchScoreCharts } from "@/components/MatchScoreCharts";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

describe("the model's score charts", () => {
  it("displays the supplied matrix and its goal totals", () => {
    const match = { home_name: "Casa", away_name: "Fora", matriz_resultados: [[0.10, 0.20], [0.30, 0.40]] } as BoardMatch;
    render(<MatchScoreCharts match={match} />);
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("30.0%")).toBeInTheDocument();
    expect(screen.getByRole("img")).toHaveAttribute("aria-label", expect.stringContaining("1 golos 50.0%"));
  });
});
