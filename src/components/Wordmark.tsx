/**
 * A marca, escrita.
 *
 * `scorelab.` em minúsculas, com o ponto final. O "score" é a cor do texto e
 * o "lab." é o laranja da casa — a parte que diz o que isto é fica na cor da
 * marca, e o ponto fecha a palavra como fecha uma frase.
 *
 * Em laranja-de-texto (`--primary-ink`) e não no laranja da marca: a marca é
 * uma cor de bloco, dá 2,9:1 contra branco e seria uma palavra que não se lê.
 *
 * O ícone genérico de barras dentro de um quadrado laranja que estava na
 * barra lateral não era uma marca, era um ícone de biblioteca.
 */
export function Wordmark({
  size = 20,
  className = "",
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      style={{ fontSize: size }}
      className={`font-display font-bold leading-none tracking-[-0.04em] text-foreground ${className}`}
    >
      score<span className="text-[hsl(var(--primary-ink))]">lab.</span>
    </span>
  );
}
