-- Os remates a baliza preveem golos melhor do que os golos.
--
-- NAO E UMA MIGRACAO. E o guiao que fixou GOALS_FROM_SHOTS em backend/model.py.
-- Fonte: fd_match, 24 566 jogos com remates a baliza (colunas HST/AST do
-- football-data.co.uk), oito campeonatos, 2018/19 a 2026/27.
--
-- O QUE SAIU DAQUI
--
--   dentro do mesmo jogo:
--     remates a baliza vs golos   correlacao 0,5817
--     remates totais vs golos     correlacao 0,2919
--   -> e a baliza que tem a informacao, nao o volume
--
--   a prever o jogo seguinte (17 240 jogos com 5+ de historico):
--     taxa de GOLOS passada   -> golos futuros   0,2654
--     taxa de REMATES passada -> golos futuros   0,2732
--     as duas entre si                           0,7891
--     espalhamento: golos 0,6072   remates convertidos 0,4223
--   -> os remates dizem o mesmo com dois tercos do ruido, e nao dizem
--      exactamente o mesmo, logo a mistura bate qualquer uma
--
--   peso dos golos na mistura (resto vai para remates):
--     0,0 -> 2,94803   0,3 -> 2,94268   0,5 -> 2,94405   1,0 -> 2,96498
--   -> 0,3. So-golos, que era o que estava em producao, e a pior de todas.
--
--   Brier em 6 379 jogos fora da amostra:
--                    1X2       O2.5      O3.5     Ambas
--     so golos     0,61550   0,24551   0,20823   0,24721
--     com remates  0,61212   0,24544   0,20837   0,24614

drop table if exists sh_feat;
create table sh_feat as
with g as (
  select liga, epoca, dia, casa, fora, gc, gf, baliza_casa bc, baliza_fora bf,
         (row_number() over (order by dia, liga, casa))::int as n
  from fd_match where baliza_casa is not null and baliza_fora is not null
),
h as (select n, coalesce(count(*) over w,0) nh,
    coalesce(sum(gc) over w,0) hg, coalesce(sum(gf) over w,0) hgc,
    coalesce(sum(bc) over w,0) hs, coalesce(sum(bf) over w,0) hsc
  from g window w as (partition by liga, epoca, casa order by dia, n rows between unbounded preceding and 1 preceding)),
a as (select n, coalesce(count(*) over w,0) na,
    coalesce(sum(gf) over w,0) ag, coalesce(sum(gc) over w,0) agc,
    coalesce(sum(bf) over w,0) as_, coalesce(sum(bc) over w,0) asc_
  from g window w as (partition by liga, epoca, fora order by dia, n rows between unbounded preceding and 1 preceding)),
lb as (select n, coalesce(count(*) over w,0) nl,
    coalesce(sum(gc) over w,0) lgh, coalesce(sum(gf) over w,0) lga,
    coalesce(sum(bc) over w,0) lsh, coalesce(sum(bf) over w,0) lsa
  from g window w as (partition by liga, epoca order by dia, n rows between unbounded preceding and 1 preceding))
select g.liga, g.epoca, g.dia, g.n, g.gc, g.gf, g.bc, g.bf, h.nh, a.na, lb.nl,
  (lb.lgh + 1.45*30)/(lb.nl+30)::float liga_gh, (lb.lga + 1.15*30)/(lb.nl+30)::float liga_ga,
  (lb.lsh + 4.78*30)/(lb.nl+30)::float liga_sh, (lb.lsa + 3.96*30)/(lb.nl+30)::float liga_sa,
  h.hg, h.hgc, h.hs, h.hsc, a.ag, a.agc, a.as_, a.asc_
from g join h using (n) join a using (n) join lb using (n);
create index on sh_feat (n);

-- ---------------------------------------------------------------------------
-- O ajuste do peso, por verosimilhanca de Poisson, treino ate Junho/2024.
-- ---------------------------------------------------------------------------
-- (ver o historico desta sessao: grelha de peso 0,0 a 1,0 em passos de 0,1,
--  lambda construido como em model.py e log-loss somado sobre os dois lados)

-- drop table if exists sh_feat;
