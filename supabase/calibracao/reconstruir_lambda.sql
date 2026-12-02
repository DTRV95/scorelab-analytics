-- Reconstruir o lambda do modelo em cima dos jogos reais, para o medir.
--
-- NAO E UMA MIGRACAO. E o guião da medição que fixou GOALS_SHRINK_BASE em
-- backend/model.py. Corre-se à mão quando se quiser repetir ou refazer a
-- medição; as tabelas que cria são de rascunho e apagam-se no fim (ver o
-- final do ficheiro).
--
-- Fonte: fd_match, 23 643 jogos de oito campeonatos entre 2018/19 e 2026/27,
-- descarregados do football-data.co.uk. Cada jogo tem resultado; 20 653 têm
-- preço de fecho.
--
-- O que isto faz: para cada jogo, calcula o lambda que o modelo teria dito
-- naquele dia, usando SO jogos anteriores, e com as mesmas regras de
-- backend/model.py — registo em casa do visitado, registo fora do visitante,
-- dentro da liga e da época, encolhimento de 6 jogos (DEFAULT_SHRINKAGE_
-- MATCHES), bases de liga a rolar com um prior de 30 jogos em 1,45/1,15, e os
-- limites de 0,45 a 2,2 nas forças e 0,15 a 3,8 / 3,4 no lambda.
--
-- A janela é `rows between unbounded preceding and 1 preceding`, logo não há
-- fuga: nenhum jogo entra no seu próprio lambda.
--
-- O que saiu daqui (ver o comentário de GOALS_SHRINK_BASE para o resto):
--
--   * lambda total médio 2,7483 contra 2,7614 real. A ESCALA esta certa.
--   * o Poisson cru, sem calibração nenhuma, acerta todos os mercados a menos
--     de ponto e meio na média: Casa +0,3, Empate -0,8, Fora +0,5,
--     Mais de 2.5 -1,4, Mais de 3.5 -0,1, Ambas Marcam -1,3.
--   * mas por faixa de probabilidade os golos estão muito mal: quando diz
--     26,5% entra 43,9%, e quando diz 82,6% entra 66,7%. O lambda esta
--     DEMASIADO ESPALHADO.
--   * a correcção 1,45 + 0,475*total, ajustada em 17 691 jogos até Junho de
--     2024 e medida nos 5 952 seguintes, melhora os quatro mercados.

drop table if exists ml_feat;
create table ml_feat as
with g as (
  select liga, epoca, dia, casa, fora, gc, gf,
         cantos_casa, cantos_fora, baliza_casa, baliza_fora,
         avgch, avgcd, avgca, avgc_o25,
         (row_number() over (order by dia, liga, casa))::int as n
  from fd_match
),
-- o registo do visitado nos jogos EM CASA dele, so antes deste jogo
h as (
  select n,
    coalesce(count(*) over w, 0) as nh,
    coalesce(sum(gc)  over w, 0) as sh,
    coalesce(sum(gf)  over w, 0) as chd
  from g
  window w as (partition by liga, epoca, casa order by dia, n
               rows between unbounded preceding and 1 preceding)
),
-- o registo do visitante nos jogos FORA dele, so antes deste jogo
a as (
  select n,
    coalesce(count(*) over w, 0) as na,
    coalesce(sum(gf)  over w, 0) as sa,
    coalesce(sum(gc)  over w, 0) as cad
  from g
  window w as (partition by liga, epoca, fora order by dia, n
               rows between unbounded preceding and 1 preceding)
),
-- as bases da liga, tambem so com o que ja aconteceu
lb as (
  select n,
    coalesce(count(*) over w, 0) as nl,
    coalesce(sum(gc)  over w, 0) as slh,
    coalesce(sum(gf)  over w, 0) as sla
  from g
  window w as (partition by liga, epoca order by dia, n
               rows between unbounded preceding and 1 preceding)
),
base as (
  select g.*, h.nh, h.sh, h.chd, a.na, a.sa, a.cad, lb.nl,
    (lb.slh + 1.45 * 30) / (lb.nl + 30)::float as lh,
    (lb.sla + 1.15 * 30) / (lb.nl + 30)::float as la
  from g join h using (n) join a using (n) join lb using (n)
),
rates as (
  select base.*, nh / (nh + 6.0)::float as wh, na / (na + 6.0)::float as wa
  from base
),
blended as (
  select rates.*,
    case when nh = 0 then lh else (sh  / nh::float) * wh + lh * (1 - wh) end as har,
    case when nh = 0 then la else (chd / nh::float) * wh + la * (1 - wh) end as hdr,
    case when na = 0 then la else (sa  / na::float) * wa + la * (1 - wa) end as aar,
    case when na = 0 then lh else (cad / na::float) * wa + lh * (1 - wa) end as adr
  from rates
)
select liga, epoca, dia, n, casa, fora, gc, gf,
  cantos_casa, cantos_fora, baliza_casa, baliza_fora,
  avgch, avgcd, avgca, avgc_o25,
  nh, na, nl, round(lh::numeric, 4) as lh, round(la::numeric, 4) as la,
  least(3.8, greatest(0.15,
    lh * least(2.2, greatest(0.45, har / lh)) * least(2.2, greatest(0.45, adr / lh))
  ))::numeric(6,4) as lam_h,
  least(3.4, greatest(0.15,
    la * least(2.2, greatest(0.45, aar / la)) * least(2.2, greatest(0.45, hdr / la))
  ))::numeric(6,4) as lam_a
from blended;
create index on ml_feat (n);
create index on ml_feat (epoca);

-- ---------------------------------------------------------------------------
-- O diagnóstico: média de golos observada por faixa de lambda. É esta tabela
-- que mostra o espalhamento, e não a média geral, que está certa.
-- ---------------------------------------------------------------------------
-- select round(lam_h, 1) as diz, count(*) as n, round(avg(gc)::numeric, 3) as marca
-- from ml_feat group by 1 having count(*) >= 200 order by 1;

-- ---------------------------------------------------------------------------
-- O ajuste: busca da verosimilhança de Poisson sobre (c, b) no total de
-- golos, treinada antes de Julho de 2024 e medida depois. Deu c=1,45 b=0,475.
-- ---------------------------------------------------------------------------
-- with dados as (
--   select case when dia < date '2024-07-01' then 't' else 'v' end as parte,
--          (lam_h + lam_a)::float as lt, (gc + gf) as tot from ml_feat
-- ),
-- lf as (select k, sum(ln(greatest(i,1))) as lnfat
--        from generate_series(0,12) k, generate_series(1,greatest(k,1)) i group by k),
-- grelha as (
--   select z.c, z.b from generate_series(0,32) gc_ cross join generate_series(0,26) gb_
--   cross join lateral (select gc_ * 0.05 as c, 0.40 + gb_ * 0.025 as b) z
-- )
-- select g.c, g.b, d.parte, sum(-(g.c + g.b*d.lt) + d.tot*ln(g.c + g.b*d.lt) - lf.lnfat) as loglik
-- from grelha g cross join dados d join lf on lf.k = d.tot
-- where g.c + g.b*d.lt > 0.01
-- group by g.c, g.b, d.parte order by loglik desc;

-- ---------------------------------------------------------------------------
-- Limpar. fd_match é a fonte e fica; isto é tudo derivado e repetível daqui.
-- ---------------------------------------------------------------------------
-- drop table if exists ml_feat;
