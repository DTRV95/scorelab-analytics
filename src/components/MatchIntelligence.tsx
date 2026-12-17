import { useEffect, useState } from "react";
import { TeamCrest } from "@/components/TeamCrest";
import { TeamFormMark } from "@/components/TeamFormMark";
import { MatchScoreCharts } from "@/components/MatchScoreCharts";
import { MatchSuggestion } from "@/components/MatchSuggestion";
import { PatternEvidence } from "@/components/PatternEvidence";
import { PatternMarketStatus } from "@/components/PatternMarketStatus";
import { patternReadings, type PatternReading } from "@/lib/patternResearch";
import { MARKET_LABELS, type ProbabilityMarket } from "@/components/ProbabilityBreakdown";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { readCachedBoard, type BoardMatch } from "@/lib/probabilityBoardCache";
import { fetchResultsSnapshot, type ScoredMatch } from "@/lib/boardResults";
import { useLeagueRates } from "@/hooks/useLeagueRates";
import { useSeasonForms } from "@/hooks/useSeasonForms";
import { findSeasonTeam, formDescription, isTopVenueForm } from "@/lib/teamForm";
import type { LeagueRates } from "@/lib/leagueReport";

const fmt = (n: number | null | undefined) => n == null || !Number.isFinite(n) ? "—" : n.toFixed(2);
const pct = (n: number) => `${n.toFixed(1)}%`;
const label = (m: ProbabilityMarket) => MARKET_LABELS[m.mercado] ?? m.mercado;

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return <section className="sl-card min-w-0 overflow-hidden"><div className="border-b border-border px-4 py-4 sm:px-5"><h2 className="text-base font-bold text-foreground">{title}</h2>{note && <p className="mt-1 text-xs leading-5 text-muted-foreground">{note}</p>}</div><div className="px-4 py-4 sm:px-5">{children}</div></section>;
}

function MatchHeader({ match, result, leagueRates }: { match: BoardMatch; result: ScoredMatch | null; leagueRates?: LeagueRates }) {
  const date = match.kickoff ? new Date(match.kickoff) : null;
  const validDate = date && !Number.isNaN(date.getTime());
  const kickoff = validDate ? new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(date) : "Data indisponível";
  const board = readCachedBoard(7);
  const updated = board?.matches.some((m) => m.fixture_id === match.fixture_id) && board.computedAt ? new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(board.computedAt)) : null;
  const futureMatch = !!match.kickoff && Date.parse(match.kickoff) > Date.now() && !result;
  const homeForm = futureMatch ? findSeasonTeam(leagueRates, match.home_name) : null;
  const awayForm = futureMatch ? findSeasonTeam(leagueRates, match.away_name) : null;
  const homeTopVenue = isTopVenueForm(leagueRates, homeForm, "home");
  const awayTopVenue = isTopVenueForm(leagueRates, awayForm, "away");
  const hasMark = !!(formDescription(homeForm, "home", homeTopVenue) || formDescription(awayForm, "away", awayTopVenue));
  const formDate = leagueRates?.last_result_at ? new Date(leagueRates.last_result_at) : null;
  const formUpdated = formDate && !Number.isNaN(formDate.getTime()) ? new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", year: "numeric" }).format(formDate) : null;
  return <header className="sl-card px-4 py-5 sm:px-6">
    <div className="text-center"><p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">{match.league}</p><p className="mt-1 text-xs text-muted-foreground">{kickoff} · {result ? "Terminado" : validDate && date.getTime() > Date.now() ? "Agendado" : "Estado indisponível"}</p></div>
    <div className="mx-auto mt-5 grid max-w-xl grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2 text-center">
      <div className="flex min-w-0 flex-col items-center gap-2"><span className="relative inline-flex"><TeamCrest name={match.home_name} crest={match.home_crest} tla={match.home_tla} size={52} /><TeamFormMark team={homeForm} large venue="home" topVenue={homeTopVenue} /></span><h1 className="break-words text-sm font-bold leading-tight sm:text-base">{match.home_name}</h1><span className="text-xs text-muted-foreground">Casa</span></div>
      <div className="pt-4 text-sm font-semibold text-muted-foreground">{result ? <span className="font-mono-data text-xl text-foreground">{result.home_goals} – {result.away_goals}</span> : "vs"}</div>
      <div className="flex min-w-0 flex-col items-center gap-2"><span className="relative inline-flex"><TeamCrest name={match.away_name} crest={match.away_crest} tla={match.away_tla} size={52} /><TeamFormMark team={awayForm} large venue="away" topVenue={awayTopVenue} /></span><p className="break-words text-sm font-bold leading-tight sm:text-base">{match.away_name}</p><span className="text-xs text-muted-foreground">Fora</span></div>
    </div>
    <p className="mt-4 text-center text-xs text-muted-foreground">{updated ? `Previsão atualizada a ${updated}` : "Data da previsão indisponível"}</p>
    {hasMark && <p className="mt-2 text-center text-xs leading-5 text-muted-foreground">★ Top 5 geral · ☁ Últimas 5 formas · C/F Top 5 em casa/fora{formUpdated ? ` · Resultados até ${formUpdated}` : ""}</p>}
  </header>;
}

function Metrics({ items }: { items: { name: string; value: number | null | undefined }[] }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-4">{items.map((item) => <div key={item.name} className="min-w-0"><p className="font-mono-data text-2xl font-bold tabular-nums text-foreground">{fmt(item.value)}</p><p className="mt-1 text-xs leading-4 text-muted-foreground">{item.name}</p></div>)}</div>;
}

function MarketRow({ market, interval = false, readings }: { market: ProbabilityMarket; interval?: boolean; readings?: Map<string, PatternReading> }) {
  return <div className="flex flex-col gap-1.5"><div className="flex flex-wrap items-baseline justify-between gap-2 text-sm"><span className="min-w-0 text-foreground">{label(market)}</span><span className="flex items-center gap-2">{readings && <PatternMarketStatus reading={readings.get(market.mercado)} />}<span className="shrink-0 font-mono-data font-bold tabular-nums text-[hsl(var(--sl-intel))]">{pct(market.probabilidade_pct)}</span></span></div><div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-[hsl(var(--sl-intel))]" style={{width: `${Math.min(100, Math.max(0, market.probabilidade_pct))}%`}} /></div>{interval && <p className="text-xs text-muted-foreground">Intervalo plausível: {market.min_pct.toFixed(0)}% – {market.max_pct.toFixed(0)}%</p>}</div>;
}

function MarketList({ markets, interval = false, match }: { markets: ProbabilityMarket[]; interval?: boolean; match?: BoardMatch }) {
  const readings = match ? new Map(patternReadings(match).map((reading) => [reading.market, reading])) : undefined;
  return markets.length ? <div className="flex flex-col gap-4">{markets.map((m, i) => <MarketRow key={`${m.grupo}-${m.mercado}-${i}`} market={m} interval={interval} readings={readings} />)}</div> : <p className="text-sm leading-6 text-muted-foreground">Dados indisponíveis para este jogo.</p>;
}

function Comparison({ match }: { match: BoardMatch }) {
  const pairs = [{ name: "Golos esperados", home: match.lambda_casa, away: match.lambda_fora }, { name: "Cantos esperados", home: match.lambda_cantos_casa, away: match.lambda_cantos_fora }];
  return <Section title="Comparação entre equipas" note={`${match.home_name} · ${match.away_name}`}><div className="flex flex-col gap-5">{pairs.map((row) => {
    const has = row.home != null && row.away != null && row.home + row.away > 0;
    return <div key={row.name}><div className="flex justify-between gap-2 text-sm"><span className="font-mono-data font-bold">{fmt(row.home)}</span><span className="text-center text-muted-foreground">{row.name}</span><span className="font-mono-data font-bold">{fmt(row.away)}</span></div>{has && <div className="mt-2 flex h-1.5 gap-1" aria-hidden="true"><div className="flex flex-1 justify-end rounded-full bg-muted"><div className="rounded-full bg-[hsl(var(--sl-intel))]" style={{width:`${row.home! / (row.home! + row.away!) * 100}%`}} /></div><div className="flex-1 rounded-full bg-muted"><div className="h-full rounded-full bg-[hsl(var(--sl-intel)/0.55)]" style={{width:`${row.away! / (row.home! + row.away!) * 100}%`}} /></div></div>}</div>;
  })}</div><p className="mt-4 text-xs leading-5 text-muted-foreground">A comparação de remates e forma recente não está disponível nesta previsão.</p></Section>;
}

function ResultProbabilities({ match }: { match: BoardMatch }) {
  const outcomes = [["Casa", match.home_name], ["Empate", "Empate"], ["Fora", match.away_name]].map(([key, name]) => ({ name, market: match.mercados.find((m) => m.mercado === key) }));
  const complete = outcomes.every((o) => o.market && Number.isFinite(o.market.probabilidade_pct));
  const total = outcomes.reduce((sum, o) => sum + (o.market?.probabilidade_pct ?? 0), 0);
  return <Section title="Probabilidades 1X2" note="Estimativas do modelo, não resultados confirmados">{complete && total > 0 && <div className="flex h-3 overflow-hidden rounded-full" aria-hidden="true">{outcomes.map((o, i) => <div key={o.name} className={i === 0 ? "bg-[hsl(var(--sl-intel))]" : i === 1 ? "bg-muted-foreground/35" : "bg-[hsl(var(--sl-intel)/0.5)]"} style={{width: `${o.market!.probabilidade_pct / total * 100}%`}} />)}</div>}<div className="mt-4 grid grid-cols-3 gap-2">{outcomes.map((o) => <div key={o.name} className="min-w-0"><p className="break-words text-xs text-muted-foreground">{o.name}</p><p className="mt-1 font-mono-data text-lg font-bold tabular-nums">{o.market ? pct(o.market.probabilidade_pct) : "—"}</p></div>)}</div>{!complete && <p className="mt-3 text-xs text-muted-foreground">Nem todas as probabilidades estão disponíveis.</p>}</Section>;
}

function Overview({ match }: { match: BoardMatch }) {
  const highest = [...match.mercados].sort((a,b) => b.probabilidade_pct-a.probabilidade_pct).slice(0, 3);
  return <div className="grid items-start gap-4 lg:grid-cols-2"><Section title="Indicadores do jogo" note="Valores esperados pelo modelo"><Metrics items={[{name:"Golos",value:match.total_golos_esperados},{name:"Cantos",value:match.total_cantos_esperados},{name:"Remates",value:null},{name:"Remates enquadrados",value:null}]} /></Section><ResultProbabilities match={match} /><Comparison match={match} /><Section title="Síntese do modelo" note="Mercados com maior probabilidade estimada"><MarketList markets={highest} match={match} /><p className="mt-4 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">Amostra {match.amostra_label} · {match.amostra_pct.toFixed(0)}%. Uma probabilidade elevada não significa, por si só, uma aposta de valor.</p></Section><div className="lg:col-span-2"><MatchSuggestion match={match} /></div><div className="lg:col-span-2"><PatternEvidence match={match} /></div></div>;
}

function Category({ match, category, matrixLoading, onMatrixRetry }: { match: BoardMatch; category: "golos" | "cantos" | "remates"; matrixLoading: boolean; onMatrixRetry: () => void }) {
  const isGoals = category === "golos";
  const isCorners = category === "cantos";
  const markets = match.mercados.filter((m) => `${m.grupo} ${m.mercado}`.toLocaleLowerCase("pt-PT").includes(category === "remates" ? "remat" : category === "cantos" ? "canto" : "golo") || (isGoals && /ambas/i.test(m.grupo + " " + m.mercado)));
  const items = isGoals ? [{name:"Casa",value:match.lambda_casa},{name:"Fora",value:match.lambda_fora},{name:"Total de golos",value:match.total_golos_esperados}] : isCorners ? [{name:"Casa",value:match.lambda_cantos_casa},{name:"Fora",value:match.lambda_cantos_fora},{name:"Total de cantos",value:match.total_cantos_esperados}] : [{name:"Remates totais",value:null},{name:"Enquadrados",value:null}];
  return <div className="grid items-start gap-4 lg:grid-cols-2"><Section title={isGoals ? "Motor de golos" : isCorners ? "Motor de cantos" : "Motor de remates"} note={`Estimativas do modelo · Amostra ${match.amostra_label} (${match.amostra_pct.toFixed(0)}%)`}><Metrics items={items} />{!isGoals && <p className="mt-4 text-xs leading-5 text-muted-foreground">{isCorners ? "A distribuição de cantos e o histórico detalhado não estão disponíveis nesta previsão." : "Os dados de remates e remates enquadrados não estão disponíveis nesta previsão."}</p>}</Section><Section title={`Mercados de ${category}`} note="Probabilidade estimada e intervalo plausível. Cuidado: padrão experimental; sem dados: comparação indisponível."><MarketList markets={markets} interval match={match} /></Section>{isGoals && <div className="min-w-0 lg:col-span-2"><MatchScoreCharts match={match} loading={matrixLoading} onRetry={onMatrixRetry} /></div>}</div>;
}

function Markets({ match }: { match: BoardMatch }) {
  const groups = [...new Set(match.mercados.map((m) => m.grupo))];
  return <div className="flex flex-col gap-4"><Section title="Todos os mercados" note="Cuidado: padrão experimental; sem dados: comparação indisponível. Odds e vantagem de mercado não estão disponíveis nesta vista."><div className="grid gap-6 lg:grid-cols-2">{groups.map((group) => <div key={group} className="min-w-0"><h3 className="mb-4 text-sm font-bold">{group}</h3><MarketList markets={match.mercados.filter((m) => m.grupo === group)} interval match={match} /></div>)}{groups.length === 0 && <p className="text-sm text-muted-foreground">Não há mercados disponíveis para este jogo.</p>}</div></Section><PatternEvidence match={match} /></div>;
}

export function MatchIntelligence({ match, matrixLoading, onMatrixRetry }: { match: BoardMatch; matrixLoading: boolean; onMatrixRetry: () => void }) {
  const [tab, setTab] = useState("geral");
  const [result, setResult] = useState<ScoredMatch | null>(null);
  const rates = useLeagueRates();
  const isUpcoming = !!match.kickoff && Date.parse(match.kickoff) > Date.now();
  const formRates = useSeasonForms(isUpcoming ? [match.league] : [], rates);
  useEffect(() => {
    let cancelled = false;
    setResult(null);
    if (match.kickoff && new Date(match.kickoff).getTime() <= Date.now()) {
      void fetchResultsSnapshot().then((snapshot) => {
        if (!cancelled) setResult(snapshot?.matches.find((item) => item.fixture_id === match.fixture_id) ?? null);
      });
    }
    return () => { cancelled = true; };
  }, [match.fixture_id, match.kickoff]);
  const tabs = [["geral", "Geral"], ["golos", "Golos"], ["cantos", "Cantos"], ["remates", "Remates"], ["mercados", "Mercados"]];
  return <div className="flex min-w-0 flex-col gap-4"><MatchHeader match={match} result={result} leagueRates={formRates.get(match.league)} /><Tabs value={tab} onValueChange={setTab} className="min-w-0"><div className="overflow-x-auto border-b border-border"><TabsList aria-label="Análise do jogo" className="h-auto min-w-full justify-start gap-0 rounded-none bg-transparent p-0">{tabs.map(([value, name]) => <TabsTrigger key={value} value={value} className="min-h-11 flex-1 rounded-none border-b-2 border-transparent px-2 text-[13px] data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-foreground data-[state=active]:shadow-none">{name}</TabsTrigger>)}</TabsList></div><TabsContent value="geral" className="mt-4"><Overview match={match} /></TabsContent><TabsContent value="golos" className="mt-4"><Category match={match} category="golos" matrixLoading={matrixLoading} onMatrixRetry={onMatrixRetry} /></TabsContent><TabsContent value="cantos" className="mt-4"><Category match={match} category="cantos" matrixLoading={matrixLoading} onMatrixRetry={onMatrixRetry} /></TabsContent><TabsContent value="remates" className="mt-4"><Category match={match} category="remates" matrixLoading={matrixLoading} onMatrixRetry={onMatrixRetry} /></TabsContent><TabsContent value="mercados" className="mt-4"><Markets match={match} /></TabsContent></Tabs></div>;
}
