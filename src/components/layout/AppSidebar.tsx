import { Link, useLocation } from "react-router-dom";
import { cn } from "@/lib/utils";
import {
  BarChart3,
  ChevronLeft,
  Gauge,
  Globe,
  LayoutDashboard,
  ListOrdered,
  Percent,
  Trophy,
  User,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Wordmark } from "@/components/Wordmark";
import { useAuth } from "@/contexts/AuthContext";
import { usePlanBoard } from "@/hooks/usePlanBoard";
import { planNews } from "@/lib/planNews";
import { seenByPlan } from "@/lib/seenStore";

interface NavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  /** A entrada dos desafios, que carrega o que aconteceu em todos eles. */
  challenges?: boolean;
}

/**
 * Todas as páginas, numa lista.
 *
 * Em português, como as páginas que abrem. Eram seis entradas para dezoito
 * rotas, e cinco páginas reais não estavam em menu nenhum: a banca, as
 * análises, os cantos. Chegava-se-lhes por atalhos dentro de outras páginas
 * ou por não se chegar de todo.
 */
const navItems: NavItem[] = [
  { title: "Início", url: "/dashboard", icon: LayoutDashboard },
  { title: "Jogos", url: "/probability", icon: Percent },
  { title: "Desafios", url: "/desafios", icon: Trophy, challenges: true },
  { title: "Classificações", url: "/classificacoes", icon: ListOrdered },
  { title: "Banca", url: "/bankroll", icon: Wallet },
  { title: "Análises", url: "/dashboard/analises", icon: BarChart3 },
  { title: "Ligas", url: "/ligas", icon: Globe },
  { title: "Acerto do modelo", url: "/accuracy", icon: Gauge },
  { title: "Perfil", url: "/settings", icon: User },
];

/**
 * A barra lateral.
 *
 * Midnight Navy, como a referência manda: é a superfície que emoldura a
 * aplicação e a única grande superfície escura no modo claro. A marca é a
 * palavra, não um ícone de barras dentro de um quadrado laranja — isso era um
 * ícone de biblioteca a fazer de logótipo.
 *
 * O sítio onde se está diz-se com um fio laranja à esquerda e o texto a
 * branco, não com um bloco de cor: num menu de nove entradas, um bloco pintado
 * é a coisa mais pesada do ecrã, e está sempre lá.
 */
export function AppSidebar() {
  const location = useLocation();
  const { user } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  // Lido da cópia que a aplicação já tem, em vez de pedido outra vez aqui: a
  // barra está em todas as páginas, e a consulta dela também estava.
  const { members, allBets, funds, invites } = usePlanBoard();

  // Tudo o que os outros jogadores fizeram, em todos os desafios, desde a
  // última vez que esta pessoa olhou para cada um.
  const waiting = useMemo(() => {
    const since = seenByPlan(user?.id ?? "");
    return planNews({
      userId: user?.id ?? "",
      members,
      bets: allBets,
      funds,
      since,
    }).length;
  }, [user?.id, members, allBets, funds]);

  return (
    <div
      className={cn(
        "relative hidden shrink-0 transition-[width] duration-200 lg:block",
        collapsed ? "w-16" : "w-[228px]",
      )}
    >
      <aside
        className={cn(
          "fixed left-0 top-0 z-40 flex h-screen flex-col bg-[hsl(var(--sl-nav))] transition-[width] duration-200",
          collapsed ? "w-16" : "w-[228px]",
        )}
      >
        <div className="flex h-14 flex-none items-center px-4">
          <Link to="/dashboard" className="sl-tap overflow-hidden">
            {collapsed ? (
              <span className="font-display text-[19px] font-bold tracking-[-0.04em] text-white">
                s<span className="text-primary">.</span>
              </span>
            ) : (
              <span className="font-display text-[20px] font-bold leading-none tracking-[-0.04em] text-white">
                score<span className="text-primary">lab.</span>
              </span>
            )}
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-2">
          <div className="space-y-0.5">
            {navItems.map((item) => {
              // Todas as páginas de um desafio ficam atrás desta entrada, por
              // isso a entrada tem de ficar acesa em todas elas.
              const isActive =
                location.pathname === item.url ||
                (item.url === "/classificacoes" && location.pathname.startsWith("/classificacoes/")) ||
                (item.challenges && location.pathname.startsWith("/desafios"));
              const unseen = item.challenges ? waiting : 0;
              // Um convite é alguém à espera de resposta, o que é mais alto do
              // que uma aposta registada enquanto esta pessoa estava fora.
              const asking = item.challenges ? invites.length : 0;

              return (
                <Link
                  key={item.url}
                  to={item.url}
                  aria-current={isActive ? "page" : undefined}
                  title={collapsed ? item.title : undefined}
                  className={cn(
                    "relative flex h-10 items-center gap-3 rounded-lg px-3 text-[13px] transition-colors",
                    isActive
                      ? "bg-white/[0.07] font-semibold text-white"
                      : "font-medium text-white/60 hover:bg-white/[0.04] hover:text-white/90",
                  )}
                >
                  {isActive && (
                    <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-primary" />
                  )}
                  <item.icon
                    className="h-[17px] w-[17px] flex-shrink-0"
                    strokeWidth={1.9}
                  />
                  {!collapsed && <span className="truncate">{item.title}</span>}
                  {/* Um ponto quer dizer que aconteceu alguma coisa, aqui como
                      em todo o lado nesta aplicação. */}
                  {!collapsed && asking > 0 && (
                    <span
                      className="ml-auto flex-none rounded-md bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground"
                      aria-label={`${asking} ${asking === 1 ? "convite" : "convites"}`}
                    >
                      {asking}
                    </span>
                  )}
                  {!collapsed && asking === 0 && unseen > 0 && (
                    <span
                      className="ml-auto flex-none rounded-md bg-white/10 px-1.5 text-[11px] font-semibold text-white/80"
                      aria-label={`${unseen} ${unseen === 1 ? "novidade" : "novidades"}`}
                    >
                      {unseen}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </nav>

        <div className="flex-none p-3">
          <button
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? "Abrir o menu" : "Encolher o menu"}
            className="flex h-9 w-full items-center justify-center rounded-lg text-white/50 transition-colors hover:bg-white/[0.06] hover:text-white/90"
          >
            <ChevronLeft
              className={cn(
                "h-4 w-4 transition-transform duration-200",
                collapsed && "rotate-180",
              )}
              strokeWidth={1.9}
            />
          </button>
        </div>
      </aside>
    </div>
  );
}
