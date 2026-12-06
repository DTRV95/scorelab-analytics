import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { MARKET_LABELS } from "@/components/ProbabilityBreakdown";
import { MatchCrests } from "@/components/TeamCrest";
import { timeLabel } from "@/components/TodayMatches";
import type { BoardMatch } from "@/lib/probabilityBoardCache";
import { topByDay } from "@/lib/topGames";

/** Três. A página dos jogos tem o resto. */
const NA_HOME = 3;

/**
 * Os jogos do dia, na página inicial.
 *
 * Três, numa superfície só, separados por fios. Eram oito agrupados por
 * competição, com uma faixa cinzenta por cima de cada grupo: num telemóvel
 * isso dava sete faixas e oito linhas para uma secção que é um resumo. A
 * competição passou para dentro da linha, onde ocupa meia palavra.
 *
 * O critério está escrito por cima e não implícito: estas são as MAIORES
 * PROBABILIDADES, que não é o mesmo que as melhores oportunidades. Uma
 * probabilidade alta a um preço baixo não vale nada. Essa outra pergunta —
 * onde é que o preço está errado — tem agora a sua própria secção, que vive
 * acima desta na página inicial; aqui continua a dizer-se o que se está
 * mesmo a ordenar, que é a probabilidade.
 */
function GameRow({ match }: { match: BoardMatch }) {
  const pct = Math.round(match.headline_pct);
  const hora = match.kickoff ? timeLabel(new Date(match.kickoff)) : null;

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

      />

      <div className="min-w-0 flex-1">
        {/* A competição e a hora numa linha de metadados, por cima dos
            nomes: é o que uma aplicação de resultados faz, e custa uma
            linha de 12px em vez de uma faixa de trinta pixels por grupo. */}
        <p className="sl-micro truncate">
          {match.league}
          {hora ? ` · ${hora}` : ""}
        </p>
        <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
          {match.home_name}
        </p>
        <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
          {match.away_name}
        </p>
        <p className="sl-micro mt-0.5 truncate">
          {MARKET_LABELS[match.headline_market] ?? match.headline_market}
        </p>
      </div>

      <div className="flex-none text-right">
        {/* Azul, sempre: é a probabilidade que o modelo dá a este mercado,
            não um resultado. */}
        <p className="sl-figure text-[26px] leading-none text-[hsl(var(--sl-intel))]">
          {pct}
          <span className="text-[16px]">%</span>
        </p>
      </div>

      {/* A seta esconde-se nos ecrãs mais estreitos. A linha inteira é um
          link e a seta não acrescenta nada que o toque não diga — mas ocupa
          vinte e oito pixels, que a 320px são a diferença entre "Casa ou
          Empate (1X)" escrito e "Casa ou Empa…". */}
      <ChevronRight
        className="hidden h-4 w-4 flex-none text-muted-foreground/60 min-[360px]:block"
        strokeWidth={1.9}
      />
    </Link>
  );
}

/** Linhas com a forma das que vêm a caminho. */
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
          <div className="sl-skeleton h-6 w-[51px] rounded-full" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="sl-skeleton h-3 w-1/3" />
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
    <div className="sl-card px-4 py-6">
      <p className="sl-meta text-center">{texto}</p>
    </div>
  );
}

export function TopGames({
  board,
  title = "Jogos de hoje",
  limit = NA_HOME,
  loading = false,
  failed = false,
  stale = false,
}: {
  board: BoardMatch[];
  /**
   * O nome da secção. No Início são "Jogos de hoje", que é o que a página
   * inicial tem para dizer; dentro de um desafio são "Os mais prováveis",
   * porque lá a pergunta já não é o que há hoje mas em que apostar.
   */
  title?: string;
  /** Quantos mostrar. Três na página inicial. */
  limit?: number;
  /** O quadro vem a caminho. */
  loading?: boolean;
  /** O quadro não chegou, que é diferente de não haver jogos. */
  failed?: boolean;
  /** O quadro chegou, mas é de ontem ou mais velho. */
  stale?: boolean;
}) {
  const days = useMemo(() => topByDay(board, limit), [board, limit]);
  const [active, setActive] = useState(0);

  const dia = days.length > 0 ? days[Math.min(active, days.length - 1)] : null;

  return (
    <section className="sl-sec">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">{title}</h2>
        <Link
          to="/probability"
          className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
        >
          Ver todos os jogos
        </Link>
      </div>

      {/* O critério, dito. Sem isto, três percentagens grandes numa página
          inicial lêem-se como "as três melhores apostas de hoje", que é uma
          coisa que o modelo não disse: uma probabilidade alta a um preço
          baixo não vale nada, e a aplicação ainda não tem uma medida de
          valor contra o preço que mereça estar aqui. */}
      <p className="sl-micro mb-3">
        {limit <= 3 ? "As três maiores" : "As maiores"} probabilidades do dia —
        não necessariamente as melhores oportunidades de valor.
        {dia && dia.total > limit ? ` De ${dia.total} jogos.` : ""}
      </p>

      {/* Os mesmos dias que a página dos jogos, pela mesma ordem, para as
          duas páginas nunca estarem um toque desencontradas. */}
      {!loading && !failed && days.length > 1 && (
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

      {loading ? (
        <Skeleton />
      ) : failed ? (
        <Nada texto="Não deu para ler o quadro de jogos. Volta daqui a pouco." />
      ) : !dia ? (
        <Nada texto="Não há jogos nas competições cobertas nos próximos dias." />
      ) : (
        <div className="sl-card overflow-hidden">
          {dia.items.map((match, index) => (
            <div
              key={match.fixture_id}
              className={index > 0 ? "border-t border-border" : ""}
            >
              <GameRow match={match} />
            </div>
          ))}
        </div>
      )}

      {/* O quadro é calculado uma vez por noite. Quando a última vez foi há
          mais de um dia, as probabilidades podem já não contar com o que
          aconteceu entretanto — e isso tem de se ver. */}
      {stale && !loading && !failed && (
        <p className="sl-micro mt-2 text-[hsl(32_90%_36%)] dark:text-[hsl(var(--warning))]">
          O modelo ainda não correu hoje. Estas probabilidades são da última
          vez que correu.
        </p>
      )}
    </section>
  );
}
