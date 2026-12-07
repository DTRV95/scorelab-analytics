/**
 * A Home real, num servidor local, para se poder olhar para ela.
 *
 * A página inicial está atrás de autenticação e lê o quadro de jogos do
 * Supabase. Deste contentor não se chega nem ao Supabase nem ao motor no
 * Render, por isso não há maneira de abrir a aplicação verdadeira e tirar-lhe
 * uma fotografia — e uma página de demonstração com as primitivas não é a
 * aplicação, é um catálogo.
 *
 * Isto serve o `dist/` verdadeiro e responde ao que a aplicação pergunta:
 *
 *     /rest/v1/board_snapshots   os JOGOS REAIS, copiados do quadro que o
 *                                motor calculou e que está em produção
 *     /rest/v1/plan_*            uma banca de DEMONSTRAÇÃO, inventada aqui
 *     /data/*                    o motor, para o caso de a aplicação lá ir
 *
 * A sessão é sameada no localStorage pelo script das capturas: o cliente do
 * Supabase lê-a de lá e não vai à rede enquanto não expirar.
 *
 *     node scripts/home-preview.mjs [porta]
 *
 * O que é real e o que não é está marcado neste ficheiro, linha a linha, para
 * ninguém olhar para uma captura e tomar a banca por verdadeira.
 */

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const PORTA = Number(process.argv[2] ?? 8098);
const DIST = "dist";

/* ---------------------------------------------------------------------------
   JOGOS REAIS.

   Copiados do board_snapshots em produção, calculado pelo motor com os dados
   do dia. Os lambdas, as probabilidades e os cantos esperados são o que o
   ScoreLab diz hoje — nada aqui foi inventado nem arredondado.

   Os emblemas tambem sao reais: os URLs e as siglas vem do mesmo quadro, que
   desde esta sessao ja os traz — 115 em 115 jogos. Servem-se de
   crests.football-data.org, um CDN sem chave.

   Este contentor nao chega a esse CDN (nem a nenhum host externo), por isso
   NAS CAPTURAS tiradas aqui as imagens falham e desenha-se o recuo: a sigla
   de tres letras num disco. Em producao carregam. O que se ve nas capturas e
   o caminho de recuo a funcionar, nao o que o utilizador vai ver.
--------------------------------------------------------------------------- */

/** Equipa -> [URL do emblema, sigla]. Copiado do quadro em producao. */
const EMBLEMAS = Object.fromEntries(
  [
  ["Telstar", "1912", "TEL"],
  ["Groningen", "677", "GRO"],
  ["Bayern", "5", "FCB"],
  ["SC Paderborn", "29", "SCP"],
  ["Toulouse", "511", "TOU"],
  ["PSG", "524", "PSG"],
  ["Bologna", "103", "BOL"],
  ["Roma", "100", "ROM"],
  ["Sheffield Utd", "356", "SHE"],
  ["West Ham", "563", "WHU"],
  ["Alavés", "263", "ALA"],
  ["Espanyol", "80", "ESP"],
  ["Sporting CP", "498", "SPO"],
  ["Marítimo", "5575", "CSM"],
  ["Watford", "346", "WAT"],
  ["Millwall", "384", "MIL"],
  ["Bolton", "60", "BOL"],
  ["Blackburn", "59", "BLA"],
  ["Middlesbrough", "343", "MID"],
  ["Derby County", "342", "DER"],
  ["Bristol City", "387", "BRI"],
  ["Swansea", "72", "SWA"]
  ].map(([nome, id, tla]) => [
    nome,
    [`https://crests.football-data.org/${id}.png`, tla],
  ]),
);
const JOGOS_REAIS = [
  ["Eredivisie", "Telstar", "Groningen", "2026-12-04T19:00:00Z", "Ambas Marcam", 73.1, 70.6, 2.5, 46.3, "Média", 1.742, 2.07, 3.812, 10.33, 558812],
  ["Bundesliga", "Bayern", "SC Paderborn", "2026-12-04T19:30:00Z", "1X", 85.4, 71.7, 13.7, 41.7, "Baixa", 2.631, 0.806, 3.437, 10.39, 565882],
  ["Ligue 1", "Toulouse", "PSG", "2026-12-04T19:45:00Z", "2X", 66.1, 54.6, 11.5, 46.3, "Média", 1.32, 1.781, 3.101, 8.9, 559609],
  ["Serie A", "Bologna", "Roma", "2026-12-04T19:45:00Z", "2X", 65.3, 52.3, 13, 46.3, "Média", 1.343, 1.734, 3.076, 9.93, 558502],
  ["Championship", "Sheffield Utd", "West Ham", "2026-12-04T20:00:00Z", "2X", 61.3, 56, 5.3, 60, "Média", 1.403, 1.46, 2.863, 10.3, 561979],
  ["La Liga", "Alavés", "Espanyol", "2026-12-04T20:00:00Z", "1X", 72.2, 66, 6.2, 50.8, "Média", 1.652, 1.188, 2.84, 9.63, 564770],
  ["Liga Portugal", "Sporting CP", "Marítimo", "2026-12-04T20:15:00Z", "1X", 74.6, 60.7, 13.9, 41.7, "Baixa", 1.681, 1.052, 2.733, 8.73, 567365],
  ["Championship", "Watford", "Millwall", "2026-12-05T12:30:00Z", "1X", 73.8, 70.4, 3.4, 60, "Média", 1.627, 1.07, 2.697, 10.34, 561984],
  ["Championship", "Bolton", "Blackburn", "2026-12-05T12:30:00Z", "Ambas Marcam", 62.4, 58.8, 3.6, 60, "Média", 1.497, 1.435, 2.932, 10.66, 561983],
  ["Championship", "Middlesbrough", "Derby County", "2026-12-05T12:30:00Z", "1X", 83.7, 70.4, 13.3, 60, "Média", 2.275, 0.77, 3.045, 10.69, 561988],
  ["Championship", "Bristol City", "Swansea", "2026-12-05T12:30:00Z", "Menos de 3.5 Golos", 69.3, 65.7, 3.6, 60, "Média", 1.449, 1.269, 2.718, 10.66, 561977],
].map(
  ([
    league, home_name, away_name, kickoff, headline_market, headline_pct,
    league_pct, edge_pp, amostra_pct, amostra_label, lambda_casa, lambda_fora,
    total_golos_esperados, total_cantos_esperados, fixture_id,
  ]) => ({
    fixture_id, league, home_name, away_name, kickoff, headline_market,
    headline_pct, league_pct, edge_pp, amostra_pct, amostra_label,
    lambda_casa, lambda_fora, total_golos_esperados, total_cantos_esperados,
    home_crest: EMBLEMAS[home_name]?.[0] ?? null,
    home_tla: EMBLEMAS[home_name]?.[1] ?? null,
    away_crest: EMBLEMAS[away_name]?.[0] ?? null,
    away_tla: EMBLEMAS[away_name]?.[1] ?? null,
    mercados: [],
  }),
);

/* As datas do quadro são de um dia concreto. Para a página o mostrar como
   "hoje" e "amanhã" em qualquer dia em que isto se corra, os jogos deslizam
   em bloco — as horas, as competições e todos os números ficam como estão. */
function comDatasDeHoje() {
  const primeiro = new Date(JOGOS_REAIS[0].kickoff);
  const hoje = new Date();
  const deslize =
    new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate()).getTime() -
    new Date(
      primeiro.getFullYear(),
      primeiro.getMonth(),
      primeiro.getDate(),
    ).getTime();

  return JOGOS_REAIS.map((jogo) => ({
    ...jogo,
    kickoff: new Date(new Date(jogo.kickoff).getTime() + deslize).toISOString(),
  }));
}

/* ---------------------------------------------------------------------------
   BANCA DE DEMONSTRAÇÃO.

   Isto é inventado. Nenhum destes números saiu de conta nenhuma: existem
   para o cartão de desempenho ter forma numa captura, em vez de aparecer
   vazio. Uma captura com uma banca a zero não mostra o componente.
--------------------------------------------------------------------------- */
const UTILIZADOR = "00000000-0000-4000-8000-000000000001";
const PLANO = "11111111-1111-4111-8111-111111111111";

const aposta = (dia, status, odds, stake, profitLoss) => ({
  id: `bet-${dia}`,
  plan_id: PLANO,
  user_id: UTILIZADOR,
  payload: {
    legs: [],
    odds,
    stake,
    day: dia,
    status,
    profitLoss,
    placedAt: new Date(Date.now() - (16 - dia) * 86400000).toISOString(),
    settledAt:
      status === "pending"
        ? null
        : new Date(Date.now() - (16 - dia) * 86400000 + 7200000).toISOString(),
  },
});

const APOSTAS_DEMO = [
  aposta(1, "green", 1.72, 60, 43.2),
  aposta(2, "green", 1.55, 65, 35.75),
  aposta(3, "red", 1.9, 70, -70),
  aposta(4, "green", 1.48, 64, 30.72),
  aposta(5, "green", 1.66, 70, 46.2),
  aposta(6, "red", 2.05, 76, -76),
  aposta(7, "green", 1.6, 70, 42),
  aposta(8, "green", 1.52, 74, 38.48),
  aposta(9, "green", 1.78, 80, 62.4),
  aposta(10, "red", 1.95, 85, -85),
  aposta(11, "green", 1.62, 80, 49.6),
  aposta(12, "green", 1.7, 86, 60.2),
  aposta(13, "pending", 1.65, 90, 0),
];

const TABELAS = {
  plans: [
    {
      id: PLANO,
      name: "Escada de Dezembro",
      starting_bankroll: 1000,
      target: 5000,
      created_by: UTILIZADOR,
      start_date: null,
      days: 30,
      rules: null,
      visible: true,
      template_key: null,
      ended_at: null,
      ended_by: null,
    },
  ],
  plan_members: [
    {
      plan_id: PLANO,
      user_id: UTILIZADOR,
      display_name: "David",
      starting_bankroll: 1000,
    },
  ],
  plan_bets: APOSTAS_DEMO,
  plan_funds: [],
  profiles: [
    { id: UTILIZADOR, display_name: "David", email: "demo@scorelab.test" },
  ],
};

const TIPOS = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function json(res, corpo, estado = 200) {
  const texto = JSON.stringify(corpo);
  res.writeHead(estado, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "*",
    "access-control-expose-headers": "content-range",
    "content-range": `0-${Math.max(0, (Array.isArray(corpo) ? corpo.length : 1) - 1)}/*`,
  });
  res.end(texto);
}

const servidor = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORTA}`);
  const caminho = url.pathname;

  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*",
      "access-control-allow-methods": "GET,POST,PATCH,DELETE,OPTIONS",
    });
    return res.end();
  }

  // O quadro de jogos, que é de onde a aplicação os lê.
  if (caminho === "/rest/v1/board_snapshots") {
    const jogos = comDatasDeHoje();
    return json(res, [
      {
        key: "days:7",
        matches: jogos.length,
        computed_at: new Date(Date.now() - 42 * 60000).toISOString(),
        payload: { matches: jogos, unavailable: [], skipped: 0, truncated: 0 },
      },
    ]);
  }

  // O quadro de valor, agora lido da tabela do Supabase e nao do motor.
  // O servidor de pre-visualizacao serve as duas portas: a aplicacao usa a
  // primeira, e a segunda fica para quem quiser ver o que o motor devolve.
  if (
    caminho === "/rest/v1/value_snapshots" ||
    caminho.startsWith("/data/value-board")
  ) {
    const jogos = comDatasDeHoje();
    const linha = (jogo, market, grupo, modelo, baixo, implicito, odd) => ({
      fixture_id: jogo.fixture_id,
      league: jogo.league,
      home_name: jogo.home_name,
      home_crest: jogo.home_crest ?? null,
      home_tla: jogo.home_tla ?? null,
      away_name: jogo.away_name,
      away_crest: jogo.away_crest ?? null,
      away_tla: jogo.away_tla ?? null,
      kickoff: jogo.kickoff,
      market,
      grupo,
      odds: odd,
      implied_pct: implicito,
      model_pct: modelo,
      model_low_pct: baixo,
      edge_pp: Math.round((modelo - implicito) * 10) / 10,
      edge_lb_pp: Math.round((baixo - implicito) * 10) / 10,
      derived_price: false,
      books: 9,
    });
    const rows = [];
    if (jogos[0]) rows.push(linha(jogos[0], "Mais de 2.5 Golos", "Golos", 58.4, 55.1, 51.3, 1.95));
    if (jogos[1]) rows.push(linha(jogos[1], "Casa", "Resultado", 47.2, 44.6, 41.8, 2.39));
    if (jogos[2]) rows.push(linha(jogos[2], "1X", "Resultado", 73.6, 71.2, 69.0, 1.45));
    if (jogos[3]) rows.push(linha(jogos[3], "Menos de 3.5 Golos", "Golos", 68.1, 65.4, 63.9, 1.56));
    rows.sort((a, b) => b.edge_lb_pp - a.edge_lb_pp);
    const quadro = {
      rows,
      fixtures_total: jogos.length,
      fixtures_priced: Math.min(jogos.length, 8),
      edge_lb_min_pp: 1.0,
      odds_min: 1.3,
      odds_max: 6.0,
    };
    // Pela porta do Supabase sai uma LINHA de tabela, com o carimbo das
    // horas; pela porta do motor sai o quadro em si.
    if (caminho === "/rest/v1/value_snapshots") {
      return json(res, [
        {
          key: "days:2",
          payload: quadro,
          rows: rows.length,
          computed_at: new Date(Date.now() - 3 * 3600_000).toISOString(),
        },
      ]);
    }
    return json(res, quadro);
  }

  if (caminho.startsWith("/rest/v1/")) {
    const tabela = caminho.slice("/rest/v1/".length);
    return json(res, TABELAS[tabela] ?? []);
  }

  // O motor. A aplicação só lá vai se o quadro guardado não servir.
  if (caminho.startsWith("/data/probability-board")) {
    return json(res, {
      matches: comDatasDeHoje(),
      unavailable: [],
      skipped: 0,
      truncated: 0,
    });
  }

  // O acerto do modelo, somado. Numeros REAIS: vieram do motor em producao,
  // Premier League, 110 jogos reprevistos e conferidos contra o resultado.
  // So a Premier esta aqui, por isso as amostras sao as de uma liga — e e
  // por isso que quase tudo diz "cedo": com cento e dez jogos a margem come
  // qualquer desvio, que e exactamente o que este ecra tem de mostrar.
  // O quadro de valor. Os jogos sao os reais do quadro em producao; as
  // odds sao inventadas aqui, porque a fonte de precos nao se alcanca deste
  // contentor. As vantagens estao dentro do que o modelo costuma dar — nao
  // sao as vantagens de sonho que fariam a captura parecer melhor do que o
  // produto e.

  if (caminho.startsWith("/data/accuracy-summary")) {
    const linha = (samples, diz, aconteceu) => {
      const p = aconteceu / 100;
      const margem = Math.round(2 * Math.sqrt((p * (1 - p)) / samples) * 1000) / 10;
      const desvio = Math.round((aconteceu - diz) * 10) / 10;
      const veredicto =
        samples < 200 ? "cedo"
        : Math.abs(desvio) <= margem ? "calibrado"
        : desvio > 0 ? "acima" : "abaixo";
      return { samples, predicted_pct: diz, actual_pct: aconteceu,
               gap_pp: desvio, margin_pp: margem, verdict: veredicto };
    };
    return json(res, {
      // Numeros REAIS, medidos em producao a 5 de Dezembro: 1386 jogos de
      // onze competicoes. A pre-visualizacao nao chega ao Render, por isso
      // estao copiados a mao — mas sao os que o endpoint devolveu.
      groups: [
        { grupo: "Resultado", ...linha(4158, 33.3, 33.3), markets: [
          { market: "Casa", ...linha(1386, 43.8, 44.7) },
          { market: "Empate", ...linha(1386, 25.8, 24.4) },
          { market: "Fora", ...linha(1386, 30.3, 30.9) },
        ] },
        { grupo: "Golos", ...linha(2772, 46.4, 45.3), markets: [
          { market: "Mais de 2.5 Golos", ...linha(1386, 58.5, 56.4) },
          { market: "Mais de 3.5 Golos", ...linha(1386, 34.2, 34.3) },
        ] },
        { grupo: "Cantos", ...linha(2673, 52.3, 51.6), markets: [
          { market: "Mais de 8.5 Cantos", ...linha(891, 63.9, 62.1) },
          { market: "Mais de 9.5 Cantos", ...linha(891, 52.2, 51.4) },
          { market: "Mais de 10.5 Cantos", ...linha(891, 40.7, 41.2) },
        ] },
        { grupo: "Ambas Marcam", ...linha(1386, 59.5, 57.6), markets: [
          { market: "Ambas Marcam", ...linha(1386, 59.5, 57.6) },
        ] },
      ],
      leagues_counted: ["Premier League", "La Liga", "Bundesliga", "Serie A",
        "Ligue 1", "Liga Portugal", "Championship", "Eredivisie",
        "Brasileirão", "Liga dos Campeões", "Campeonato da Europa"],
      leagues_missing: [],
      seasons_counted: ["época actual"],
      seasons_missing: 22,
      fixtures_scored: 1386,
      predictions: 16533,
      brier: 0.2257,
      baseline_brier: 0.2321,
      skill_pct: 2.8,
      calibration: [],
      // Os dois lados de cada linha. Os numeros dos cantos sao os medidos a
      // serio (95 jogos, prometidos 67,6%, sairam 70,5%); os golos sao os da
      // Premier League. O resto e demonstracao.
      pairs: [
        { linha: "2.5 golos", grupo: "Golos",
          mais: { market: "Mais de 2.5 Golos", ...linha(220, 56.3, 47.3) },
          menos: { market: "Menos de 2.5 Golos", ...linha(220, 43.7, 52.7) } },
        { linha: "9.5 cantos", grupo: "Cantos",
          mais: { market: "Mais de 9.5 Cantos", ...linha(95, 67.6, 70.5) },
          menos: { market: "Menos de 9.5 Cantos", ...linha(95, 32.4, 29.5) } },
        { linha: "Ambas marcam", grupo: "Ambas Marcam",
          mais: { market: "Ambas Marcam", ...linha(110, 58.4, 50.9) },
          menos: { market: "BTTS No", ...linha(110, 41.6, 49.1) } },
      ],
    });
  }

  if (caminho.startsWith("/data/")) return json(res, {});

  if (caminho.startsWith("/auth/v1/")) {
    return json(res, { id: UTILIZADOR, email: "demo@scorelab.test" });
  }

  // O resto é a aplicação: ficheiro se existir, index.html se não — que é o
  // que um servidor de aplicação de página única faz.
  const relativo = normalize(caminho).replace(/^(\.\.[/\\])+/, "").slice(1);
  for (const alvo of [relativo, "index.html"]) {
    if (!alvo) continue;
    try {
      const corpo = await readFile(join(DIST, alvo));
      res.writeHead(200, {
        "content-type": TIPOS[extname(alvo)] ?? "application/octet-stream",
      });
      return res.end(corpo);
    } catch {
      /* tenta o seguinte */
    }
  }

  res.writeHead(404);
  res.end("não há");
});

servidor.listen(PORTA, "127.0.0.1", () => {
  console.log(`Home real em http://127.0.0.1:${PORTA}/dashboard`);
  console.log(`  jogos: reais, do quadro em produção (${JOGOS_REAIS.length})`);
  console.log(`  banca: demonstração, inventada neste ficheiro`);
});
