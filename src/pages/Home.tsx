import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { AppLayout } from "@/components/layout/AppLayout";
import { ModelAccuracyCard } from "@/components/ModelAccuracyCard";
import { ValueBoard } from "@/components/ValueBoard";
import { HomeChallenges } from "@/components/HomeChallenges";
import { HomeInsights } from "@/components/HomeInsights";
import { HubHeader } from "@/components/HubHeader";
import { PlanInvites } from "@/components/PlanInvites";
import { TopGames } from "@/components/TopGames";
import { MARKET_LABELS } from "@/components/ProbabilityBreakdown";
import { useAuth } from "@/contexts/AuthContext";
import { usePlanBoard } from "@/hooks/usePlanBoard";
import { homeInsights } from "@/lib/homeInsights";
import { canonicalMarket } from "@/lib/marketNames";
import { seenByPlan } from "@/lib/seenStore";
import { type PlanBet } from "@/lib/planStore";
import { loadBoard } from "@/lib/boardSource";
import { fetchValueBoard, type ValueBoard as Quadro } from "@/lib/valueBoard";
import {
  fetchAccuracySummary,
  type AccuracySummary,
} from "@/lib/accuracySummary";
import { type BoardMatch } from "@/lib/probabilityBoardCache";
import { fadeUp, stagger } from "@/lib/motion";

/**
 * As páginas que a barra de baixo não abre.
 *
 * Eram quatro cartões numa grelha, e dois deles — Desafios e Ligas — são
 * destinos que o polegar já tem a um toque: um atalho para onde a navegação
 * já leva é espaço gasto a dizer a mesma coisa duas vezes.
 *
 * Ficam os que num telemóvel não se alcançam de mais lado nenhum. A banca
 * abre-se do saldo no topo a partir de `sm`, mas num telemóvel o saldo não
 * está lá — por isso entra aqui.
 */
const DOORS = [
  { to: "/bankroll", title: "Banca" },
  { to: "/dashboard/analises", title: "Análises" },
  { to: "/accuracy", title: "Acerto do modelo" },
  { to: "/cantos", title: "Cantos" },
];

/**
 * As portas, em texto.
 *
 * Eram quatro cartões de sessenta pixels de altura numa grelha de dois por
 * dois: cento e vinte pixels de página para quatro links. São quatro links.
 */
function HomeDoors() {
  return (
    <nav
      aria-label="Outras páginas"
      className="flex flex-wrap gap-x-5 gap-y-2 border-t border-border pt-4"
    >
      {DOORS.map((door) => (
        <Link
          key={door.to}
          to={door.to}
          className="sl-tap text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          {door.title}
        </Link>
      ))}
    </nav>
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
   * Onde há valor hoje.
   *
   * Vem antes do acerto na página de propósito: o acerto é a prova de que
   * se pode confiar nisto, e a prova vem depois da afirmação, não antes.
   * Pedido à parte do acerto porque são coisas de ritmos diferentes — os
   * preços mudam durante o dia, o acerto muda uma vez por noite.
   */
  const [valor, setValor] = useState<{
    board: Quadro | null;
    loading: boolean;
    failed: boolean;
  }>({ board: null, loading: true, failed: false });

  useEffect(() => {
    const controlo = new AbortController();

    fetchValueBoard(controlo.signal)
      .then((board) => setValor({ board, loading: false, failed: false }))
      .catch((erro) => {
        if (controlo.signal.aborted) return;
        // Uma lista vazia por falta de preço não se mostra como "hoje não
        // há nada": são respostas diferentes e a segunda seria mentira.
        void erro;
        setValor({ board: null, loading: false, failed: true });
      });

    return () => controlo.abort();
  }, []);

  /**
   * O acerto do modelo, somado em todas as competições.
   *
   * É a resposta à pergunta que esta página passou a fazer. Vem de uma só
   * chamada porque o trabalho nocturno é que faz as contas caras: uma época
   * de uma liga é uma simulação por jogo, e onze ligas num pedido de
   * utilizador é uma página que não abre.
   */
  const [acerto, setAcerto] = useState<{
    summary: AccuracySummary | null;
    loading: boolean;
    failed: boolean;
  }>({ summary: null, loading: true, failed: false });

  useEffect(() => {
    const controlo = new AbortController();

    fetchAccuracySummary(controlo.signal)
      .then((summary) => setAcerto({ summary, loading: false, failed: false }))
      .catch((erro) => {
        if (controlo.signal.aborted) return;
        // Sem números não se inventam zeros: diz-se que não deu.
        void erro;
        setAcerto({ summary: null, loading: false, failed: true });
      });

    return () => controlo.abort();
  }, []);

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

  /**
   * O quadro é de ontem ou mais velho.
   *
   * Corre uma vez por noite. Vinte horas depois de ter corrido, já houve um
   * dia de jogos e de notícias que ele não viu — e as probabilidades que
   * está a mostrar são as de antes disso. Quem está a decidir onde apostar
   * tem de saber qual dos dois casos é.
   */
  const stale = useMemo(
    () =>
      boardState.computedAt > 0 &&
      Date.now() - boardState.computedAt > 20 * 60 * 60 * 1000,
    [boardState.computedAt],
  );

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
        <div className="min-w-0 space-y-6">
        <motion.div variants={fadeUp}>
          <ValueBoard
            board={valor.board}
            loading={valor.loading}
            failed={valor.failed}
          />
        </motion.div>

        <motion.div variants={fadeUp}>
          <ModelAccuracyCard
            summary={acerto.summary}
            loading={acerto.loading}
            failed={acerto.failed}
          />
        </motion.div>

        <motion.div variants={fadeUp}>
          <TopGames
            board={games}
            loading={boardState.loading}
            failed={boardState.failed}
            stale={stale}
          />
        </motion.div>
        </div>

        <div className="min-w-0 space-y-6">
        {/* A banca saiu daqui.
            Esta página passou a responder a "no que é que o modelo acerta", e
            o dinheiro desta pessoa é outra pergunta — continua no topo de
            todas as páginas e tem a sua própria, a Banca. Misturar as duas
            era o que fazia isto parecer uma aplicação de apostas em vez de
            uma de análise: uma boa calibração não é lucro, e lucro não valida
            um modelo. */}
        <motion.div variants={fadeUp}>
          <HomeInsights insights={insights} settled={settled} />
        </motion.div>

        {board && (
          <motion.div variants={fadeUp}>
            <HomeChallenges board={board} />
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
