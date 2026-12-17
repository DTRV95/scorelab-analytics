import { MARKET_LABELS } from "@/components/ProbabilityBreakdown";
import { isImprecise, patternReadings, patternResearchMetadata } from "@/lib/patternResearch";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

const pct = (n: number) => `${n.toLocaleString("pt-PT", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const historicalDate = patternResearchMetadata.lastMatchDate.split("-").reverse().join("/");

/** Experimental context attached to a live game, never a new model probability. */
export function PatternEvidence({ match, headlineOnly = false }: { match: BoardMatch; headlineOnly?: boolean }) {
  const all = patternReadings(match);
  const readings = headlineOnly ? all.filter((reading) => reading.market === match.headline_market) : all;

  return (
    <section aria-label="Padrões históricos experimentais" className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 pt-3">
        <h3 className="text-sm font-bold text-foreground">Padrões históricos</h3>
        <span className="rounded-full bg-muted px-2 py-1 text-[10px] font-semibold text-muted-foreground">{readings.length ? "Cuidado" : "Dados indisponíveis"}</span>
      </div>
      <p className="px-4 pb-3 text-xs leading-5 text-muted-foreground">
        Jogos da mesma liga, faixa de probabilidade e golos esperados. Não é uma previsão ajustada. Histórico até {historicalDate}; não atualiza automaticamente.
      </p>
      <p className="px-4 pb-3 text-xs leading-5 text-muted-foreground">
        Estados: Apostar · Cuidado · Não apostar. O padrão é experimental: ainda não há validação para atribuir Apostar ou Não apostar.
      </p>
      {readings.length ? (
        <div className="divide-y divide-border border-t border-border">
          {readings.map((reading) => (
            <div key={reading.market} className="px-4 py-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-xs font-semibold text-foreground">{MARKET_LABELS[reading.market] ?? reading.market}</span>
                <span className="font-mono-data text-sm font-bold text-foreground">
                  {isImprecise(reading) ? "Amostra imprecisa" : `${pct(reading.historicalPct)} no histórico`}
                </span>
              </div>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">
                {reading.n.toLocaleString("pt-PT")} jogos · modelo {pct(reading.forecastPct)} · intervalo aproximado {pct(reading.interval[0])}–{pct(reading.interval[1])}
              </p>
            </div>
          ))}
        </div>
      ) : <p className="border-t border-border px-4 py-3 text-xs leading-5 text-muted-foreground">Sem comparação disponível para este jogo ou mercado.</p>}
      <details className="border-t border-border px-4 py-3 text-xs leading-5 text-muted-foreground">
        <summary className="cursor-pointer font-semibold text-foreground">Como ler e limitações</summary>
        <p className="mt-2">Histórico até {historicalDate}; esta cópia não é atualizada automaticamente. As previsões antigas foram reconstruídas com parâmetros de 2026 e a disponibilidade dos dados não foi comprovada.</p>
        <p className="mt-2">O intervalo é uma aproximação que assume jogos independentes. Quando tem largura superior a 20 pontos percentuais, ocultamos a frequência por ser imprecisa; este limite não valida o padrão.</p>
        <p className="mt-2">Cuidado indica que o padrão ainda é experimental, não uma previsão de perda. Sem comparação, o estado é Dados indisponíveis. Este indicador não altera as probabilidades nem a sugestão de mercado existente.</p>
      </details>
    </section>
  );
}
