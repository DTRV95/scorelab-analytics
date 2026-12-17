import { Cloud, Star } from "lucide-react";
import { formDescription, type FormVenue } from "@/lib/teamForm";
import type { SeasonTeam } from "@/lib/leagueReport";

/** Form markers overlay existing crests; they never replace team symbols. */
export function TeamFormMark({ team, large = false, venue, topVenue = false }: { team: SeasonTeam | null; large?: boolean; venue?: FormVenue; topVenue?: boolean }) {
  const description = formDescription(team, venue, topVenue);
  if (!team || !description) return null;
  const star = team.form.played === 5 && team.form.top_five && team.form.rank !== null && team.form.rank <= 5;
  return <span role="img" aria-label={description} title={description} className={`absolute -left-1 -top-1 z-10 inline-flex items-center gap-px rounded-full bg-card ring-1 ring-border ${large ? "p-0.5" : "p-px"}`}>
    {star && <Star aria-hidden="true" className={`${large ? "size-4" : "size-3"} fill-primary text-primary`} />}
    {team.form.played === 5 && team.form.bottom_five && <Cloud aria-hidden="true" className={`${large ? "size-4" : "size-3"} fill-muted text-muted-foreground`} />}
    {venue && topVenue && <span aria-hidden="true" className={`inline-flex items-center justify-center rounded-full bg-[hsl(var(--sl-nav))] font-bold text-white ${large ? "size-4 text-[10px]" : "size-3 text-[8px]"}`}>{venue === "home" ? "C" : "F"}</span>}
  </span>;
}
