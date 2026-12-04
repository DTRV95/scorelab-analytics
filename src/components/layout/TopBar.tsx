import { Download, LogOut, Search, User } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { downloadScoreLabExport } from "@/lib/exportData";
import { OPEN_COMMAND_CENTER_EVENT } from "@/components/ScoreLabCommandCenter";
import { Wordmark } from "@/components/Wordmark";
import { useAuth } from "@/contexts/AuthContext";
import { usePlanBoard } from "@/hooks/usePlanBoard";
import { useScrolled } from "@/hooks/useScrolled";
import { cn } from "@/lib/utils";

// Com cêntimos. Arredondar aos euros deixava a barra mais limpa e mudava o
// que o número diz: uma banca de 22,40 € não é 22 €, e quem a segue segue-a
// ao cêntimo.
const eur = new Intl.NumberFormat("pt-PT", {
  style: "currency",
  currency: "EUR",
});

/**
 * O cabeçalho.
 *
 * Era um degradê laranja a toda a largura, em todas as páginas, com um brilho
 * radial por cima, um fio escuro por baixo e uma sombra laranja — mais um
 * saldo dentro de uma pílula preta e um botão branco com o laranja da casa
 * por dentro. Isso é a barra de uma casa de apostas, e estava por cima de
 * tudo o que esta aplicação mostra.
 *
 * Agora é a superfície da aplicação com um fio por baixo: a marca à esquerda,
 * e à direita o que se faz a partir daqui. O laranja saiu do cabeçalho e
 * ficou onde serve — na acção e no sítio onde se está.
 *
 * O saldo fica, mas calado e só a partir de `sm`. Num telemóvel está no
 * cartão de desempenho do Início, e tirá-lo daqui sem o pôr em lado nenhum
 * seria esconder uma coisa que as pessoas abrem a aplicação para ver.
 */
export function TopBar() {
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const { balance, loading } = usePlanBoard();
  const scrolled = useScrolled();

  const openCommandCenter = () => {
    window.dispatchEvent(new Event(OPEN_COMMAND_CENTER_EVENT));
  };

  const handleSignOut = async () => {
    // Sair da área protegida primeiro, para o ProtectedRoute nunca ver o
    // estado de sessão terminada e atirar a pessoa para /login.
    navigate("/");
    await signOut();
  };

  const iconButton =
    "inline-flex h-10 w-10 flex-none items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground";

  return (
    <header data-scrolled={scrolled} className="sl-topbar px-4 md:px-6">
      <div className="flex h-14 items-center justify-between gap-3">
        <Link to="/dashboard" className="sl-tap flex-none lg:hidden">
          <Wordmark size={19} />
        </Link>

        <button
          type="button"
          onClick={openCommandCenter}
          title="Pesquisar (Ctrl K)"
          className="sl-tap hidden h-10 min-w-0 items-center gap-2 rounded-lg border border-border bg-[hsl(var(--sl-surface))] px-3 text-[13px] text-muted-foreground transition-colors hover:border-muted-foreground/35 hover:text-foreground sm:flex sm:w-56 md:w-72"
        >
          <Search className="h-4 w-4 flex-none" strokeWidth={1.9} />
          <span className="truncate">Pesquisar equipa, liga, mercado…</span>
        </button>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={openCommandCenter}
            title="Pesquisar"
            className={cn(iconButton, "sm:hidden")}
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </button>

          <Link
            to="/bankroll"
            title="O teu saldo, em tudo"
            className="sl-tap hidden h-10 items-center rounded-lg px-2.5 transition-colors hover:bg-muted sm:flex"
          >
            {/* Um travessão até se saber: um valor em euros que aparece a
                zero e depois salta lê-se como dinheiro perdido durante o
                tempo que está no ecrã. */}
            <span className="font-mono-data text-[14px] font-semibold text-foreground">
              {loading ? "—" : eur.format(balance.total)}
            </span>
          </Link>

          <button
            type="button"
            onClick={downloadScoreLabExport}
            title="Exportar dados"
            className={cn(iconButton, "hidden md:inline-flex")}
          >
            <Download className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </button>

          <Link to="/settings" title="O teu perfil" className={iconButton}>
            <User className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </Link>

          <button
            type="button"
            onClick={handleSignOut}
            title="Terminar sessão"
            className={iconButton}
          >
            <LogOut className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </button>
        </div>
      </div>
    </header>
  );
}
