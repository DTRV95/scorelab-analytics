import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import type { LeagueRates, SeasonTeam } from "@/lib/leagueReport";
import { findSeasonTeam, formDescription, isTopVenueForm } from "@/lib/teamForm";
import { TeamFormMark } from "@/components/TeamFormMark";
import { MatchCrests } from "@/components/TeamCrest";
import { useSeasonForms } from "@/hooks/useSeasonForms";

vi.mock("@/components/layout/AppLayout", () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/lib/leagueReport", async () => ({
  ...(await vi.importActual<typeof import("@/lib/leagueReport")>("@/lib/leagueReport")),
  fetchLeagueReport: vi.fn(),
}));
import { fetchLeagueReport } from "@/lib/leagueReport";
import Standings from "@/pages/Standings";

const team: SeasonTeam = {
  team_id: 1, team: "Sporting Clube de Teste", short_name: "Sporting Teste", tla: "SCT", crest: null,
  played: 10, won: 5, drawn: 2, lost: 3, scored: 20, conceded: 12, goal_difference: 8, points: 17,
  form: { played: 5, points: 10, run: "VVEVD", scored: 10, conceded: 5, previous_points: 7,
    improving: true, rank: 3, top_five: true, bottom_five: false },
};
const rates: LeagueRates = { league: "Liga Portugal", played: 50, markets: [], teams: [team] };

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("forma por equipa", () => {
  it("reconcilia o nome curto exato e evita correspondências ambíguas", () => {
    expect(findSeasonTeam(rates, " sporting  teste ")).toEqual(team);
    expect(findSeasonTeam(rates, "Sporting")).toBeNull();
    expect(findSeasonTeam({ ...rates, teams: [team, { ...team, team_id: 2 }] }, "Sporting Teste")).toBeNull();
    expect(findSeasonTeam(undefined, "Sporting Teste")).toBeNull();
  });

  it("não marca uma equipa a melhorar como top 5", () => {
    const both = { ...team, form: { ...team.form, top_five: false, bottom_five: true } };
    render(<TeamFormMark team={both} />);
    const description = formDescription(both)!;
    expect(description).not.toMatch(/a melhorar|cinco melhores/);
    expect(description).toMatch(/cinco piores/);
    expect(screen.getByRole("img", { name: description })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: description }).querySelector(".lucide-star")).not.toBeInTheDocument();
    expect(formDescription({ ...team, form: { ...team.form, top_five: false, bottom_five: false } })).toBeNull();
    expect(formDescription({ ...team, form: { ...team.form, played: 3 } })).toBeNull();
  });

  it("classifica a forma em casa e fora separadamente e não inventa empates ou amostras", () => {
    const makeStats = (points: number) => ({ played: 5, won: 0, drawn: 0, lost: 0, scored: points, conceded: 0, goal_difference: points, points, form: { played: 5, points, run: "VVVVV", scored: points, conceded: 0 } });
    const teams = Array.from({ length: 10 }, (_, index) => ({ ...team, team_id: index + 1, team: `Equipa ${index}`, venues: { home: makeStats(15 - index), away: makeStats(6 + index) } }));
    const league = { ...rates, teams };
    expect(isTopVenueForm(league, teams[0], "home")).toBe(true);
    expect(isTopVenueForm(league, teams[0], "away")).toBe(false);
    expect(isTopVenueForm(league, teams[9], "away")).toBe(true);
    const tied = teams.map((row, i) => i === 5 ? { ...row, venues: { ...row.venues, home: teams[4].venues.home } } : row);
    expect(isTopVenueForm({ ...league, teams: tied }, tied[4], "home")).toBe(false);
    expect(isTopVenueForm({ ...league, teams: tied }, tied[5], "home")).toBe(false);
    expect(isTopVenueForm({ ...league, teams: teams.slice(0, 9) }, teams[0], "home")).toBe(false);
    const incomplete = teams.map((row, i) => i === 9 ? { ...row, venues: { ...row.venues, home: { ...row.venues.home, form: { ...row.venues.home.form, played: 4 } } } } : row);
    expect(isTopVenueForm({ ...league, teams: incomplete }, teams[0], "home")).toBe(false);
  });

  it("sobrepõe o indicador aos símbolos existentes na linha do jogo", () => {
    render(<MatchCrests homeName="Sporting Teste" awayName="Outra equipa" homeForm={team} homeTopVenue />);
    expect(screen.getByRole("img", { name: /Sporting Clube de Teste:.*cinco melhores formas gerais.*cinco melhores formas em casa/ })).toBeInTheDocument();
    expect(screen.getByText("C")).toBeInTheDocument();
  });

  it("obtém a forma quando a liga ainda não está na cache do quadro", async () => {
    vi.mocked(fetchLeagueReport).mockResolvedValue({ ...rates, league: "Eredivisie", goals: { home_avg: 1, away_avg: 1, total_avg: 2 }, form: [], form_window: 5, table: [team] });
    const empty = new Map<string, LeagueRates>();
    const { result } = renderHook(() => useSeasonForms(["Eredivisie"], empty));
    await waitFor(() => expect(findSeasonTeam(result.current.get("Eredivisie"), "Sporting Teste")).toEqual(team));
    expect(fetchLeagueReport).toHaveBeenCalledWith("Eredivisie");
  });
});

describe("classificações", () => {
  it("mostra primeiro as ligas e abre a competição escolhida", () => {
    render(<MemoryRouter initialEntries={["/classificacoes"]}><Routes><Route path="/classificacoes" element={<Standings />} /><Route path="/classificacoes/:league" element={<Standings />} /></Routes></MemoryRouter>);
    expect(screen.getByRole("link", { name: /Liga Portugal/ })).toHaveAttribute("href", "/classificacoes/liga-portugal");
    expect(fetchLeagueReport).not.toHaveBeenCalled();
    const liga = screen.getByRole("link", { name: /Liga Portugal/ });
    const emblem = liga.querySelector("img");
    expect(emblem).toHaveAttribute("src", "https://crests.football-data.org/PPL.png");
    fireEvent.error(emblem!);
    expect(within(liga).getByText("PT")).toBeInTheDocument();
  });

  it("mostra os dados reais recebidos e a sequência de forma", async () => {
    vi.mocked(fetchLeagueReport).mockResolvedValue({ ...rates, goals: { home_avg: 1, away_avg: 1, total_avg: 2 }, form: [], form_window: 5, table: [team], last_result_at: "2026-12-09T15:00:00Z" });
    render(<MemoryRouter initialEntries={["/classificacoes/liga-portugal"]}><Routes><Route path="/classificacoes/:league" element={<Standings />} /></Routes></MemoryRouter>);
    expect(await screen.findByText("Sporting Teste")).toBeInTheDocument();
    const row = screen.getByRole("row", { name: /Sporting Teste/ });
    expect(within(row).getByText("17")).toBeInTheDocument();
    expect(within(row).getByText("20:12")).toBeInTheDocument();
    expect(within(row).getByLabelText(/Últimos 5 jogos: VVEVD/)).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["Equipa", "PJ", "G", "P"]);
    expect(screen.getByText(/não inclui eventuais penalizações/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Todas as ligas/ })).toHaveAttribute("href", "/classificacoes");
  });

  it("alterna estatísticas e forma distintas para casa e fora", async () => {
    const split = { ...team, venues: {
      home: { played: 6, won: 4, drawn: 1, lost: 1, scored: 12, conceded: 5, goal_difference: 7, points: 13, form: { played: 5, points: 10, run: "VVEVD", scored: 9, conceded: 4 } },
      away: { played: 4, won: 1, drawn: 1, lost: 2, scored: 8, conceded: 7, goal_difference: 1, points: 4, form: { played: 4, points: 4, run: "DEVD", scored: 8, conceded: 7 } },
    } };
    vi.mocked(fetchLeagueReport).mockResolvedValue({ ...rates, goals: { home_avg: 1, away_avg: 1, total_avg: 2 }, form: [], form_window: 5, table: [split] });
    render(<MemoryRouter initialEntries={["/classificacoes/liga-portugal"]}><Routes><Route path="/classificacoes/:league" element={<Standings />} /></Routes></MemoryRouter>);
    await screen.findByText("Sporting Teste");
    fireEvent.click(screen.getByRole("button", { name: "Fora" }));
    let row = screen.getByRole("row", { name: /Sporting Teste/ });
    expect(within(row).getByLabelText(/Últimos 4 jogos: DEVD/)).toBeInTheDocument();
    expect(within(row).getByText("8:7")).toBeInTheDocument();
    expect(within(row).getAllByText("4").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: "Casa" }));
    row = screen.getByRole("row", { name: /Sporting Teste/ });
    expect(within(row).getByText("13")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Forma" }));
    row = screen.getByRole("row", { name: /Sporting Teste/ });
    expect(within(row).getByText("10")).toBeInTheDocument();
    expect(within(row).getByText("9:4")).toBeInTheDocument();
  });

  it("indica quando o backend ainda não fornece uma tabela", async () => {
    vi.mocked(fetchLeagueReport).mockResolvedValue({ ...rates, goals: { home_avg: 1, away_avg: 1, total_avg: 2 }, form: [], form_window: 5 });
    render(<MemoryRouter initialEntries={["/classificacoes/liga-portugal"]}><Routes><Route path="/classificacoes/:league" element={<Standings />} /></Routes></MemoryRouter>);
    expect(await screen.findByText(/tabela da época ainda não está disponível/)).toBeInTheDocument();
  });
});
