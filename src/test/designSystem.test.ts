import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * As regras do Football Intelligence Design System que um teste consegue
 * guardar.
 *
 * Um sistema de design morre da mesma maneira todas as vezes: alguém tem
 * pressa, escreve um `text-[10px]` ou um `fill="rgba(34,197,94,.82)"` num
 * componente, e seis meses depois há quatro sistemas outra vez. Estes testes
 * são a cerca. Não dizem se uma página está bonita — dizem se as decisões
 * tomadas na Fase 1 continuam a valer.
 *
 * Dois deles são catracas: contam o que ainda está por arrumar e exigem que o
 * número não suba. O redesenho vai por fases, e a alternativa honesta a uma
 * catraca seria arrumar as 429 ocorrências hoje, em páginas que ainda vão ser
 * reescritas de qualquer maneira.
 */

const SRC = join(process.cwd(), "src");

function ficheiros(dir: string, extensoes: string[]): string[] {
  const achados: string[] = [];
  for (const entrada of readdirSync(dir)) {
    const caminho = join(dir, entrada);
    if (statSync(caminho).isDirectory()) {
      achados.push(...ficheiros(caminho, extensoes));
    } else if (extensoes.some((ext) => entrada.endsWith(ext))) {
      achados.push(caminho);
    }
  }
  return achados;
}

const css = readFileSync(join(SRC, "index.css"), "utf8");

describe("semântica das cores", () => {
  it("o enchimento de uma linha por omissão é azul, que é a cor da probabilidade", () => {
    // Era verde e proporcional à percentagem: dizia ao olho que 85% de 1X já
    // tinha ganho. O verde fica para o que já aconteceu.
    const meter = css.slice(
      css.indexOf(".sl-meter::before"),
      css.indexOf(".sl-meter[data-verdict=\"hit\"]"),
    );
    expect(meter).toContain("--sl-intel");
    expect(meter).not.toContain("--sl-green");
  });

  it("um resultado acertado é verde e um falhado é vermelho", () => {
    expect(css).toMatch(/\.sl-meter\[data-verdict="hit"\]::before[\s\S]{0,220}--sl-green/);
    expect(css).toMatch(/\.sl-meter\[data-verdict="miss"\]::before[\s\S]{0,220}--destructive/);
  });

  it("há um halo azul para probabilidades e um verde para resultados", () => {
    expect(css).toContain(".sl-hero-figure-intel");
    expect(css).toContain(".sl-hero-figure-green");
  });
});

describe("modo escuro", () => {
  it("todos os tokens do claro têm par no escuro", () => {
    const bloco = (selector: string) => {
      const inicio = css.indexOf(selector);
      return css.slice(inicio, css.indexOf("\n  }", inicio));
    };
    const nomes = (texto: string) =>
      new Set(texto.match(/--[a-z-]+(?=:)/g) ?? []);

    const claro = nomes(bloco("  :root {"));
    const escuro = nomes(bloco("  .dark {"));

    // O --radius e o gradiente de luz não mudam com o modo; tudo o resto sim.
    const semPar = [...claro].filter(
      (token) => !escuro.has(token) && token !== "--radius",
    );
    expect(semPar).toEqual([]);
  });

  it("as superfícies com luz branca escrita à mão têm versão escura", () => {
    // Um fio branco a 95% no topo de um cartão é o que o faz parecer pousado
    // sobre papel. Sobre um cartão a 11% de luminosidade é um risco.
    for (const primitiva of [".sl-card", ".sl-raised", ".sl-sec", ".sl-mark"]) {
      expect(css).toContain(`.dark ${primitiva}`);
    }
  });
});

describe("tipografia", () => {
  it("nenhuma primitiva do sistema desce abaixo de 12px", () => {
    const tamanhos = [...css.matchAll(/font-size:\s*(\d+(?:\.\d+)?)px/g)].map(
      (achado) => Number(achado[1]),
    );
    expect(tamanhos.length).toBeGreaterThan(4);
    expect(Math.min(...tamanhos)).toBeGreaterThanOrEqual(12);
  });

  it("o texto minúsculo nas páginas só pode diminuir", () => {
    // Uma catraca, não um limite: 429 era o que havia quando o piso foi
    // decidido, e cada fase do redesenho baixa este número. Se subir, alguém
    // escreveu um text-[10px] novo — e é isso que este teste apanha.
    const MAXIMO = 429;

    const encontrados = ficheiros(SRC, [".tsx"]).flatMap((caminho) =>
      readFileSync(caminho, "utf8").match(
        /text-\[(?:9|10|11)(?:\.\d)?px\]/g,
      ) ?? [],
    );

    expect(encontrados.length).toBeLessThanOrEqual(MAXIMO);
  });
});

describe("gráficos", () => {
  it("os quatro consumidores de recharts não têm cores fora dos tokens", () => {
    const consumidores = ficheiros(SRC, [".tsx"]).filter((caminho) =>
      readFileSync(caminho, "utf8").includes('from "recharts"'),
    );

    expect(consumidores.length).toBeGreaterThanOrEqual(4);

    for (const caminho of consumidores) {
      const texto = readFileSync(caminho, "utf8")
        // Os comentários contam o que lá estava antes e nomeiam as cores
        // mortas de propósito; o que interessa é o código.
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/\/\/[^\n]*/g, "");

      expect(texto, `${caminho} tem uma cor crua`).not.toMatch(
        /rgba?\(\s*\d|hsl\(\s*\d|#[0-9a-fA-F]{6}/,
      );
    }
  });

  it("o tema dos gráficos é o único sítio onde as séries têm cor", () => {
    const tema = readFileSync(join(SRC, "lib/chartTheme.ts"), "utf8");
    for (const serie of ["modelo", "mercado", "aconteceu", "positivo"]) {
      expect(tema).toContain(`${serie}:`);
    }
    // Azul para o que o modelo diz; o verde é de resultados.
    expect(tema).toMatch(/modelo:\s*"hsl\(var\(--sl-intel\)\)"/);
  });
});

describe("CSS morto", () => {
  it("nenhum @apply chama uma classe da casa que não existe", () => {
    // Havia um: `.card-interactive { @apply card-shadow-hover }`, e essa
    // classe não existe em sítio nenhum. Não rebentava o build só porque a
    // regra nunca era usada e o Tailwind a purgava antes de a resolver — ou
    // seja, era uma armadilha para o primeiro que escrevesse
    // `card-interactive` numa página.
    //
    // O teste olha só para as classes com a cara das nossas (sl-*, card-*,
    // *-surface): uma utilitária do Tailwind resolve-se no build e o build é
    // quem a valida, mas uma classe nossa só existe se estiver escrita aqui.
    // Sem os comentários: este ficheiro conta o que lá esteve antes, e um
    // comentário a dizer "aqui havia @apply card-shadow-hover" não é um
    // @apply — foi o primeiro que este teste apanhou, a si próprio.
    const codigo = css.replace(/\/\*[\s\S]*?\*\//g, "");

    const aplicadas = [...codigo.matchAll(/@apply ([^;]+);/g)].flatMap(
      (achado) => achado[1].trim().split(/\s+/),
    );

    const daCasa = aplicadas.filter((classe) =>
      /^(sl-|card-|.*-surface$)/.test(classe),
    );

    for (const classe of daCasa) {
      expect(css, `@apply ${classe} sem regra que a defina`).toContain(
        `.${classe} `,
      );
    }
  });

  it("a barra de deslocamento está definida uma vez só", () => {
    // Estavam duas: a desenhada com tokens em @layer base, e uma cópia fora
    // de qualquer camada com o cinzento do tema escuro antigo. Fora de camada
    // ganha sempre, por isso a que se via era a errada.
    const quantas = (css.match(/::-webkit-scrollbar-thumb\s*\{/g) ?? []).length;
    expect(quantas).toBe(1);
  });
});
