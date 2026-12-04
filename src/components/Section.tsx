import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Uma secção da aplicação, com a cor do que é.
 *
 * As páginas eram uma pilha de rectângulos brancos iguais, e isso é o mesmo
 * que não ter secções: os jogos para escolher, a aposta à espera de ti e o
 * que já ficou fechado liam-se todos da mesma maneira. Cada tipo de coisa
 * passa a ter um painel da sua cor, com o mesmo cabeçalho em todo o lado —
 * marca de cor, nome, contagem, e o atalho à direita se houver.
 *
 * A cor é fraca e está por baixo de tudo: o que se destaca continuam a ser
 * os cartões brancos lá dentro, não o fundo.
 */
/**
 * O tom chama-se pelo que diz, não pela temperatura da cor: `intel` é a cor
 * do que o modelo diz — probabilidade, previsão, análise — e chamava-se
 * `cool`, que descrevia o azul e não o significado.
 */
export type SectionTone = "intel" | "primary" | "amber" | "green" | "plain";

/**
 * A marca de cor da secção é a classe `.sl-mark` com `data-tone`.
 *
 * Estava aqui, em cinco cadeias de valores arbitrários do Tailwind, cada uma
 * com a sua sombra branca a 70% — e uma delas com um `hsla()` cru e um
 * `text-amber-700` que não é token nenhum. Mudou-se para CSS porque é lá que
 * o modo escuro trata das superfícies todas no mesmo sítio, e porque um
 * componente deve dizer o que a secção **é**, não como se pinta.
 */

const COUNT: Record<SectionTone, string> = {
  intel: "sl-pill-muted",
  primary: "sl-pill-muted",
  amber: "sl-pill-open",
  green: "sl-pill-win",
  plain: "sl-pill-muted",
};

/**
 * Só o cabeçalho, para onde já existe um cartão à volta.
 *
 * Os títulos de secção eram um <h2> escrito à mão de cada vez, cada um com
 * o seu tamanho, o seu ícone e o seu espaçamento. Isto é o mesmo em todo o
 * lado: marca de cor, sobrenome, nome, contagem, atalho.
 */
export function SectionHeader({
  tone = "plain",
  icon: Icon,
  eyebrow,
  title,
  count,
  note,
  action,
  className = "",
}: {
  tone?: SectionTone;
  icon?: LucideIcon;
  eyebrow?: string;
  title: string;
  count?: number;
  note?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-start gap-2.5 ${className}`}>
      {Icon && (
        <span data-tone={tone} className="sl-mark h-8 w-8 flex-none">
          <Icon className="h-4 w-4" strokeWidth={2.25} />
        </span>
      )}

      <div className="min-w-0 flex-1">
        {eyebrow && <p className="sl-sec-eyebrow">{eyebrow}</p>}
        <h2 className="sl-sec-title">
          {title}
          {count !== undefined && (
            <span className={`sl-pill ${COUNT[tone]}`}>{count}</span>
          )}
        </h2>
        {/* Era 11px. Uma linha debaixo de um título lê-se aos 13 do sl-meta
            sem roubar nada ao título, e 11px numa nota é o caso em que o
            texto pequeno custa mais: é a frase que explica a secção. */}
        {note && <p className="sl-meta mt-0.5 leading-5">{note}</p>}
      </div>

      {action && <div className="flex-none pt-0.5">{action}</div>}
    </div>
  );
}

export function Section({
  tone = "plain",
  icon: Icon,
  eyebrow,
  title,
  count,
  note,
  action,
  children,
  className = "",
}: {
  tone?: SectionTone;
  icon?: LucideIcon;
  /** Duas palavras por cima do nome: o que esta secção é para fazer. */
  eyebrow?: string;
  title: string;
  /** Quantos, quando o número é parte da pergunta. */
  count?: number;
  /** Uma linha por baixo do título. Uma, não um parágrafo. */
  note?: string;
  /** O atalho à direita do título. */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section data-tone={tone} className={`sl-sec ${className}`}>
      <SectionHeader
        tone={tone}
        icon={Icon}
        eyebrow={eyebrow}
        title={title}
        count={count}
        note={note}
        action={action}
        className="px-2 pb-2.5 pt-1.5"
      />

      {children}
    </section>
  );
}
