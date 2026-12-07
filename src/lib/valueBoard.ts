import { supabase } from "@/lib/supabaseClient";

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

/** Quando o preço foi tirado, em milissegundos. */
export interface ValueSnapshot {
  board: ValueBoard;
  pricedAt: number;
}

/**
 * Mais velho do que isto e um preço já não é um preço.
 *
 * As odds mexem durante o dia. Uma cópia da manhã serve a tarde toda — é
 * para isso que ela existe — mas a de anteontem é um número com ar de
 * actual, e esses são os piores.
 */
const MAX_AGE_MS = 30 * 60 * 60 * 1000;

interface SnapshotRow {
  payload: ValueBoard | null;
  computed_at: string;
}

/**
 * O quadro que o trabalho da manhã deixou na base de dados.
 *
 * NÃO há recurso ao motor quando isto falha, e é de propósito. Pedir o
 * quadro ao motor custa dois créditos por liga de uma conta que tem 500 por
 * mês: um punhado de visitas numa manhã em que o trabalho agendado falhou
 * gastava o mês inteiro. Sem cópia, a página diz que ainda não há preços de
 * hoje — que é a verdade, e não custa nada.
 */
export async function fetchValueBoard(): Promise<ValueSnapshot | null> {
  if (!supabase) return null;

  const { data, error } = await supabase
    .from("value_snapshots")
    .select("payload, computed_at")
    .eq("key", "days:2")
    .maybeSingle<SnapshotRow>();

  if (error) throw new Error(`value-snapshot: ${error.message}`);
  if (!data?.payload) return null;

  const pricedAt = new Date(data.computed_at).getTime();
  if (Number.isNaN(pricedAt) || Date.now() - pricedAt > MAX_AGE_MS) return null;

  return { board: data.payload, pricedAt };
}
