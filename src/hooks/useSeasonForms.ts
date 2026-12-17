import { useEffect, useMemo, useState } from "react";
import { fetchLeagueReport, type LeagueRates } from "@/lib/leagueReport";

const CACHE_MS = 30 * 60 * 1000;
const SPACING_MS = 7500;
const DOMESTIC = new Set(["Liga Portugal", "Premier League", "Championship", "La Liga", "Serie A", "Bundesliga", "Ligue 1", "Eredivisie", "Brasileirão"]);
const cache = new Map<string, { at: number; rates: LeagueRates }>();
let nextRequestAt = 0;

/** Load missing form for visible leagues slowly, keeping provider calls bounded. */
export function useSeasonForms(leagues: string[], rates: Map<string, LeagueRates>) {
  const [extra, setExtra] = useState<Map<string, LeagueRates>>(() => new Map());
  const leagueKey = [...new Set(leagues.filter((league) => DOMESTIC.has(league)))].sort().join("\u0000");
  useEffect(() => {
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const wait = (ms: number) => new Promise<void>((resolve) => { timeout = setTimeout(resolve, ms); });
    async function load() {
      for (const league of leagueKey ? leagueKey.split("\u0000") : []) {
        if (!active) return;
        if (Array.isArray(rates.get(league)?.teams)) continue;
        const held = cache.get(league);
        if (held && Date.now() - held.at < CACHE_MS) {
          setExtra((old) => new Map(old).set(league, held.rates));
          continue;
        }
        const delay = Math.max(0, nextRequestAt - Date.now());
        if (delay) await wait(delay);
        if (!active) return;
        nextRequestAt = Date.now() + SPACING_MS;
        try {
          const report = await fetchLeagueReport(league);
          if (!active) return;
          // Old servers have no table at all: avoid spending provider quota
          // on every league until the compatible server is deployed.
          if (report.table === undefined) return;
          const loaded: LeagueRates = { ...report, teams: report.table };
          cache.set(league, { at: Date.now(), rates: loaded });
          setExtra((old) => new Map(old).set(league, loaded));
        } catch {
          // No invented markers on a failed or unavailable competition.
        }
      }
    }
    void load();
    return () => { active = false; if (timeout) clearTimeout(timeout); };
  }, [leagueKey, rates]);

  return useMemo(() => {
    const combined = new Map(rates);
    for (const [league, report] of extra) {
      if (!Array.isArray(combined.get(league)?.teams)) combined.set(league, report);
    }
    return combined;
  }, [rates, extra]);
}
