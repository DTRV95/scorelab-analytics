import { describe, expect, it } from "vitest";
import {
  cornerVerdict,
  marginPp,
  VERDICT_LABEL,
} from "@/lib/cornerResults";

describe("margem de uma taxa de acerto", () => {
  it("é enorme com poucas apostas e aperta à medida que elas chegam", () => {
    const cinco = marginPp(4, 5)!;
    const trinta = marginPp(24, 30)!;
    const duzentas = marginPp(160, 200)!;

    expect(cinco).toBeGreaterThan(30);
    expect(trinta).toBeLessThan(cinco);
    expect(duzentas).toBeLessThan(trinta);
    expect(duzentas).toBeLessThan(6);
  });

  it("não devolve nada quando não há apostas nenhumas", () => {
    expect(marginPp(0, 0)).toBeNull();
  });
});

describe("o que se pode dizer do registo", () => {
  it("não diz nada abaixo de trinta apostas, por melhor que pareça", () => {
    // Quatro em cinco são 80% contra 64% prometidos. Parece ótimo e não é
    // nada: a margem a cinco apostas passa os trinta pontos.
    expect(cornerVerdict(4, 5, 64.3)).toBe("cedo");
    expect(cornerVerdict(5, 5, 50)).toBe("cedo");
    expect(cornerVerdict(0, 5, 64)).toBe("cedo");
    expect(VERDICT_LABEL.cedo).toBe("Ainda não dá para dizer");
  });

  it("chama certo ao desvio que cabe dentro da própria margem", () => {
    // 62 em 100 contra 60 prometidos: dois pontos, com margem de dez.
    expect(cornerVerdict(62, 100, 60)).toBe("certo");
  });

  it("só acusa o modelo quando o desvio passa a margem", () => {
    // 80 em 100 contra 60 prometidos: vinte pontos, margem de oito.
    expect(cornerVerdict(80, 100, 60)).toBe("acima");
    // 40 em 100 contra 60: vinte pontos para baixo.
    expect(cornerVerdict(40, 100, 60)).toBe("abaixo");
  });

  it("não inventa um veredicto sem saber o que foi prometido", () => {
    expect(cornerVerdict(60, 100, null)).toBe("cedo");
  });

  it("trata o limite dos trinta como limite e não como sugestão", () => {
    expect(cornerVerdict(29, 29, 50)).toBe("cedo");
    expect(cornerVerdict(30, 30, 50)).not.toBe("cedo");
  });
});
