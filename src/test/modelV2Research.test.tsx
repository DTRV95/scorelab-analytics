import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ModelV2Research } from "@/components/ModelV2Research";

afterEach(cleanup);

describe("experimental model lab", () => {
  it("identifies retrospective results and lets the user inspect both double-chance markets", () => {
    render(<ModelV2Research />);
    expect(screen.getByText(/Não são previsões arquivadas antes do jogo/)).toBeInTheDocument();
    expect(screen.getByText(/Teste final: 82 jogos/)).toBeInTheDocument();
    expect(screen.getByText(/snapshots imutáveis estão em protótipo local/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Mercado"), { target: { value: "2X" } });
    expect(screen.getByText(/Contagens por faixa:/)).toHaveTextContent("80%-90%: 0");
    expect(screen.getByText(/^2X: V1/)).toBeInTheDocument();
  });
});
