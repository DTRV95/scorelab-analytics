import { hasScoreMatrix, type BoardMatch } from "@/lib/probabilityBoardCache";

/** Values are the model's mean Dixon–Coles score matrix, before market adjustments. */
export function MatchScoreCharts({ match, loading = false, onRetry }: { match: BoardMatch; loading?: boolean; onRetry?: () => void }) {
  const matrix = match.matriz_resultados;
  if (!hasScoreMatrix(matrix)) {
    return <section className="sl-card overflow-hidden lg:col-span-3"><div className="border-b border-border px-4 py-4 sm:px-5"><h2 className="text-base font-bold text-foreground">Distribuição de golos e resultados exatos</h2></div><div className="px-4 py-4 sm:px-5"><p role="status" className="text-sm leading-6 text-muted-foreground">{loading ? "A atualizar os dados para mostrar os gráficos..." : "Não foi possível obter os dados dos gráficos para este jogo."}</p>{!loading && onRetry && <button type="button" onClick={onRetry} className="mt-3 text-sm font-semibold text-[hsl(var(--sl-intel))]">Tentar novamente</button>}</div></section>;
  }
  const scores = matrix;
  const totals = Array.from({ length: 9 }, () => 0);
  scores.forEach((row, home) => row.forEach((value, away) => { totals[Math.min(home + away, 8)] += value; }));
  const maxTotal = Math.max(...totals, 0.001);
  const maxCell = Math.max(...scores.flat(), 0.001);
  return <section className="sl-card overflow-hidden lg:col-span-3" aria-labelledby="match-scores-title">
    <div className="border-b border-border px-4 py-4 sm:px-5">
    <h2 id="match-scores-title" className="text-base font-bold text-foreground">Distribuição de golos e resultados exatos</h2>
    <p className="mt-1 text-xs leading-5 text-muted-foreground">Média das matrizes do modelo, antes dos ajustes e da calibração aplicados aos mercados.</p>
    </div>
    <div className="grid gap-7 px-4 py-4 sm:px-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <div>
        <h3 className="text-sm font-bold text-foreground">Distribuição de golos</h3>
        <p className="mt-1 text-xs text-muted-foreground">Total de golos no jogo</p>
        <div className="mt-4 flex h-36 items-end gap-1.5 sm:gap-2" role="img" aria-label={`Distribuição de golos: ${totals.map((v, i) => `${i === 8 ? "8 ou mais" : i} golos ${(v * 100).toFixed(1)}%`).join(", ")}`}>
          {totals.map((value, i) => <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="hidden font-mono-data text-[10px] text-muted-foreground sm:block">{(value * 100).toFixed(1)}%</span>
            <div className="flex h-24 w-full items-end overflow-hidden rounded-t bg-muted" aria-hidden="true">
              <div className="w-full rounded-t bg-[hsl(var(--sl-intel))]" style={{ height: `${Math.max(1, value / maxTotal * 96)}px` }} />
            </div>
            <span className="text-[11px] text-muted-foreground">{i === 8 ? "8+" : i}</span>
          </div>)}
        </div>
      </div>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-foreground">Mapa de resultados exatos</h3>
        <p className="mt-1 text-xs text-muted-foreground">{match.home_name} em casa × {match.away_name} fora</p>
        <div className="mt-3 overflow-x-auto"><table className="border-separate border-spacing-1 text-center text-[10px] sm:text-xs">
          <caption className="sr-only">Probabilidade de cada resultado exato; linhas são golos da equipa da casa e colunas da equipa visitante.</caption>
          <thead><tr><th scope="col" className="min-w-6 text-muted-foreground">Casa / Fora</th>{scores[0].map((_, i) => <th key={i} scope="col" className="min-w-10 font-medium text-muted-foreground">{i}</th>)}</tr></thead>
          <tbody>{scores.map((row, home) => <tr key={home}><th scope="row" className="font-medium text-muted-foreground">{home}</th>{row.map((value, away) => <td key={away} className={`rounded px-1.5 py-2 font-mono-data font-semibold ${value / maxCell > 0.55 ? "text-white dark:text-slate-950" : "text-foreground"}`} style={{ backgroundColor: `hsl(var(--sl-intel) / ${0.08 + 0.8 * value / maxCell})` }}>{(value * 100).toFixed(1)}%</td>)}</tr>)}</tbody>
        </table></div>
        <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground"><span>Menor</span><span className="flex gap-0.5" aria-hidden="true">{[0.15, 0.35, 0.55, 0.85].map((opacity) => <span key={opacity} className="size-3 rounded-sm" style={{ backgroundColor: `hsl(var(--sl-intel) / ${opacity})` }} />)}</span><span>Maior probabilidade</span></div><p className="mt-2 text-xs text-muted-foreground">Desliza horizontalmente para ver todos os resultados.</p>
      </div>
    </div>
  </section>;
}
