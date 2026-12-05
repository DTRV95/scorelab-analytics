import { Link } from "react-router-dom";
import {
  leitura,
  leituraCor,
  leituraLabel,
  type AccuracyGroup,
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

/** Os três que alguém aposta. Os Combinados ficam no detalhe. */
const NA_HOME = ["Cantos", "Golos", "Resultado"];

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
function DizSaiu({ row }: { row: AccuracyRow }) {
  const linhas = [
    { nome: "diz", valor: row.predicted_pct, cor: "hsl(var(--sl-intel))" },
    { nome: "saiu", valor: row.actual_pct, cor: "hsl(var(--primary))" },
  ];

  return (
    <div className="mt-2 space-y-1.5">
      {linhas.map((linha) => (
        <div key={linha.nome} className="flex items-center gap-2">
          <span className="sl-micro w-[30px] flex-none">{linha.nome}</span>
          <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(1, Math.min(100, linha.valor))}%`,
                background: linha.cor,
              }}
            />
          </div>
          <span className="font-mono-data w-[38px] flex-none text-right text-[14px] font-semibold text-foreground">
            {pct(linha.valor)}
          </span>
        </div>
      ))}
    </div>
  );
}

/**
 * Os dois lados de uma linha, numa barra só.
 *
 * Um lado sai sempre que o outro não sai, e por isso os dois somam cem: uma
 * barra partida em dois diz isso sozinha. A de cima é onde o modelo pôs a
 * divisória; a de baixo é onde ela caiu mesmo. Quando a divisória de baixo
 * está mais à esquerda, o lado direito saiu mais vezes do que o prometido —
 * e é esse o lado onde o jogo tem andado a cair.
 */
function DoisLados({ par }: { par: AccuracyPair }) {
  const estado = leitura(par.mais);
  const vencedor =
    estado === "poucos"
      ? null
      : par.mais.gap_pp > 0
        ? "mais"
        : par.mais.gap_pp < 0
          ? "menos"
          : null;

  /**
   * Uma linha da comparacao.
   *
   * A cor diz de que LINHA se trata — azul o que o modelo diz, laranja o que
   * saiu — e e a mesma linguagem do bloco de cima. O lado distingue-se pelo
   * tom, cheio a esquerda e lavado a direita, e nao por outra cor: duas
   * cores com dois significados na mesma seccao e uma lingua com duas
   * gramaticas.
   */
  const barra = (nome: string, bruto: number, token: string) => {
    // Os dois lados tem de somar cem. Arredondar cada um por sua conta da
    // 71 e 30, que a quem le e um erro de contas — e o lado direito e, por
    // definicao, o que sobra do esquerdo.
    const esquerda = Math.round(bruto);
    const direita = 100 - esquerda;

    return (
    <div className="flex items-center gap-2">
      <span className="sl-micro w-[30px] flex-none">{nome}</span>
      <div className="flex h-5 min-w-0 flex-1 overflow-hidden rounded-[4px]">
        <div
          className="flex items-center justify-start pl-1.5"
          style={{
            width: `${Math.max(8, Math.min(92, esquerda))}%`,
            background: `hsl(var(${token}))`,
          }}
        >
          <span className="font-mono-data text-[11px] font-semibold text-white">
            {esquerda}%
          </span>
        </div>
        <div
          className="flex flex-1 items-center justify-end pr-1.5"
          style={{ background: `hsl(var(${token}) / 0.22)` }}
        >
          <span className="font-mono-data text-[11px] font-semibold text-foreground">
            {direita}%
          </span>
        </div>
      </div>
    </div>
    );
  };

  return (
    <div className="px-3 py-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-[14px] font-semibold text-foreground">{par.linha}</p>
        <p className="sl-micro flex-none">
          {par.mais.samples.toLocaleString("pt-PT")} jogos
        </p>
      </div>

      <div className="space-y-1">
        {barra("diz", par.mais.predicted_pct, "--sl-intel")}
        {barra("saiu", par.mais.actual_pct, "--primary")}
      </div>

      {/* A frase. Uma, curta, e só quando os números a sustentam. */}
      <p className={`mt-2 text-[13px] font-medium ${leituraCor(estado)}`}>
        {estado === "poucos"
          ? "Ainda poucos jogos para dizer de que lado."
          : vencedor === "menos"
            ? "O menos tem saído mais vezes do que o modelo diz."
            : vencedor === "mais"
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
  tom = "neutro",
}: {
  rotulo: string;
  valor: string;
  nota: string;
  tom?: "neutro" | "bom" | "mau";
}) {
  const cor =
    tom === "bom"
      ? "hsl(var(--sl-green-on-nav))"
      : tom === "mau"
        ? "hsl(var(--sl-red-on-nav))"
        : "inherit";

  return (
    <div className="min-w-0 px-3 py-3 first:pl-4 last:pr-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/55">
        {rotulo}
      </p>
      <p
        className="sl-figure mt-1 truncate text-[20px] leading-none"
        style={{ color: cor }}
      >
        {valor}
      </p>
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
  only = NA_HOME,
}: {
  summary: AccuracySummary | null;
  loading?: boolean;
  failed?: boolean;
  /** Que grupos mostrar. Vazio mostra todos. */
  only?: string[];
}) {
  const todos = summary?.groups ?? [];
  const grupos: AccuracyGroup[] =
    only.length > 0
      ? only
          .map((nome) => todos.find((g) => g.grupo === nome))
          .filter((g): g is AccuracyGroup => Boolean(g))
      : todos;

  // Os que ainda nao tem jogos que cheguem vao para o fim da lista. Ler
  // primeiro aquilo sobre o que nao ha nada a dizer e comecar pelo ruido.
  const ordenados = [...grupos].sort(
    (a, b) =>
      Number(leitura(a) === "poucos") - Number(leitura(b) === "poucos"),
  );

  // O melhor e o pior, e só entre os que já têm jogos que cheguem. Nomear um
  // "pior" com base em quarenta jogos seria inventar um culpado.
  const julgados = ordenados.filter((g) => leitura(g) !== "poucos");
  const certeiro = [...julgados].sort(
    (a, b) => Math.abs(a.gap_pp) - Math.abs(b.gap_pp),
  )[0];
  const cuidado = julgados
    .filter((g) => leitura(g) !== "certo")
    .sort((a, b) => Math.abs(b.gap_pp) - Math.abs(a.gap_pp))[0];

  /** "diz 44 · saiu 39" — a prova por baixo do nome, sem uma palavra. */
  const prova = (grupo: AccuracyGroup) =>
    `diz ${pct(grupo.predicted_pct)} · saiu ${pct(grupo.actual_pct)}`;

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
        contra o resultado. Azul é o que o modelo diz; laranja é o que saiu.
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
      ) : grupos.length === 0 ? (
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
                valor={certeiro ? certeiro.grupo : "—"}
                nota={certeiro ? prova(certeiro) : ""}
                tom={certeiro ? "bom" : "neutro"}
              />
              <Cabeca
                rotulo="Com cuidado"
                valor={cuidado ? cuidado.grupo : "Nenhum"}
                nota={cuidado ? prova(cuidado) : "todos batem certo"}
                tom={cuidado ? "mau" : "neutro"}
              />
            </div>
          )}

          {/* Cantos ou golos. Duas barras por grupo: a leitura é se têm o
              mesmo tamanho, não qual é a maior. */}
          <div className="sl-card mt-2 overflow-hidden">
            {ordenados.map((group, index) => {
              const estado = leitura(group);
              return (
                <div
                  key={group.grupo}
                  className={`px-3 py-3 ${index > 0 ? "border-t border-border" : ""}`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="text-[15px] font-semibold text-foreground">
                      {group.grupo}
                    </p>
                    <p
                      className={`flex-none text-[13px] font-medium ${leituraCor(estado)}`}
                    >
                      {leituraLabel(estado)}
                    </p>
                  </div>
                  <DizSaiu row={group} />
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
                Cheio à esquerda é o <strong className="font-semibold">mais</strong>;
                lavado à direita é o <strong className="font-semibold">menos</strong>.
                Onde a divisória de baixo cai é onde o jogo tem caído.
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

      {!loading && !failed && summary && grupos.length > 0 && (
        <p className="sl-micro mt-2">
          {summary.fixtures_scored.toLocaleString("pt-PT")} jogos em{" "}
          {summary.leagues_counted.length}{" "}
          {summary.leagues_counted.length === 1 ? "competição" : "competições"}
          {summary.leagues_missing.length > 0
            ? ` · ainda sem ${summary.leagues_missing.join(", ")}`
            : ""}
        </p>
      )}
    </section>
  );
}
