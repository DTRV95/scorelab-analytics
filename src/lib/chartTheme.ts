/**
 * Um sistema de gráficos, em vez de quatro.
 *
 * Havia quatro ficheiros a desenhar com recharts e cada um tinha inventado o
 * seu próprio aspecto. Medido antes de mexer:
 *
 *     MatchAnalysis    eixos a hsl(215 20% 65%), barras a hsl(142 71% 45%) e
 *                      hsl(222 30% 25%), e um tooltip de vidro escuro com
 *                      contorno ciano (rgba(190,255,246,0.16)) e texto branco
 *                      — desenhado para o tema escuro que já não existe, a
 *                      ser pintado sobre um cartão branco
 *     ModelLab         barras a rgba(56,189,248,.55) e rgba(34,197,94,.82),
 *                      que são o azul e o verde por omissão do Tailwind e não
 *                      cores desta aplicação
 *     ModelAccuracy    tokens a sério, mas com texto a 10px
 *     BankrollTrend    tokens a sério, com a sua própria convenção
 *
 * E o `components/ui/chart.tsx` que veio com o shadcn — o wrapper que existe
 * precisamente para isto — não era importado por ficheiro nenhum.
 *
 * Tudo aqui sai de tokens, logo o modo escuro troca-se sozinho: um
 * `hsl(var(--card))` escrito num estilo inline resolve-se na pintura, e a
 * classe `.dark` está no <html>, acima de tudo.
 *
 * Nada aqui decide o TIPO de gráfico. Isso é de quem o desenha: linha para
 * evolução, barras para comparar, histograma para distribuição, heatmap para
 * resultados possíveis. Isto decide como ele se veste.
 */

/** O piso tipográfico da aplicação. Nada num gráfico fica abaixo disto. */
export const CHART_FONT_SIZE = 12;

/**
 * As cores das séries, pelo que a série É.
 *
 * `modelo` é azul porque é o que o modelo diz — uma previsão. `mercado` é
 * cinzento porque é a referência contra a qual se mede, não um resultado.
 * `aconteceu` é laranja porque é a realidade, e a realidade é da casa.
 *
 * O verde está reservado a resultado já acontecido e positivo. Uma barra de
 * probabilidade não leva verde, por alta que seja.
 */
export const SERIES = {
  modelo: "hsl(var(--sl-intel))",
  mercado: "hsl(var(--sl-chart-none))",
  aconteceu: "hsl(var(--primary))",
  positivo: "hsl(var(--sl-green))",
  negativo: "hsl(var(--destructive))",
  aviso: "hsl(var(--warning))",
  neutro: "hsl(var(--muted-foreground))",
} as const;

export type SeriesName = keyof typeof SERIES;

/** O traço de um eixo: texto em cinzento secundário, no piso tipográfico. */
export const axisTick = {
  fontSize: CHART_FONT_SIZE,
  fill: "hsl(var(--muted-foreground))",
} as const;

/**
 * O rótulo de um eixo — o que a grandeza é.
 *
 * Um grau acima do traço, porque é uma frase e não um número, e os números
 * de um eixo lêem-se de relance enquanto o rótulo se lê uma vez.
 */
export const axisLabel = {
  fontSize: CHART_FONT_SIZE,
  fontWeight: 600,
  fill: "hsl(var(--muted-foreground))",
} as const;

/**
 * Os eixos, prontos a espalhar.
 *
 * Sem linha de eixo e sem traços: a grelha já diz onde estão os valores, e
 * uma moldura por fora de um gráfico que vive dentro de um cartão é uma
 * segunda moldura.
 */
export const xAxisProps = {
  tick: axisTick,
  tickLine: false,
  axisLine: false,
} as const;

export const yAxisProps = {
  tick: axisTick,
  tickLine: false,
  axisLine: false,
} as const;

/**
 * A grelha: horizontal e nada mais.
 *
 * As verticais de uma grelha repetem o que as etiquetas do eixo X já dizem, e
 * num gráfico de barras desenham-se por trás das próprias barras.
 */
export const gridProps = {
  vertical: false,
  stroke: "hsl(var(--border))",
  strokeDasharray: "3 3",
} as const;

/**
 * O tooltip.
 *
 * Vai em estilo inline e não numa classe porque o recharts escreve os seus
 * próprios estilos inline no mesmo elemento, e uma classe perde-os. Os
 * valores são tokens, por isso isto é a mesma caixa nos dois modos — o que
 * havia no MatchAnalysis era vidro escuro com contorno ciano sobre um cartão
 * branco, ilegível nos dois.
 */
export const tooltipProps = {
  contentStyle: {
    background: "hsl(var(--card))",
    border: "1px solid hsl(var(--border))",
    borderRadius: 14,
    boxShadow: "var(--shadow-card-hover)",
    color: "hsl(var(--foreground))",
    fontSize: CHART_FONT_SIZE,
    padding: "8px 12px",
  },
  labelStyle: {
    color: "hsl(var(--muted-foreground))",
    fontSize: CHART_FONT_SIZE,
    fontWeight: 600,
    marginBottom: 2,
  },
  itemStyle: {
    color: "hsl(var(--foreground))",
    fontSize: CHART_FONT_SIZE,
    padding: 0,
  },
  cursor: { fill: "hsl(var(--muted-foreground) / 0.08)" },
} as const;

/** O mesmo tooltip, para gráficos de linha: o cursor é um traço, não um bloco. */
export const lineTooltipProps = {
  ...tooltipProps,
  cursor: { stroke: "hsl(var(--border))", strokeWidth: 1 },
} as const;

/** A legenda, por cima do gráfico, onde se lê antes de olhar para os dados. */
export const legendProps = {
  verticalAlign: "top" as const,
  height: 28,
  iconType: "plainline" as const,
  wrapperStyle: {
    fontSize: CHART_FONT_SIZE,
    color: "hsl(var(--muted-foreground))",
  },
} as const;

/** Uma percentagem com uma casa, sem o ruído de três. */
export function pct(value: number, casas = 0): string {
  return `${value.toFixed(casas)}%`;
}

/**
 * O raio de uma barra, por orientação.
 *
 * Arredondar as quatro pontas de uma barra fá-la flutuar; arredondar só a
 * ponta onde o valor acaba dá-lhe uma direcção.
 */
export const barRadius = {
  vertical: [6, 6, 0, 0] as [number, number, number, number],
  horizontal: [0, 6, 6, 0] as [number, number, number, number],
};
