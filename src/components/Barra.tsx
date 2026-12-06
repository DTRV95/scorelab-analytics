/** Uma percentagem inteira. As casas decimais aqui são ruído. */
function pct(valor: number): string {
  return `${Math.round(valor)}%`;
}

/**
 * Uma barra: o que foi dito ou o que saiu, de zero a cem.
 *
 * A primitiva visual da aplicação para comparar duas grandezas: duas barras
 * da MESMA cor em pesos diferentes, uma por cima da outra, e a leitura é a
 * diferença de comprimento. Serve o acerto do modelo (o que diz contra o que
 * saiu) e o quadro de valor (o que o modelo dá contra o que a casa paga).
 *
 * Vive num ficheiro só de propósito. Quando estava copiada em dois sítios,
 * cada cópia ganhou as suas cores — Tinha aqui azul para um e laranja para o outro, mais
 * verde e âmbar nos veredictos — quatro famílias de cor numa página que é
 * toda branca e cinzenta. Duas coisas que se comparam uma com a outra não se
 * distinguem por cores diferentes: distinguem-se pelo peso da mesma.
 */
export function Barra({
  nome,
  valor,
  cheia,
  direita,
  largura = 30,
}: {
  nome: string;
  valor: number;
  /** Cheia é o que aconteceu; lavada é o que foi prometido. */
  cheia: boolean;
  /** O outro lado da linha, quando há um. */
  direita?: number;
  /** A largura da coluna da etiqueta. As duas barras têm de a partilhar,
      ou ficam a começar em sítios diferentes. */
  largura?: number;
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        className="sl-micro flex-none"
        style={{ width: largura }}
      >
        {nome}
      </span>
      <div className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full"
          style={{
            width: `${Math.max(1, Math.min(100, valor))}%`,
            background: cheia
              ? "hsl(var(--sl-intel))"
              : "hsl(var(--sl-intel) / 0.3)",
          }}
        />
      </div>
      <span className="font-mono-data w-[38px] flex-none text-right text-[14px] font-semibold text-foreground">
        {pct(valor)}
      </span>
      {direita !== undefined && (
        <span className="font-mono-data w-[36px] flex-none text-right text-[13px] text-muted-foreground">
          {direita}%
        </span>
      )}
    </div>
  );
}
