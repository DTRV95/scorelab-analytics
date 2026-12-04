import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BarChart3,
  ChevronRight,
  Gauge,
  Globe,
  Percent,
  Trophy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { AppLayout } from "@/components/layout/AppLayout";
import { BankrollHero } from "@/components/BankrollHero";
import { HomeChallenges } from "@/components/HomeChallenges";
import { HomeInsights } from "@/components/HomeInsights";
import { HubHeader } from "@/components/HubHeader";
import { PlanInvites } from "@/components/PlanInvites";
import { HomeRivals } from "@/components/HomeRivals";
import { TopGames } from "@/components/TopGames";
import { MARKET_LABELS } from "@/components/ProbabilityBreakdown";
import { useAuth } from "@/contexts/AuthContext";
import { usePlanBoard } from "@/hooks/usePlanBoard";
import { homeInsights } from "@/lib/homeInsights";
import { canonicalMarket } from "@/lib/marketNames";
import { newsByPlan, planNews } from "@/lib/planNews";
import { rivalries } from "@/lib/rivals";
import { seenByPlan } from "@/lib/seenStore";
import { type PlanBet } from "@/lib/planStore";
import { loadBoard } from "@/lib/boardSource";
import { type BoardMatch } from "@/lib/probabilityBoardCache";
import { fadeUp, stagger } from "@/lib/motion";

/** Where else there is to go, for the pages nothing above leads to. */
const DOORS = [
  {
    to: "/desafios",
    icon: Trophy,
    title: "Desafios",
    detail: "Começar",
  },
  // Short on purpose: two to a row on a phone, and a title cut off mid-word
  // is a door with no sign on it.
  { to: "/ligas", icon: Globe, title: "Ligas", detail: "O que dão" },
  {
    to: "/accuracy",
    icon: Gauge,
    title: "Acerto",
    detail: "Do modelo",
  },
  {
    to: "/dashboard/analises",
    icon: BarChart3,
    // "Guardadas" was left over from when this page held saved analyses.
    // What it holds is every bet, by market, by price and by day.
    title: "Análises",
    detail: "Em detalhe",
  },
];

/**
 * As portas para o resto da aplicação.
 *
 * Um bloco dividido por fios: continuam a ser quatro sítios, não são quatro
 * objectos. O ícone perdeu o laranja — quatro ícones laranja numa grelha é
 * cor a decorar, e a cor da marca não é para apontar para links.
 */
function HomeDoors() {
  return (
    <div className="sl-card grid grid-cols-2 overflow-hidden">
      {DOORS.map((door, index) => (
        <Link
          key={door.to}
          to={door.to}
          className={cn(
            "sl-tap group flex min-h-[60px] items-center gap-3 px-4 py-3 transition-colors hover:bg-[hsl(var(--card-hover))]",
            index % 2 === 0 && "border-r border-border",
            index > 1 && "border-t border-border",
          )}
        >
          <door.icon
            className="h-[17px] w-[17px] flex-none text-muted-foreground"
            strokeWidth={1.9}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[14px] font-semibold text-foreground">
              {door.title}
            </span>
            <span className="sl-micro block truncate">{door.detail}</span>
          </span>
          <ChevronRight
            className="h-4 w-4 flex-none text-muted-foreground/60"
            strokeWidth={1.9}
          />
        </Link>
      ))}
    </div>
  );
}

/**
 * The page the app opens on.
 *
 * Built on what this app is actually used for: the challenges, the day's bet,
 * the games coming, and the record built out of the bets themselves. Every
 * block is a door to the page that holds the rest of it, so the home page is
 * a way in rather than a dead end.
 */
export default function Home() {
  const { user } = useAuth();
  // Read once for the whole app, so the figure here and the one in the bar at
  // the top of every page are the same figure rather than two answers to the
  // same question.
  const {
    board,
    bets,
    plans,
    members,
    allBets,
    funds,
    invites,
    looseBets,
    balance,
    started,
    reload,
  } = usePlanBoard();
  const [games, setGames] = useState<BoardMatch[]>([]);
  // O que o cabeçalho precisa para dizer o estado real do motor, em vez de um
  // ponto verde que está sempre aceso.
  const [boardState, setBoardState] = useState<{
    unavailable: string[];
    computedAt: number;
    loading: boolean;
    failed: boolean;
  }>({ unavailable: [], computedAt: 0, loading: true, failed: false });

  /**
   * Only what is still being played.
   *
   * This page answers "o que está a decorrer, e o que falta fazer hoje", and a
   * challenge given as over has no answer to either. It keeps everything it
   * had — in Desafios, on the shelf of finished ones — and stops being news,
   * a rival, a line on the bankroll and a euro in the total.
   */
  const running = useMemo(
    () => new Set(plans.filter((plan) => !plan.ended_at).map((plan) => plan.id)),
    [plans],
  );

  const livePlans = useMemo(
    () => plans.filter((plan) => running.has(plan.id)),
    [plans, running],
  );
  const liveMembers = useMemo(
    () => members.filter((entry) => running.has(entry.plan_id)),
    [members, running],
  );
  const liveAllBets = useMemo(
    () => allBets.filter((bet) => running.has(bet.planId)),
    [allBets, running],
  );
  const liveFunds = useMemo(
    () => funds.filter((entry) => running.has(entry.planId)),
    [funds, running],
  );
  const liveBets = useMemo(
    () => bets.filter((bet) => running.has(bet.planId)),
    [bets, running],
  );
  const liveStarted = useMemo(
    () =>
      liveMembers
        .filter((entry) => entry.user_id === user?.id)
        .reduce((sum, entry) => sum + Number(entry.starting_bankroll), 0),
    [liveMembers, user?.id],
  );

  // Read once per visit to this page. Leaving a challenge unmounts the home
  // page and coming back mounts it again, so a challenge opened a moment ago
  // has already stopped being news by the time this is read next.
  const since = useMemo(() => seenByPlan(user?.id ?? ""), [user?.id]);

  const news = useMemo(
    () =>
      planNews({
        userId: user?.id ?? "",
        members: liveMembers,
        bets: liveAllBets,
        funds: liveFunds,
        since,
      }),
    [user?.id, liveMembers, liveAllBets, liveFunds, since],
  );

  const rivals = useMemo(
    () => rivalries(user?.id ?? "", livePlans, liveMembers, liveAllBets, liveFunds),
    [user?.id, livePlans, liveMembers, liveAllBets, liveFunds],
  );

  const newsCounts = useMemo(() => newsByPlan(news), [news]);

  /** Bets placed and not yet settled, which no total can account for yet. */
  const openBets = useMemo(
    () => liveBets.filter((bet) => bet.status === "pending").length,
    [liveBets],
  );

  // What their own settled bets say, read off the record rather than stored.
  /**
   * The record is every bet, not only the ones still running.
   *
   * The money on this page is the challenges in play — a finished one holds
   * no money and belongs on its own shelf. But what somebody's betting says
   * about them does not stop being true when a challenge ends, and reading
   * only the live ones meant that whoever had just started a new challenge
   * saw a blank page with twenty-seven settled bets sitting behind it.
   */
  const settled = useMemo(
    () => bets.filter((bet) => bet.status !== "pending").length,
    [bets],
  );

  const insights = useMemo(
    () =>
      board
        ? homeInsights({
            bets,
            challenges: board.challenges,
            label: (market) =>
              MARKET_LABELS[market] ?? canonicalMarket(market),
          })
        : [],
    [board, bets],
  );

  /**
   * The board of games, from the copy the app already holds — or asked for.
   *
   * It used to only read the stored copy, to stay off the provider's ten
   * requests a minute. The effect was that somebody who opened the app and
   * went no further than Início never saw a single game: the copy is written
   * by the pages they had not opened. The request is the same one those pages
   * make, the answer is held for six hours at the server and stored here for
   * everything else, so asking once on arrival costs nothing anybody else was
   * going to spend.
   */
  useEffect(() => {
    let cancelled = false;
    // The stored copy, then the board last night's job left in the database,
    // and only then the engine.
    loadBoard(7, {
      // And if the job has rewritten the board since this browser last saw
      // it, the list here changes to match it instead of waiting out the
      // saved copy.
      onNewer: (board) => {
        if (cancelled) return;
        setGames(board.matches);
        setBoardState({
          unavailable: board.unavailable,
          computedAt: board.computedAt,
          loading: false,
          failed: false,
        });
      },
    })
      .then((data) => {
        if (cancelled) return;
        setGames(data.matches);
        setBoardState({
          unavailable: data.unavailable,
          computedAt: data.computedAt,
          loading: false,
          failed: false,
        });
      })
      .catch(() => {
        // Sem quadro não há números, e "Analisados 0 · Hoje 0" seria uma
        // mentira com ar de facto: zero quer dizer que não há, e aqui o que
        // houve foi um pedido que não respondeu. O cabeçalho passa a dizer
        // isso em vez de inventar zeros.
        if (!cancelled) {
          setBoardState((atual) => ({ ...atual, loading: false, failed: true }));
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AppLayout>
      <motion.div
        initial="hidden"
        animate="visible"
        variants={stagger}
        className="space-y-6"
      >
        {/* O nome da página passou a estar escrito. Estava em sr-only, com o
            argumento de que a barra de baixo já diz onde se está — mas isso
            vale para "Início" e não para o que esta página é. */}
        <motion.div variants={fadeUp}>
          <HubHeader
            matches={games}
            unavailable={boardState.unavailable}
            computedAt={boardState.computedAt}
            loading={boardState.loading}
            failed={boardState.failed}
          />
        </motion.div>

        {/* Antes de tudo o que é dele: alguém está à espera de uma resposta. */}
        {invites.length > 0 && (
          <motion.div variants={fadeUp}>
            <PlanInvites invites={invites} onAnswered={reload} />
          </motion.div>
        )}

        {/* Num ecrã grande isto deixa de ser uma coluna esticada: os jogos
            ficam com dois terços da largura e o que é desta pessoa — a
            banca, o que o modelo aprendeu com as apostas dela, os desafios —
            vai para a coluna da direita, que é onde o olho vai depois.
            Abaixo de xl volta a ser uma pilha, pela mesma ordem. */}
        <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(320px,1fr)] xl:items-start">
        {/* Os jogos primeiro, a banca depois. A página abria no dinheiro, e
            abrir no dinheiro é o que uma casa de apostas faz: isto é uma
            ferramenta de análise, e o que ela tem para dizer hoje são os
            jogos. O desempenho pessoal continua acima da dobra num
            telemóvel, logo a seguir. */}
        <motion.div variants={fadeUp} className="min-w-0">
          <TopGames
            board={games}
            loading={boardState.loading}
            failed={boardState.failed}
          />
        </motion.div>

        <div className="min-w-0 space-y-6">
        {board && (
          <motion.div variants={fadeUp}>
            <BankrollHero
              // O mesmo saldo que está na barra: tudo o que esta conta tem,
              // desafios terminados e apostas fora deles incluídos. Dois
              // números diferentes para a mesma pergunta, no mesmo ecrã, é o
              // que faz ninguém acreditar em nenhum dos dois.
              bankroll={balance.total}
              profit={balance.profit}
              // O dinheiro posto, com os depósitos dobrados no princípio da
              // linha: assim ela acaba onde o número acima diz, em vez de um
              // salto que ninguém ganhou a meio.
              startingBankroll={started + balance.added}
              bets={[...bets, ...looseBets]}
              challenges={balance.runningCount}
              finished={balance.finishedCount}
              openBets={openBets}
            />
          </motion.div>
        )}

        <motion.div variants={fadeUp}>
          <HomeInsights insights={insights} settled={settled} />
        </motion.div>

        {board && (
          <motion.div variants={fadeUp}>
            <HomeChallenges board={board} news={newsCounts} />
          </motion.div>
        )}

        {rivals.length > 0 && (
          <motion.div variants={fadeUp}>
            <HomeRivals rivalries={rivals} news={news} />
          </motion.div>
        )}

        <motion.div variants={fadeUp}>
          <HomeDoors />
        </motion.div>
        </div>
        </div>
      </motion.div>
    </AppLayout>
  );
}
