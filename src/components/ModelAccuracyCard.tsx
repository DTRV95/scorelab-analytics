import { Link } from "react-router-dom";
import {
  leitura,
  type AccuracyMarket,
  type AccuracySummary,
} from "@/lib/accuracySummary";

/**
 * Onde é que vale a pena apostar, na página que se abre primeiro.
 *
 * Isto esteve aqui a dizer outra coisa, e a dizê-la mal: trazia o Brier do
 * modelo, a curva de calibração e uma coluna de desvios com a margem ao
 * lado. Está tudo certo e não serve de nada a quem abre a aplicação para
 * decidir uma aposta — é o relatório de quem construiu o modelo, não a
 * resposta de quem o usa.
 *
 * As duas perguntas que se fazem a sério são estas, e são as duas que esta
 * secção responde, por esta ordem:
 *
 *   1. cantos ou golos? — onde é que o modelo é de confiança;
 *   2. o mais ou o menos? — de que lado da linha o jogo tem caído.
 *
 * Um aviso que está dentro do desenho e não se vê: comparar grupos pela
 * taxa de acerto é mentira. Os cantos saem 70% das vezes e o Resultado 33%,
 * e isso não diz que o modelo é melhor nos cantos — diz que um mercado com
 * três saídas acerta menos vezes do que um com duas, e o preço já sabe
 * disso. O que se compara é outra coisa: se o que ele DIZ bate certo com o
 * que SAI. Por isso cada linha tem duas barras e não uma, e a leitura é se
 * elas têm o mesmo tamanho.
 *
 * A margem continua lá, escondida no `leitura()`. Um desvio que cabe na
 * margem da própria amostra não é defeito nenhum, e sem isso um desvio de
 * nove pontos medido em cento e dez jogos passaria por descoberta. Quem lê a
 * página vê três estados — bate certo, falha, poucos jogos — e não vê a
 * conta, que é como deve ser.
 */

/** Três. A página do acerto tem os vinte e um. */
const NA_HOME = 3;

/** Uma percentagem inteira. As casas decimais aqui são ruído. */
function pct(valor: number): string {
  return `${Math.round(valor)}%`;
}

export function ModelAccuracyCard({
  summary,
  loading = false,
  failed = false,
  limit = NA_HOME,
}: {
  summary: AccuracySummary | null;
  loading?: boolean;
  failed?: boolean;
  /** Quantos mercados mostrar. Zero mostra todos. */
  limit?: number;
}) {
  /**
   * Mercados, e não grupos. A razão é aritmética e custou-me uma versão
   * inteira: a média de acertos de um conjunto COMPLETO de saídas anula-se
   * sempre. O Resultado conta Casa, Empate e Fora, que são as três saídas
   * do mesmo jogo e somam cem dos dois lados — logo a média dá 33,3% e
   * 33,3%, exactamente, por mau que o modelo fosse.
   */
  const mercados: AccuracyMarket[] = (summary?.groups ?? []).flatMap(
    (grupo) => grupo.markets,
  );

  /**
   * O ouro: os que mais entram, de entre aqueles em que o modelo acerta o
   * que promete.
   *
   * As duas metades da frase são as duas metades do problema, e sozinhas
   * nenhuma presta. Ordenar só por quantas vezes entrou põe no topo o
   * mercado mais COMUM — o "Mais de 1.5 Golos" entra em três de cada quatro
   * jogos e isso não é mérito nenhum do modelo, é um mercado barato cuja
   * odd já sabe disso. E listar só os calibrados sem os ordenar não responde
   * à pergunta de ninguém.
   *
   * Juntas dizem uma coisa útil: entra muito E o modelo sabe quanto.
   */
  const ouro = mercados
    .filter((m) => leitura(m) === "certo")
    .sort((a, b) => b.actual_pct - a.actual_pct);

  // Sem nenhum calibrado ainda, mostram-se os que há com a amostra à vista,
  // em vez de uma secção vazia que parece avaria.
  const candidatos = ouro.length > 0 ? ouro : mercados;
  const linhas = limit > 0 ? candidatos.slice(0, limit) : candidatos;
  const bastantes = ouro.length > 0;

  return (
    <section className="sl-sec">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">O ouro</h2>
        <Link
          to="/accuracy"
          className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
        >
          Ver mercados
        </Link>
      </div>

      <p className="sl-micro mb-2">
        Os mercados que mais entram, de entre aqueles em que o modelo acerta o
        que promete.
      </p>

      {loading ? (
        <div className="sl-card overflow-hidden">
          {[0, 1, 2].map((linha) => (
            <div
              key={linha}
              className={`flex items-center gap-3 px-4 py-3.5 ${
                linha > 0 ? "border-t border-border" : ""
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="sl-skeleton h-[15px] w-36" />
                <div className="sl-skeleton mt-1.5 h-[12px] w-28" />
              </div>
              <div className="sl-skeleton h-[26px] w-14 flex-none" />
            </div>
          ))}
        </div>
      ) : failed ? (
        <div className="sl-card px-4 py-6">
          <p className="sl-meta text-center">
            Não deu para ler o acerto do modelo. Volta daqui a pouco.
          </p>
        </div>
      ) : linhas.length === 0 ? (
        <div className="sl-card px-4 py-6">
          <p className="sl-meta text-center">
            Ainda não há épocas medidas. Isto aparece depois de o modelo
            conferir os jogos já jogados.
          </p>
        </div>
      ) : (
        <div className="sl-card overflow-hidden">
          {/* O cabeçalho das colunas.
              É o que faz isto ler-se como uma tabela e não como uma lista
              de cartões: duas grandezas na mesma coluna, encostadas à
              direita, com o nome por cima. Sem ele, "64%" e "62%" na mesma
              linha são dois números soltos. */}
          <div className="flex items-end gap-3 border-b border-border px-4 pb-1.5 pt-2.5">
            <span className="min-w-0 flex-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Mercado
            </span>
            <span className="w-[46px] flex-none text-right text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Modelo
            </span>
            <span className="w-[62px] flex-none text-right text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              Entrou
            </span>
          </div>

          {linhas.map((linha, index) => (
            <div
              key={linha.market}
              className={`flex items-center gap-3 px-4 py-3 ${
                index > 0 ? "border-t border-border" : ""
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
                  {linha.market}
                </p>
                <p className="sl-micro mt-0.5">
                  {linha.samples.toLocaleString("pt-PT")} jogos
                </p>
              </div>
              {/* O que o modelo disse, em corpo pequeno e cinzento: é a
                  referência, não a notícia. Sem ele ao lado, uma taxa de
                  entrada alta só quer dizer que o mercado é barato. */}
              <p className="font-mono-data w-[46px] flex-none text-right text-[14px] text-muted-foreground">
                {pct(linha.predicted_pct)}
              </p>
              <p className="sl-figure w-[62px] flex-none text-right text-[24px] leading-none text-foreground">
                {pct(linha.actual_pct)}
              </p>
            </div>
          ))}
        </div>
      )}

      {!loading && !failed && summary && linhas.length > 0 && (
        <p className="sl-micro mt-2">
          {bastantes
            ? "Entrou tantas vezes em "
            : "Ainda sem jogos que cheguem para filtrar. Em "}
          {summary.fixtures_scored.toLocaleString("pt-PT")} jogos de{" "}
          {summary.leagues_counted.length}{" "}
          {summary.leagues_counted.length === 1 ? "competição" : "competições"}
          {summary.seasons_counted.length > 1
            ? ` e ${summary.seasons_counted.length} épocas`
            : ""}
          .
        </p>
      )}
    </section>
  );
}
