import { Cloud, Star } from "lucide-react";
import { formDescription } from "@/lib/teamForm";
import type { SeasonTeam } from "@/lib/leagueReport";

/** Form markers overlay existing crests; they never replace team symbols. */
export function TeamFormMark({ team, large = false }: { team: SeasonTeam | null; large?: boolean }) {
  const description = formDescription(team);
  if (!team || !description) return null;
  const star = team.form.top_five || team.form.improving;
  return <span role="img" aria-label={description} title={description} className={`absolute -left-1 -top-1 inline-flex items-center gap-px rounded-full bg-card ring-1 ring-border ${large ? "p-0.5" : "p-px"}`}>
    {star && <Star aria-hidden="true" className={`${large ? "size-4" : "size-3"} fill-primary text-primary`} />}
    {team.form.bottom_five && <Cloud aria-hidden="true" className={`${large ? "size-4" : "size-3"} fill-muted text-muted-foreground`} />}
  </span>;
}
