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
      groups: [
        { grupo: "Resultado", ...linha(330, 33.3, 33.3), markets: [] },
        { grupo: "Cantos", ...linha(95, 67.6, 70.5), markets: [] },
        { grupo: "Combinados", ...linha(440, 47.2, 47.5), markets: [] },
        { grupo: "Golos", ...linha(220, 44.3, 39.1), markets: [] },
        { grupo: "Ambas Marcam", ...linha(110, 58.4, 50.9), markets: [] },
      ].sort((a, b) =>
        (a.verdict === "cedo") - (b.verdict === "cedo") ||
        Math.abs(a.gap_pp) - Math.abs(b.gap_pp)),
      leagues_counted: ["Premier League"],
      leagues_missing: ["Bundesliga", "La Liga", "Liga Portugal"],
      fixtures_scored: 110,
      predictions: 1870,
      brier: 0.1842,
      baseline_brier: 0.1996,
      skill_pct: 7.7,
      // As faixas da curva. Com uma só liga, as pontas são finas de propósito
      // — é o que acontece a sério, e é o que o corte das trinta previsões
      // tem de apanhar.
      calibration: [
        { bucket: "0-10", samples: 18, predicted_pct: 6.1, actual_pct: 11.1, gap_pp: 5.0, margin_pp: 14.8 },
        { bucket: "10-20", samples: 96, predicted_pct: 15.4, actual_pct: 13.5, gap_pp: -1.9, margin_pp: 7.0 },
        { bucket: "20-30", samples: 188, predicted_pct: 25.1, actual_pct: 27.1, gap_pp: 2.0, margin_pp: 6.5 },
        { bucket: "30-40", samples: 240, predicted_pct: 35.0, actual_pct: 32.9, gap_pp: -2.1, margin_pp: 6.1 },
        { bucket: "40-50", samples: 276, predicted_pct: 45.2, actual_pct: 44.2, gap_pp: -1.0, margin_pp: 6.0 },
        { bucket: "50-60", samples: 302, predicted_pct: 54.6, actual_pct: 51.0, gap_pp: -3.6, margin_pp: 5.8 },
        { bucket: "60-70", samples: 264, predicted_pct: 64.8, actual_pct: 67.4, gap_pp: 2.6, margin_pp: 5.8 },
        { bucket: "70-80", samples: 214, predicted_pct: 74.6, actual_pct: 72.9, gap_pp: -1.7, margin_pp: 6.1 },
        { bucket: "80-90", samples: 182, predicted_pct: 84.3, actual_pct: 86.3, gap_pp: 2.0, margin_pp: 5.1 },
        { bucket: "90-100", samples: 90, predicted_pct: 93.1, actual_pct: 94.4, gap_pp: 1.3, margin_pp: 4.8 },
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
