-- Medir os cantos nos jogos reais, para saber o que o modelo pode dizer.
--
-- NAO E UMA MIGRACAO. E o guiao que fixou as constantes de backend/corners.py.
-- Corre-se a mao para repetir ou refazer a medicao; a tabela que cria e de
-- rascunho e apaga-se no fim.
--
-- Fonte: fd_match, 23 641 jogos com cantos, oito campeonatos, 2018/19 a
-- 2026/27. Mesma estrutura de supabase/calibracao/reconstruir_lambda.sql: so
-- jogos anteriores a cada um, sem fuga.
--
-- O QUE SAIU DAQUI
--
--   media 9.900 por jogo (5.426 casa, 4.474 fora), desvio 3.406
--   Mais de 8.5: 64.00%   Mais de 9.5: 52.12%   Mais de 10.5: 40.55%
--
--   variancia 11.60 > media 9.90  ->  nao e Poisson, e binomial negativa
--   forma k = 66.8 no treino, 66.5 no teste
--
--   correlacao entre total previsto e real: 0.1123
--   mas ordenados por previsao separam-se: Mais de 9.5 vai de 41.8% a 61.1%
--
--   encolhimento: guardar 38% do desvio em relacao a BASE DA LIGA
--   (e nao a uma constante: os cantos andam entre 9.5 e 10.2 por epoca)
--
--   fora da amostra, 5 951 jogos:
--     Mais de 8.5   diz 62.85  entra 62.07  Brier 0.23393 vs 0.23542 da base
--     Mais de 9.5   diz 51.00  entra 50.46  Brier 0.24840 vs 0.24998
--     Mais de 10.5  diz 39.53  entra 39.27  Brier 0.23702 vs 0.23849

drop table if exists ct_feat;
create table ct_feat as
with g as (
  select liga, epoca, dia, casa, fora, cantos_casa cc, cantos_fora cf,
         (row_number() over (order by dia, liga, casa))::int as n
  from fd_match where cantos_casa is not null and cantos_fora is not null
),
h as (select n, coalesce(count(*) over w,0) nh, coalesce(sum(cc) over w,0) sh, coalesce(sum(cf) over w,0) chd
      from g window w as (partition by liga, epoca, casa order by dia, n rows between unbounded preceding and 1 preceding)),
a as (select n, coalesce(count(*) over w,0) na, coalesce(sum(cf) over w,0) sa, coalesce(sum(cc) over w,0) cad
      from g window w as (partition by liga, epoca, fora order by dia, n rows between unbounded preceding and 1 preceding)),
lb as (select n, coalesce(count(*) over w,0) nl, coalesce(sum(cc) over w,0) slh, coalesce(sum(cf) over w,0) sla
       from g window w as (partition by liga, epoca order by dia, n rows between unbounded preceding and 1 preceding)),
base as (select g.*, h.nh, h.sh, h.chd, a.na, a.sa, a.cad, lb.nl,
    (lb.slh + 5.43*30)/(lb.nl+30)::float lh, (lb.sla + 4.47*30)/(lb.nl+30)::float la
  from g join h using (n) join a using (n) join lb using (n)),
r as (select base.*, nh/(nh+6.0)::float wh, na/(na+6.0)::float wa from base),
b as (select r.*,
    case when nh=0 then lh else (sh /nh::float)*wh + lh*(1-wh) end har,
    case when nh=0 then la else (chd/nh::float)*wh + la*(1-wh) end hdr,
    case when na=0 then la else (sa /na::float)*wa + la*(1-wa) end aar,
    case when na=0 then lh else (cad/na::float)*wa + lh*(1-wa) end adr
  from r)
select liga, epoca, dia, n, cc, cf, nl,
  round((lh+la)::numeric,4) as base_liga,
  least(14, greatest(1.0, lh * least(2.2, greatest(0.45, har/lh)) * least(2.2, greatest(0.45, adr/lh))))::numeric(7,4) lam_h,
  least(12, greatest(1.0, la * least(2.2, greatest(0.45, aar/la)) * least(2.2, greatest(0.45, hdr/la))))::numeric(7,4) lam_a
from b;
create index on ct_feat (n);

-- ---------------------------------------------------------------------------
-- 1. O diagnostico: o lambda cru esta demasiado espalhado.
-- ---------------------------------------------------------------------------
-- select width_bucket((lam_h+lam_a)::float, 8.0, 12.0, 8) faixa, count(*) n,
--   round(avg(lam_h+lam_a)::numeric,2) diz, round(avg(cc+cf)::numeric,2) real,
--   round(avg((cc+cf>=10)::int)::numeric*100,1) over95
-- from ct_feat group by 1 having count(*) >= 150 order by 1;

-- ---------------------------------------------------------------------------
-- 2. O ajuste da media, por verosimilhanca de Poisson numa grelha. A escolha
--    da distribuicao nao mexe no ajuste da media, so na dispersao.
--    Deu c=6.2 b=0.38, ou seja ponto fixo 10.0 e 62% de encolhimento.
-- ---------------------------------------------------------------------------
-- with d as (select case when dia < date '2024-07-01' then 't' else 'v' end p,
--                   round(((lam_h+lam_a)*8)::numeric)/8 lt, (cc+cf) tot, count(*) c
--            from ct_feat group by 1,2,3),
-- grelha as (select 3.0+i*0.1 c, 0.15+j*0.01 b from generate_series(0,50) i, generate_series(0,55) j)
-- select g.c, g.b, d.p, sum(d.c * (-(g.c+g.b*d.lt::float) + d.tot*ln(g.c+g.b*d.lt::float))) s
-- from grelha g cross join d group by g.c, g.b, d.p order by s desc;

-- ---------------------------------------------------------------------------
-- 3. A dispersao, da variancia residual: k = m^2/(var - m). Deu 66.8 / 66.5.
-- ---------------------------------------------------------------------------
-- with f as (select case when dia < date '2024-07-01' then 't' else 'v' end p,
--                   6.2 + 0.38*(lam_h+lam_a)::float m, (cc+cf) tot from ct_feat)
-- select p, round((avg(m)*avg(m) / (avg(power(tot-m,2)) - avg(m)))::numeric,2) k
-- from f group by p;

-- ---------------------------------------------------------------------------
-- 4. A verificacao fora da amostra, com a binomial negativa por recorrencia
--    (que evita a funcao gama, inexistente em Postgres).
-- ---------------------------------------------------------------------------
-- with f as (select n, dia, (cc+cf) tot,
--     base_liga::float + 0.38*((lam_h+lam_a)::float - base_liga::float) m, 66.6::float k
--   from ct_feat),
-- pmf as (select f.n, f.dia, f.tot, x.x,
--     exp(f.k*ln(f.k/(f.k+f.m)) + coalesce((select sum(ln(i-1+f.k)-ln(i)+ln(f.m/(f.k+f.m)))
--         from generate_series(1,x.x) i),0)) p
--   from f cross join generate_series(0,10) as x(x))
-- select round(avg(1-le9)::numeric*100,2) diz, round(avg((tot>=10)::int)::numeric*100,2) entra
-- from (select n, tot, dia, sum(p) filter (where x<=9) le9 from pmf group by n, tot, dia) c
-- where dia >= date '2024-07-01';

-- ---------------------------------------------------------------------------
-- Limpar. fd_match e a fonte e fica.
-- ---------------------------------------------------------------------------
-- drop table if exists ct_feat;
