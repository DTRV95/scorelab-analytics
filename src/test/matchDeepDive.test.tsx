import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { writeCachedBoard, type BoardMatch } from "@/lib/probabilityBoardCache";

vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/lib/modelAccuracy", () => ({
  fetchLeagueAccuracy: async () => ({ markets: [] }),
}));

import MatchDeepDive from "@/pages/MatchDeepDive";

const match = {
  fixture_id: 77,
  league: "Liga Portugal",
  home_name: "FC Porto",
  away_name: "Casa Pia",
  kickoff: "2026-10-09T19:00:00.000Z",
  headline_market: "1X",
  headline_pct: 88,
  lambda_casa: 1.7,
  lambda_fora: 0.95,
  total_golos_esperados: 2.65,
  amostra_pct: 82,
  amostra_label: "Alta",
  mercados: [
    { mercado: "1X", grupo: "Resultado", probabilidade_pct: 88, min_pct: 80, max_pct: 93 },
    { mercado: "Casa", grupo: "Resultado", probabilidade_pct: 71, min_pct: 62, max_pct: 79 },
    { mercado: "Mais de 8.5 Cantos", grupo: "Cantos", probabilidade_pct: 63.4, min_pct: 55, max_pct: 70 },
    { mercado: "Menos de 8.5 Cantos", grupo: "Cantos", probabilidade_pct: 36.6, min_pct: 30, max_pct: 45 },
    { mercado: "Mais de 2.5 Golos", grupo: "Golos", probabilidade_pct: 55, min_pct: 45, max_pct: 65 },
  ],
} as unknown as BoardMatch;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({}) })),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/match/77"]}>
      <Routes>
        <Route path="/match/:fixtureId" element={<MatchDeepDive />} />
      </Routes>
    </MemoryRouter>,
  );

describe("the page for one game", () => {
  it("opens on the game, instead of a blank screen", async () => {
    // It went blank: a helper that writes the kick-off was deleted along with
    // a panel that moved out of this file, and nothing rendered this page in
    // a test, so nothing noticed until somebody tapped a game.
    writeCachedBoard({
      days: 7,
      matches: [match],
      unavailable: [],
      skipped: 0,
    });

    renderPage();

    expect(
      (await screen.findAllByText(/FC Porto/)).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText(/Casa Pia/).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "Probabilidades 1X2" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Motor de cantos" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Todos os mercados" })).toBeInTheDocument();
    const marketsSection = screen.getByRole("heading", { name: "Todos os mercados" }).closest("section")!;
    expect(within(marketsSection).getByText("Casa ou Empate (1X)")).toBeInTheDocument();
    expect(within(marketsSection).getByText("Menos de 8.5 Cantos")).toBeInTheDocument();
    expect(within(marketsSection).getByText("Intervalo plausível: 30% – 45%")).toBeInTheDocument();
    expect(within(marketsSection).queryByText("Mais de 8.5 Cantos")).not.toBeInTheDocument();
    expect(within(marketsSection).queryByText("Mais de 2.5 Golos")).not.toBeInTheDocument();
    expect(within(marketsSection).queryByText("xG Casa")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "O que sabemos deste jogo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Valor por mercado" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /A forma por trás/ })).not.toBeInTheDocument();
    expect(screen.getAllByText("63.4%").length).toBeGreaterThan(0);
    expect(await screen.findByText(/Não foi possível obter os dados dos gráficos/)).toBeInTheDocument();
    // The kick-off, written under the name.
    expect(screen.getByText(/19:00|20:00/)).toBeInTheDocument();
  });

  it("atualiza uma previsão antiga sem misturar mercados e matriz de cálculos diferentes", async () => {
    writeCachedBoard({ days: 7, matches: [match], unavailable: [], skipped: 0 });
    const updated = { ...match, headline_pct: 91, matriz_resultados: [[0.1, 0.2], [0.3, 0.4]] };
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ matches: [updated], unavailable: [], skipped: 0 }),
    })));

    renderPage();

    expect(await screen.findByRole("heading", { name: "Mapa de resultados exatos" })).toBeInTheDocument();
    expect(screen.getAllByText("10.0%").length).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem("scorelab_probability_board_cache")!).matches[0].headline_pct).toBe(91);
  });

  it("says so when the game is no longer on the board", async () => {
    writeCachedBoard({ days: 7, matches: [], unavailable: [], skipped: 0 });

    renderPage();

    expect(
      await screen.findByText(/já não está no quadro de probabilidades/),
    ).toBeInTheDocument();
  });
});
