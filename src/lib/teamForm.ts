import type { LeagueRates, SeasonTeam } from "@/lib/leagueReport";

/** Use exact normalised names and refuse ambiguous matches. Never guess a club. */
const normalized = (name: string) => name.normalize("NFKC").trim().toLocaleLowerCase("pt-PT").replace(/\s+/g, " ");

export function findSeasonTeam(rates: LeagueRates | undefined, name: string): SeasonTeam | null {
  if (!Array.isArray(rates?.teams) || !name.trim()) return null;
  const wanted = normalized(name);
  const found = rates.teams.filter((team) =>
    [team.team, team.short_name].some((candidate) => typeof candidate === "string" && normalized(candidate) === wanted),
  );
  return found.length === 1 ? found[0] : null;
}

export function formDescription(team: SeasonTeam | null): string | null {
  const form = team?.form;
  if (!form || form.played !== 5) return null;
  const descriptions = [form.top_five ? "entre as cinco melhores formas" : null,
    form.improving ? "a melhorar face aos cinco jogos anteriores" : null,
    form.bottom_five ? "entre as cinco piores formas" : null].filter(Boolean);
  return descriptions.length ? `${team.team}: ${descriptions.join("; ")}` : null;
}
