import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { SERIES, gridProps, tooltipProps, xAxisProps, yAxisProps } from "@/lib/chartTheme";
import research from "@/data/modelV2Research.json";

type Market = "1X" | "2X";
type Variant = "V1" | "V2-A" | "V2-B" | "V2-B-H" | "V2-C" | "V2-D";
const variants: Variant[] = ["V1", "V2-A", "V2-B", "V2-B-H", "V2-C", "V2-D"];
const format = (n: number | null | undefined, digits = 3) => n == null ? "—" : n.toFixed(digits);

/** Fixed, offline research results. This panel never changes production forecasts. */
export function ModelV2Research() {
  const [market, setMarket] = useState<Market>("1X");
  const [model, setModel] = useState<Variant>("V2-C");
  const [matchIndex, setMatchIndex] = useState(0);
  const game = research.matches[matchIndex];
  const history = game ? ((research.ratingHistory as Record<string, {date: string; rating: number}[]>)[`${game.league}|${game.home}`] ?? []).filter((point) => point.date <= game.date) : [];
  const curve = useMemo(() => research.bands[model][market]
    .filter((b) => b.predicted != null && b.observed != null)
    .map((b) => ({ faixa: b.range, prevista: Number((100 * (b.predicted ?? 0)).toFixed(1)), observada: Number((100 * (b.observed ?? 0)).toFixed(1)), n: b.n })), [market, model]);
  const p = (name: Variant) => game ? 100 * (1 - game.probabilities[name][market === "1X" ? 2 : 0]) : null;

  return (
    <section className="space-y-5 rounded-3xl border border-border bg-card p-5 md:p-6" aria-labelledby="research-v2-title">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-primary">Investigação experimental · offline</p>
        <h2 id="research-v2-title" className="mt-1 text-xl font-semibold">Model V2 — comparação</h2>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">Reconstruções históricas com parâmetros fixados em 2026. Não são previsões arquivadas antes do jogo nem alteram o motor em produção. A amostra final é pequena; nenhuma variante está aprovada para substituir o V1.</p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-left text-sm">
          <caption className="mb-2 text-left text-xs text-muted-foreground">Teste final: {research.finalCount} jogos · menor é melhor</caption>
          <thead><tr className="border-b border-border text-muted-foreground"><th className="py-2">Modelo</th><th>Brier 1X2</th><th>Log loss</th><th>RPS</th><th>Brier 1X</th><th>Brier 2X</th></tr></thead>
          <tbody>{variants.map((v) => <tr key={v} className="border-b border-border/60"><th className="py-2">{v}</th><td>{format(research.metrics[v].brier)}</td><td>{format(research.metrics[v].logLoss)}</td><td>{format(research.metrics[v].rps)}</td><td>{format(research.metrics[v].brier1x)}</td><td>{format(research.metrics[v].brier2x)}</td></tr>)}</tbody>
        </table>
      </div>
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto font-semibold">Calibração por faixa</h3>
            <label className="text-xs">Modelo <select className="rounded border border-border bg-background p-1" value={model} onChange={(e) => setModel(e.target.value as Variant)}>{variants.map(v => <option key={v}>{v}</option>)}</select></label>
            <label className="text-xs">Mercado <select className="rounded border border-border bg-background p-1" value={market} onChange={(e) => setMarket(e.target.value as Market)}><option>1X</option><option>2X</option></select></label>
          </div>
          {curve.length ? <div className="h-48"><ResponsiveContainer width="100%" height="100%"><LineChart data={curve}><CartesianGrid {...gridProps} /><XAxis dataKey="faixa" {...xAxisProps} /><YAxis domain={[0, 100]} {...yAxisProps} /><Tooltip {...tooltipProps} /><Line type="linear" dataKey="prevista" name="Prevista %" stroke={SERIES.modelo} /><Line type="linear" dataKey="observada" name="Observada %" stroke={SERIES.aconteceu} /></LineChart></ResponsiveContainer></div> : <p className="text-sm text-muted-foreground">Sem jogos nesta faixa.</p>}
          <p className="text-xs text-muted-foreground">Contagens por faixa: {research.bands[model][market].map(b => `${b.range}: ${b.n}`).join(" · ")}. Faixas pequenas não permitem conclusões robustas.</p>
        </div>
        <div className="space-y-3 rounded-xl border border-border p-4">
          <h3 className="font-semibold">Comparar um jogo reconstruído</h3>
          <label className="block text-sm">Jogo <select className="mt-1 w-full rounded border border-border bg-background p-2" value={matchIndex} onChange={(e) => setMatchIndex(Number(e.target.value))}>{research.matches.map((m, i) => <option key={`${m.date}-${m.home}-${m.away}`} value={i}>{m.date} · {m.home} — {m.away}</option>)}</select></label>
          {game && <><p className="text-sm">{market}: V1 {format(p("V1"), 1)}% · {model} {format(p(model), 1)}% · V2-B {format(p("V2-B"), 1)}%</p>
            <p className="text-sm text-muted-foreground">Elo antes do jogo: {format(game.homeRating, 0)} / {format(game.awayRating, 0)}. Amostras casa / fora: {game.homeGames} / {game.awayGames} jogos.</p>
            <p className="text-xs text-muted-foreground">Evolução de {game.home}, nos últimos jogos reconstruídos em {game.league}.</p>
            {history.length > 1 && <div className="h-36"><ResponsiveContainer width="100%" height="100%"><LineChart data={history}><CartesianGrid {...gridProps} /><XAxis dataKey="date" {...xAxisProps} hide /><YAxis domain={["dataMin - 20", "dataMax + 20"]} {...yAxisProps} width={42} /><Tooltip {...tooltipProps} /><Line type="linear" dataKey="rating" name="Elo" stroke={SERIES.modelo} dot={false} /></LineChart></ResponsiveContainer></div>}
            <p className="text-xs text-muted-foreground">O Elo usa apenas a liga e jogos anteriores; equipas sem histórico começam em 1500. Valores apresentados são retrospectivos.</p></>}
        </div>
      </div>
      <details className="text-sm text-muted-foreground"><summary className="cursor-pointer font-medium text-foreground">Integridade e limitações</summary><p className="mt-2">Os snapshots imutáveis estão em protótipo local e ainda não recolhem previsões em produção. A data real de disponibilização dos dados e das odds históricas não foi confirmada. O teste final cobre cinco datas e não sustenta uma decisão para grandes favoritos. Ratings de ligas diferentes não são comparáveis.</p></details>
    </section>
  );
}
