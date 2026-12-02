import { buildApiUrl } from "@/lib/apiConfig";

/**
 * O registo das linhas de cantos: o que se escolheria, e o que aconteceu.
 *
 * De cada jogo entra a linha que o modelo pôs mais alto — a que se apostaria
 * — e não a média dos seis mercados. Metade deles é o avesso da outra
 * metade, logo essa média sai sempre perto de 50% e não diz nada sobre o que
 * se faria com dinheiro.
 */

export interface CornerPick {
  liga: string;
  jogo: string;
  kickoff: string | null;
  mercado: string;
  probabilidade_pct: number;
  odd_minima: number | null;
  cantos_esperados: number | null;
  /** Nulo enquanto a fonte não publicar a jornada. Nulo não é zero. */
  cantos_reais: number | null;
  entrou: boolean;
}

export interface CornerLineRecord {
  mercado: string;
  n: number;
  acertos: number;
  taxa_real_pct: number;
  diz_pct: number;
}

export interface CornerResults {
  dias: number;
  resumo: {
    jogos: number;
    acertos: number;
    taxa_real_pct: number | null;
    taxa_prometida_pct: number | null;
    desvio_pp: number | null;
    por_conferir: number;
  };
  por_linha: CornerLineRecord[];
  jogos: CornerPick[];
}

export async function fetchCornerResults(
  days = 7,
  signal?: AbortSignal,
): Promise<CornerResults> {
  const response = await fetch(
    buildApiUrl(`/data/corner-results?days=${days}`),
    { signal },
  );
  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body?.detail || "Falha ao conferir os cantos.");
  }
  return body as CornerResults;
}

/**
 * Quanto é que uma taxa medida em n apostas pode estar ao lado.
 *
 * Dois erros padrão, que é a conta que se usa no resto da aplicação. Em
 * cinco apostas dá uns quarenta pontos: com cinco, 4/5 e 2/5 são as duas
 * compatíveis com um modelo honesto a 64%, e um ecrã que mostrasse "80%"
 * sem isto ao lado estaria a dizer uma coisa que não sabe.
 */
export function marginPp(hits: number, n: number): number | null {
  if (n <= 0) return null;
  const p = hits / n;
  return Math.round(2 * Math.sqrt((p * (1 - p)) / n) * 100 * 10) / 10;
}

export type CornerVerdict = "cedo" | "acima" | "abaixo" | "certo";

/**
 * O que se pode mesmo dizer do registo, e nada além disso.
 *
 * `cedo` até haver apostas que cheguem para a margem valer alguma coisa. O
 * corte está em trinta porque abaixo disso a margem passa os dezoito pontos
 * — mais larga do que qualquer desvio que interesse encontrar — e um
 * veredicto nessas condições é uma opinião com ar de medição.
 */
export function cornerVerdict(
  hits: number,
  n: number,
  promised: number | null,
): CornerVerdict {
  if (n < 30 || promised === null) return "cedo";

  const real = (100 * hits) / n;
  const margin = marginPp(hits, n) ?? 0;
  const gap = real - promised;

  if (Math.abs(gap) <= margin) return "certo";
  return gap > 0 ? "acima" : "abaixo";
}

export const VERDICT_LABEL: Record<CornerVerdict, string> = {
  cedo: "Ainda não dá para dizer",
  certo: "O modelo está onde diz estar",
  acima: "Entra mais do que o modelo promete",
  abaixo: "Entra menos do que o modelo promete",
};

export const VERDICT_TONE: Record<CornerVerdict, string> = {
  cedo: "sl-pill-muted",
  certo: "sl-pill-win",
  acima: "sl-pill-open",
  abaixo: "sl-pill-loss",
};

/** O lucro por euro apostado, se cada linha tivesse pago a odd mínima. */
export function breakEvenNote(hits: number, n: number): string {
  if (n <= 0) return "Sem apostas para contar.";
  return `${hits} de ${n} entraram. Ao preço de equilíbrio isto dá exactamente zero — o lucro só aparece acima dele.`;
}
