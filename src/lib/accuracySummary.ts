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
 * As duas pontas de uma linha: o mais e o menos de 2.5, o ambas marcam e o
 * não marcam ambas. Um sai sempre que o outro não sai, e é por isso que a
 * pergunta "vale mais o +2.5 ou o −2.5?" só tem resposta com os dois à vista.
 */
export interface AccuracyPair {
  /** "2.5 golos", "9.5 cantos" */
  linha: string;
  grupo: string;
  mais: AccuracyMarket;
  menos: AccuracyMarket;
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
  pairs: AccuracyPair[];
  /** As competições que entraram na conta. */
  leagues_counted: string[];
  /**
   * E as que não entraram. Dito em voz alta de propósito: sem isto, uma soma
   * de duas ligas passava por ser uma soma de onze.
   */
  leagues_missing: string[];
  /** As épocas que entraram, já com nome: "época actual", "2024/25". */
  seasons_counted: string[];
  /**
   * Quantos pares liga-época ainda não foram calculados. Um número e não
   * uma lista: a lista tem trinta e três entradas e ninguém a lê.
   */
  seasons_missing: number;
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

/**
 * O que uma linha quer dizer, sem matemática.
 *
 * Um desvio só conta quando é maior do que a margem da própria amostra — é a
 * diferença entre "o modelo falha aqui" e "ainda não há jogos que cheguem
 * para o saber". A conta fica aqui dentro, de propósito: quem lê a página vê
 * três estados e mais nada.
 */
export type Leitura = "poucos" | "certo" | "promete-mais" | "sai-mais";

export function leitura(row: AccuracyRow): Leitura {
  if (row.verdict === "cedo") return "poucos";
  if (Math.abs(row.gap_pp) <= row.margin_pp) return "certo";
  return row.gap_pp < 0 ? "promete-mais" : "sai-mais";
}

/** Três a quatro palavras. Se precisar de mais, é jargão. */
export function leituraLabel(valor: Leitura): string {
  switch (valor) {
    case "poucos":
      return "poucos jogos";
    case "certo":
      return "bate certo";
    case "promete-mais":
      return "promete a mais";
    case "sai-mais":
      return "sai mais vezes";
  }
}

/**
 * A tinta de uma leitura.
 *
 * Nenhuma cor. Tinha aqui verde para o que bate certo e âmbar para o que
 * falha, e depois laranja da marca em vez do âmbar — e uma frase a laranja
 * escuro sobre um cartão branco lê-se como um erro, que não é o que ela diz.
 *
 * O que bate certo e o que ainda não tem jogos que cheguem ficam em
 * cinzento, que é a cor do texto secundário desta aplicação; o que falha
 * fica à cor do texto normal, que neste contexto já é o destaque. A
 * hierarquia faz-se com o peso, não com mais uma família de cor.
 */
export function leituraCor(valor: Leitura): string {
  if (valor === "certo" || valor === "poucos") return "text-muted-foreground";
  return "text-foreground";
}
