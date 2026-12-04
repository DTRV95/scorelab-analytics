/**
 * Banco de ensaio do Football Intelligence Design System.
 *
 * Escreve uma página dentro do `dist/` que liga o CSS **compilado** — não o
 * ficheiro de origem — e desenha as primitivas todas lado a lado. Serve para
 * uma coisa que nenhum teste de unidade faz: ver se o modo escuro, a semântica
 * das cores e o piso tipográfico se comportam, nos dois modos e nas duas
 * larguras, sem precisar de sessão iniciada na aplicação.
 *
 * Ligar o CSS compilado é o ponto. O Tailwind purga o que não encontra no
 * código, e isso já tinha escondido uma `.card-interactive` com um @apply
 * inválido durante sabe-se lá quanto tempo: uma regra que não chega ao build
 * não existe, e a única forma honesta de o saber é olhar para o build.
 *
 *     node scripts/design-harness.mjs            escreve dist/sistema.html
 *
 * As medidas e as cores vêm todas dos tokens; esta página não define cor
 * nenhuma própria, de propósito — se alguma coisa aqui se lê mal, é o sistema
 * que está mal e não a página.
 */

import { readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const DIST = "dist";

const folha = (await readdir(join(DIST, "assets")))
  .filter((nome) => nome.endsWith(".css"))
  .sort()
  .at(-1);

if (!folha) {
  console.error(
    "Não há CSS em dist/assets. Corre o build primeiro:\n" +
      "  VITE_SUPABASE_URL=… VITE_SUPABASE_ANON_KEY=… VITE_API_URL=… npm run build",
  );
  process.exit(1);
}

/** Um painel com o seu tom, como as páginas o usam. */
const secao = (tone, eyebrow, titulo, nota, corpo) => `
  <section class="sl-sec" data-tone="${tone}" style="margin-bottom:12px">
    <div style="display:flex;align-items:flex-start;gap:10px;padding:6px 8px 10px">
      <span class="sl-mark" data-tone="${tone}" style="width:32px;height:32px">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
             stroke="currentColor" stroke-width="2.25" stroke-linecap="round">
          <path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/>
        </svg>
      </span>
      <div style="min-width:0;flex:1">
        <p class="sl-sec-eyebrow">${eyebrow}</p>
        <h2 class="sl-sec-title">${titulo}<span class="sl-pill sl-pill-muted">7</span></h2>
        <p class="sl-meta" style="margin-top:2px">${nota}</p>
      </div>
    </div>
    ${corpo}
  </section>`;

/** Uma linha do quadro, com o enchimento que se mede a si próprio. */
const linha = (casa, fora, mercado, pct, verdict) => `
  <div class="sl-card sl-tap sl-meter"${verdict ? ` data-verdict="${verdict}"` : ""}
       style="--sl-meter:${pct}%;display:flex;align-items:center;gap:10px;padding:10px 12px;margin-bottom:6px">
    <span class="sl-crest-pair">
      <span class="sl-crest-fallback" style="width:20px;height:20px;font-size:9px">${casa.slice(0, 3).toUpperCase()}</span>
      <span class="sl-crest-fallback" style="width:20px;height:20px;font-size:9px">${fora.slice(0, 3).toUpperCase()}</span>
    </span>
    <div style="min-width:0;flex:1">
      <p style="font-size:14px;font-weight:700;letter-spacing:-0.015em" class="text-foreground">${casa} vs ${fora}</p>
      <p style="font-size:12.5px;font-weight:600" class="text-foreground">${mercado}</p>
      <p class="sl-meta" style="font-size:12px">19:45 · odd mín. <strong class="font-mono-data">${(100 / pct).toFixed(2)}</strong></p>
    </div>
    <p class="sl-figure ${
      verdict === "miss"
        ? "text-muted-foreground"
        : verdict === "hit"
          ? "sl-hero-figure sl-hero-figure-green"
          : "sl-hero-figure sl-hero-figure-intel"
    }" style="font-size:30px;line-height:1;${
      verdict === "miss"
        ? ""
        : verdict === "hit"
          ? "color:hsl(var(--sl-green))"
          : "color:hsl(var(--sl-intel))"
    }">${pct}<span style="font-size:16px">%</span></p>
  </div>`;

const pagina = `<!doctype html>
<html lang="pt">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Football Intelligence Design System</title>
<link rel="stylesheet" href="./assets/${folha}">
</head>
<body>
<div id="root">
<main style="max-width:1280px;margin:0 auto;padding:28px 16px 48px">

  <h1 class="sl-section-title" style="margin-bottom:4px">Football Intelligence</h1>
  <p class="sl-meta" style="margin-bottom:22px">
    As primitivas, com o CSS compilado. Nenhuma cor desta página é própria.
  </p>

  <!-- O bloco escuro: um por aplicação. -->
  <div class="sl-board" style="padding:18px 20px;margin-bottom:14px">
    <p class="sl-sec-eyebrow" style="color:rgba(255,255,255,0.6)">Banca</p>
    <p class="sl-figure" style="font-size:34px;line-height:1.1">1 284,50 €</p>
    <p style="font-size:13px;color:rgba(255,255,255,0.72);margin-top:2px">
      12 níveis · +184,50 € desde o início
    </p>
  </div>

  ${secao(
    "intel",
    "O que o modelo diz",
    "Jogos de hoje",
    "Azul é probabilidade. Três linhas, três estados.",
    linha("Bayern", "Paderborn", "1X", 85) +
      linha("Barça", "Celta", "Mais de 2.5 Golos", 64, "hit") +
      linha("Leverkusen", "M'gladbach", "Ambas Marcam", 58, "miss"),
  )}

  ${secao(
    "primary",
    "Para escolher",
    "A tua lista curta",
    "Laranja é a marca e a acção, não um resultado.",
    `<div style="display:flex;gap:8px;flex-wrap:wrap;padding:0 8px 8px">
       <button class="sl-chip" data-active="true">Todos</button>
       <button class="sl-chip">Premier League</button>
       <button class="sl-chip">La Liga</button>
       <button class="sl-btn-primary" style="padding:10px 18px;border:0">Analisar jogo</button>
     </div>`,
  )}

  ${secao(
    "green",
    "Já aconteceu",
    "Fechado",
    "Verde só aqui: resultado acontecido e positivo.",
    `<div style="display:flex;gap:6px;flex-wrap:wrap;padding:0 8px 8px">
       <span class="sl-pill sl-pill-win">ganhou</span>
       <span class="sl-pill sl-pill-loss">perdeu</span>
       <span class="sl-pill sl-pill-open">à espera</span>
       <span class="sl-pill sl-pill-muted">sem amostra</span>
     </div>`,
  )}

  ${secao(
    "amber",
    "À tua espera",
    "Boletim por fechar",
    "Âmbar é incerteza e aviso.",
    `<div style="padding:0 8px 8px">
       <input class="sl-field" style="width:100%;height:42px;padding:0 12px" value="2,15" aria-label="Odd">
     </div>`,
  )}

  <!-- O degrau de cima, e os esqueletos. -->
  <div style="display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">
    <div class="sl-raised" style="padding:16px">
      <p class="sl-sec-eyebrow">Levantado</p>
      <p class="sl-figure sl-hero-figure" style="font-size:26px">2,76</p>
      <p class="sl-meta">golos esperados</p>
    </div>
    <div class="sl-card" style="padding:16px">
      <p class="sl-sec-eyebrow">A chegar</p>
      <div class="sl-skeleton" style="height:14px;margin:8px 0"></div>
      <div class="sl-skeleton" style="height:14px;width:60%"></div>
    </div>
    <div class="sl-card" style="padding:16px">
      <p class="sl-sec-eyebrow">Piso tipográfico</p>
      <p class="sl-micro">12px — o mais pequeno que existe</p>
      <p class="sl-meta">13px — informação secundária</p>
      <p style="font-size:14px;font-weight:700" class="text-foreground">14px — o assunto da linha</p>
    </div>
  </div>

</main>
</div>
</body>
</html>`;

await writeFile(join(DIST, "sistema.html"), pagina);
console.log(`dist/sistema.html escrito, ligado a assets/${folha}`);
