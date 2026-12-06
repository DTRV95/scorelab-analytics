import { buildApiUrl } from "@/lib/apiConfig";

/**
 * Onde é que vale a pena apostar hoje.
 *
 * O resto da aplicação diz o que acha que vai acontecer. Isto diz onde é
 * que isso vale dinheiro, e não é a mesma coisa: um mercado que entra em
 * três de cada quatro jogos não é uma boa aposta — é um mercado comum, e o
 * preço já sabe disso.
 *
 * O que conta é a distância entre a nossa probabilidade e a que o preço
 * implica, já sem a margem da casa. E só entram as linhas em que a ponta
 * pessimista da nossa própria banda ainda bate o preço.
 */

export interface ValueRow {
  fixture_id: number;
  league: string;
  home_name: string;
  home_crest: string | null;
  home_tla: string | null;
  away_name: string;
  away_crest: string | null;
  away_tla: string | null;
  kickoff: string;
  market: string;
  grupo: string;
  /** A odd mediana das casas. Mediana e não a melhor: a melhor é o erro de uma. */
  odds: number;
  /** O que esse preço implica, já sem a margem da casa. */
  implied_pct: number;
  /** O que o modelo dá. */
  model_pct: number;
  /** E a ponta de baixo da banda do modelo, que é a que se defende. */
  model_low_pct: number;
  edge_pp: number;
  edge_lb_pp: number;
  /** Ninguém cotou este preço: saiu da soma dos outros. */
  derived_price: boolean;
  books: number | null;
}

export interface ValueBoard {
  rows: ValueRow[];
  /**
   * Quantos jogos foram vistos e quantos tinham preço. Sem isto, uma lista
   * vazia tanto diz "hoje o mercado está eficiente" como "só conseguimos
   * ver dois jogos", e são coisas muito diferentes.
   */
  fixtures_total: number;
  fixtures_priced: number;
  edge_lb_min_pp: number;
  odds_min: number;
  odds_max: number;
}

export async function fetchValueBoard(
  signal?: AbortSignal,
): Promise<ValueBoard> {
  const response = await fetch(buildApiUrl("/data/value-board"), { signal });

  if (!response.ok) {
    throw new Error(`value-board: ${response.status}`);
  }

  return (await response.json()) as ValueBoard;
}
