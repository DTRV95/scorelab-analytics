import { Link } from "react-router-dom";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  SERIES,
  gridProps,
  lineTooltipProps,
  xAxisProps,
  yAxisProps,
} from "@/lib/chartTheme";
import type { AccuracyGroup, AccuracySummary } from "@/lib/accuracySummary";

/**
 * No que é que o modelo acerta, na página que se abre primeiro.
 *
 * Esta é a pergunta que uma plataforma de análise tem de responder, e a
 * página inicial respondia a outra: quanto dinheiro tenho. O dinheiro é
 * consequência; isto é o produto.
 *
 * Três coisas, por esta ordem, que é a ordem de um painel de mercados:
 *
 *   1. os indicadores — o erro do modelo, quanto bate a base, e em quantas
 *      previsões. Um número grande só vale com a sua referência ao lado, por
 *      isso o Brier vem sempre com a base contra a qual se mede;
 *   2. a calibração — de tudo o que o modelo pôs entre 60 e 70%, quanto
 *      aconteceu. É o único gráfico que diz ONDE o modelo se engana, e não
 *      apenas quanto;
 *   3. a tabela — por grupo de mercado, o que disse, o que aconteceu, e o
 *      desvio com a sua margem.
 *
 * A margem é o ponto todo: sem ela, um desvio de nove pontos medido em cento
 * e dez jogos lê-se como uma descoberta, quando a margem desses cento e dez
 * jogos é nove e meio. Está na coluna do desvio, colada ao número, porque é
 * onde se lê — não num rodapé.
 *
 * E a tabela não é um quadro de campeões. Está ordenada pelo que está mais
 * perto da verdade, não pelo que entra mais vezes: o mercado que mais entra é
 * só o mais comum.
 */

/** Abaixo disto, uma faixa da curva é um ponto a saltar e não um sinal. */
const MIN_NA_CURVA = 30;

/** Uma percentagem na tabela: uma casa, e um travessão quando não há. */
function num(valor: number, casas = 1): string {
  return valor.toFixed(casas);
}

/**
 * Um indicador da faixa Midnight.
 *
 * Valor grande, rótulo pequeno por cima, e uma linha de contexto por baixo. A
 * linha de baixo não é decoração: um Brier de 0,18 não quer dizer nada a quem
 * nunca viu um, e sem a referência o número é um enfeite.
 */
function Indicador({
  rotulo,
  valor,
  nota,
  tom = "neutro",
}: {
  rotulo: string;
  valor: string;
  nota: string;
  tom?: "neutro" | "positivo" | "negativo";
}) {
  const cor =
    tom === "positivo"
      ? "hsl(var(--sl-green-on-nav))"
      : tom === "negativo"
        ? "hsl(var(--sl-red-on-nav))"
        : // O branco do próprio bloco Midnight, que a .sl-board já define.
          "inherit";

  return (
    <div className="min-w-0 px-3 py-3 first:pl-4 last:pr-4">
      <p className="text-[11px] font-semibold uppercase tracking-[0.07em] text-white/55">
        {rotulo}
      </p>
      <p
        className="sl-figure mt-1 truncate text-[22px] leading-none"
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

/**
 * A curva de calibração.
 *
 * Duas linhas: o que o modelo disse em cada faixa e o que aconteceu. Quando
 * coincidem, um 70% é um 70%. O afastamento entre elas, numa faixa, é o erro
 * do modelo nessa faixa — e é isso que uma média esconde.
 *
 * As faixas com menos de trinta previsões ficam fora: uma faixa com seis
 * previsões desenha um pico de quarenta pontos que não é nada.
 */
function Calibracao({ summary }: { summary: AccuracySummary }) {
  const pontos = (summary.calibration ?? [])
    .filter((banda) => banda.samples >= MIN_NA_CURVA)
    .map((banda) => ({
      faixa: banda.bucket.split("-")[0],
      bucket: banda.bucket,
      diz: banda.predicted_pct,
      aconteceu: banda.actual_pct,
      n: banda.samples,
    }));

  if (pontos.length < 3) return null;

  return (
    <div className="sl-card mt-2 px-3 pb-2 pt-3">
      <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[13px] font-semibold text-foreground">
          Um 70% é um 70%?
        </p>
        <div className="flex flex-none items-center gap-3">
          <span className="sl-micro flex items-center gap-1.5">
            <span
              className="h-[2px] w-3.5 flex-none"
              style={{ background: SERIES.modelo }}
            />
            diz
          </span>
          <span className="sl-micro flex items-center gap-1.5">
            <span
              className="h-[2px] w-3.5 flex-none"
              style={{ background: SERIES.aconteceu }}
            />
            aconteceu
          </span>
        </div>
      </div>

      <div className="h-[150px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={pontos}
            margin={{ top: 6, right: 6, bottom: 0, left: 0 }}
          >
            <CartesianGrid {...gridProps} />
            <XAxis dataKey="faixa" {...xAxisProps} />
            <YAxis
              {...yAxisProps}
              domain={[0, 100]}
              ticks={[0, 25, 50, 75, 100]}
              tickFormatter={(valor: number) => `${valor}`}
              width={34}
            />
            <Tooltip
              {...lineTooltipProps}
              labelFormatter={(_rotulo, carga) => {
                const ponto = carga?.[0]?.payload as
                  | { bucket: string; n: number }
                  | undefined;
                if (!ponto) return "";
                return `${ponto.bucket}% · ${ponto.n.toLocaleString("pt-PT")} previsões`;
              }}
              formatter={(valor: number, nome: string) => [
                `${num(valor)}%`,
                nome,
              ]}
            />
            <Line
              type="monotone"
              dataKey="diz"
              name="diz"
              stroke={SERIES.modelo}
              strokeWidth={2}
              strokeDasharray="4 3"
              dot={false}
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="aconteceu"
              name="aconteceu"
              stroke={SERIES.aconteceu}
              strokeWidth={2.5}
              dot={{ r: 2.5, fill: SERIES.aconteceu, strokeWidth: 0 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      {/* Sem isto, o eixo horizontal é uma fila de números sem assunto. */}
      <p className="sl-micro px-1 pb-1">
        Na horizontal, o que o modelo disse, em faixas de dez pontos. Quando as
        duas linhas coincidem, um 70% é um 70%.
      </p>
    </div>
  );
}

/**
 * Uma linha da tabela.
 *
 * O desvio leva cor quando sai da margem, e só então. Um desvio dentro da
 * margem é ruído de amostra pintado de vermelho em metade das aplicações que
 * fazem isto, e pintá-lo é dizer uma coisa que os números não dizem.
 */
function Linha({ group }: { group: AccuracyGroup }) {
  const forte =
    group.verdict !== "cedo" && Math.abs(group.gap_pp) > group.margin_pp;
  const sinal = group.gap_pp > 0 ? "+" : group.gap_pp < 0 ? "−" : "";

  return (
    <tr className="border-t border-border">
      <td className="px-3 py-2.5 text-[13px] font-semibold text-foreground">
        {group.grupo}
      </td>
      <td className="font-mono-data px-1 py-2.5 text-right text-[13px] text-muted-foreground">
        {num(group.predicted_pct)}
      </td>
      <td className="font-mono-data px-1 py-2.5 text-right text-[13px] font-semibold text-foreground">
        {num(group.actual_pct)}
      </td>
      <td className="px-1 py-2.5 text-right">
        <span
          className={`font-mono-data text-[13px] font-semibold ${
            forte
              ? "text-[hsl(var(--warning-ink))]"
              : "text-muted-foreground"
          }`}
        >
          {sinal}
          {num(Math.abs(group.gap_pp))}
        </span>
        <span className="sl-micro ml-1 whitespace-nowrap">
          ±{num(group.margin_pp)}
        </span>
      </td>
      <td className="font-mono-data hidden px-3 py-2.5 text-right text-[13px] text-muted-foreground min-[360px]:table-cell">
        {group.samples.toLocaleString("pt-PT")}
      </td>
    </tr>
  );
}

/**
 * Os três que se apostam.
 *
 * O resumo traz cinco grupos; a página inicial mostra três. Não é um corte
 * ao acaso nem o top-3 da tabela: são os três mercados que alguém aposta —
 * quem ganha, quantos golos, quantos cantos. Os Combinados e o Ambas Marcam
 * continuam medidos e continuam no detalhe, mas numa página que é um resumo
 * não são a primeira pergunta de ninguém.
 */
const NA_HOME = ["Resultado", "Golos", "Cantos"];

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
  const grupos =
    only.length > 0 ? todos.filter((g) => only.includes(g.grupo)) : todos;
  const escondidos = todos.length - grupos.length;

  const skill = summary?.skill_pct ?? 0;
  const temIndicadores = Boolean(summary && summary.predictions > 0);

  return (
    <section className="sl-sec">
      <div className="mb-1 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">No que o modelo acerta</h2>
        <Link
          to="/accuracy"
          className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
        >
          Ver em detalhe
        </Link>
      </div>

      <p className="sl-micro mb-2">
        Cada jogo já jogado foi reprevisto a partir da época antes do próprio
        apito e conferido contra o resultado.
      </p>

      {loading ? (
        <>
          <div className="sl-board grid grid-cols-3">
            {[0, 1, 2].map((coluna) => (
              <div key={coluna} className="px-3 py-3 first:pl-4 last:pr-4">
                <div className="sl-skeleton h-[11px] w-14 bg-white/15" />
                <div className="sl-skeleton mt-2 h-[20px] w-16 bg-white/15" />
                <div className="sl-skeleton mt-2 h-[11px] w-12 bg-white/15" />
              </div>
            ))}
          </div>
          <div className="sl-card mt-2 px-3 py-3">
            <div className="sl-skeleton h-[150px] w-full" />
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
          {/* A faixa de indicadores. O Brier nunca aparece sozinho: ao lado
              vai sempre a base contra a qual se mede, que é o que o torna
              legível. */}
          {temIndicadores && summary && (
            <div className="sl-board grid grid-cols-3 divide-x divide-white/10">
              <Indicador
                rotulo="Erro"
                valor={summary.brier.toFixed(3)}
                nota={`base ${summary.baseline_brier.toFixed(3)}`}
              />
              <Indicador
                rotulo="Vantagem"
                valor={`${skill > 0 ? "+" : skill < 0 ? "−" : ""}${Math.abs(skill).toFixed(1)}%`}
                nota={skill > 0 ? "contra a base" : "não bate a base"}
                tom={skill > 0 ? "positivo" : skill < 0 ? "negativo" : "neutro"}
              />
              <Indicador
                rotulo="Previsões"
                valor={summary.predictions.toLocaleString("pt-PT")}
                nota={`${summary.leagues_counted.length} ${
                  summary.leagues_counted.length === 1
                    ? "competição"
                    : "competições"
                }`}
              />
            </div>
          )}

          {summary && <Calibracao summary={summary} />}

          <div className="sl-card mt-2 overflow-hidden">
            <table className="w-full table-auto border-collapse">
              <thead>
                <tr>
                  <th className="px-3 pb-1.5 pt-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Mercado
                  </th>
                  <th className="px-1 pb-1.5 pt-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Diz
                  </th>
                  <th className="px-1 pb-1.5 pt-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Real
                  </th>
                  <th className="px-1 pb-1.5 pt-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                    Desvio
                  </th>
                  <th className="hidden px-3 pb-1.5 pt-2.5 text-right text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground min-[360px]:table-cell">
                    N
                  </th>
                </tr>
              </thead>
              <tbody>
                {grupos.map((group) => (
                  <Linha key={group.grupo} group={group} />
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* De onde vêm os números, e o que o ± quer dizer. Sem a primeira, uma
          soma de duas ligas passava por ser uma soma de onze; sem a segunda,
          a coluna do desvio é um número sem escala. */}
      {!loading && !failed && summary && grupos.length > 0 && (
        <p className="sl-micro mt-2">
          Desvio em pontos, ± a margem de erro da própria amostra — só conta o
          que a excede. {summary.fixtures_scored.toLocaleString("pt-PT")} jogos
          {escondidos > 0
            ? ` · mais ${escondidos} ${escondidos === 1 ? "grupo" : "grupos"} no detalhe`
            : ""}
          {summary.leagues_missing.length > 0
            ? ` · ainda sem ${summary.leagues_missing.join(", ")}`
            : ""}
        </p>
      )}
    </section>
  );
}
