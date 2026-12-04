import { Link, useLocation } from "react-router-dom";
import { BarChart3, Globe, Percent, Ticket, Trophy } from "lucide-react";
import { usePlanBoard } from "@/hooks/usePlanBoard";
import { cn } from "@/lib/utils";

/**
 * A barra de baixo.
 *
 * Era uma pílula escura a flutuar acima da página, com um halo laranja por
 * dentro, uma sombra de 38 pixels por baixo, e o Início erguido a meio num
 * disco laranja de 46px com dois anéis e uma sombra colorida — um botão a
 * sair da barra para cima, por ser a página para onde tudo volta.
 *
 * Era muito barulho para dizer uma coisa que já se diz acendendo um ícone.
 * Agora é uma barra: a superfície da aplicação, um fio por cima, cinco
 * destinos iguais, e o laranja só no sítio onde se está.
 *
 * Os cinco são os reais e não mudaram. Num telemóvel não há barra lateral,
 * por isso o que está aqui é tudo o que há: o quadro para encontrar um jogo,
 * os desafios para o apostar e seguir, as apostas soltas, e o que cada
 * competição dá. A banca não está aqui porque o saldo vive no topo de todas
 * as páginas e abre-se a partir dele.
 */
const items = [
  { title: "Início", url: "/dashboard", icon: BarChart3 },
  { title: "Jogos", url: "/probability", icon: Percent },
  { title: "Desafios", url: "/desafios", icon: Trophy },
  { title: "Apostas", url: "/apostas", icon: Ticket },
  { title: "Ligas", url: "/ligas", icon: Globe },
];

export function MobileBottomNav() {
  const location = useLocation();
  // Alguém à espera de uma resposta, na única barra que um telemóvel tem.
  const { invites } = usePlanBoard();

  return (
    <nav className="sl-bottomnav fixed inset-x-0 bottom-0 z-50 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] lg:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-5">
        {items.map((entry) => {
          const isActive =
            location.pathname === entry.url ||
            (entry.url === "/dashboard" && location.pathname === "/") ||
            (entry.url === "/probability" && location.pathname.startsWith("/match/"));
          const asking = entry.url === "/desafios" ? invites.length : 0;

          return (
            <Link
              key={entry.url}
              to={entry.url}
              aria-current={isActive ? "page" : undefined}
              // 56px de altura: a área de toque mínima são 44, e o rótulo
              // precisa dos outros doze.
              className={cn(
                "sl-tap relative flex h-14 min-w-0 flex-col items-center justify-center gap-1 transition-colors",
                isActive
                  ? "text-[hsl(var(--primary-ink))]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <entry.icon
                className="h-[18px] w-[18px]"
                strokeWidth={isActive ? 2.3 : 1.9}
              />
              {asking > 0 && (
                <span
                  className="absolute right-[18%] top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-semibold text-primary-foreground"
                  aria-label={`${asking} ${asking === 1 ? "convite" : "convites"}`}
                >
                  {asking}
                </span>
              )}
              <span className="max-w-full truncate text-[12px] font-medium">
                {entry.title}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
