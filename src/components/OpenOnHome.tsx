import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * Abrir o ScoreLab abre no Início, venha o endereço de onde vier.
 *
 * Um separador restaurado volta à página onde foi deixado. Um ícone no ecrã
 * de um telemóvel lembra-se do endereço em que foi criado — um atalho feito
 * a olhar para os Desafios abre nos Desafios para o resto da vida, e o
 * `start_url` do manifesto só manda nos atalhos criados depois de ele
 * existir. Em nenhum destes casos o endereço é uma escolha feita hoje.
 *
 * Isto corria só com a aplicação instalada. O argumento para não correr num
 * browser era que sequestrar o endereço parte os links que a aplicação
 * produz — e fui ver: ela não produz nenhum. Não há partilha, não há copiar
 * ligação, os convites chegam pela base de dados e não por URL. O único
 * endereço que a aplicação gera é o do `redirectTo` da recuperação de
 * palavra-passe, e esse está preservado aqui em baixo.
 *
 * O que fica de fora:
 *
 *   as páginas de autenticação   entrar e criar conta são onde quem não tem
 *                                sessão tem de poder ficar
 *   os endereços com testemunho  um `#access_token` é um link a ser
 *                                completado, não uma visita a começar
 *
 * E uma vez por arranque. Navegar dentro da aplicação a seguir não é da
 * conta deste componente.
 */

/** Uma vez por arranque: o que se navega depois não se toca. */
const LAUNCHED = "scorelab_launch_handled";

/** Endereços que são o próprio motivo da visita. */
const KEEP = [
  "/reset-password",
  "/forgot-password",
  "/login",
  "/signup",
];

export function OpenOnHome({ home = "/dashboard" }: { home?: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  // A decisão é do primeiro desenho de um arranque, não de cada mudança de
  // endereço a seguir.
  const decided = useRef(false);

  useEffect(() => {
    if (decided.current) return;
    decided.current = true;

    try {
      // Ir para segundo plano e voltar não é um arranque: a página continua
      // a ser a que foi deixada, e mandá-la para o Início deitava fora o que
      // lá estava. Só um arranque a frio tem o armazenamento de sessão
      // vazio.
      if (sessionStorage.getItem(LAUNCHED)) return;
      sessionStorage.setItem(LAUNCHED, "1");
    } catch {
      // Navegação privada, ou armazenamento desligado. Sem maneira de
      // distinguir um arranque do seguinte, deixa-se o endereço em paz.
      return;
    }

    const { pathname, hash } = location;
    if (pathname === home || pathname === "/") return;
    if (KEEP.some((kept) => pathname.startsWith(kept))) return;
    if (hash.includes("access_token") || hash.includes("type=recovery")) return;

    navigate(home, { replace: true });
  }, [home, location, navigate]);

  return null;
}
