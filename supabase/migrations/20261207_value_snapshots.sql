-- O quadro de valor, calculado uma vez por dia e guardado aqui.
--
-- Mesma doença do quadro de probabilidades, mesma cura. O motor dorme no
-- plano gratuito do Render e o /data/value-board, antes de ir buscar um
-- preço, manda-o recalcular o quadro inteiro liga a liga. Abrir a página
-- inicial era ficar a olhar para barras cinzentas quase um minuto — por uma
-- lista que é igual para toda a gente.
--
-- MAS HÁ UMA SEGUNDA RAZÃO, E É A QUE MANDA NO RITMO. A fonte de preços tem
-- 500 pedidos por mês e cada liga custa 2, porque pedimos o 1X2 e os totais
-- na mesma visita. Um quadro de nove ligas são 18 créditos. Refrescar de
-- hora a hora seria gastar o mês num dia e meio.
--
-- Por isso é uma vez por dia, de manhã, e a aplicação serve essa cópia o
-- resto do dia. O preço que se vê tem hora à vista na página: um preço de
-- há seis horas continua a ser informação, um preço de há seis horas
-- apresentado como sendo de agora é mentira.
--
-- Aplicado no projecto umivnhrhesibqccecaek a 2026-12-07.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- Uma linha só, a do quadro de hoje.
create table if not exists public.value_snapshots (
  key text primary key,
  payload jsonb not null,
  rows integer not null default 0,
  computed_at timestamptz not null default now()
);

alter table public.value_snapshots enable row level security;

-- Leitura para quem tem conta. Ao contrário do quadro de probabilidades,
-- que é público, isto é a conta do modelo contra a conta da casa — é o
-- produto, e o produto é para quem entrou.
drop policy if exists value_snapshots_read on public.value_snapshots;
create policy value_snapshots_read on public.value_snapshots
  for select to authenticated using (true);

revoke insert, update, delete, truncate, references, trigger
  on public.value_snapshots from anon, authenticated;

create table if not exists public.value_refresh_runs (
  id bigint primary key,
  fired_at timestamptz not null default now(),
  stored_at timestamptz,
  status integer,
  rows integer
);

alter table public.value_refresh_runs enable row level security;
revoke all on public.value_refresh_runs from anon, authenticated;

-- Pede o quadro ao motor. Assíncrono: o pg_net devolve um número e a
-- resposta chega mais tarde, que é o que a segunda função vai buscar.
create or replace function public.value_refresh_fire()
returns bigint
language plpgsql
security definer
set search_path = public, extensions, net
as $fn$
declare
  fresco timestamptz;
  rid bigint;
begin
  -- A segunda tentativa da manhã existe para quando a primeira falhou, não
  -- para gastar os créditos duas vezes.
  select computed_at into fresco from public.value_snapshots where key = 'days:2';
  if fresco is not null and fresco > now() - interval '20 hours' then
    return null;
  end if;

  -- Dois dias e não sete. Cada liga que entra na janela custa dois
  -- créditos, e uma aposta para daqui a uma semana a um preço de hoje não
  -- é informação nenhuma: o preço vai mexer até lá.
  select net.http_get(
    'https://scorelab-api-olja.onrender.com/data/value-board?days=2',
    timeout_milliseconds => 170000
  ) into rid;

  insert into public.value_refresh_runs(id) values (rid);
  return rid;
end
$fn$;

create or replace function public.value_refresh_store()
returns integer
language plpgsql
security definer
set search_path = public, extensions, net
as $fn$
declare
  corrida record;
  res record;
  corpo jsonb;
  n integer;
  com_preco integer;
begin
  select * into corrida from public.value_refresh_runs
   where stored_at is null
   order by fired_at desc limit 1;
  if corrida is null then return 0; end if;

  select * into res from net._http_response where id = corrida.id;
  if res is null then return 0; end if;

  update public.value_refresh_runs set status = res.status_code where id = corrida.id;
  if res.status_code <> 200 or res.content is null then return 0; end if;

  corpo := res.content::jsonb;
  n := jsonb_array_length(coalesce(corpo -> 'rows', '[]'::jsonb));
  com_preco := coalesce((corpo ->> 'fixtures_priced')::integer, 0);

  -- Uma lista vazia PODE ser a resposta certa: há dias em que nada passa a
  -- barra, e nesses dias a página tem de dizer isso. O que não se guarda é
  -- uma lista vazia porque não se conseguiu ver preço nenhum — essa é a
  -- fonte a falhar, e por cima dela a cópia de ontem é melhor do que nada.
  if com_preco = 0 then return 0; end if;

  insert into public.value_snapshots(key, payload, rows, computed_at)
  values ('days:2', corpo, n, now())
  on conflict (key) do update
    set payload = excluded.payload,
        rows = excluded.rows,
        computed_at = excluded.computed_at;

  update public.value_refresh_runs
     set stored_at = now(), rows = n
   where id = corrida.id;

  return n;
end
$fn$;

-- Pedir o quadro gasta créditos de uma conta paga à mês. Não fica à mão de
-- quem abre a aplicação.
revoke all on function public.value_refresh_fire() from public, anon, authenticated;
revoke all on function public.value_refresh_store() from public, anon, authenticated;

-- De manhã cedo em Lisboa, que é quando as casas já abriram os jogos do dia
-- e ainda ninguém abriu a aplicação. O segundo par é a repetição de quem
-- falhou à primeira, e não faz nada quando a primeira correu bem.
select cron.schedule('valor-pedir',     '7 7 * * *',  $$select public.value_refresh_fire()$$);
select cron.schedule('valor-guardar',   '17 7 * * *', $$select public.value_refresh_store()$$);
select cron.schedule('valor-pedir-2',   '47 7 * * *', $$select public.value_refresh_fire()$$);
select cron.schedule('valor-guardar-2', '57 7 * * *', $$select public.value_refresh_store()$$);
