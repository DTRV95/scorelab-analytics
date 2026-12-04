import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { TrendChart } from "@/components/BankrollTrend";
import { useChanged } from "@/hooks/useChanged";
import { useCountUp } from "@/hooks/useCountUp";
import type { PlanBet } from "@/lib/planStore";

const eur = new Intl.NumberFormat("pt-PT", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
});

/** Degraus de corpo para o saldo, conforme o que lá cabe. */
function figureSize(value: string): string {
  if (value.length > 13) return "text-[clamp(1.5rem,6.5vw,1.75rem)]";
  if (value.length > 10) return "text-[clamp(1.75rem,8vw,2rem)]";
  return "text-[clamp(1.9rem,9vw,2.25rem)]";
}

/**
 * O desempenho pessoal.
 *
 * Midnight Navy sólido. Tinha dois degradês radiais por baixo, uma camada de
 * ruído por cima e o saldo a 3,1rem com a largura da letra aberta a 112 — um
 * cartaz. Agora é uma superfície, um número a 28–36px e o que ele significa.
 *
 * Esta é a única superfície escura de uma página clara, e isso é de propósito:
 * é o que separa o dinheiro desta pessoa dos resultados do modelo matemático.
 * São duas coisas diferentes e não se misturam — uma boa calibração não é
 * lucro, e lucro não valida o modelo.
 *
 * Verde e vermelho aparecem aqui, e aqui é dos poucos sítios onde é legítimo:
 * um lucro já realizado é um resultado que aconteceu.
 */
export function BankrollHero({
  bankroll,
  profit,
  startingBankroll,
  bets,
  challenges,
  finished = 0,
  openBets,
}: {
  bankroll: number;
  /** O que a aposta sozinha fez, com o dinheiro posto de fora. */
  profit: number;
  /** Com quanto esta pessoa começou os desafios a decorrer. */
  startingBankroll: number;
  /** As apostas dela, para a linha. */
  bets: PlanBet[];
  /** Desafios ainda a jogar. */
  challenges: number;
  /** Desafios já dados por terminados, cujo dinheiro continua a ser dinheiro. */
  finished?: number;
  /** Apostas feitas e por decidir, que este número ainda não pode incluir. */
  openBets: number;
}) {
  // Uma aposta decidida a duas páginas daqui mexe isto; o número di-lo uma
  // vez e anda até ao valor novo em vez de aparecer lá.
  const moved = useChanged(bankroll);
  const counting = useCountUp(bankroll);
  const up = profit > 0;
  const down = profit < 0;
  // Contra o que foi posto, não contra a última leitura: é a percentagem que
  // alguém quer dizer com "quanto é que isto rendeu".
  const roi = startingBankroll > 0 ? (profit / startingBankroll) * 100 : null;
  const saldo = eur.format(counting);

  const decididas = bets.filter((bet) => bet.status !== "pending");
  const ganhas = decididas.filter((bet) => bet.status === "green").length;
  const acerto =
    decididas.length > 0 ? (ganhas / decididas.length) * 100 : null;

  const indicadores: { label: string; value: string }[] = [
    { label: "ROI", value: roi === null ? "—" : `${up ? "+" : ""}${roi.toFixed(1)}%` },
    { label: "Registos", value: String(decididas.length) },
    { label: "Acerto", value: acerto === null ? "—" : `${acerto.toFixed(0)}%` },
  ];

  return (
    <section className="sl-board overflow-hidden">
      <Link to="/bankroll" className="sl-tap block px-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium text-white/60">
              Desempenho pessoal
            </p>
            {/* Um Plano Milhão chega a "1 000 000,00 €", que a corpo grande
                não cabe num telemóvel: o tamanho desce por degraus com o
                comprimento, em vez de cortar ou transbordar. */}
            <p
              className={`sl-figure mt-1.5 leading-none text-white ${figureSize(
                saldo,
              )} ${moved ? "sl-figure-changed" : ""}`}
            >
              {saldo}
            </p>
            {/* Sobre o azul-noite, o verde e o vermelho de papel não se lêem:
                aqui são os tons claros das mesmas cores. */}
            <p className="mt-1.5 text-[13px] leading-5 text-white/55">
              <span
                className={
                  up
                    ? "font-semibold text-[hsl(var(--sl-green-on-nav))]"
                    : down
                      ? "font-semibold text-[hsl(var(--sl-red-on-nav))]"
                      : "text-white/80"
                }
              >
                {up ? "+" : ""}
                {eur.format(profit)}
              </span>{" "}
              das apostas
              {openBets > 0
                ? ` · ${openBets === 1 ? "1 aposta aberta" : `${openBets} apostas abertas`}`
                : ""}
            </p>
          </div>
          <ChevronRight
            className="mt-1 h-4 w-4 flex-none text-white/40"
            strokeWidth={1.9}
          />
        </div>
      </Link>

      {/* O mesmo dinheiro ao longo do tempo, no mesmo cartão. Dois cartões
          sobre uma banca é como um ecrã de telemóvel se enche sem dizer
          mais nada. */}
      <TrendChart
        startingBankroll={startingBankroll}
        bets={bets}
        height={88}
        onDark
      />

      <div className="grid grid-cols-3 border-t border-white/10">
        {indicadores.map((item, index) => (
          <div
            key={item.label}
            className={`px-4 py-3 ${index > 0 ? "border-l border-white/10" : ""}`}
          >
            <p className="text-[12px] text-white/50">{item.label}</p>
            <p className="font-mono-data mt-0.5 text-[15px] font-semibold text-white">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {(challenges > 0 || finished > 0) && (
        <p className="border-t border-white/10 px-4 py-2.5 text-[12px] text-white/50">
          {challenges > 0
            ? `${challenges === 1 ? "1 desafio a decorrer" : `${challenges} desafios a decorrer`}`
            : ""}
          {challenges > 0 && finished > 0 ? " · " : ""}
          {finished > 0
            ? `${finished === 1 ? "1 terminado" : `${finished} terminados`}`
            : ""}
        </p>
      )}
    </section>
  );
}
