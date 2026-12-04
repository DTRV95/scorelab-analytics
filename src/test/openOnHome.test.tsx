import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { OpenOnHome } from "@/components/OpenOnHome";

/** Pretends the app is running from an icon on the home screen, or not. */
function installed(yes: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: yes && query.includes("standalone"),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }));
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <OpenOnHome />
      <Routes>
        <Route path="/dashboard" element={<p>Início</p>} />
        <Route path="/desafios" element={<p>A lista</p>} />
        <Route path="/desafios/:id" element={<p>Um desafio</p>} />
        <Route path="/reset-password" element={<p>Nova palavra-passe</p>} />
        <Route path="/login" element={<p>Entrar</p>} />
        <Route path="/" element={<p>Apresentação</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  sessionStorage.clear();
  installed(false);
});
afterEach(() => cleanup());

describe("abrir o ScoreLab", () => {
  it("abre no Início, venha o endereço de onde vier", () => {
    // O ícone lembra-se de onde foi criado. Um feito a olhar para um desafio
    // abria nesse desafio para o resto da vida.
    installed(true);

    renderAt("/desafios/abc");

    expect(screen.getByText("Início")).toBeInTheDocument();
  });

  it("abre no Início num separador do browser, e não onde o separador ficou", () => {
    // Isto corria só com a aplicação instalada. O argumento era que
    // sequestrar o endereço num browser parte os links que a aplicação
    // produz — e ela não produz nenhum: não há partilha, não há copiar
    // ligação, os convites chegam pela base de dados. O único endereço que
    // ela gera é o da recuperação de palavra-passe, e esse está preservado.
    //
    // O que acontecia sem isto: o browser restaura a última página onde se
    // esteve, e abrir o ScoreLab dava nos Desafios todas as vezes.
    installed(false);

    renderAt("/desafios/abc");

    expect(screen.getByText("Início")).toBeInTheDocument();
  });

  it("não interrompe um link que está a ser completado", () => {
    installed(true);

    renderAt("/reset-password");

    expect(screen.getByText("Nova palavra-passe")).toBeInTheDocument();
  });

  it("deixa quem não tem sessão ficar onde entra a sessão", () => {
    // Mandar o /login para o Início era um salto para nada: o
    // ProtectedRoute devolvia-o ao /login a seguir.
    installed(false);

    renderAt("/login");

    expect(screen.getByText("Entrar")).toBeInTheDocument();
  });

  it("only decides once per launch, so moving around afterwards sticks", () => {
    installed(true);

    // The launch itself.
    const first = renderAt("/desafios/abc");
    expect(screen.getByText("Início")).toBeInTheDocument();
    first.unmount();

    // The same app session, now opening a challenge on purpose. Coming back
    // from the background must not throw away what is on screen.
    renderAt("/desafios/abc");
    expect(screen.getByText("Um desafio")).toBeInTheDocument();
  });

  it("leaves Início alone when that is already the address", () => {
    installed(true);

    renderAt("/dashboard");

    expect(screen.getByText("Início")).toBeInTheDocument();
  });

  it("lets the front door handle the root, instead of racing it", () => {
    // "/" decides for itself: Início for somebody signed in, the public page
    // for everybody else.
    installed(true);

    renderAt("/");

    expect(screen.getByText("Apresentação")).toBeInTheDocument();
  });
});
