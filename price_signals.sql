-- FURA: «Прогноз ціни» у блоці «Цільова ставка».
-- 1) Історія черги на кордоні: щогодини знімок «пункт пропуску → скільки машин / скільки чекати».
-- 2) Ціни на дизель: Європа — щотижня автоматично з бюлетеня Єврокомісії, Україна — щодня з
--    index.minfin.com.ua (дані А-95). Обидва — функція fura-signals. Вручну — лише якщо джерело не відповідає.
-- Виконати один раз: Supabase → SQL Editor → New query → вставити → Run (можна запускати повторно).
-- Потрібні вже виконані: echerha.sql, echerha_wait.sql, carrier_bids.sql (функція is_active_staff), geo_places.sql або mail_push.sql (push_cron).

-- 1. Історія черги (маленька таблиця: ~30 пунктів × 24 год × 120 днів)
create table if not exists public.echerha_hist (
    id        bigserial primary key,
    at        timestamptz not null default now(),
    name      text not null,      -- пункт пропуску, як у єЧерзі
    country   text,
    qtype     text,
    in_queue  integer,
    wait_min  integer
);
create index if not exists echerha_hist_name_at_idx on public.echerha_hist (name, at desc);
create index if not exists echerha_hist_at_idx      on public.echerha_hist (at);

-- 2. Дизель по країнах, по тижнях (ціна з податками за 1 літр)
create table if not exists public.fuel_prices (
    week        date not null,     -- понеділок тижня
    country     text not null,     -- PL, DE, LT … , EU, UA
    diesel      numeric(10, 3) not null,
    currency    text not null default 'EUR',   -- EUR (Європа) / UAH (Україна)
    source      text,              -- «EC Weekly Oil Bulletin» / ім'я того, хто вписав
    updated_at  timestamptz not null default now(),
    primary key (week, country)
);

-- 3. Доступ
grant select on public.echerha_hist, public.fuel_prices to authenticated;
grant insert, update on public.fuel_prices to authenticated;
grant select, insert, update, delete on public.echerha_hist, public.fuel_prices to service_role;
grant usage, select on sequence public.echerha_hist_id_seq to service_role;

alter table public.echerha_hist enable row level security;
alter table public.fuel_prices  enable row level security;
drop policy if exists "echerha_hist_select" on public.echerha_hist;
create policy "echerha_hist_select" on public.echerha_hist for select to authenticated using (public.is_active_staff());
drop policy if exists "fuel_prices_select" on public.fuel_prices;
create policy "fuel_prices_select" on public.fuel_prices for select to authenticated using (public.is_active_staff());
-- Вручну співробітники вписують лише український дизель
drop policy if exists "fuel_prices_ua_insert" on public.fuel_prices;
create policy "fuel_prices_ua_insert" on public.fuel_prices for insert to authenticated with check (public.is_active_staff() and country = 'UA');
drop policy if exists "fuel_prices_ua_update" on public.fuel_prices;
create policy "fuel_prices_ua_update" on public.fuel_prices for update to authenticated using (public.is_active_staff() and country = 'UA') with check (country = 'UA');

-- 4. Розклад
-- 4a. Щогодини — знімок черги (лише SQL, без функцій; дуже легко для бази)
select cron.unschedule(jobid) from cron.job where jobname = 'fura-queue-hist';
select cron.schedule(
    'fura-queue-hist',
    '7 * * * *',
    $$ insert into public.echerha_hist (name, country, qtype, in_queue, wait_min)
       select name, country, qtype, in_queue, wait_min from public.echerha_checkpoints;
       delete from public.echerha_hist where at < now() - interval '120 days' $$
);

-- 4b. Щовівторка о 14:20 (бюлетень виходить у понеділок–вівторок) — дизель Європи
create table if not exists public.push_cron (id int primary key, token text not null);
insert into public.push_cron (id, token) values (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    on conflict (id) do nothing;
alter table public.push_cron enable row level security;
revoke all on public.push_cron from anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'fura-fuel-weekly';
select cron.schedule(
    'fura-fuel-weekly',
    '20 12 * * 2',
    $$ select net.http_post(
           url     := 'https://prbfscwmemshwigiftha.supabase.co/functions/v1/fura-signals',
           headers := jsonb_build_object('content-type', 'application/json', 'x-push-token', (select token from public.push_cron where id = 1)),
           body    := '{"action":"fuel_eu"}'::jsonb,
           timeout_milliseconds := 60000) $$
);

-- 4c. Щодня о 10:15 — дизель в Україні (Мінфін)
select cron.unschedule(jobid) from cron.job where jobname = 'fura-fuel-ua-daily';
select cron.schedule(
    'fura-fuel-ua-daily',
    '15 8 * * *',
    $$ select net.http_post(
           url     := 'https://prbfscwmemshwigiftha.supabase.co/functions/v1/fura-signals',
           headers := jsonb_build_object('content-type', 'application/json', 'x-push-token', (select token from public.push_cron where id = 1)),
           body    := '{"action":"fuel_ua"}'::jsonb,
           timeout_milliseconds := 30000) $$
);

-- Перший знімок черги — одразу
insert into public.echerha_hist (name, country, qtype, in_queue, wait_min)
select name, country, qtype, in_queue, wait_min from public.echerha_checkpoints;

select 'черга: ' || count(*) || ' пунктів у знімку' as result from public.echerha_hist where at > now() - interval '5 minutes';
