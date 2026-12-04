import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { PlanBet, PlanMember, PlanRecord } from "@/lib/planStore";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "david" }, signOut: vi.fn() }),
}));

vi.mock("@/components/layout/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
}));

const board = vi.hoisted(() => ({ value: null as unknown }));

vi.mock("@/hooks/usePlanBoard", () => ({
  usePlanBoard: () => board.value,
}));

import Home from "@/pages/Home";
import { dayLabels } from "@/components/TodayMatches";
import { globalBalance } from "@/lib/globalBalance";
import { homeBoard } from "@/lib/homeBoard";

const RULES = {
  days: 30,
  stakeBands: [{ untilDay: 30, pct: 0.3 }],
  oddsMin: 1.4,
  oddsMax: null,
  onePerDay: true,
  stopAfterLosses: null,
};

function plan(id: string, name: string, ended: string | null): PlanRecord {
  return {
    id,
    name,
    starting_bankroll: 20,
    target: 1000,
    created_by: "david",
    start_date: null,
    days: 30,
    rules: RULES,
    visible: false,
    template_key: "mes",
    ended_at: ended,
    ended_by: ended ? "david" : null,
  };
}

const member = (planId: string): PlanMember => ({
  plan_id: planId,
  user_id: "david",
  display_name: "David",
  starting_bankroll: 20,
});

let counter = 0;
function bet(
  planId: string,
  status: "green" | "red" | "pending",
  market = "1X",
): PlanBet & { planId: string } {
  counter += 1;
  const day = counter;
  return {
    planId,
    id: `b${counter}`,
    userId: "david",
    legs: [
      {
        match: "FC Porto vs Rio Ave",
        homeTeam: "FC Porto",
        awayTeam: "Rio Ave",
        league: "Liga Portugal",
        market,
        odds: 1.45,
        modelProb: 72,
        fixtureId: counter,
        kickoff: null,
        status: status === "pending" ? "pending" : status,
      },
    ],
    odds: 1.9,
    stake: 5,
    day,
    status,
    profitLoss: status === "green" ? 4.5 : status === "red" ? -5 : 0,
    placedAt: `2026-09-${String(day).padStart(2, "0")}T10:00:00.000Z`,
    settledAt:
      status === "pending"
        ? null
        : `2026-09-${String(day).padStart(2, "0")}T20:00:00.000Z`,
  };
}

function setBoard(plans: PlanRecord[], bets: (PlanBet & { planId: string })[]) {
  const members = plans.map((entry) => member(entry.id));
  board.value = {
    board: homeBoard("david", plans, members, bets, []),
    bets,
    plans,
    members,
    allBets: bets,
    funds: [],
    invites: [],
    looseBets: [],
    started: members.reduce(
      (sum, entry) => sum + Number(entry.starting_bankroll),
      0,
    ),
    balance: globalBalance({ userId: "david", plans, members, bets }),
    reload: () => {},
  };
}

beforeEach(() => {
  counter = 0;
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true, json: async () => ({ matches: [] }) })),
  );
});
afterEach(() => cleanup());

const renderHome = () =>
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>,
  );

describe("the record on the page the app opens on", () => {
  it("counts the bets of challenges already finished", async () => {
    // Everything these two have played is in challenges that are over, and a
    // home page that reads only the live ones showed a blank card to somebody
    // with a season behind them.
    const over = plan("p1", "Mil euros em 10", "2026-09-30T18:00:00.000Z");
    const running = plan("p2", "Um mês perfeito", null);

    setBoard(
      [over, running],
      [
        bet("p1", "green"),
        bet("p1", "green"),
        bet("p1", "red"),
        bet("p1", "green"),
        bet("p1", "red"),
        bet("p2", "green"),
        bet("p2", "pending"),
      ],
    );

    renderHome();

    expect(
      await screen.findByText("Ganhas os níveis que fechas"),
    ).toBeInTheDocument();
    expect(screen.getByText(/6 apostas fechadas/)).toBeInTheDocument();
  });

  it("sends somebody who wants the whole of it to the analyses", async () => {
    // These lines are the short form of that page: the same bets, by market,
    // by price, by day. Apostas is where a bet outside a challenge gets
    // registered, which is another job entirely.
    setBoard(
      [plan("p2", "Um mês perfeito", null)],
      [
        bet("p2", "green"),
        bet("p2", "red"),
        bet("p2", "green"),
        bet("p2", "green"),
        bet("p2", "red"),
      ],
    );

    renderHome();

    // "Ver tudo" quando cabem todos na página inicial; "Mais N" quando há
    // mais do que os dois que lá cabem. O destino é o mesmo.
    const link = await screen.findByRole("link", {
      name: /Ver tudo|Mais \d+/,
    });
    expect(link).toHaveAttribute("href", "/dashboard/analises");
  });

  it("says why there is nothing to say, instead of showing nothing", async () => {
    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "green")]);

    renderHome();

    expect(
      await screen.findByText(/ainda não chegam para dizer nada/),
    ).toBeInTheDocument();
  });

  it("speaks to somebody who has not settled a bet yet", async () => {
    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "pending")]);

    renderHome();

    expect(
      await screen.findByText(/Ainda não fechaste nenhuma aposta/),
    ).toBeInTheDocument();
  });
});

describe("the games on the home page", () => {
  /** A fixture on a named day, at a daytime hour: never already kicked off. */
  const match = (
    id: number,
    home: string,
    pct: number,
    daysAhead = 1,
    hour = 12,
  ) => {
    const when = new Date();
    when.setDate(when.getDate() + Math.max(1, daysAhead));
    when.setHours(hour, 0, 0, 0);

    return {
      fixture_id: id,
      league: "Liga Portugal",
      home_name: home,
      away_name: "Rival",
      kickoff: when.toISOString(),
      headline_market: "1X",
      headline_pct: pct,
      lambda_casa: 1.6,
      lambda_fora: 1,
      total_golos_esperados: 2.6,
      amostra_pct: 80,
      amostra_label: "Alta",
      mercados: [],
    };
  };

  const served = (matches: unknown[]) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ matches, unavailable: [], skipped: 0 }),
      })),
    );

  it("mostra os três mais prováveis do dia, e não os três a jogar primeiro", async () => {
    // Três, na página inicial: ela é um resumo e não a página dos jogos.
    // A ordem é a conclusão do modelo e não o relógio — o das 10h, que é o
    // primeiro a jogar-se, é o que fica de fora.
    served([
      match(1, "Quase certo", 91, 1, 18),
      match(2, "Daqui a pouco", 54, 1, 10),
      match(3, "Muito provável", 85, 1, 12),
      match(4, "Provável", 79, 1, 14),
    ]);

    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "green")]);
    renderHome();

    expect(await screen.findByText("Quase certo")).toBeInTheDocument();

    const nomes = screen
      .getAllByText(/Quase certo|Muito provável|Provável|Daqui a pouco/)
      .map((node) => node.textContent);

    expect(nomes).toEqual(["Quase certo", "Muito provável", "Provável"]);
  });

  it("diz que ordena por probabilidade e não por valor", async () => {
    // Três percentagens grandes numa página inicial lêem-se como "as três
    // melhores apostas de hoje". O modelo não disse isso: uma
    // probabilidade alta a um preço baixo não vale nada.
    served([match(1, "Quase certo", 91, 1, 18)]);

    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "green")]);
    renderHome();

    expect(
      await screen.findByText(/não necessariamente as melhores oportunidades/),
    ).toBeInTheDocument();
  });

  it("keeps each day's games behind that day, instead of one list for the week", async () => {
    // Os mais fortes da semana inteira, numa segunda-feira, são jogos de
    // sábado — e nada sobre hoje.
    const later = new Date();
    later.setDate(later.getDate() + 2);

    served([
      match(1, "Amanhã", 70, 1, 12),
      match(2, "Noutro dia", 95, 2, 12),
    ]);

    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "green")]);
    renderHome();

    // A casa e a visitante estão em linhas separadas, como numa aplicação
    // de resultados, por isso o nome procura-se sozinho e não como "X vs Y".
    // E só dentro das LIGAÇÕES: "Amanhã" é também o nome do separador do
    // dia, e procurá-lo no ecrã inteiro encontrava os dois.
    const equipas = () =>
      screen
        .getAllByRole("link")
        .map((link) => link.textContent ?? "")
        .join(" ");

    await screen.findByRole("button", { name: dayLabels(later).short });
    expect(equipas()).toContain("Amanhã");
    expect(equipas()).not.toContain("Noutro dia");

    fireEvent.click(
      screen.getByRole("button", { name: dayLabels(later).short }),
    );

    expect(equipas()).toContain("Noutro dia");
    expect(equipas()).not.toContain("Amanhã");
  });

  it("asks for the board itself when nothing has stored one", async () => {
    // Somebody who opens the app and goes no further than Início never saw a
    // game: the stored copy is written by the pages they had not opened.
    const asked = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return {
        ok: true,
        json: async () => ({ matches: [], unavailable: [], skipped: 0 }),
      };
    });
    vi.stubGlobal("fetch", asked);

    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "green")]);
    renderHome();

    // Entre as chamadas, e nao a primeira: a pagina inicial passou a pedir
    // tambem o acerto do modelo, e qual das duas sai primeiro nao e uma
    // decisao que valha a pena guardar num teste.
    await waitFor(() =>
      expect(
        asked.mock.calls.some((call) =>
          String(call[0]).includes("/data/probability-board"),
        ),
      ).toBe(true),
    );
  });

  it("leaves the provider alone when the board is already stored", async () => {
    localStorage.setItem(
      "scorelab_probability_board_cache",
      JSON.stringify({
        days: 7,
        fetchedAt: Date.now(),
        matches: [match(9, "Já guardado", 88, 10)],
        unavailable: [],
        skipped: 0,
      }),
    );

    const asked = vi.fn(async (input: RequestInfo | URL) => {
      void input;
      return {
        ok: true,
        json: async () => ({
          groups: [],
          leagues_counted: [],
          leagues_missing: [],
          fixtures_scored: 0,
        }),
      };
    });
    vi.stubGlobal("fetch", asked);

    setBoard([plan("p2", "Um mês perfeito", null)], [bet("p2", "green")]);
    renderHome();

    expect(await screen.findByText(/Já guardado/)).toBeInTheDocument();
    // A fonte dos JOGOS fica em paz. O acerto do modelo e outro pedido, a
    // outro sitio, e esse sai sempre: e o assunto da pagina.
    expect(
      asked.mock.calls.filter((call) =>
        String(call[0]).includes("/data/probability-board"),
      ),
    ).toHaveLength(0);
  });
});
