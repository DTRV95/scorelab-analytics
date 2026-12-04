import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { MARKET_LABELS } from "@/components/ProbabilityBreakdown";
import { MatchCrests } from "@/components/TeamCrest";
import { timeLabel } from "@/components/TodayMatches";
import type { BoardMatch } from "@/lib/probabilityBoardCache";
import { topByDay } from "@/lib/topGames";

/**
 * Os jogos do dia, agrupados por competição.
 *
 * Era um painel azul com três cartões brancos lá dentro, cada um com a sua
 * sombra, o seu raio de 20px e um halo verde por trás da percentagem —
 * cartões dentro de um cartão dentro de uma cor. E eram três jogos, o que
 * responde a "em que aposto" mas não a "o que há hoje", que é a primeira
 * pergunta de quem abre a aplicação.
 *
 * Agora é uma superfície branca com linhas separadas por fios, como uma
 * aplicação de resultados: a competição e a hora por cima, as equipas, e a
 * probabilidade a azul à direita. O grupo de cada competição tem o nome uma
 * vez, em vez de o repetir em cada linha.
 *
 * A ordem dentro de um grupo é por convicção do modelo, e os grupos entram
 * pela ordem do seu jogo mais forte — a hora de início não é uma conclusão.
 */

/**
 * Uma linha: um jogo.
 *
 * Sem o enchimento proporcional que a página dos jogos tem. Lá, a lista é
 * longa e o enchimento deixa-a ler de uma vez; aqui são sete linhas e o que
 * ele fazia era pintar as sete de azul — uma superfície colorida onde o
 * desenho pede uma linha branca com um número azul.
 */
function GameRow({ match }: { match: BoardMatch }) {
  const pct = Math.round(match.headline_pct);

  return (
    <Link
      to={`/match/${match.fixture_id}`}
      className="sl-tap flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[hsl(var(--card-hover))]"
    >
      <MatchCrests
        homeName={match.home_name}
        homeCrest={match.home_crest}
        homeTla={match.home_tla}
        awayName={match.away_name}
        awayCrest={match.away_crest}
        awayTla={match.away_tla}
        size={22}
      />

      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
          {match.home_name}
        </p>
        <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
          {match.away_name}
        </p>
        <p className="sl-micro mt-1 truncate">
          {MARKET_LABELS[match.headline_market] ?? match.headline_market}
        </p>
      </div>

      <div className="flex-none text-right">
        {/* Azul, sempre. É a probabilidade que o modelo dá a este mercado,
            não um resultado — e um número alto a verde dizia ao olho que o
            jogo já tinha ganho. */}
        <p className="sl-figure text-[26px] leading-none text-[hsl(var(--sl-intel))]">
          {pct}
          <span className="text-[16px]">%</span>
        </p>
        <p className="sl-micro mt-1">Probabilidade</p>
      </div>

      <ChevronRight
        className="h-4 w-4 flex-none text-muted-foreground/60"
        strokeWidth={1.9}
      />
    </Link>
  );
}

/** Três linhas com a forma das que vêm a caminho. */
function Skeleton() {
  return (
    <div className="sl-card overflow-hidden">
      {[0, 1, 2].map((linha) => (
        <div
          key={linha}
          className={`flex items-center gap-3 px-4 py-3 ${
            linha > 0 ? "border-t border-border" : ""
          }`}
        >
          <div className="sl-skeleton h-[22px] w-[47px] rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="sl-skeleton h-[15px] w-1/2" />
            <div className="sl-skeleton h-[15px] w-2/5" />
          </div>
          <div className="sl-skeleton h-6 w-12" />
        </div>
      ))}
    </div>
  );
}

/** Nada para mostrar, e porquê. Um espaço vazio não é uma resposta. */
function Nada({ texto }: { texto: string }) {
  return (
    <div className="sl-card px-4 py-8 text-center">
      <p className="sl-meta">{texto}</p>
    </div>
  );
}

export function TopGames({
  board,
  title = "Jogos de hoje",
  loading = false,
  failed = false,
}: {
  board: BoardMatch[];
  /**
   * O nome da secção. No Início são "Jogos de hoje", que é o que a página
   * inicial tem para dizer; dentro de um desafio são "Os mais prováveis",
   * porque lá a pergunta já não é o que há hoje mas em que apostar.
   */
  title?: string;
  /** O quadro vem a caminho. */
  loading?: boolean;
  /** O quadro não chegou, que é diferente de não haver jogos. */
  failed?: boolean;
}) {
  const days = useMemo(() => topByDay(board), [board]);
  const [active, setActive] = useState(0);

  // A secção desaparecia inteira quando não havia jogos — a carregar, sem
  // jogos, ou com a fonte em baixo, davam todos o mesmo ecrã: nenhum. Três
  // coisas diferentes que a página tem de saber dizer separadamente.
  if (loading || failed || days.length === 0) {
    return (
      <section className="sl-sec">
        <h2 className="sl-sec-title mb-3">{title}</h2>
        {loading ? (
          <Skeleton />
        ) : (
          <Nada
            texto={
              failed
                ? "Não deu para ler o quadro de jogos. Volta daqui a pouco."
                : "Não há jogos nas competições cobertas nos próximos dias."
            }
          />
        )}
      </section>
    );
  }

  const day = days[Math.min(active, days.length - 1)];

  // Por competição, e as competições pela ordem do seu jogo mais forte. O
  // Map guarda a ordem de inserção, e os jogos já chegam ordenados por
  // convicção — logo a primeira vez que uma competição aparece é com o seu
  // melhor jogo, e é essa a posição que fica.
  const groups = new Map<string, BoardMatch[]>();
  for (const match of day.items) {
    const atual = groups.get(match.league);
    if (atual) atual.push(match);
    else groups.set(match.league, [match]);
  }

  return (
    <section className="sl-sec">
      <div className="mb-3 flex items-end justify-between gap-3">
        <h2 className="sl-sec-title">{title}</h2>
        <div className="flex items-baseline gap-3">
          <span className="sl-micro">
            {day.total} {day.total === 1 ? "jogo" : "jogos"}
          </span>
          <Link
            to="/probability"
            className="sl-tap text-[13px] font-medium text-[hsl(var(--sl-intel))]"
          >
            Ver todos
          </Link>
        </div>
      </div>

      {/* Os mesmos dias que a página dos jogos, pela mesma ordem, para as
          duas páginas nunca estarem um toque desencontradas. */}
      {days.length > 1 && (
        <div className="sl-scroll-x mb-3 flex gap-2 overflow-x-auto">
          {days.map((option, index) => (
            <button
              key={option.long}
              type="button"
              onClick={() => setActive(index)}
              data-active={index === Math.min(active, days.length - 1)}
              className="sl-chip sl-tap flex-none capitalize"
            >
              {option.short}
            </button>
          ))}
        </div>
      )}

      <div className="sl-card overflow-hidden">
        {[...groups.entries()].map(([league, matches], index) => (
          <div key={league}>
            <div
              className={`bg-[hsl(var(--sl-surface))] px-4 py-2 ${
                index > 0 ? "border-t border-border" : ""
              }`}
            >
              <p className="sl-micro font-semibold text-foreground">{league}</p>
            </div>
            {matches.map((match, row) => (
              <div
                key={match.fixture_id}
                className={row > 0 ? "border-t border-border" : ""}
              >
                <GameRow match={match} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
