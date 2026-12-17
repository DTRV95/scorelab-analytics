import { useEffect, useState } from "react";
import { Cloud, Loader2, Star } from "lucide-react";
import { Link } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { TeamCrest } from "@/components/TeamCrest";
import { TeamFormMark } from "@/components/TeamFormMark";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { COVERED_LEAGUES } from "@/lib/boardLeagues";
import { fetchLeagueReport, type LeagueReport, type SeasonTeam } from "@/lib/leagueReport";

const DOMESTIC = COVERED_LEAGUES.filter((league) => league !== "Liga dos Campeões" && league !== "Campeonato da Europa");

function FormRun({ row }: { row: SeasonTeam }) {
  return <div className="flex items-center gap-1" aria-label={`Últimos ${row.form.played} jogos: ${row.form.run || "sem jogos"}; ${row.form.points} pontos`}>
    {row.form.run.split("").map((result, index) => <span key={index} aria-hidden="true" className={`flex size-5 items-center justify-center rounded text-[10px] font-bold ${result === "V" ? "bg-[hsl(var(--sl-green))] text-white" : result === "D" ? "bg-destructive text-destructive-foreground" : "bg-muted text-muted-foreground"}`}>{result}</span>)}
    {!row.form.run && <span className="text-muted-foreground">—</span>}
    <span className="ml-1 font-mono-data text-xs text-muted-foreground">{row.form.points} pts</span>
  </div>;
}

function dateLabel(value?: string | null) {
  if (!value) return "Data do último resultado indisponível";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Data do último resultado indisponível" : `Último resultado disponível: ${new Intl.DateTimeFormat("pt-PT", { day: "numeric", month: "short", year: "numeric" }).format(date)}`;
}

export default function Standings() {
  const [league, setLeague] = useState<string>(DOMESTIC[0]);
  const [data, setData] = useState<LeagueReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    setData(null);
    fetchLeagueReport(league).then((report) => {
      if (active) setData(report);
    }).catch(() => {
      if (active) setError(true);
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [league, retry]);

  const table = data?.table;
  return <AppLayout><div className="mx-auto flex max-w-6xl flex-col gap-5">
    <header className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
      <div><p className="text-xs font-semibold uppercase tracking-wider text-primary">Época atual</p><h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">Classificações</h1><p className="mt-2 text-sm text-muted-foreground">A posição na época e a forma recente, equipa a equipa.</p></div>
      <Link to="/apostas" className="text-xs font-semibold text-muted-foreground underline underline-offset-4">Histórico de apostas</Link>
    </header>

    <div className="sl-scroll-x -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:px-0" aria-label="Escolher competição">
      {DOMESTIC.map((name) => <button key={name} type="button" className="sl-chip sl-tap flex-none" data-active={league === name} aria-pressed={league === name} onClick={() => setLeague(name)}>{name}</button>)}
    </div>

    <section className="sl-card overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-4 sm:px-5">
        <div><h2 className="text-base font-bold">{league}</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">{data ? dateLabel(data.last_result_at) : "Classificação da época atual"}</p></div>
        {Array.isArray(table) && <span className="sl-pill sl-pill-muted">{table.reduce((sum, team) => sum + team.played, 0) / 2} jogos considerados</span>}
      </div>
      {loading && <p role="status" className="flex items-center gap-2 px-4 py-6 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> A ler os resultados da época...</p>}
      {!loading && error && <div role="alert" className="flex flex-col items-start gap-3 px-4 py-6"><p className="text-sm text-muted-foreground">Não foi possível carregar esta competição.</p><Button variant="outline" size="sm" onClick={() => setRetry((value) => value + 1)}>Tentar novamente</Button></div>}
      {!loading && !error && !Array.isArray(table) && <p className="px-4 py-6 text-sm text-muted-foreground">A tabela da época ainda não está disponível nesta versão da fonte de dados.</p>}
      {!loading && !error && Array.isArray(table) && table.length === 0 && <p className="px-4 py-6 text-sm text-muted-foreground">Ainda não existem equipas ou jogos disponíveis para esta época.</p>}
      {!loading && !error && Array.isArray(table) && table.length > 0 && <>
        <p className="px-4 pb-1 pt-3 text-xs text-muted-foreground sm:hidden">Desliza a tabela para ver todas as estatísticas.</p>
        <Table className="min-w-[760px]">
          <TableHeader><TableRow><TableHead className="sticky left-0 z-10 min-w-48 bg-card">Equipa</TableHead><TableHead className="text-right">Pts</TableHead><TableHead className="text-right">J</TableHead><TableHead>Últimos 5</TableHead><TableHead className="text-right">V</TableHead><TableHead className="text-right">E</TableHead><TableHead className="text-right">D</TableHead><TableHead className="text-right">GM</TableHead><TableHead className="text-right">GS</TableHead><TableHead className="text-right">DG</TableHead></TableRow></TableHeader>
          <TableBody>{table.map((row, index) => <TableRow key={row.team_id}>
            <TableCell className="sticky left-0 z-10 bg-card"><div className="flex items-center gap-2"><span className="w-5 text-right font-mono-data text-xs text-muted-foreground">{index + 1}</span><span className="relative inline-flex"><TeamCrest name={row.short_name || row.team} crest={row.crest} tla={row.tla} size={24} /><TeamFormMark team={row} /></span><span className="font-semibold">{row.short_name || row.team}</span></div></TableCell>
            <TableCell className="text-right font-mono-data font-bold">{row.points}</TableCell><TableCell className="text-right font-mono-data">{row.played}</TableCell><TableCell><FormRun row={row} /></TableCell><TableCell className="text-right font-mono-data">{row.won}</TableCell><TableCell className="text-right font-mono-data">{row.drawn}</TableCell><TableCell className="text-right font-mono-data">{row.lost}</TableCell><TableCell className="text-right font-mono-data">{row.scored}</TableCell><TableCell className="text-right font-mono-data">{row.conceded}</TableCell><TableCell className="text-right font-mono-data">{row.goal_difference > 0 ? `+${row.goal_difference}` : row.goal_difference}</TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </>}
      <div className="flex flex-col gap-2 border-t border-border px-4 py-4 text-xs leading-5 text-muted-foreground sm:px-5">
        <p className="flex items-start gap-2"><Star className="mt-0.5 size-3.5 flex-none fill-primary text-primary" /> Cinco melhores formas ou mais pontos nos últimos cinco jogos do que nos cinco anteriores.</p>
        <p className="flex items-start gap-2"><Cloud className="mt-0.5 size-3.5 flex-none" /> Cinco piores formas. A mesma equipa pode estar a melhorar e ainda assim pertencer às últimas cinco.</p>
        <p>Forma ordenada por pontos, diferença de golos e golos marcados nos últimos cinco jogos. Empates que atravessam o limite não recebem o símbolo de top ou fundo. São precisos pelo menos dez equipas com cinco jogos; para medir melhoria, cada equipa precisa de dez jogos.</p>
        <p>Tabela calculada a partir dos resultados disponíveis: não inclui eventuais penalizações ou critérios oficiais de desempate. V = vitórias, E = empates, D = derrotas, GM = golos marcados, GS = sofridos, DG = diferença.</p>
      </div>
    </section>
  </div></AppLayout>;
}
