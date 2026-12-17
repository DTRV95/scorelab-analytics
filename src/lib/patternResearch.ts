import source from "@/data/patternResearch.json";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

/** Fixed retrospective evidence; this is not a forecast or a betting verdict. */
const markets = ["1X", "2X", "Ambas Marcam", "Mais de 2.5 Golos"] as const;
type Market = typeof markets[number];

export interface PatternReading {
  market: string;
  n: number;
  forecastPct: number;
  historicalPct: number;
  meanModelPct: number;
  interval: [number, number];
  probabilityBand: [number, number];
  goalsBand: string;
}

export const patternResearchMetadata = {
  generatedAt: source.generatedAt,
  lastMatchDate: source.lastMatchDate,
  historyMatches: source.historyMatches,
  version: source.version,
};

function wilson(hits: number, n: number): [number, number] {
  const z = 1.959963984540054;
  const proportion = hits / n;
  const denom = 1 + z * z / n;
  const center = (proportion + z * z / (2 * n)) / denom;
  const radius = z * Math.sqrt(proportion * (1 - proportion) / n + z * z / (4 * n * n)) / denom;
  return [Math.max(0, center - radius) * 100, Math.min(1, center + radius) * 100];
}

/** The library is frozen; never apply it to a game that started or predates it. */
export function patternReadings(match: BoardMatch, now = Date.now()): PatternReading[] {
  const generated = Date.parse(source.generatedAt);
  const kickoff = match.kickoff ? Date.parse(match.kickoff) : NaN;
  if (!Number.isFinite(generated) || !Number.isFinite(kickoff) || !Number.isFinite(now)
      || now < generated || kickoff <= now || kickoff <= generated) return [];

  const home = match.lambda_casa;
  const away = match.lambda_fora;
  if (!Number.isFinite(home) || !Number.isFinite(away) || home < 0 || away < 0) return [];
  const total = home + away;
  const goalsBand = total < 2 ? "<2" : total < 3 ? "2-3" : ">=3";
  if (!Array.isArray(match.mercados)) return [];

  return markets.flatMap((market: Market) => {
    const raw = match.mercados.find((m) => m.mercado === market)?.probabilidade_pct;
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 100) return [];
    const band = Math.min(9, Math.floor(raw / 10));
    const group = source.groups.find((g) => g.league === match.league && g.market === market
      && g.band === band && g.totalBand === goalsBand);
    if (!group || !Number.isInteger(group.n) || group.n <= 0 || group.hits < 0 || group.hits > group.n) return [];
    return [{ market, n: group.n, forecastPct: raw, historicalPct: group.hits / group.n * 100,
      meanModelPct: group.probabilitySum / group.n * 100, interval: wilson(group.hits, group.n),
      probabilityBand: [band * 10, (band + 1) * 10] as [number, number], goalsBand }];
  });
}

/** A display-only precision rule, never a validation or advice rule. */
export function isImprecise(reading: PatternReading): boolean {
  return reading.interval[1] - reading.interval[0] > 20;
}
