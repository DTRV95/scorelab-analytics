import { Link } from "react-router-dom";
import { ChevronRight, Plus } from "lucide-react";
import type { HomeBoard, HomeChallenge } from "@/lib/homeBoard";

const eur = new Intl.NumberFormat("pt-PT", {
  style: "currency",
  currency: "EUR",
  maximumFractionDigits: 2,
});

/**
 * O desafio actual, na página inicial.
 *
 * Era a lista toda: um cartão por desafio, cada um com um quadrado colorido
 * e um ícone diferente conforme o estado — relógio, raio, troféu, bandeira —
 * mais um par de rótulos em maiúsculas a dividi-los em "Agora" e "Os
 * outros". Numa página inicial que tem de caber num telemóvel, isso é meia
 * dúzia de centímetros a dizer o que a página dos desafios já diz inteira.
 *
 * Fica um: o que tem alguma coisa a pedir. Nome, nível, barra de progresso,
 * o que falta fazer, e a porta para o resto. Os outros estão a um toque.
 *
 * A barra é uma barra. Sem animação de entrada, sem brilho, sem celebração:
 * um desafio de banca com efeitos de jogo é precisamente o que esta
 * aplicação não quer ser.
 */
function Linha({ entry }: { entry: HomeChallenge }) {
  const { plan, standing, move } = entry;
  const ended = Boolean(plan.ended_at);
  const waiting = !ended && standing.openBets > 0;
  const total = plan.days ?? 0;
  const progresso =
    total > 0 ? Math.min(100, Math.max(0, (standing.day / total) * 100)) : 0;

  const estado = ended
    ? "Terminado"
    : waiting
      ? `Fecha o nível ${standing.day} — ${
          standing.openBets === 1 ? "1 aposta" : `${standing.openBets} apostas`
        } por decidir`
      : move.action;

  return (
    <Link
      to={`/desafios/${plan.id}`}
      className="sl-tap block px-4 py-3.5 transition-colors hover:bg-[hsl(var(--card-hover))]"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight text-foreground">
            {plan.name}
          </p>
          <p className="sl-micro mt-0.5">
            Nível {standing.day} de {total} ·{" "}
            <span className="font-mono-data">
              {eur.format(standing.bankroll)}
            </span>
          </p>
        </div>
        <ChevronRight
          className="h-4 w-4 flex-none text-muted-foreground/60"
          strokeWidth={1.9}
        />
      </div>

      {total > 0 && (
        <div
          className="mt-3 h-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={standing.day}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-label={`Nível ${standing.day} de ${total}`}
        >
          <div
            className="h-full rounded-full bg-[hsl(var(--primary))]"
            style={{ width: `${progresso}%` }}
          />
        </div>
      )}

      {/* O estado é uma instrução, não um rótulo: o que fazer a seguir. O
          âmbar é para o que está à espera de alguém; o resto lê-se em texto
          normal, porque nem tudo precisa de cor. */}
      <p
        className={`mt-2 text-[13px] font-medium leading-5 ${
          waiting
            ? "text-[hsl(32_90%_36%)] dark:text-[hsl(var(--warning))]"
            : ended
              ? "text-muted-foreground"
              : "text-foreground"
        }`}
      >
        {estado}
      </p>
    </Link>
  );
}

export function HomeChallenges({ board }: { board: HomeBoard }) {
  if (board.challenges.length === 0) {
    return (
      <section className="sl-card flex items-center gap-3 px-4 py-4">
        <span className="sl-mark h-9 w-9 flex-none" data-tone="primary">
          <Plus className="h-4 w-4" strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[14px] font-semibold text-foreground">
            Ainda não tens nenhum desafio
          </span>
          <span className="sl-micro block">
            Há onze para escolher, do mais calmo ao mais absurdo.
          </span>
        </span>
        <Link
          to="/desafios"
          className="sl-btn-primary sl-tap h-10 flex-none px-4 text-[14px]"
        >
          Ver
        </Link>
      </section>
    );
  }

  // O que está à espera de ser fechado bloqueia a escada; depois dele, o que
  // está à espera de ser jogado. Se nenhum pedir nada, o primeiro serve.
  const atual =
    board.toClose[0] ?? board.toPlay[0] ?? board.challenges[0];
  const outros = board.challenges.length - 1;

  return (
    <section className="sl-sec">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="sl-sec-title">Desafio atual</h2>
        {outros > 0 && (
          <Link
            to="/desafios"
            className="sl-tap flex-none text-[13px] font-medium text-[hsl(var(--sl-intel))]"
          >
            Mais {outros}
          </Link>
        )}
      </div>

      <div className="sl-card overflow-hidden">
        <Linha entry={atual} />
      </div>
    </section>
  );
}
