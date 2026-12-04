import { dayKey, dayLabels } from "@/components/TodayMatches";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

/**
 * Oito linhas é a lista de um dia; o resto é a página dos jogos.
 *
 * Eram três. Três é uma lista curta, e uma lista curta responde a "em que é
 * que aposto hoje" — mas a página inicial passou a ter de responder primeiro
 * a "o que há hoje", que é outra pergunta e precisa de mais do que três
 * linhas para ter resposta. O número total do dia vai ao lado do título, e
 * quem quiser os restantes tem a página dos jogos a um toque.
 */
const TOP = 8;

export interface DayPicks {
  short: string;
  long: string;
  items: BoardMatch[];
  /** Quantos jogos tem o dia ao todo, antes do corte. */
  total: number;
}

/**
 * The strongest games of each day, soonest day first.
 *
 * Ranked by what the model is surest of, not by kick-off: a clock is not a
 * finding. Games already under way are out — a 92% on something that kicked
 * off an hour ago is a fact, not a tip.
 */
export function topByDay(board: BoardMatch[], limit = TOP): DayPicks[] {
  const now = Date.now();
  const days = new Map<string, DayPicks>();

  for (const match of board) {
    if (!match.kickoff) continue;
    const date = new Date(match.kickoff);
    if (Number.isNaN(date.getTime()) || date.getTime() <= now) continue;

    const key = dayKey(date);
    if (!days.has(key)) {
      days.set(key, { ...dayLabels(date), items: [], total: 0 });
    }
    days.get(key)!.items.push(match);
  }

  return [...days.values()]
    .map((day) => ({
      ...day,
      total: day.items.length,
      items: [...day.items]
        .sort(
          (a, b) =>
            b.headline_pct - a.headline_pct ||
            (a.kickoff ?? "").localeCompare(b.kickoff ?? ""),
        )
        .slice(0, limit),
    }))
    .sort((a, b) =>
      (a.items[0]?.kickoff ?? "").localeCompare(b.items[0]?.kickoff ?? ""),
    );
}
