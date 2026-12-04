import { freshness } from "@/lib/freshness";
import type { BoardMatch } from "@/lib/probabilityBoardCache";

const data = new Intl.DateTimeFormat("pt-PT", {
  weekday: "long",
  day: "numeric",
  month: "long",
});

/**
 * O topo do Intelligence Hub.
 *
 * O nome da página, o dia, o estado real do motor, e três números que dizem
 * o tamanho do que está a ser mostrado.
 *
 * O estado é real e não um ponto verde decorativo: diz quando o quadro foi
 * calculado e, se faltou alguma competição, qual. A fonte dos jogos serve dez
 * pedidos por minuto e as onze competições não cabem lá sempre — quando uma
 * fica de fora, isso é informação para quem está a decidir onde apostar, não
 * um detalhe para esconder.
 *
 * Os três indicadores são contagens do que está em mãos. Nenhum deles é uma
 * estimativa, uma meta ou uma percentagem inventada.
 */
export function HubHeader({
  matches,
  unavailable,
  computedAt,
  loading,
  failed = false,
}: {
  matches: BoardMatch[];
  /** Competições que a fonte não serviu desta vez. */
  unavailable: string[];
  /** Quando o quadro foi calculado, em ms. Zero enquanto não se sabe. */
  computedAt: number;
  loading: boolean;
  /**
   * O quadro não chegou.
   *
   * Importa distinguir isto de "não há jogos": com a fonte em baixo, esta
   * página dizia "Analisados 0 · Hoje 0 · Competições 0", que é um facto
   * com ar de facto e não era nenhum. Zero quer dizer que não há; quando
   * não se sabe, escreve-se que não se sabe.
   */
  failed?: boolean;
}) {
  const hoje = new Date();
  const mesmoDia = (iso: string | null) => {
    if (!iso) return false;
    const quando = new Date(iso);
    return (
      quando.getFullYear() === hoje.getFullYear() &&
      quando.getMonth() === hoje.getMonth() &&
      quando.getDate() === hoje.getDate()
    );
  };

  const deHoje = matches.filter((match) => mesmoDia(match.kickoff)).length;
  const competicoes = new Set(matches.map((match) => match.league)).size;

  // "Competições" é a palavra certa — o quadro cobre a Champions e as
  // selecções, que não são ligas — mas a 320px a célula tem 82 pixels e a
  // palavra precisa de mais. Abaixo de 360px entra a curta, que é como a
  // barra de navegação já chama a mesma página.
  const indicadores = [
    { label: "Analisados", curta: "Analisados", value: matches.length },
    { label: "Hoje", curta: "Hoje", value: deHoje },
    { label: "Competições", curta: "Ligas", value: competicoes },
  ];

  return (
    <header>
      <h1 className="sl-section-title">Intelligence Hub</h1>
      <p className="sl-meta mt-1 first-letter:uppercase">
        {data.format(hoje)}
      </p>

      <div className="mt-4 grid grid-cols-3 divide-x divide-border overflow-hidden rounded-xl border border-border bg-card">
        {indicadores.map((item) => (
          // px-3 e não px-4: a 320px cada célula tem 106 pixels, e dezasseis
          // de cada lado deixavam setenta e quatro para "Competições", que
          // precisa de setenta e dois. Doze de cada lado chegam.
          <div key={item.label} className="px-3 py-3 min-[360px]:px-4">
            <p className="sl-micro truncate">
              <span className="min-[360px]:hidden">{item.curta}</span>
              <span className="hidden min-[360px]:inline">{item.label}</span>
            </p>
            {loading ? (
              <div className="sl-skeleton mt-1.5 h-5 w-10" />
            ) : (
              <p className="font-mono-data mt-0.5 text-[20px] font-semibold text-foreground">
                {failed ? "—" : item.value}
              </p>
            )}
          </div>
        ))}
      </div>

      {/* O estado, numa linha, e só quando há estado para dar. */}
      {!loading && failed && (
        <p className="sl-micro mt-2 text-[hsl(32_90%_36%)] dark:text-[hsl(var(--warning))]">
          Não deu para ler o quadro de jogos. Os números voltam assim que a
          fonte responder.
        </p>
      )}

      {!loading && !failed && computedAt > 0 && (
        <p className="sl-micro mt-2 flex flex-wrap items-center gap-x-2">
          <span>Modelo calculado {freshness(computedAt)}</span>
          {unavailable.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[hsl(32_90%_36%)] dark:text-[hsl(var(--warning))]">
                sem dados de {unavailable.join(", ")}
              </span>
            </>
          )}
        </p>
      )}
    </header>
  );
}
