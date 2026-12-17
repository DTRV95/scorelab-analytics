import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const scoring = vi.hoisted(() => ({
  snapshot: vi.fn(async () => null as unknown),
}));

vi.mock("@/lib/boardResults", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/boardResults")>(
      "@/lib/boardResults",
    );
  return { ...actual, fetchResultsSnapshot: scoring.snapshot };
});

import ProbabilityRadar from "@/pages/ProbabilityRadar";
import { forgetLeagueRates } from "@/hooks/useLeagueRates";
import { forgetPrefill } from "@/components/MatchForm";
import {
  readCachedBoard,
  writeCachedBoard,
} from "@/lib/probabilityBoardCache";

/**
 * As horas das fixturas, contadas a partir de agora.
 *
 * Estavam escritas à mão numa data de Setembro de 2026, e isso passou: um
 * quadro real só tem hoje e os dias a seguir, e desde que a linha passou a
 * dizer "à espera do resultado" a um jogo cuja hora já passou, uma fixtura
 * no passado punha todas as linhas nesse estado. Dois dias à frente, às
 * mesmas horas, é o que o quadro tem mesmo.
 */
function daqui(dias: number, hora: number, minuto = 0) {
  const quando = new Date();
  quando.setDate(quando.getDate() + dias);
  quando.setHours(hora, minuto, 0, 0);
  return quando.toISOString();
}

const boardPayload = {
  matches: [
    {
      fixture_id: 1,
      league: "Liga Portugal",
      home_name: "Porto",
      away_name: "Nacional",
      kickoff: daqui(1, 18),
      headline_market: "Casa",
      headline_pct: 78.4,
      amostra_pct: 90,
      amostra_label: "Alta",
      lambda_casa: 2.4,
      lambda_fora: 0.6,
      total_golos_esperados: 3.0,
      mercados: [
        { mercado: "Casa", grupo: "Resultado", probabilidade_pct: 78.4, min_pct: 70, max_pct: 85 },
        { mercado: "Empate", grupo: "Resultado", probabilidade_pct: 14, min_pct: 10, max_pct: 18 },
        { mercado: "Fora", grupo: "Resultado", probabilidade_pct: 7.6, min_pct: 4, max_pct: 12 },
      ],
    },
    {
      fixture_id: 2,
      league: "Premier League",
      home_name: "City",
      away_name: "United",
      kickoff: daqui(1, 20),
      headline_market: "Mais de 2.5 Golos",
      headline_pct: 55.1,
      amostra_pct: 40,
      amostra_label: "Baixa",
      lambda_casa: 1.6,
      lambda_fora: 1.3,
      total_golos_esperados: 2.9,
      mercados: [
        { mercado: "Casa", grupo: "Resultado", probabilidade_pct: 45, min_pct: 38, max_pct: 52 },
        { mercado: "Mais de 2.5 Golos", grupo: "Golos", probabilidade_pct: 55.1, min_pct: 46, max_pct: 64 },
      ],
    },
    {
      fixture_id: 3,
      league: "Bundesliga",
      home_name: "Bayern",
      away_name: "Dortmund",
      kickoff: daqui(2, 17, 30),
      headline_market: "Mais de 2.5 Golos",
      headline_pct: 60.0,
      amostra_pct: 85,
      amostra_label: "Alta",
      lambda_casa: 2.0,
      lambda_fora: 1.4,
      total_golos_esperados: 3.4,
      mercados: [
        { mercado: "Casa", grupo: "Resultado", probabilidade_pct: 50, min_pct: 42, max_pct: 58 },
        { mercado: "Mais de 2.5 Golos", grupo: "Golos", probabilidade_pct: 60.0, min_pct: 52, max_pct: 68 },
      ],
    },
  ],
  unavailable: ["Serie A"],
  skipped: 2,
};

/** What the competitions have given this season, for the board to read a
 *  forecast against. */
const ratesPayload = [
  {
    league: "Liga Portugal",
    played: 94,
    markets: [
      { mercado: "Casa", grupo: "Resultado", jogos: 42, pct: 44.7 },
      { mercado: "Mais de 2.5 Golos", grupo: "Golos", jogos: 48, pct: 51.1 },
    ],
  },
];

/** The season behind one fixture, as /data/prefill sends it. */
const prefillPayload = {
  jogos_casa: 9,
  golos_marcados_casa: 21,
  golos_sofridos_casa: 6,
  jogos_casa_rec: 5,
  golos_marcados_casa_rec: 12,
  golos_sofridos_casa_rec: 3,
  jogos_fora: 8,
  golos_marcados_fora: 7,
  golos_sofridos_fora: 14,
  jogos_fora_rec: 5,
  golos_marcados_fora_rec: 4,
  golos_sofridos_fora_rec: 9,
  league_averages: {
    league_home_goals_avg: 1.55,
    league_away_goals_avg: 1.12,
    sample_matches: 94,
  },
};

function mockFetchSequence() {
  vi.spyOn(globalThis, "fetch").mockImplementation((input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/data/status")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ configured: true }),
      } as Response);
    }
    if (url.includes("/data/probability-board")) {
      return Promise.resolve({
        ok: true,
        json: async () => boardPayload,
      } as Response);
    }
    if (url.includes("/data/prefill")) {
      return Promise.resolve({
        ok: true,
        json: async () => prefillPayload,
      } as Response);
    }
    if (url.includes("/data/league-rates")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ leagues: ratesPayload }),
      } as Response);
    }
    return Promise.reject(new Error(`unexpected fetch: ${url}`));
  });
}

function CurrentPath() {
  const location = useLocation();
  return <span data-testid="current-path">{location.pathname}</span>;
}

function renderPage() {
  return render(
    <MemoryRouter>
      <ProbabilityRadar />
      <CurrentPath />
    </MemoryRouter>
  );
}

function pastScored() {
  const when = (back: number) => {
    const day = new Date();
    day.setDate(day.getDate() - back);
    day.setHours(20, 0, 0, 0);
    return day.toISOString();
  };

  const game = (id: number, home: string, back: number, landed: boolean) => ({
    fixture_id: id,
    league: "Liga Portugal",
    home_name: home,
    away_name: "Estoril",
    kickoff: when(back),
    home_goals: landed ? 2 : 0,
    away_goals: 1,
    headline_market: "Casa",
    headline_pct: 71,
    landed,
  });

  return {
    // Ontem e há quatro dias: os dois entram no resto da semana, e é por
    // isso que a tab deixou de ser um dia só.
    matches: [game(77, "Braga", 1, true), game(78, "Famalicão", 4, false)],
    played: 2,
    hits: 1,
    hit_pct: 50,
    predicted_pct: 71,
    unavailable: [],
    skipped: 0,
    at: Date.now(),
    source: "snapshot" as const,
  };
}

beforeEach(() => {
  localStorage.clear();
  scoring.snapshot.mockResolvedValue(null);
  // Both of these are held for the session, which would outlive one test.
  forgetLeagueRates();
  forgetPrefill();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ProbabilityRadar board", () => {
  it("filtra os jogos do dia por equipa ou competição e permite limpar a pesquisa", async () => {
    mockFetchSequence();
    renderPage();
    await screen.findByText("Porto vs Nacional");

    const search = screen.getByRole("searchbox", { name: /Pesquisar equipas ou competições/ });
    fireEvent.change(search, { target: { value: "premier" } });
    expect(screen.getByText("City vs United")).toBeInTheDocument();
    expect(screen.queryByText("Porto vs Nacional")).not.toBeInTheDocument();

    fireEvent.change(search, { target: { value: "sem correspondência" } });
    expect(screen.getByText(/Nenhum jogo corresponde à pesquisa/)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: "" } });
    expect(screen.getByText("Porto vs Nacional")).toBeInTheDocument();
  });

  it("groups the default day by league, ranked highest probability first within each", async () => {
    mockFetchSequence();
    renderPage();

    const rows = await screen.findAllByText(/vs/);
    expect(rows.map((row) => row.textContent)).toEqual([
      "Porto vs Nacional",
      "City vs United",
    ]);
    expect(screen.getByText("Liga Portugal")).toBeInTheDocument();
    expect(screen.getByText("Premier League")).toBeInTheDocument();

    // The next day's match is not shown until that day tab is picked.
    expect(screen.queryByText("Bayern vs Dortmund")).not.toBeInTheDocument();
  });

  it("switches which day's matches are visible via the day tabs", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");

    const dayTabs = screen.getAllByRole("button", { name: /\d/ });
    fireEvent.click(dayTabs[1]);

    expect(await screen.findByText("Bayern vs Dortmund")).toBeInTheDocument();
    expect(screen.getByText("Bundesliga")).toBeInTheDocument();
    expect(screen.queryByText("Porto vs Nacional")).not.toBeInTheDocument();
  });

  it("puts the days behind in the same row as the days ahead, with what they got right", async () => {
    scoring.snapshot.mockResolvedValue(pastScored());
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    fireEvent.click(screen.getByRole("button", { name: /^Resto da semana/ }));

    // Os dois jogos: o de ontem e o de há quatro dias, um dia cada.
    expect(await screen.findByText("1 de 2")).toBeInTheDocument();
    const dias = screen.getAllByRole("button", { expanded: false });
    expect(dias).toHaveLength(2);
    expect(dias[0]).toHaveTextContent("1 de 1");
    expect(dias[1]).toHaveTextContent("0 de 1");

    // E os jogos por baixo do dia a que pertencem.
    fireEvent.click(dias[0]);
    expect(screen.getByText(/Braga/)).toBeInTheDocument();
    expect(screen.queryByText(/Famalicão/)).toBeNull();
    // The games still to play are out of the way while the past is open.
    expect(screen.queryByText("Porto vs Nacional")).toBeNull();
  });

  it("cuts the day down to the picks the board's own record stands behind", async () => {
    scoring.snapshot.mockResolvedValue(null);
    mockFetchSequence();
    renderPage();

    // Porto vs Nacional é "Casa" a 78,4% e City vs United é "Mais de 2.5" a
    // 55,1%: nenhum dos dois é dupla hipótese acima de 70%.
    await screen.findByText("Porto vs Nacional");
    fireEvent.click(screen.getByRole("button", { name: /Lista curta/ }));

    expect(
      await screen.findByText(/Hoje não há nenhum jogo na lista curta/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Porto vs Nacional")).toBeNull();
    expect(screen.queryByText("City vs United")).toBeNull();
  });

  it("guarda um jogo nos favoritos e deixa ver só esses", async () => {
    scoring.snapshot.mockResolvedValue(null);
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");

    // Sem nada marcado, o filtro não tem o que mostrar e não se liga.
    const filtro = screen.getByRole("button", { name: /Favoritos/ });
    expect(filtro).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", {
        name: /Guardar Porto vs Nacional nos favoritos/,
      }),
    );

    // A estrela fica acesa e diz o que faz a seguir.
    await screen.findByRole("button", {
      name: /Tirar Porto vs Nacional dos favoritos/,
    });

    fireEvent.click(screen.getByRole("button", { name: /Favoritos/ }));

    expect(screen.getByText("Porto vs Nacional")).toBeInTheDocument();
    expect(screen.queryByText("City vs United")).toBeNull();
  });

  it("marca a linha de um jogo já jogado com o que aconteceu", async () => {
    // O quadro diz o que vai acontecer; passada a hora, tem de dizer se
    // aconteceu. O jogo 1 é "Casa" a 78,4% e acabou 2–0: entrou.
    scoring.snapshot.mockResolvedValue({
      matches: [
        {
          fixture_id: 1,
          league: "Liga Portugal",
          home_name: "Porto",
          away_name: "Nacional",
          kickoff: daqui(1, 18),
          home_goals: 2,
          away_goals: 0,
          headline_market: "Casa",
          headline_pct: 78.4,
          landed: true,
        },
        {
          fixture_id: 2,
          league: "Premier League",
          home_name: "City",
          away_name: "United",
          kickoff: daqui(1, 18),
          home_goals: 1,
          away_goals: 1,
          headline_market: "Mais de 2.5 Golos",
          headline_pct: 55.1,
          landed: false,
        },
      ],
      played: 2,
      hits: 1,
      hit_pct: 50,
      predicted_pct: 66.8,
      unavailable: [],
      skipped: 0,
      at: Date.now(),
      source: "snapshot" as const,
    });
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");

    expect(await screen.findByText("Entrou")).toBeInTheDocument();
    expect(screen.getByText("2–0")).toBeInTheDocument();
    expect(screen.getByText("Não entrou")).toBeInTheDocument();
    expect(screen.getByText("1–1")).toBeInTheDocument();

    // E a hora e o preço mínimo saem: num jogo já jogado não dizem nada.
    expect(screen.queryByText(/odd mín\./)).toBeNull();
  });

  it("marca todos os mercados de um jogo já jogado, e não só o sugerido", async () => {
    // "Não entrou" sobre um jogo em que o modelo acertou em quase tudo
    // conta meia verdade. A tabela tem quinze linhas e o resultado
    // decide-as todas; antes disto, catorze ficavam por verificar.
    scoring.snapshot.mockResolvedValue({
      matches: [
        {
          fixture_id: 1,
          league: "Liga Portugal",
          home_name: "Porto",
          away_name: "Nacional",
          kickoff: daqui(1, 18),
          home_goals: 2,
          away_goals: 0,
          headline_market: "Casa",
          headline_pct: 78.4,
          landed: true,
          mercados: [
            { mercado: "Casa", probabilidade_pct: 78.4, landed: true },
            { mercado: "Empate", probabilidade_pct: 14, landed: false },
            { mercado: "Fora", probabilidade_pct: 7.6, landed: false },
          ],
          markets_scored: 3,
          markets_hit: 1,
        },
      ],
      played: 1,
      hits: 1,
      hit_pct: 100,
      predicted_pct: 78.4,
      markets_played: 3,
      markets_hits: 1,
      markets_hit_pct: 33.3,
      markets_predicted_pct: 33.3,
      unavailable: [],
      skipped: 0,
      at: Date.now(),
      source: "snapshot" as const,
    });
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    // A conta do jogo inteiro, sem ser preciso abrir.
    expect(screen.getByText("1/3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ver mercados de Porto vs Nacional" }));

    expect(await screen.findByText("1 de 3 mercados entraram.")).toBeInTheDocument();
    expect(screen.getAllByText("Entrou").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Falhou")).toHaveLength(2);
  });

  it("não oferece o boletim num jogo que já acabou", async () => {
    // Apostar num jogo já jogado não é uma coisa que exista, e a tabela
    // de um jogo desses é uma medição e não um atalho.
    scoring.snapshot.mockResolvedValue({
      matches: [
        {
          fixture_id: 1,
          league: "Liga Portugal",
          home_name: "Porto",
          away_name: "Nacional",
          kickoff: daqui(1, 18),
          home_goals: 2,
          away_goals: 0,
          headline_market: "Casa",
          headline_pct: 78.4,
          landed: true,
          mercados: [
            { mercado: "Casa", probabilidade_pct: 78.4, landed: true },
          ],
          markets_scored: 1,
          markets_hit: 1,
        },
      ],
      played: 1, hits: 1, hit_pct: 100, predicted_pct: 78.4,
      unavailable: [], skipped: 0, at: Date.now(), source: "snapshot" as const,
    });
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    fireEvent.click(screen.getByRole("button", { name: "Ver mercados de Porto vs Nacional" }));

    await screen.findByText("1 de 1 mercados entraram.");
    expect(
      screen.queryByRole("button", { name: /ao boletim/ }),
    ).toBeNull();
  });

  it("says at what price each forecast stops being worth taking", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");

    // 78,4% é, no registo do quadro, 71,4% — e 71,4% fica a zero a 1,41.
    // Era 1,28, o preço da probabilidade em cru, que é uma perda disfarçada
    // de preço justo: vinte e um jogos foram aceites por causa dele.
    expect(screen.getByText("1.41")).toBeInTheDocument();
  });

  it("abre a análise do jogo ao tocar na linha", async () => {
    mockFetchSequence();
    renderPage();
    fireEvent.click(await screen.findByRole("button", { name: "Abrir análise de Porto vs Nacional" }));
    expect(screen.getByTestId("current-path")).toHaveTextContent("/match/1");
  });

  it("expands a row into the full breakdown only when clicked", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    // Collapsed: only the headline market shows, not the full breakdown.
    expect(screen.queryByText("Empate")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Ver mercados de Porto vs Nacional" }));

    expect(await screen.findByText("Empate")).toBeInTheDocument();
    // Appears twice now: the row header and the full breakdown below it.
    expect(screen.getAllByText("Vitória Casa").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("button", { name: /análise avançada/i })
    ).toBeInTheDocument();
  });

  it("surfaces skipped fixtures and unavailable leagues honestly", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");

    expect(screen.getByText(/2 jogos sem histórico suficiente/i)).toBeInTheDocument();
    expect(screen.getByText(/Serie A/)).toBeInTheDocument();
  });

  it("keeps the manual entry path available but collapsed by default", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");

    expect(screen.queryByText("Equipa da Casa")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText(/análise manual/i).closest("button")!);

    expect(await screen.findByText("Equipa da Casa")).toBeInTheDocument();
  });

  it("reopening the tab shows the same board instantly, with no new fetch", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/data/status")) {
        return Promise.resolve({ ok: true, json: async () => ({ configured: true }) } as Response);
      }
      if (url.includes("/data/probability-board")) {
        return Promise.resolve({ ok: true, json: async () => boardPayload } as Response);
      }
      if (url.includes("/data/prefill")) {
      return Promise.resolve({
        ok: true,
        json: async () => prefillPayload,
      } as Response);
    }
    if (url.includes("/data/league-rates")) {
        return Promise.resolve({ ok: true, json: async () => ({ leagues: ratesPayload }) } as Response);
      }
      return Promise.reject(new Error(`unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    const first = renderPage();
    await screen.findByText("Porto vs Nacional");
    const boardCalls = () => fetchMock.mock.calls.filter(([url]) => /\/data\/(status|probability-board)/.test(String(url))).length;
    const callsAfterFirstLoad = boardCalls();
    expect(callsAfterFirstLoad).toBeGreaterThan(0);

    first.unmount();
    renderPage();

    // Cached data renders straight away — no "a ligar ao motor" wait, and no
    // new network call for either the status check or the board itself.
    expect(screen.getByText("Porto vs Nacional")).toBeInTheDocument();
    expect(boardCalls()).toBe(callsAfterFirstLoad);
  });

  it("still fetches fresh data when the user asks for a refresh", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/data/status")) {
        return Promise.resolve({ ok: true, json: async () => ({ configured: true }) } as Response);
      }
      if (url.includes("/data/probability-board")) {
        return Promise.resolve({ ok: true, json: async () => boardPayload } as Response);
      }
      if (url.includes("/data/prefill")) {
      return Promise.resolve({
        ok: true,
        json: async () => prefillPayload,
      } as Response);
    }
    if (url.includes("/data/league-rates")) {
        return Promise.resolve({ ok: true, json: async () => ({ leagues: ratesPayload }) } as Response);
      }
      return Promise.reject(new Error(`unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    await screen.findByText("Porto vs Nacional");
    const callsAfterFirstLoad = fetchMock.mock.calls.length;

    fireEvent.click(screen.getByRole("button", { name: /^Atualizar$/ }));
    await screen.findByText("Porto vs Nacional");

    expect(fetchMock.mock.calls.length).toBeGreaterThan(callsAfterFirstLoad);
  });

  it("offers a button beside the message when there is nothing to show", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/data/status")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ configured: true }),
        } as Response);
      }
      if (url.includes("/data/probability-board")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ matches: [], unavailable: [], skipped: 0 }),
        } as Response);
      }
      return Promise.reject(new Error(`unexpected fetch: ${url}`));
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    await screen.findByText(/Sem jogos analisáveis/);
    const callsAfterFirstLoad = fetchMock.mock.calls.length;

    // With no board there is no card to carry the refresh button, so this
    // one — next to the sentence that sends somebody looking for it — is
    // the only way back.
    const button = screen.getByRole("button", {
      name: /Procurar jogos outra vez/i,
    });

    fireEvent.click(button);

    await waitFor(() =>
      expect(fetchMock.mock.calls.length).toBeGreaterThan(callsAfterFirstLoad),
    );
  });

  it("keeps the games on screen when refresh finds the engine asleep", async () => {
    // The one that sent somebody to say "não está a aparecer nada": the
    // board was there, the button went to the engine, the engine was
    // asleep — and the page answered that there is no data source, taking
    // a hundred games off the screen with it.
    writeCachedBoard({
      days: 7,
      matches: boardPayload.matches as never,
      unavailable: [],
      skipped: 0,
    });
    const asleep = vi.fn(() => Promise.reject(new Error("a dormir")));
    vi.stubGlobal("fetch", asleep);

    renderPage();
    await screen.findByText("Porto vs Nacional");

    fireEvent.click(screen.getByRole("button", { name: /^Atualizar$/ }));

    await waitFor(() => expect(asleep).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByText(/O motor de dados não respondeu/)).toBeNull(),
    );
    expect(screen.getByText("Porto vs Nacional")).toBeInTheDocument();
    // And it says so, instead of leaving the press looking ignored.
    expect(
      await screen.findByText(/Não foi possível recalcular agora/),
    ).toBeInTheDocument();
  });

  it("says how old the board is, and which competition is missing", async () => {
    writeCachedBoard({
      days: 7,
      matches: boardPayload.matches as never,
      unavailable: ["Serie A"],
      skipped: 0,
      computedAt: Date.now() - 3 * 3600_000,
    });
    mockFetchSequence();

    renderPage();
    await screen.findByText("Porto vs Nacional");

    expect(
      screen.getByText(/Quadro de há 3 horas · 3 jogos · falta Serie A/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^Atualizar$/ }),
    ).toBeInTheDocument();
  });

  it("recalculates when the stored board is the one already on screen", async () => {
    writeCachedBoard({
      days: 7,
      matches: boardPayload.matches.slice(0, 1) as never,
      unavailable: ["Serie A"],
      skipped: 0,
    });
    // No database in the tests, so the first step finds nothing newer and
    // the button goes on to the engine — which here answers with the lot.
    mockFetchSequence();

    renderPage();
    await screen.findByText("Porto vs Nacional");
    expect(screen.queryByText("City vs United")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /^Atualizar$/ }));

    expect(await screen.findByText("City vs United")).toBeInTheDocument();
    expect(
      screen.getByText(/Quadro recalculado agora: 3 jogos/),
    ).toBeInTheDocument();
  });

  it("does not sit on an empty board for the full cache window", () => {
    writeCachedBoard({ days: 7, matches: [], unavailable: [], skipped: 0 });

    const stored = JSON.parse(
      localStorage.getItem("scorelab_probability_board_cache") as string,
    );
    // Six minutes on: past the short life an incomplete board gets, well
    // inside the two hours a full one would keep.
    stored.fetchedAt = Date.now() - 6 * 60 * 1000;
    localStorage.setItem(
      "scorelab_probability_board_cache",
      JSON.stringify(stored),
    );

    expect(readCachedBoard(7)).toBeNull();
  });
});

describe("what opening a game shows", () => {
  it("opens on the markets, with the rest behind a tap", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    fireEvent.click(screen.getByRole("button", { name: "Ver mercados de Porto vs Nacional" }));

    expect(await screen.findByText("Empate")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Mais informações/ }),
    ).toBeInTheDocument();
    // Not until somebody asks for it.
    expect(screen.queryByText("A forma por trás do número")).toBeNull();
    expect(screen.queryByText("Valor por mercado")).toBeNull();
  });

  it("asks the engine for the season only when that tap happens", async () => {
    // Fifteen rows on screen would be fifteen requests nobody wanted.
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    fireEvent.click(screen.getByRole("button", { name: "Ver mercados de Porto vs Nacional" }));
    await screen.findByText("Empate");

    const prefills = () =>
      vi
        .mocked(globalThis.fetch)
        .mock.calls.filter((call) => String(call[0]).includes("/data/prefill"));
    expect(prefills()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: /Mais informações/ }));

    expect(
      await screen.findByText("A forma por trás do número"),
    ).toBeInTheDocument();
    await waitFor(() => expect(prefills()).toHaveLength(1));
  });

  it("shows the goals per game behind the forecast once opened", async () => {
    mockFetchSequence();
    renderPage();

    await screen.findByText("Porto vs Nacional");
    fireEvent.click(screen.getByRole("button", { name: "Ver mercados de Porto vs Nacional" }));
    await screen.findByText("Empate");
    fireEvent.click(screen.getByRole("button", { name: /Mais informações/ }));

    // 21 goals in 9 games at home, 7 in 8 away, against the league's average.
    expect(await screen.findByText(/2\.33 marcados/)).toBeInTheDocument();
    expect(screen.getByText(/0\.88 marcados/)).toBeInTheDocument();
    expect(screen.getByText(/liga: 1.55/)).toBeInTheDocument();
  });
});
