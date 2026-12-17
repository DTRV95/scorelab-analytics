import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { PlanBet, PlanMember, PlanRecord } from "@/lib/planStore";

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "david" }, signOut: vi.fn() }),
}));

const { fetchPlans, fetchMembersOfPlans, fetchBetsOfPlans, fetchFundsOfPlans } =
  vi.hoisted(() => ({
    fetchPlans: vi.fn(async () => [] as unknown[]),
    fetchMembersOfPlans: vi.fn(async () => [] as unknown[]),
    fetchBetsOfPlans: vi.fn(async () => [] as unknown[]),
    fetchFundsOfPlans: vi.fn(async () => [] as unknown[]),
  }));

vi.mock("@/lib/planStore", async () => {
  const actual = await vi.importActual<typeof import("@/lib/planStore")>(
    "@/lib/planStore",
  );
  return {
    ...actual,
    fetchPlans,
    fetchMembersOfPlans,
    fetchBetsOfPlans,
    fetchFundsOfPlans,
  };
});

import { PlanBoardProvider } from "@/contexts/PlanBoardContext";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { markSeen } from "@/lib/seenStore";

const plan = (id: string, name: string): PlanRecord => ({
  id,
  name,
  starting_bankroll: 10,
  target: 1000,
  created_by: "david",
  start_date: null,
  days: 14,
  rules: {},
  visible: false,
  template_key: "dobrar",
  ended_at: null,
  ended_by: null,
});

const member = (planId: string, userId: string, name: string): PlanMember => ({
  plan_id: planId,
  user_id: userId,
  display_name: name,
  starting_bankroll: 10,
});

const bet = (
  planId: string,
  userId: string,
  day: number,
  placedAt: string,
): PlanBet & { planId: string } => ({
  planId,
  id: `${planId}-${day}`,
  userId,
  legs: [],
  odds: 1.9,
  stake: 5,
  day,
  status: "pending",
  profitLoss: 0,
  placedAt,
  settledAt: null,
});

function load(
  plans: PlanRecord[] = [],
  members: PlanMember[] = [],
  bets: (PlanBet & { planId: string })[] = [],
) {
  fetchPlans.mockResolvedValue(plans);
  fetchMembersOfPlans.mockResolvedValue(members);
  fetchBetsOfPlans.mockResolvedValue(bets);
  fetchFundsOfPlans.mockResolvedValue([]);
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  load();
});
afterEach(() => cleanup());

const renderNav = () =>
  render(
    <MemoryRouter>
      <PlanBoardProvider>
        <AppSidebar />
      </PlanBoardProvider>
    </MemoryRouter>,
  );

describe("getting to the challenges from the sidebar", () => {
  it("holds one way in, not one entry per challenge", async () => {
    // The menu used to unfold them: every challenge by name, the full list,
    // and the comparison — four entries in a sidebar for what is one page.
    load([plan("p1", "Plano Milhão"), plan("p2", "Dobrar a banca")]);

    renderNav();

    expect(
      await screen.findByRole("link", { name: /Desafios/ }),
    ).toHaveAttribute("href", "/desafios");
    expect(screen.queryByRole("link", { name: /Plano Milhão/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Todos os desafios/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /Comparar jogadores/ })).toBeNull();
  });

  it("counts what the other players did across every challenge", async () => {
    markSeen("david", "p1", "2026-10-01T08:00:00.000Z");
    markSeen("david", "p2", "2026-10-01T08:00:00.000Z");
    load(
      [plan("p1", "Plano Milhão"), plan("p2", "Dobrar a banca")],
      [
        member("p1", "david", "David"),
        member("p1", "irmao", "Vilagreen"),
        member("p2", "david", "David"),
        member("p2", "irmao", "Vilagreen"),
      ],
      [
        bet("p1", "irmao", 4, "2026-10-01T10:00:00.000Z"),
        bet("p2", "irmao", 2, "2026-10-01T11:00:00.000Z"),
      ],
    );

    renderNav();

    expect(await screen.findByLabelText("2 novidades")).toBeInTheDocument();
  });

  it("says nothing when there is nothing new", async () => {
    markSeen("david", "p1", "2026-10-02T08:00:00.000Z");
    load(
      [plan("p1", "Plano Milhão")],
      [member("p1", "david", "David"), member("p1", "irmao", "Vilagreen")],
      [bet("p1", "irmao", 4, "2026-10-01T10:00:00.000Z")],
    );

    renderNav();

    await screen.findByRole("link", { name: /Desafios/ });
    expect(screen.queryByLabelText(/novidade/)).toBeNull();
  });
});

describe("the thumb row, which on a phone is the whole menu", () => {
  const renderRow = () =>
    render(
      <MemoryRouter>
        <PlanBoardProvider>
          <MobileBottomNav />
        </PlanBoardProvider>
      </MemoryRouter>,
    );

  it("carries the leagues, and gets to the bankroll from the bar instead", () => {
    // Cinco lugares é tudo o que um polegar segura, e cada um tem de ser
    // ganho. A Banca tem o número dela no topo de todas as páginas e esse
    // número abre-a; as Ligas não se alcançam de um telemóvel de mais lado
    // nenhum que seja um sítio onde alguém pense em ir procurá-las.
    //
    // O histórico das apostas não disputa este lugar: vive dentro do
    // desafio a que pertence, que é onde se vai procurá-lo.
    renderRow();

    expect(screen.getByRole("link", { name: "Ligas" })).toHaveAttribute(
      "href",
      "/ligas",
    );
    expect(screen.queryByRole("link", { name: "Banca" })).toBeNull();
  });

  it("provides the five current destinations including league tables", () => {
    renderRow();

    for (const [name, url] of [
      ["Início", "/dashboard"],
      ["Jogos", "/probability"],
      ["Desafios", "/desafios"],
      ["Tabela", "/classificacoes"],
    ]) {
      expect(screen.getByRole("link", { name })).toHaveAttribute("href", url);
    }
  });

  it("põe o Início primeiro, como mais um destino entre cinco", () => {
    // Estava erguido a meio da barra, num disco laranja de 46px com dois
    // anéis e uma sombra colorida — um botão a sair da barra para cima, por
    // ser a página para onde tudo volta. Era muito barulho para dizer uma
    // coisa que se diz acendendo um ícone, e o laranja aceso em todas as
    // páginas obrigava a inventar outro sinal para "estás aqui".
    renderRow();

    const names = screen
      .getAllByRole("link")
      .map((link) => link.textContent?.trim());

    expect(names).toEqual([
      "Início",
      "Jogos",
      "Desafios",
      "Tabela",
      "Ligas",
    ]);
  });

  it("marks Início as the page in view only when it is", () => {
    render(
      <MemoryRouter initialEntries={["/probability"]}>
        <PlanBoardProvider>
          <MobileBottomNav />
        </PlanBoardProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Início" })).not.toHaveAttribute(
      "aria-current",
    );

    cleanup();

    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <PlanBoardProvider>
          <MobileBottomNav />
        </PlanBoardProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: "Início" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });
  it("keeps Jogos active while a match is open", () => {
    render(
      <MemoryRouter initialEntries={["/match/77"]}>
        <PlanBoardProvider><MobileBottomNav /></PlanBoardProvider>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Jogos" })).toHaveAttribute("aria-current", "page");
  });

});
