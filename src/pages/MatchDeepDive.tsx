import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowLeft, Loader2 } from "lucide-react";
import { AppLayout } from "@/components/layout/AppLayout";
import { MARKET_LABELS, type ProbabilityMarket } from "@/components/ProbabilityBreakdown";
import { MatchScoreCharts } from "@/components/MatchScoreCharts";
import { MatchCrests } from "@/components/TeamCrest";
import { MatchSuggestion } from "@/components/MatchSuggestion";
import { Button } from "@/components/ui/button";
import { buildApiUrl } from "@/lib/apiConfig";
import { fetchBoardFromEngine, fetchBoardSnapshot } from "@/lib/boardSource";
import {
  hasScoreMatrix,
  readCachedBoard,
  writeCachedBoard,
  type BoardMatch,
} from "@/lib/probabilityBoardCache";
import { fadeUp, stagger } from "@/lib/motion";

const BOARD_DAYS = 7;
const CORNER_MARKETS = ["Mais de 8.5 Cantos", "Mais de 9.5 Cantos", "Mais de 10.5 Cantos"];
const GOAL_MARKETS = ["Mais de 2.5 Golos", "Menos de 2.5 Golos", "Mais de 3.5 Golos", "Menos de 3.5 Golos"];
const SHOWN_MARKETS = new Set(["Casa", "Empate", "Fora", ...CORNER_MARKETS, ...GOAL_MARKETS]);
const MARKET_GROUP_ORDER = ["Resultado", "Golos", "Ambas Marcam", "Cantos", "Combinados"];

function MarketBar({ label, market, showInterval = false }: { label: string; market?: ProbabilityMarket; showInterval?: boolean }) {
  return (
    <div>
      <div className="flex items-center gap-3 text-xs">
        <span className="w-24 shrink-0 text-foreground">{label}</span>
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div className="h-full rounded-full bg-[hsl(var(--sl-intel))]" style={{ width: `${market ? Math.max(0, Math.min(100, market.probabilidade_pct)) : 0}%` }} />
        </div>
        <span className="w-12 shrink-0 text-right font-mono-data font-bold text-[hsl(var(--sl-intel))]">{market ? `${market.probabilidade_pct.toFixed(1)}%` : "—"}</span>
      </div>
      {showInterval && market && <p className="mt-1 text-[11px] text-muted-foreground">Intervalo plausível: {market.min_pct.toFixed(0)}% – {market.max_pct.toFixed(0)}%</p>}
    </div>
  );
}

/** When the game is played, written out under its name. */
function kickoffLabel(kickoff: string | null) {
  if (!kickoff) return "";
  const date = new Date(kickoff);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-PT", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export default function MatchDeepDive() {
  const { fixtureId = "" } = useParams();
  const navigate = useNavigate();

  const [match, setMatch] = useState<BoardMatch | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(false);
  const [matrixRetry, setMatrixRetry] = useState(0);

  const numericId = Number(fixtureId);

  useEffect(() => {
    let cancelled = false;

    const findMatch = async (): Promise<BoardMatch | null> => {
      // The board this came from is already in hand; only a direct link or an
      // expired cache has to pay for the whole thing again.
      const cached = readCachedBoard(BOARD_DAYS);
      const hit = cached?.matches.find((item) => item.fixture_id === numericId);
      if (hit) return hit;

      const response = await fetch(
        buildApiUrl(`/data/probability-board?days=${BOARD_DAYS}`)
      );
      if (!response.ok) throw new Error(String(response.status));
      const data = await response.json();
      writeCachedBoard({
        days: BOARD_DAYS,
        matches: data.matches ?? [],
        unavailable: data.unavailable ?? [],
        skipped: data.skipped ?? 0,
      });
      return (
        (data.matches ?? []).find(
          (item: BoardMatch) => item.fixture_id === numericId
        ) ?? null
      );
    };

    setLoading(true);
    setError(null);
    setMatch(null);

    findMatch()
      .then((found) => {
        if (cancelled) return;
        if (!found) {
          setError("Este jogo já não está no quadro de probabilidades.");
          return;
        }
        setMatch(found);
      })
      .catch(() => {
        if (!cancelled) setError("Não foi possível carregar este jogo.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [numericId]);

  useEffect(() => {
    if (!match || match.fixture_id !== numericId) return;
    if (hasScoreMatrix(match.matriz_resultados)) {
      setMatrixLoading(false);
      return;
    }

    const controller = new AbortController();
    let cancelled = false;
    setMatrixLoading(true);
    const refresh = async () => {
      const cachedAt = readCachedBoard(BOARD_DAYS)?.computedAt ?? 0;
      const snapshot = await fetchBoardSnapshot(BOARD_DAYS);
      const savedMatch = snapshot?.matches.find((item) => item.fixture_id === numericId);
      if (snapshot && snapshot.computedAt >= cachedAt && savedMatch && hasScoreMatrix(savedMatch.matriz_resultados)) {
        return snapshot;
      }
      if (cancelled) return null;
      return fetchBoardFromEngine(BOARD_DAYS, controller.signal);
    };
    refresh()
      .then((fresh) => {
        if (!fresh) return;
        const updated = fresh.matches.find((item) => item.fixture_id === numericId);
        if (cancelled || !updated || !hasScoreMatrix(updated.matriz_resultados)) return;
        // Keep the entire forecast together: the matrix and markets must come
        // from the same calculation, not two different simulations.
        writeCachedBoard({
          days: BOARD_DAYS,
          matches: fresh.matches,
          unavailable: fresh.unavailable,
          skipped: fresh.skipped,
          computedAt: fresh.computedAt,
        });
        setMatch(updated);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setMatrixLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [match, numericId, matrixRetry]);

  if (loading) {
    return (
      <AppLayout>
        <p className="flex items-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> A carregar o jogo...
        </p>
      </AppLayout>
    );
  }

  if (error || !match) {
    return (
      <AppLayout>
        <div className="py-12 text-center">
          <p className="text-sm text-muted-foreground">{error}</p>
          <Button className="sl-btn-primary mt-4" onClick={() => navigate("/probability")}>
            Voltar às probabilidades
          </Button>
        </div>
      </AppLayout>
    );
  }

  const remainingMarkets = match.mercados.filter((item) => !SHOWN_MARKETS.has(item.mercado));
  const groupNames = [...new Set([...MARKET_GROUP_ORDER, ...remainingMarkets.map((item) => item.grupo)])];
  const marketGroups = groupNames.map((name) => ({
    name,
    markets: remainingMarkets.filter((item) => item.grupo === name).sort((a, b) => b.probabilidade_pct - a.probabilidade_pct),
  })).filter((group) => group.markets.length > 0);

  return (
    <AppLayout>
      <motion.div initial="hidden" animate="visible" variants={stagger} className="flex flex-col gap-3">
        <motion.div variants={fadeUp}>
          <Link
            to="/probability"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Probabilidades
          </Link>
        </motion.div>

        <motion.header variants={fadeUp} className="sl-board overflow-hidden px-5 py-5 sm:px-6 sm:py-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-300">
              {match.league}{match.kickoff ? ` · ${kickoffLabel(match.kickoff)}` : ""}
            </p>
            <span className="text-[11px] text-slate-300" title="Quanto histórico sustenta esta previsão">
              Amostra {match.amostra_label} · {match.amostra_pct.toFixed(0)}%
            </span>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <MatchCrests homeName={match.home_name} homeCrest={match.home_crest} homeTla={match.home_tla} awayName={match.away_name} awayCrest={match.away_crest} awayTla={match.away_tla} size={28} />
            <h1 className="min-w-0 text-xl font-bold leading-tight sm:text-2xl">
              {match.home_name} <span className="font-normal text-slate-400">vs</span> {match.away_name}
            </h1>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-white/15 pt-4 sm:grid-cols-4">
            <div><p className="font-mono-data text-2xl font-bold">{match.total_golos_esperados.toFixed(2)}</p><p className="mt-1 text-xs text-slate-300">Golos esperados</p></div>
            <div><p className="font-mono-data text-2xl font-bold">{match.total_cantos_esperados != null ? match.total_cantos_esperados.toFixed(2) : "—"}</p><p className="mt-1 text-xs text-slate-300">Cantos esperados</p></div>
            <div><p className="font-mono-data text-lg font-bold">{match.lambda_casa.toFixed(2)}</p><p className="mt-1 text-xs text-slate-300">Golos esperados · casa</p></div>
            <div><p className="font-mono-data text-lg font-bold">{match.lambda_fora.toFixed(2)}</p><p className="mt-1 text-xs text-slate-300">Golos esperados · fora</p></div>
          </div>
        </motion.header>

        <motion.div variants={fadeUp} className="grid items-start gap-3 lg:grid-cols-3">
          <section className="sl-card overflow-hidden" aria-labelledby="match-result-title">
            <div className="border-b border-border px-4 py-4 sm:px-5">
              <h2 id="match-result-title" className="text-base font-bold text-foreground">Probabilidades 1X2</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Probabilidades estimadas pelo modelo</p>
            </div>
            <div className="px-4 py-4 sm:px-5">
            {(["Casa", "Empate", "Fora"] as const).every((market) => match.mercados.some((item) => item.mercado === market)) && (
              <div className="flex h-2.5 overflow-hidden rounded-full" aria-hidden="true">
                {(["Casa", "Empate", "Fora"] as const).map((market, index) => {
                  const value = match.mercados.find((item) => item.mercado === market)?.probabilidade_pct ?? 0;
                  return <div key={market} className={["bg-[hsl(var(--sl-intel))]", "bg-slate-400", "bg-slate-700"][index]} style={{ flexGrow: Math.max(0, value), flexBasis: 0 }} />;
                })}
              </div>
            )}
            <div className="mt-4 grid grid-cols-3 gap-2">
              {[["Casa", match.home_name], ["Empate", "Empate"], ["Fora", match.away_name]].map(([market, label]) => {
                const result = match.mercados.find((item) => item.mercado === market);
                return <div key={market} className="min-w-0">
                  <p className="truncate text-xs text-muted-foreground" title={label}>{label}</p>
                  <p className="mt-1 font-mono-data text-lg font-bold text-foreground">{result ? `${result.probabilidade_pct.toFixed(1)}%` : "—"}</p>
                </div>;
              })}
            </div>
            </div>
          </section>
          <section className="sl-card overflow-hidden" aria-labelledby="match-corners-title">
            <div className="border-b border-border px-4 py-4 sm:px-5">
              <h2 id="match-corners-title" className="text-base font-bold text-foreground">Motor de cantos</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Probabilidades estimadas para o total de cantos</p>
            </div>
            <div className="px-4 py-4 sm:px-5">
              <div className="flex flex-col gap-3">
                {CORNER_MARKETS.map((market) => {
                  const result = match.mercados.find((item) => item.mercado === market);
                  return <MarketBar key={market} label={market.replace(" Cantos", "")} market={result} />;
                })}
              </div>
              {match.total_cantos_esperados == null && <p className="mt-3 text-xs text-muted-foreground">Dados de cantos indisponíveis para este jogo.</p>}
            </div>
          </section>
          <section className="sl-card overflow-hidden" aria-labelledby="match-goals-title">
            <div className="border-b border-border px-4 py-4 sm:px-5">
              <h2 id="match-goals-title" className="text-base font-bold text-foreground">Golos</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">Probabilidades de golos calculadas pelo modelo</p>
            </div>
            <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
              {GOAL_MARKETS.map((market) => {
                const result = match.mercados.find((item) => item.mercado === market);
                return <MarketBar key={market} label={market.replace(" Golos", "")} market={result} />;
              })}
            </div>
          </section>
          <section className="sl-card overflow-hidden lg:col-span-3">
            <div className="border-b border-border px-4 py-4 sm:px-5">
              <h2 className="text-base font-bold text-foreground">Todos os mercados</h2>
              <p className="mt-1 text-xs leading-5 text-muted-foreground">As restantes probabilidades, agrupadas por mercado</p>
            </div>
            <div className="grid gap-6 px-4 py-4 sm:px-5 lg:grid-cols-2">
              {marketGroups.length ? marketGroups.map((group) => (
                <div key={group.name} className="min-w-0">
                  <h3 className="text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">{group.name}</h3>
                  <div className="mt-3 space-y-3">
                    {group.markets.map((market) => <MarketBar key={market.mercado} label={MARKET_LABELS[market.mercado] ?? market.mercado} market={market} showInterval />)}
                  </div>
                </div>
              )) : <p className="text-xs text-muted-foreground">Não há outros mercados disponíveis para este jogo.</p>}
            </div>
          </section>
          <MatchScoreCharts match={match} loading={matrixLoading} onRetry={() => setMatrixRetry((value) => value + 1)} />
        </motion.div>

        <motion.div variants={fadeUp}>
          <MatchSuggestion match={match} />
        </motion.div>
      </motion.div>
    </AppLayout>
  );
}
