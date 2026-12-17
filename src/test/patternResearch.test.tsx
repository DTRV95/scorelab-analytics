import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PatternEvidence } from "@/components/PatternEvidence";
import { ProbabilityBreakdown } from "@/components/ProbabilityBreakdown";
import { PickReadings, VerdictPill } from "@/components/PickReadings";
import { patternReadings, patternResearchMetadata } from "@/lib/patternResearch";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

const generated = Date.parse(patternResearchMetadata.generatedAt);
const game: BoardMatch = {
  fixture_id: 558482, league: "Serie A", home_name: "Frosinone", away_name: "Lazio",
  kickoff: new Date(generated + 86_400_000).toISOString(), headline_market: "1X", headline_pct: 68.5,
  lambda_casa: 1.6, lambda_fora: 1.6, total_golos_esperados: 3.2,
  amostra_pct: 80, amostra_label: "Alta", mercados: [
    { mercado: "1X", grupo: "Resultado", probabilidade_pct: 68.5, min_pct: 60, max_pct: 75 },
    { mercado: "2X", grupo: "Resultado", probabilidade_pct: 56.8, min_pct: 50, max_pct: 65 },
  ],
};

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("padrões experimentais nos jogos", () => {
  it("corresponde ao agregado real e preserva a probabilidade do modelo", () => {
    const reading = patternReadings(game, generated + 1000).find((r) => r.market === "1X");
    expect(reading?.n).toBe(232);
    expect(reading?.historicalPct).toBeCloseTo(63.362, 2);
    expect(reading?.forecastPct).toBe(68.5);
    expect(reading?.interval[0]).toBeLessThan(reading!.historicalPct);
    expect(reading?.interval[1]).toBeGreaterThan(reading!.historicalPct);
  });

  it("não aplica dados a jogos passados, anteriores à biblioteca, futuros da biblioteca ou sem dados", () => {
    expect(patternReadings(game, generated - 1)).toEqual([]);
    expect(patternReadings({ ...game, kickoff: new Date(generated - 1000).toISOString() }, generated + 1)).toEqual([]);
    expect(patternReadings(game, generated + 2 * 86_400_000)).toEqual([]);
    expect(patternReadings({ ...game, league: "Liga desconhecida" }, generated + 1)).toEqual([]);
    expect(patternReadings({ ...game, lambda_casa: Number.NaN }, generated + 1)).toEqual([]);
    expect(patternReadings({ ...game, mercados: [] }, generated + 1)).toEqual([]);
  });

  it("mostra contexto explicável e neutro no indicador existente", () => {
    vi.spyOn(Date, "now").mockReturnValue(generated + 1000);
    render(<PickReadings match={game} />);
    expect(screen.getByText("Padrões históricos")).toBeInTheDocument();
    expect(screen.getByText("Cuidado")).toBeInTheDocument();
    expect(screen.getByText(/Comparação experimental/)).toBeInTheDocument();
    expect(screen.getByText(/63,4% no histórico/)).toBeInTheDocument();
    expect(screen.getByText(/232 jogos/)).toBeInTheDocument();
    expect(screen.getByText(/Não é uma previsão ajustada/)).toBeInTheDocument();
    expect(screen.getByText(/ainda não valida os estados Apostar ou Não apostar/)).toBeInTheDocument();
    expect(screen.queryByText("Boa escolha")).not.toBeInTheDocument();
  });

  it("indica ausência sem inventar dados ou uma classificação forte", () => {
    vi.spyOn(Date, "now").mockReturnValue(generated + 1000);
    const unknown = { ...game, league: "Liga desconhecida" };
    render(<><PatternEvidence match={unknown} /><VerdictPill match={unknown} /></>);
    expect(screen.getByText(/Sem comparação disponível/)).toBeInTheDocument();
    expect(screen.getAllByText("Dados indisponíveis")).toHaveLength(2);
  });

  it("assinala cuidado no jogo com padrão experimental sem atribuir um veredito validado", () => {
    vi.spyOn(Date, "now").mockReturnValue(generated + 1000);
    render(<VerdictPill match={game} />);
    expect(screen.getByText("Cuidado")).toBeInTheDocument();
    expect(screen.queryByText("Apostar")).not.toBeInTheDocument();
    expect(screen.queryByText("Não apostar")).not.toBeInTheDocument();
  });

  it("assinala cada mercado e distingue aqueles sem cobertura histórica", () => {
    vi.spyOn(Date, "now").mockReturnValue(generated + 1000);
    const withCorners = { ...game, mercados: [...game.mercados,
      { mercado: "Mais de 9.5 Cantos", grupo: "Cantos", probabilidade_pct: 55, min_pct: 45, max_pct: 65 }] };
    render(<ProbabilityBreakdown data={withCorners} patternMatch={withCorners} />);
    expect(screen.getAllByText("Cuidado")).toHaveLength(2);
    expect(screen.getByText("Sem dados")).toBeInTheDocument();
    expect(screen.queryByText("Apostar")).not.toBeInTheDocument();
    expect(screen.queryByText("Não apostar")).not.toBeInTheDocument();
  });
});
