import { PatternEvidence } from "@/components/PatternEvidence";
import { patternReadings } from "@/lib/patternResearch";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

/** A neutral status: historical frequencies have not established a verdict. */
export function VerdictPill({ match, className = "" }: { match: BoardMatch; className?: string }) {
  const found = patternReadings(match).some((reading) => reading.market === match.headline_market);
  return <span className={`sl-pill sl-pill-muted text-[10px] ${className}`}>
    {found ? "Cuidado" : "Dados indisponíveis"}
  </span>;
}

/** Feed the existing game indicator with the experimental match context. */
export function PickReadings({ match }: { match: BoardMatch }) {
  return <PatternEvidence match={match} headlineOnly />;
}
