import { useEffect, useState } from "react";
import { fetchLeagueRates, type LeagueRates } from "@/lib/leagueReport";

/**
 * What every covered competition usually gives, kept for the session.
 *
 * One request for the lot, because the board holds a dozen competitions at
 * once and a slip is rebuilt several times while somebody makes up their mind.
 * The server counts a whole season per competition and caches it for six
 * hours, so this is arithmetic nobody pays for twice.
 */
let held: Map<string, LeagueRates> | null = null;
let asking: Promise<Map<string, LeagueRates>> | null = null;
let heldAt = 0;
let refreshedForBoard = 0;
const MAX_AGE_MS = 30 * 60 * 1000;

function read(force = false): Promise<Map<string, LeagueRates>> {
  if (force && asking) return asking.then(() => read(true));
  if (!force && held && Date.now() - heldAt < MAX_AGE_MS) return Promise.resolve(held);
  if (asking) return asking;

  asking = fetchLeagueRates()
    .then((rates) => {
      held = new Map(rates.map((row) => [row.league, row]));
      heldAt = Date.now();
      return held;
    })
    // Unreachable, and the page says what it said before any of this existed:
    // nothing about the competition.
    .catch(() => new Map<string, LeagueRates>())
    .finally(() => {
      asking = null;
    });

  return asking;
}

export function useLeagueRates(boardVersion = 0): Map<string, LeagueRates> {
  const [rates, setRates] = useState<Map<string, LeagueRates>>(
    () => held ?? new Map(),
  );

  useEffect(() => {
    let live = true;
    const force = boardVersion > refreshedForBoard;
    if (force) refreshedForBoard = boardVersion;
    void read(force).then((loaded) => {
      if (live) setRates(loaded);
    });

    return () => {
      live = false;
    };
  }, [boardVersion]);

  return rates;
}

/** Only for tests: the answer outlives a render, and so would one test's. */
export function forgetLeagueRates() {
  held = null;
  asking = null;
  heldAt = 0;
  refreshedForBoard = 0;
}
