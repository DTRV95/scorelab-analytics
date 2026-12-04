import { Link } from "react-router-dom";
import type { Insight } from "@/lib/homeInsights";

/** Quantos cabem na página inicial. O resto está em Análises. */
const NA_HOME = 2;

/**
 * O que os números desta pessoa dizem, na página que ela abre primeiro.
 *
 * Dois, não cinco. Cada linha sai das apostas dela já decididas e traz a
 * contagem em que assenta, para nada ter de ser aceite por palavra — e uma
 * conclusão sem apostas que cheguem não chega aqui, fica de fora em vez de
 * ser amaciada.
 *
 * O cabeçalho era um bloco com um ícone num quadrado e um título de duas
 * linhas num telemóvel. O título diz o que a secção é; o ícone não
 * acrescentava nada.
 */
export function HomeInsights({
  insights,
  settled,
}: {
  insights: Insight[];
  /** Quantas apostas desta pessoa estão decididas, que é onde isto assenta. */
  settled: number;
}) {
  const mostrados = insights.slice(0, NA_HOME);
  const restantes = insights.length - mostrados.length;

  return (
    <section className="sl-sec">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">O que os teus números dizem</h2>
        <Link
          to="/dashboard/analises"
          className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
        >
          {restantes > 0 ? `Mais ${restantes}` : "Ver tudo"}
        </Link>
      </div>

      <div className="sl-card overflow-hidden">
        {/* Não ter nada a dizer diz-se em voz alta.
            O cartão desaparecia, e de fora isso é igual à aplicação não ter
            nada para oferecer — quando quem acabou de fechar as primeiras
            apostas é exactamente quem está a perguntar se isto serve. */}
        {mostrados.length === 0 ? (
          <p className="px-4 py-4 text-[13px] leading-5 text-muted-foreground">
            {settled === 0
              ? "Ainda não fechaste nenhuma aposta. Assim que fechares, começa a aparecer aqui o que o teu próprio registo diz."
              : `${settled === 1 ? "Uma aposta fechada" : `${settled} apostas fechadas`} ainda não chegam para dizer nada que se aguente. A partir de cinco começa.`}
          </p>
        ) : (
          <div className="divide-y divide-border">
            {mostrados.map((insight) => (
              <div
                key={insight.id}
                className="flex items-center gap-3 px-4 py-3"
              >
                <p className="min-w-0 flex-1 text-[14px] leading-5 text-foreground">
                  {insight.text}
                </p>
                <p
                  className={`font-mono-data flex-none text-[13px] font-semibold ${
                    insight.tone === "good"
                      ? "text-[hsl(var(--sl-green))]"
                      : insight.tone === "bad"
                        ? "text-destructive"
                        : "text-muted-foreground"
                  }`}
                >
                  {insight.figure}
                </p>
              </div>
            ))}
          </div>
        )}

        {/* De onde vêm os números, porque o dinheiro no cartão acima é só o
            dos desafios a decorrer e estes são todas as apostas já feitas,
            incluindo as dos desafios que já acabaram. */}
        {mostrados.length > 0 && (
          <p className="sl-micro border-t border-border px-4 py-2.5">
            De {settled} apostas fechadas, em todos os teus desafios.
          </p>
        )}
      </div>
    </section>
  );
}
