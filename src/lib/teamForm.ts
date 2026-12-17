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

export type FormVenue = "home" | "away";

/** Use the same points, goal difference and goals scored as the form table.
 * A tie crossing fifth place is deliberately left unmarked. */
export function isTopVenueForm(rates: LeagueRates | undefined, team: SeasonTeam | null, venue: FormVenue): boolean {
  const teams = rates?.teams;
  if (!team || !Array.isArray(teams) || teams.length < 10 || !teams.some((row) => row.team_id === team.team_id)) return false;
  const forms = teams.map((row) => row.venues?.[venue]?.form);
  if (forms.some((form) => !form || form.played !== 5 || ![form.points, form.scored, form.conceded].every(Number.isFinite))) return false;
  const key = (form: NonNullable<typeof forms[number]>) => [form.points, form.scored - form.conceded, form.scored];
  const target = team.venues?.[venue]?.form;
  if (!target || target.played !== 5 || ![target.points, target.scored, target.conceded].every(Number.isFinite)) return false;
  const wanted = key(target);
  const atLeastAsGood = forms.filter((form) => {
    const values = key(form!);
    for (let i = 0; i < values.length; i++) {
      if (values[i] !== wanted[i]) return values[i] > wanted[i];
    }
    return true;
  }).length;
  return atLeastAsGood <= 5;
}

export function formDescription(team: SeasonTeam | null, venue?: FormVenue, topVenue = false): string | null {
  const form = team?.form;
  if (!team || !form) return null;
  const descriptions = [form.played === 5 && form.top_five && form.rank !== null && form.rank <= 5 ? "entre as cinco melhores formas gerais" : null,
    form.played === 5 && form.bottom_five ? "entre as cinco piores formas gerais" : null,
    venue && topVenue ? `entre as cinco melhores formas ${venue === "home" ? "em casa" : "fora"}` : null].filter(Boolean);
  return descriptions.length ? `${team.team}: ${descriptions.join("; ")}` : null;
}
