import { Barra } from "@/components/Barra";
import { leitura, leituraCor, type AccuracyPair } from "@/lib/accuracySummary";

/**
 * O mais ou o menos.
 *
 * As duas pontas da mesma linha: um lado sai sempre que o outro não sai, e
 * por isso os dois somam cem. A barra mede o lado "mais"; o "menos" é o que
 * sobra, e vai na coluna da direita.
 *
 * Viveu na página inicial e saiu de lá por ser de mais para uma página que
 * é um resumo — três barras duplas, um bloco escuro e dois cartões destes
 * para dizer "bate certo". Aqui, numa página que existe para o detalhe, é
 * exactamente o que se vem ver.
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

export function MarketSides({ pairs }: { pairs: AccuracyPair[] }) {
  if (pairs.length === 0) return null;

  return (
    <section className="sl-sec">
      <h2 className="sl-sec-title text-[16px]">O mais ou o menos?</h2>
      <p className="sl-micro mb-1 mt-0.5">
        A barra mede o <strong className="font-semibold">mais</strong>; o{" "}
        <strong className="font-semibold">menos</strong> é o que sobra.
      </p>

      <div className="sl-card overflow-hidden">
        {pairs.map((par, index) => (
          <div
            key={par.linha}
            className={index > 0 ? "border-t border-border" : ""}
          >
            <DoisLados par={par} />
          </div>
        ))}
      </div>
    </section>
  );
}
