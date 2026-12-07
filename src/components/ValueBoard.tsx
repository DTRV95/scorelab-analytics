import { Link } from "react-router-dom";
import { Barra } from "@/components/Barra";
import { MatchCrests } from "@/components/TeamCrest";
import { timeLabel } from "@/components/TodayMatches";
import type { ValueRow, ValueSnapshot } from "@/lib/valueBoard";

/**
 * Onde é que vale a pena apostar hoje.
 *
 * Esta é a secção que faltava, e a sua ausência estava escrita num
 * comentário do TopGames: a página mostrava as maiores probabilidades e
 * dizia, por baixo, que isso não são as melhores oportunidades — porque
 * uma probabilidade alta a um preço baixo não vale nada e a aplicação não
 * tinha ainda uma medida de valor que merecesse estar ali. Passa a ter.
 *
 * Duas barras por linha, a mesma primitiva do resto: o que o modelo dá
 * contra o que a casa paga, já sem a margem dela. A leitura é a diferença
 * de comprimento, e o número à direita é essa diferença em pontos.
 *
 * O que esta secção nunca faz, por mais vazia que fique: encher-se. Uma
 * lista de cinquenta linhas com meio ponto de vantagem cada é um convite a
 * apostar em ruído, e é o que quase toda a gente faz com uma ferramenta
 * destas. Quando nada passa a barra, diz que hoje não há nada — e diz
 * também quantos jogos conseguiu ver, porque uma lista vazia por mercado
 * eficiente e uma lista vazia por cegueira nossa lêem-se igual.
 */

/** Três. A página do valor tem o resto. */
const NA_HOME = 3;

function Linha({ row }: { row: ValueRow }) {
  const hora = row.kickoff ? timeLabel(new Date(row.kickoff)) : null;

  return (
    <Link
      to={`/match/${row.fixture_id}`}
      className="sl-tap block px-3 py-3 transition-colors hover:bg-[hsl(var(--card-hover))]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold leading-tight text-foreground">
            {row.market}
          </p>
          <p className="sl-micro mt-0.5 truncate">
            {row.league}
            {hora ? ` · ${hora}` : ""} ·{" "}
            <span className="font-mono-data font-semibold text-foreground">
              odd {row.odds.toFixed(2)}
            </span>
          </p>
        </div>
        <div className="flex-none text-right">
          <p className="sl-figure text-[20px] leading-none text-[hsl(var(--sl-intel))]">
            +{row.edge_lb_pp.toFixed(1)}
          </p>
          <p className="sl-micro mt-0.5">pontos</p>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <MatchCrests
          homeName={row.home_name}
          homeCrest={row.home_crest}
          homeTla={row.home_tla}
          awayName={row.away_name}
          awayCrest={row.away_crest}
          awayTla={row.away_tla}
        />
        <p className="min-w-0 truncate text-[13px] text-foreground">
          {row.home_name} — {row.away_name}
        </p>
      </div>

      <div className="mt-2 space-y-1.5">
        <Barra nome="modelo" valor={row.model_pct} cheia largura={48} />
        <Barra
          nome="a casa"
          valor={row.implied_pct}
          cheia={false}
          largura={48}
        />
      </div>

      {row.derived_price && (
        <p className="sl-micro mt-2">
          Este preço não foi cotado por ninguém: sai da soma dos outros.
        </p>
      )}
    </Link>
  );
}

export function ValueBoard({
  snapshot,
  loading = false,
  failed = false,
  limit = NA_HOME,
}: {
  snapshot: ValueSnapshot | null;
  loading?: boolean;
  failed?: boolean;
  /** Zero mostra todas. */
  limit?: number;
}) {
  const board = snapshot?.board ?? null;
  const todas = board?.rows ?? [];
  const linhas = limit > 0 ? todas.slice(0, limit) : todas;
  const escondidas = todas.length - linhas.length;

  return (
    <section className="sl-sec">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">Onde há valor hoje</h2>
        {limit > 0 && (
          <Link
            to="/valor"
            className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
          >
            Ver todas
          </Link>
        )}
      </div>

      <p className="sl-micro mb-2">
        O que o modelo dá contra o que a casa paga, já sem a margem dela. Só
        entra o que ainda tem vantagem na ponta pessimista da nossa própria
        margem de erro.
      </p>

      {loading ? (
        <div className="sl-card overflow-hidden">
          {[0, 1, 2].map((linha) => (
            <div
              key={linha}
              className={`px-3 py-3 ${linha > 0 ? "border-t border-border" : ""}`}
            >
              <div className="sl-skeleton h-[15px] w-32" />
              <div className="sl-skeleton mt-2 h-[13px] w-40" />
              <div className="sl-skeleton mt-2.5 h-2 w-full" />
              <div className="sl-skeleton mt-1.5 h-2 w-full" />
            </div>
          ))}
        </div>
      ) : failed ? (
        <div className="sl-card px-4 py-6">
          <p className="sl-meta text-center">
            Não deu para ler os preços. Volta daqui a pouco.
          </p>
        </div>
      ) : linhas.length === 0 ? (
        <div className="sl-card px-4 py-6">
          {/* O estado vazio é uma resposta, não uma falha. E vai acompanhado
              do que foi visto, porque "o mercado está eficiente hoje" e "só
              vimos dois jogos" não são a mesma notícia. */}
          <p className="sl-meta text-center">
            {board
              ? "Hoje nenhuma aposta passa a barra."
              : "Os preços de hoje ainda não foram recolhidos."}
          </p>
          <p className="sl-micro mt-1 text-center">
            {board
              ? `${board.fixtures_priced} de ${board.fixtures_total} jogos com preço`
              : "São recolhidos uma vez por dia, de manhã."}
          </p>
        </div>
      ) : (
        <div className="sl-card overflow-hidden">
          {linhas.map((row, index) => (
            <div
              key={`${row.fixture_id}-${row.market}`}
              className={index > 0 ? "border-t border-border" : ""}
            >
              <Linha row={row} />
            </div>
          ))}
        </div>
      )}

      {!loading && !failed && board && snapshot && linhas.length > 0 && (
        <p className="sl-micro mt-2">
          Preços das{" "}
          {new Date(snapshot.pricedAt).toLocaleTimeString("pt-PT", {
            hour: "2-digit",
            minute: "2-digit",
          })}{" "}
          · {board.fixtures_priced} de {board.fixtures_total} jogos com preço ·
          barra em {board.edge_lb_min_pp.toFixed(1)} pontos
          {escondidas > 0 ? ` · mais ${escondidas} em Ver todas` : ""}
        </p>
      )}
    </section>
  );
}
