import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronRight, Cloud, Loader2, Star } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { TeamCrest } from "@/components/TeamCrest";
import { TeamFormMark } from "@/components/TeamFormMark";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { fetchLeagueReport, type LeagueReport, type SeasonTeam, type VenueStats } from "@/lib/leagueReport";

const LEAGUES = [
  { slug: "liga-portugal", name: "Liga Portugal", country: "Portugal", flag: "PT" },
  { slug: "premier-league", name: "Premier League", country: "Inglaterra", flag: "EN" },
  { slug: "championship", name: "Championship", country: "Inglaterra", flag: "EN" },
  { slug: "la-liga", name: "La Liga", country: "Espanha", flag: "ES" },
  { slug: "serie-a", name: "Serie A", country: "Itália", flag: "IT" },
  { slug: "bundesliga", name: "Bundesliga", country: "Alemanha", flag: "DE" },
  { slug: "ligue-1", name: "Ligue 1", country: "França", flag: "FR" },
  { slug: "eredivisie", name: "Eredivisie", country: "Países Baixos", flag: "NL" },
  { slug: "brasileirao", name: "Brasileirão", country: "Brasil", flag: "BR" },
] as const;
type Venue = "total" | "home" | "away";
type View = "table" | "form";
type Form = VenueStats["form"];

function FormRun({ form }: { form: Form }) {
  return <div className="flex items-center gap-0.5 sm:gap-1" aria-label={`Últimos ${form.played} jogos: ${form.run || "sem jogos"}; ${form.points} pontos`}>
    {form.run.split("").map((result, index) => <span key={index} aria-hidden="true" className={`flex size-4 items-center justify-center rounded text-[10px] font-bold sm:size-5 ${result === "V" ? "bg-[hsl(var(--sl-green))] text-white" : result === "D" ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground"}`}>{result}</span>)}
    {!form.run && <span className="text-muted-foreground">—</span>}
  </div>;
}

function dateLabel(value?: string | null) {
  if (!value) return "Data do último resultado indisponível";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Data do último resultado indisponível" : `Último resultado disponível: ${new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", year: "numeric" }).format(date)}`;
}

function LeaguePicker() {
  return <AppLayout><div className="mx-auto max-w-5xl space-y-6">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-5">
      <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Época atual</p><h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Classificações</h1><p className="mt-2 text-sm text-muted-foreground">Escolhe uma liga para explorar a classificação e a forma das equipas.</p></div>
      <Link to="/apostas" className="text-xs font-semibold text-muted-foreground underline underline-offset-4">Histórico de apostas</Link>
    </header>
    <div><h2 className="mb-1 text-base font-bold">Ligas disponíveis</h2><p className="text-sm text-muted-foreground">Resultados da época, em casa e fora.</p></div>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {LEAGUES.map((item) => <Link key={item.slug} to={`/classificacoes/${item.slug}`} className="sl-card flex min-h-20 items-center gap-4 px-4 py-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <span aria-hidden="true" className="flex size-11 flex-none items-center justify-center rounded-xl bg-muted text-sm font-bold">{item.flag}</span>
        <span className="min-w-0 flex-1"><span className="block text-sm font-bold text-foreground">{item.name}</span><span className="mt-1 block text-xs text-muted-foreground">{item.country}</span></span>
        <ChevronRight className="size-4 flex-none text-muted-foreground" aria-hidden="true" />
      </Link>)}
    </div>
    <p className="text-xs leading-5 text-muted-foreground">As competições com fases ou grupos diferentes, como a Liga dos Campeões, não aparecem nesta lista de tabelas nacionais.</p>
  </div></AppLayout>;
}

function statsFor(row: SeasonTeam, venue: Venue): VenueStats | null {
  return venue === "total" ? row : row.venues?.[venue] ?? null;
}

function LeagueTable({ slug }: { slug: string }) {
  const league = LEAGUES.find((item) => item.slug === slug);
  const [data, setData] = useState<LeagueReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [venue, setVenue] = useState<Venue>("total");
  const [view, setView] = useState<View>("table");

  useEffect(() => {
    if (!league) { setLoading(false); return; }
    let active = true;
    setLoading(true); setError(false); setData(null);
    fetchLeagueReport(league.name).then((report) => { if (active) setData(report); })
      .catch(() => { if (active) setError(true); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [league, retry]);

  const table = data?.table;
  const splitAvailable = venue === "total" || !table?.length || table.every((row) => row.venues?.[venue]);
  const rows = useMemo(() => (table ?? []).map((team) => ({ team, stats: statsFor(team, venue) })).filter((item): item is { team: SeasonTeam; stats: VenueStats } => item.stats !== null)
    .sort((a, b) => {
      const aPoints = view === "form" ? a.stats.form.points : a.stats.points;
      const bPoints = view === "form" ? b.stats.form.points : b.stats.points;
      const af = a.stats.form, bf = b.stats.form;
      const aDiff = view === "form" ? af.scored - af.conceded : a.stats.goal_difference;
      const bDiff = view === "form" ? bf.scored - bf.conceded : b.stats.goal_difference;
      return bPoints - aPoints || bDiff - aDiff || (view === "form" ? bf.scored - af.scored : b.stats.scored - a.stats.scored) || a.team.team.localeCompare(b.team.team, "pt");
    }), [table, venue, view]);
  const venueLabel = venue === "home" ? "em casa" : venue === "away" ? "fora" : "no total";
  return <AppLayout><div className="mx-auto flex max-w-6xl flex-col gap-5">
    <Link to="/classificacoes" className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Todas as ligas</Link>
    {!league ? <div className="sl-card p-5"><h1 className="text-xl font-bold">Liga não encontrada</h1><p className="mt-2 text-sm text-muted-foreground">Escolhe uma das ligas disponíveis.</p></div> : <>
      <header className="flex items-center gap-4 border-b border-border pb-5"><span aria-hidden="true" className="flex size-12 flex-none items-center justify-center rounded-xl bg-muted text-sm font-bold">{league.flag}</span><div><p className="text-xs font-semibold uppercase tracking-wider text-primary">{league.country} · Época atual</p><h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{league.name}</h1><p className="mt-1 text-xs text-muted-foreground">{data ? dateLabel(data.last_result_at) : "Classificação e forma"}</p></div></header>
      <section className="sl-card overflow-hidden">
        <div className="space-y-3 border-b border-border p-4 sm:px-5">
          <div className="flex gap-2" role="group" aria-label="Tipo de classificação">{([['table', 'Classificação'], ['form', 'Forma']] as const).map(([key, label]) => <button key={key} type="button" className="sl-chip sl-tap" data-active={view === key} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}</div>
          <div className="flex gap-2" role="group" aria-label="Local dos jogos">{([['total', 'Geral'], ['home', 'Casa'], ['away', 'Fora']] as const).map(([key, label]) => <button key={key} type="button" className="sl-chip sl-tap" data-active={venue === key} aria-pressed={venue === key} onClick={() => setVenue(key)}>{label}</button>)}</div>
          <p className="text-xs leading-5 text-muted-foreground">{view === "form" ? `Ordenada pelos últimos cinco jogos ${venueLabel}.` : `Pontos e resultados da época ${venueLabel}.`} A sequência mostra o jogo mais recente à direita.</p>
        </div>
        {loading && <p role="status" className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> A ler os resultados da época...</p>}
        {!loading && error && <div role="alert" className="flex flex-col items-start gap-3 px-4 py-6"><p className="text-sm text-muted-foreground">Não foi possível carregar esta competição.</p><Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</Button></div>}
        {!loading && !error && !Array.isArray(table) && <p className="px-4 py-6 text-sm text-muted-foreground">A tabela da época ainda não está disponível nesta versão da fonte de dados.</p>}
        {!loading && !error && Array.isArray(table) && table.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">Ainda não existem equipas ou jogos disponíveis para esta época.</p>}
        {!loading && !error && Array.isArray(table) && table.length > 0 && !splitAvailable && <p className="px-4 py-6 text-sm text-muted-foreground">Os dados de casa e fora ainda não estão disponíveis nesta versão da fonte de dados.</p>}
        {!loading && !error && Array.isArray(table) && table.length > 0 && splitAvailable && <>
          <p className="px-4 pb-1 pt-3 text-xs text-muted-foreground sm:hidden">Desliza a tabela para ver todas as estatísticas.</p>
          <Table className="min-w-[680px] table-fixed"><TableHeader><TableRow><TableHead className="sticky left-0 z-10 w-28 bg-card px-2 min-[375px]:w-40 sm:w-52">Equipa</TableHead><TableHead className="w-10 px-2 text-right">Pts</TableHead><TableHead className="w-[104px] px-2 sm:w-36">Últimos 5</TableHead><TableHead className="w-11 px-2 text-right">J</TableHead><TableHead className="w-11 px-2 text-right">V</TableHead><TableHead className="w-11 px-2 text-right">E</TableHead><TableHead className="w-11 px-2 text-right">D</TableHead><TableHead className="w-11 px-2 text-right">GM</TableHead><TableHead className="w-11 px-2 text-right">GS</TableHead><TableHead className="w-11 px-2 text-right">DG</TableHead></TableRow></TableHeader>
            <TableBody>{rows.map(({ team, stats }, index) => {
              const form = stats.form;
              const results = [...form.run];
              const formView = view === "form";
              const scored = formView ? form.scored : stats.scored;
              const conceded = formView ? form.conceded : stats.conceded;
              const difference = scored - conceded;
              return <TableRow key={team.team_id}>
                <TableCell className="sticky left-0 z-10 bg-card px-2"><div className="flex min-w-0 items-center gap-1 min-[375px]:gap-2"><span className="w-4 flex-none text-right font-mono-data text-xs text-muted-foreground">{index + 1}</span><span className="relative inline-flex flex-none"><TeamCrest name={team.short_name || team.team} crest={team.crest} tla={team.tla} size={24} /><TeamFormMark team={team} /></span><span className="min-w-0 break-words font-semibold leading-tight" title={team.team}>{team.short_name || team.team}</span></div></TableCell>
                <TableCell className="px-2 text-right font-mono-data font-bold">{formView ? form.points : stats.points}</TableCell><TableCell className="px-2"><FormRun form={form} /></TableCell><TableCell className="px-2 text-right font-mono-data">{formView ? form.played : stats.played}</TableCell><TableCell className="px-2 text-right font-mono-data">{formView ? results.filter((r) => r === "V").length : stats.won}</TableCell><TableCell className="px-2 text-right font-mono-data">{formView ? results.filter((r) => r === "E").length : stats.drawn}</TableCell><TableCell className="px-2 text-right font-mono-data">{formView ? results.filter((r) => r === "D").length : stats.lost}</TableCell><TableCell className="px-2 text-right font-mono-data">{scored}</TableCell><TableCell className="px-2 text-right font-mono-data">{conceded}</TableCell><TableCell className="px-2 text-right font-mono-data">{difference > 0 ? `+${difference}` : difference}</TableCell>
              </TableRow>;
            })}</TableBody>
          </Table>
        </>}
        <div className="space-y-2 border-t border-border px-4 py-4 text-xs leading-5 text-muted-foreground sm:px-5">
          <p className="flex items-start gap-2"><Star className="mt-0.5 size-3.5 flex-none fill-primary text-primary" /> Melhor forma geral ou melhoria face aos cinco jogos anteriores.</p>
          <p className="flex items-start gap-2"><Cloud className="mt-0.5 size-3.5 flex-none" /> Entre as cinco piores formas gerais. Os símbolos referem-se sempre à forma geral, independentemente do filtro.</p>
          <p>As tabelas de forma usam os últimos cinco jogos da seleção; equipas com menos jogos são apresentadas com a respetiva amostra.</p>
          <p>Tabela calculada a partir dos resultados disponíveis: não inclui eventuais penalizações ou critérios oficiais de desempate. V = vitórias, E = empates, D = derrotas, GM = golos marcados, GS = sofridos, DG = diferença.</p>
        </div>
      </section>
    </>}
  </div></AppLayout>;
}

export default function Standings() {
  const { league } = useParams<{ league?: string }>();
  return league ? <LeagueTable key={league} slug={league} /> : <LeaguePicker />;
}
