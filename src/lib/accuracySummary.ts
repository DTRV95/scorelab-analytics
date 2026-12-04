import { buildApiUrl } from "@/lib/apiConfig";

/**
 * No que é que o modelo acerta, com as competições somadas.
 *
 * Não confundir com o mercado que mais entra. "Mais de 1.5 Golos" entra em
 * três de cada quatro jogos, e isso é o mercado ser comum — não diz nada
 * sobre o modelo. O que está aqui é a distância entre o que o modelo disse e
 * o que aconteceu, e os grupos vêm já ordenados por essa distância.
 */

export type Verdict = "cedo" | "calibrado" | "acima" | "abaixo";

export interface AccuracyRow {
  samples: number;
  /** O que o modelo disse, em média, nestas previsões. */
  predicted_pct: number;
  /** O que aconteceu mesmo. */
  actual_pct: number;
  /** Aconteceu menos o que disse, em pontos. */
  gap_pp: number;
  /**
   * Dois erros padrão. É o que separa "o modelo falha aqui" de "ainda não há
   * jogos que cheguem para o saber" — e sem isto ao lado, um desvio de nove
   * pontos medido em cento e dez jogos passa por descoberta.
   */
  margin_pp: number;
  verdict: Verdict;
}

export interface AccuracyMarket extends AccuracyRow {
  market: string;
}

export interface AccuracyGroup extends AccuracyRow {
  grupo: string;
  markets: AccuracyMarket[];
}

/**
 * Uma faixa da curva de calibração: de tudo o que o modelo pôs entre 60 e
 * 70%, quanto aconteceu mesmo. É o gráfico que diz se um 70% é um 70%.
 */
export interface AccuracyBand {
  /** "60-70" */
  bucket: string;
  samples: number;
  predicted_pct: number;
  actual_pct: number;
  gap_pp: number;
  margin_pp: number;
}

export interface AccuracySummary {
  groups: AccuracyGroup[];
  /** Previsões conferidas — uma por mercado por jogo, não uma por jogo. */
  predictions: number;
  /**
   * Erro quadrático médio das probabilidades. Zero é perfeito; 0,25 é o que
   * dá atirar 50% a tudo.
   */
  brier: number;
  /** O mesmo, para quem dissesse sempre a frequência histórica do mercado. */
  baseline_brier: number;
  /** Quanto o modelo baixa o erro face a essa base, em percentagem. */
  skill_pct: number;
  calibration: AccuracyBand[];
  /** As competições que entraram na conta. */
  leagues_counted: string[];
  /**
   * E as que não entraram. Dito em voz alta de propósito: sem isto, uma soma
   * de duas ligas passava por ser uma soma de onze.
   */
  leagues_missing: string[];
  fixtures_scored: number;
}

export async function fetchAccuracySummary(
  signal?: AbortSignal,
): Promise<AccuracySummary> {
  const response = await fetch(buildApiUrl("/data/accuracy-summary"), {
    signal,
  });

  if (!response.ok) {
    throw new Error(`accuracy-summary: ${response.status}`);
  }

  return (await response.json()) as AccuracySummary;
}
