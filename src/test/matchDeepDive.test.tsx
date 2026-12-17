import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { writeCachedBoard, type BoardMatch } from "@/lib/probabilityBoardCache";
import type { LeagueRates, SeasonTeam } from "@/lib/leagueReport";

vi.mock("@/hooks/useLeagueRates", () => ({ useLeagueRates: () => new Map() }));
vi.mock("@/hooks/useSeasonForms", () => ({ useSeasonForms: vi.fn(() => new Map()) }));

vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/lib/modelAccuracy", () => ({
  fetchLeagueAccuracy: async () => ({ markets: [] }),
}));

import MatchDeepDive from "@/pages/MatchDeepDive";
import { useSeasonForms } from "@/hooks/useSeasonForms";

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
  vi.mocked(useSeasonForms).mockReturnValue(new Map());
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
  it("mantém os indicadores de forma corretos nos emblemas ao abrir um jogo futuro", async () => {
    const form = { played: 5, points: 12, run: "VVVVE", scored: 8, conceded: 2, previous_points: 8, improving: true, rank: 2, top_five: true, bottom_five: false };
    const home = { team_id: 1, team: "FC Porto", short_name: "Porto", form } as SeasonTeam;
    const away = { team_id: 2, team: "Casa Pia", short_name: "Casa Pia", form: { ...form, improving: false, top_five: false, bottom_five: true } } as SeasonTeam;
    const rates = { league: "Liga Portugal", played: 50, markets: [], teams: [home, away], last_result_at: "2026-12-14T20:15:00Z" } as LeagueRates;
    vi.mocked(useSeasonForms).mockReturnValue(new Map([["Liga Portugal", rates]]));
    const future = { ...match, kickoff: new Date(Date.now() + 86_400_000).toISOString() };
    writeCachedBoard({ days: 7, matches: [future], unavailable: [], skipped: 0 });
    renderPage();
    expect(await screen.findByRole("img", { name: /FC Porto: entre as cinco melhores formas/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /Casa Pia: entre as cinco piores formas/ })).toBeInTheDocument();
    expect(screen.getByText(/Resultados até/)).toBeInTheDocument();
  });

  it("não apresenta a forma atual como se fosse anterior a um jogo passado", async () => {
    const old = { ...match, kickoff: new Date(Date.now() - 86_400_000).toISOString() };
    const team = { team_id: 1, team: "FC Porto", short_name: "Porto", form: { played: 5, points: 15, top_five: true } } as SeasonTeam;
    vi.mocked(useSeasonForms).mockReturnValue(new Map([["Liga Portugal", { league: "Liga Portugal", played: 50, markets: [], teams: [team] }]]));
    writeCachedBoard({ days: 7, matches: [old], unavailable: [], skipped: 0 });
    renderPage();
    await screen.findByRole("tab", { name: "Geral" });
    expect(screen.queryByRole("img", { name: /FC Porto: entre as cinco melhores formas/ })).not.toBeInTheDocument();
  });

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
    expect(screen.getByRole("tab", { name: "Geral" })).toHaveAttribute("data-state", "active");
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Cantos" }), { button: 0 });
    expect(screen.getByRole("heading", { name: "Motor de cantos" })).toBeInTheDocument();
    expect(screen.getByText("63.4%")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Mercados" }), { button: 0 });
    const marketsSection = screen.getByRole("heading", { name: "Todos os mercados" }).closest("section")!;
    expect(within(marketsSection).getByText("Casa ou Empate (1X)")).toBeInTheDocument();
    expect(within(marketsSection).getByText("Menos de 8.5 Cantos")).toBeInTheDocument();
    expect(within(marketsSection).getByText("Intervalo plausível: 30% – 45%")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Remates" }), { button: 0 });
    expect(screen.getByText(/dados de remates e remates enquadrados não estão disponíveis/i)).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Golos" }), { button: 0 });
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

    await screen.findByRole("tab", { name: "Golos" });
    fireEvent.mouseDown(screen.getByRole("tab", { name: "Golos" }), { button: 0 });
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
