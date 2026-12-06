import { Link } from "react-router-dom";
import { Barra } from "@/components/Barra";
import {
  leitura,
  leituraCor,
  leituraLabel,
  type AccuracyMarket,
  type AccuracyPair,
  type AccuracyRow,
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

/** Quatro mercados. A página do acerto tem os vinte e um. */
const NA_HOME = 4;

/** Quantas linhas de "mais ou menos" cabem numa página que é um resumo. */
const PARES_NA_HOME = 2;

/** Uma percentagem inteira. As casas decimais aqui são ruído. */
function pct(valor: number): string {
  return `${Math.round(valor)}%`;
}

/**
 * Duas barras: o que o modelo diz, e o que saiu.
 *
 * A leitura é o tamanho de uma contra a outra, e mais nada. Iguais, acertou;
 * a de baixo mais curta, prometeu a mais. Não é preciso saber o que é uma
 * margem de erro para ver isso.
 */
/** O que o modelo disse contra o que saiu. A leitura é a diferença de tamanho. */
function DizSaiu({ row }: { row: AccuracyRow }) {
  return (
    <div className="mt-2 space-y-1.5">
      <Barra nome="diz" valor={row.predicted_pct} cheia={false} />
      <Barra nome="saiu" valor={row.actual_pct} cheia />
    </div>
  );
}

/**
 * Os dois lados de uma linha.
 *
 * Um sai sempre que o outro não sai, por isso os dois somam cem e a barra
 * mede o lado "mais": o "menos" é o que sobra, e vai na coluna da direita.
 * É o mesmo desenho do bloco de cima, de propósito — uma secção com dois
 * desenhos de barra obriga a aprender duas vezes.
 */
function DoisLados({ par }: { par: AccuracyPair }) {
  const estado = leitura(par.mais);
  const lado =
    estado === "poucos"
      ? null
      : par.mais.gap_pp > 0
        ? "mais"
        : par.mais.gap_pp < 0
          ? "menos"
          : null;

  // Arredondar cada lado por sua conta dava 71 e 30, que a quem lê é um erro
  // de contas. O lado direito é o que sobra do esquerdo.
  const sobra = (valor: number) => 100 - Math.round(valor);

  return (
    <div className="px-3 py-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-[14px] font-semibold text-foreground">{par.linha}</p>
        <p className="sl-micro flex-none">
          {par.mais.samples.toLocaleString("pt-PT")} jogos
        </p>
      </div>

      {/* Que coluna é qual. Uma vez, por cima dos números. */}
      <div className="mb-1 flex items-center gap-2">
        <span className="w-[30px] flex-none" />
        <span className="min-w-0 flex-1" />
        <span className="sl-micro w-[38px] flex-none text-right">mais</span>
        <span className="sl-micro w-[36px] flex-none text-right">menos</span>
      </div>

      <div className="space-y-1.5">
        <Barra
          nome="diz"
          valor={par.mais.predicted_pct}
          cheia={false}
          direita={sobra(par.mais.predicted_pct)}
        />
        <Barra
          nome="saiu"
          valor={par.mais.actual_pct}
          cheia
          direita={sobra(par.mais.actual_pct)}
        />
      </div>

      {/* A frase. Uma, curta, e só quando os números a sustentam. */}
      <p className={`mt-2 text-[13px] font-medium ${leituraCor(estado)}`}>
        {estado === "poucos"
          ? "Ainda poucos jogos para dizer de que lado."
          : lado === "menos"
            ? "O menos tem saído mais vezes do que o modelo diz."
            : lado === "mais"
              ? "O mais tem saído mais vezes do que o modelo diz."
              : "O modelo acerta nos dois lados."}
      </p>
    </div>
  );
}

/** Uma célula da faixa Midnight. */
function Cabeca({
  rotulo,
  valor,
  nota,
}: {
  rotulo: string;
  valor: string;
  nota: string;
}) {
  return (
    <div className="min-w-0 px-3 py-3 first:pl-4 last:pr-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/55">
        {rotulo}
      </p>
      {/* Duas linhas, sem cortar. O valor era um nome de grupo — "Cantos" —
          e passou a ser um nome de mercado, que é "Mais de 3.5 Golos" e não
          cabe em meia largura de telemóvel. Um nome cortado não é resposta. */}
      <p className="sl-figure mt-1 text-[17px] leading-[1.15]">{valor}</p>
      <p className="mt-1.5 truncate text-[11px] leading-tight text-white/55">
        {nota}
      </p>
    </div>
  );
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
   * 33,3%, exactamente, por mau que o modelo fosse. Os Cantos davam 50/50
   * pela mesma razão, com o "mais" e o "menos" de cada linha a contar.
   *
   * Um mercado sozinho nunca se anula. E é também o que alguém aposta: nunca
   * ninguém apostou num grupo.
   */
  const mercados: AccuracyMarket[] = (summary?.groups ?? []).flatMap(
    (grupo) => grupo.markets,
  );

  // Primeiro o que não bate certo, que é a notícia; depois o resto, pelo
  // tamanho da amostra; e por fim o que ainda não tem jogos que cheguem.
  const ordenados = [...mercados].sort((a, b) => {
    const pesoA = leitura(a) === "poucos" ? 2 : leitura(a) === "certo" ? 1 : 0;
    const pesoB = leitura(b) === "poucos" ? 2 : leitura(b) === "certo" ? 1 : 0;
    if (pesoA !== pesoB) return pesoA - pesoB;
    if (pesoA === 0) return Math.abs(b.gap_pp) - Math.abs(a.gap_pp);
    return b.samples - a.samples;
  });

  const linhas = limit > 0 ? ordenados.slice(0, limit) : ordenados;
  const escondidos = ordenados.length - linhas.length;

  // O melhor e o pior, e só entre os que já têm jogos que cheguem. Nomear um
  // "pior" com base em quarenta jogos seria inventar um culpado.
  const julgados = ordenados.filter((m) => leitura(m) !== "poucos");
  const certeiro = [...julgados].sort(
    (a, b) => Math.abs(a.gap_pp) - Math.abs(b.gap_pp),
  )[0];
  const cuidado = julgados
    .filter((m) => leitura(m) !== "certo")
    .sort((a, b) => Math.abs(b.gap_pp) - Math.abs(a.gap_pp))[0];

  /** "diz 44 · saiu 39" — a prova por baixo do nome, sem uma palavra. */
  const prova = (linha: AccuracyMarket) =>
    `diz ${pct(linha.predicted_pct)} · saiu ${pct(linha.actual_pct)}`;

  const pares = (summary?.pairs ?? []).slice(0, PARES_NA_HOME);

  return (
    <section className="sl-sec">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">Onde o modelo é de confiança</h2>
        <Link
          to="/accuracy"
          className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
        >
          Ver mercados
        </Link>
      </div>

      <p className="sl-micro mb-2">
        Cada jogo já jogado foi reprevisto antes do próprio apito e conferido
        contra o resultado. A barra lavada é o que o modelo diz; a cheia é o
        que saiu.
      </p>

      {loading ? (
        <>
          <div className="sl-board grid grid-cols-2">
            {[0, 1].map((coluna) => (
              <div key={coluna} className="px-3 py-3 first:pl-4 last:pr-4">
                <div className="sl-skeleton h-[11px] w-20 bg-white/15" />
                <div className="sl-skeleton mt-2 h-[18px] w-16 bg-white/15" />
                <div className="sl-skeleton mt-2 h-[11px] w-24 bg-white/15" />
              </div>
            ))}
          </div>
          <div className="sl-card mt-2 overflow-hidden">
            {[0, 1, 2].map((linha) => (
              <div
                key={linha}
                className={`px-3 py-3 ${linha > 0 ? "border-t border-border" : ""}`}
              >
                <div className="sl-skeleton h-[15px] w-24" />
                <div className="sl-skeleton mt-2.5 h-2 w-full" />
                <div className="sl-skeleton mt-1.5 h-2 w-full" />
              </div>
            ))}
          </div>
        </>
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
        <>
          {/* A resposta à pergunta, antes de qualquer gráfico. */}
          {summary && julgados.length > 0 && (
            <div className="sl-board grid grid-cols-2 divide-x divide-white/10">
              <Cabeca
                rotulo="Mais certeiro"
                valor={certeiro ? certeiro.market : "—"}
                nota={certeiro ? prova(certeiro) : ""}
              />
              <Cabeca
                rotulo="Com cuidado"
                valor={cuidado ? cuidado.market : "Nenhum"}
                nota={cuidado ? prova(cuidado) : "todos batem certo"}
              />
            </div>
          )}

          {/* Cantos ou golos. Duas barras por grupo: a leitura é se têm o
              mesmo tamanho, não qual é a maior. */}
          <div className="sl-card mt-2 overflow-hidden">
            {linhas.map((linha, index) => {
              const estado = leitura(linha);
              return (
                <div
                  key={linha.market}
                  className={`px-3 py-3 ${index > 0 ? "border-t border-border" : ""}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="min-w-0 text-[15px] font-semibold text-foreground">
                      {linha.market}
                    </p>
                    <p
                      className={`flex-none text-[13px] font-medium ${leituraCor(estado)}`}
                    >
                      {leituraLabel(estado)}
                    </p>
                  </div>
                  <DizSaiu row={linha} />
                </div>
              );
            })}
          </div>

          {/* O mais ou o menos. */}
          {pares.length > 0 && (
            <>
              <h3 className="sl-sec-title mt-4 text-[16px]">
                O mais ou o menos?
              </h3>
              <p className="sl-micro mb-1 mt-0.5">
                A barra mede o <strong className="font-semibold">mais</strong>;
                o <strong className="font-semibold">menos</strong> é o que
                sobra.
              </p>
              <div className="sl-card overflow-hidden">
                {pares.map((par, index) => (
                  <div
                    key={par.linha}
                    className={index > 0 ? "border-t border-border" : ""}
                  >
                    <DoisLados par={par} />
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}

      {!loading && !failed && summary && linhas.length > 0 && (
        <p className="sl-micro mt-2">
          {summary.fixtures_scored.toLocaleString("pt-PT")} jogos em{" "}
          {summary.leagues_counted.length}{" "}
          {summary.leagues_counted.length === 1 ? "competição" : "competições"}
          {summary.seasons_counted.length > 1
            ? ` e ${summary.seasons_counted.length} épocas`
            : ""}
          {escondidos > 0 ? ` · mais ${escondidos} em Ver mercados` : ""}
          {summary.leagues_missing.length > 0
            ? ` · ainda sem ${summary.leagues_missing.join(", ")}`
            : ""}
        </p>
      )}
    </section>
  );
}
