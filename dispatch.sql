-- FURA: АВТОПІДБІР — автоматична розсилка запитів ставок перевіреним перевізникам хвилями
-- і автоматичне підтвердження ставки, нижчої за цільову.
-- Виконати один раз: Supabase → SQL Editor → New query → вставити → Run (можна запускати повторно).
-- Потрібні (вже мали бути виконані раніше): carrier_bids.sql, portal.sql, agent_bids.sql, carriers_feedback.sql, target_rate.sql.
-- Після встановлення автопідбір ВИМКНЕНО: вмикає керівник на сторінці «Автопідбір».
-- Автопідтвердження теж вимкнене — спершу система лише розсилає й збирає ставки.

-- 1. Налаштування (один рядок). Змінюються на сторінці «Автопідбір».
create table if not exists public.dispatch_settings (
    id          smallint primary key default 1 check (id = 1),
    settings    jsonb not null default '{}'::jsonb,
    updated_by  text,
    updated_at  timestamptz not null default now()
);
insert into public.dispatch_settings (id, settings) values (1, jsonb_build_object(
    'enabled',              false,  -- головний вимикач: false — нічого не надсилається й не підтверджується
    'auto_start',           true,   -- запускати автопідбір для нових запитів самому
    'start_delay_min',      5,      -- через скільки хвилин після створення запиту (логіст встигне зупинити)
    'wave_sizes',           '[5, 10, 15]'::jsonb,  -- скільки перевізників у 1-й, 2-й, 3-й хвилі
    'wave_wait_min',        '[20, 30, 40]'::jsonb, -- скільки чекати ставок після кожної хвилі
    'quote_min_bids',       3,      -- «Прорахунок»: зупинитися, коли є стільки ставок
    'min_deals',            1,      -- перевірений = стільки угод з нами за рік (або позначка «Довірений»)
    'max_neg_feedback',     1,      -- більше негативних відгуків за 60 днів — не пишемо
    'max_asks_per_day',     6,      -- не більше стількох автозапитів одному перевізнику на день
    'auto_confirm',         false,  -- підтверджувати ставку ≤ цільової самому («Пошук авто»)
    'confirm_types',        '["Пошук авто"]'::jsonb, -- для яких типів запиту можна бронювати машину
    'max_auto_amount',      4000,   -- ставка більша — підтверджує логіст
    'min_margin',           150,    -- якщо відома ціна клієнта: ставка ≤ ціна клієнта − ця сума
    'bid_valid_hours',      24,     -- ставку старшу за це не підтверджуємо автоматично
    'confirm_text_bids',    false,  -- ставки, які агент «вичитав» з тексту в Telegram, — лише вручну
    'create_deal',          true,   -- після підтвердження створити угоду (чернетку) з перевізником
    'work_from',            8,      -- надсилати перевізникам лише з … (Київ)
    'work_to',              20,     -- … до
    'work_sunday',          false
)) on conflict (id) do nothing;

-- 2. Автопідбір по запиту: один на запит
create table if not exists public.dispatch_runs (
    id              uuid primary key default gen_random_uuid(),
    request_id      uuid not null unique references public.requests(id) on delete cascade,
    mode            text not null default 'quote' check (mode in ('quote', 'book')),  -- ціна / бронювання машини
    status          text not null default 'scheduled'
                    check (status in ('scheduled', 'running', 'waiting', 'booked', 'done', 'stopped', 'failed')),
    target_price    numeric(12, 2),            -- цільова ставка перевізнику
    target_currency text,
    target_source   text,                       -- manual / history / lardi / client_price
    target_details  jsonb,                      -- з чого порахували (видно в картці)
    wave            smallint not null default 0,
    next_at         timestamptz,                -- коли наступний крок (старт / нова хвиля)
    asked_count     integer not null default 0,
    won_bid_id      uuid,
    deal_id         text,
    reason          text,                       -- чому зупинився / що далі
    started_by      text,                       -- «автоматично» або ім'я
    stopped_by      text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);
create index if not exists dispatch_runs_next_idx on public.dispatch_runs (status, next_at);

-- 3. Журнал: що система зробила і чому
create table if not exists public.dispatch_events (
    id          bigserial primary key,
    run_id      uuid references public.dispatch_runs(id) on delete cascade,
    request_id  uuid,
    at          timestamptz not null default now(),
    type        text not null,     -- start / wave / ask / bid / confirm / skip / stop / notify / error
    text        text not null,
    data        jsonb
);
create index if not exists dispatch_events_run_idx on public.dispatch_events (run_id, at);

-- 4. Ставки: хвиля, перемога / програш (+ поля кабінету, якщо їх ще немає)
alter table public.carrier_bids
    add column if not exists source          text,
    add column if not exists answered_at     timestamptz,
    add column if not exists truck_plate     text;
alter table public.carrier_bids
    add column if not exists dispatch_run_id uuid,
    add column if not exists wave            smallint,
    add column if not exists won_at          timestamptz,
    add column if not exists won_by          text,          -- «автопідбір» або ім'я логіста
    add column if not exists lost_at         timestamptz;

-- 5. Перевізники: ручне керування пулом
alter table public.carriers
    add column if not exists dispatch_trusted boolean not null default false,  -- довірений — у пулі навіть без угод
    add column if not exists dispatch_blocked boolean not null default false;  -- ніколи не писати автоматично

-- 6. Угода знає свій запит
alter table public.deals add column if not exists request_id uuid;

-- 7. Доступ: читають активні співробітники; змінює лише сервер (функція fura-dispatch)
alter table public.dispatch_settings enable row level security;
alter table public.dispatch_runs     enable row level security;
alter table public.dispatch_events   enable row level security;

drop policy if exists "dispatch_settings_select" on public.dispatch_settings;
create policy "dispatch_settings_select" on public.dispatch_settings for select to authenticated using (public.is_active_staff());
drop policy if exists "dispatch_runs_select" on public.dispatch_runs;
create policy "dispatch_runs_select" on public.dispatch_runs for select to authenticated using (public.is_active_staff());
drop policy if exists "dispatch_events_select" on public.dispatch_events;
create policy "dispatch_events_select" on public.dispatch_events for select to authenticated using (public.is_active_staff());

do $$
declare t text;
begin
    foreach t in array array['dispatch_runs', 'dispatch_events'] loop
        if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
            execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
    end loop;
end $$;

-- 8. Доступ до Data API (з 30.10.2026 Supabase не дає його новим таблицям сам)
grant select on public.dispatch_settings, public.dispatch_runs, public.dispatch_events to authenticated;
grant select, insert, update, delete on public.dispatch_settings, public.dispatch_runs, public.dispatch_events to service_role;
grant usage, select on sequence public.dispatch_events_id_seq to service_role;

-- 9. Розклад: кожні 2 хвилини — нові хвилі, оцінка ставок, підтвердження.
--    Без ключів у SQL: токен береться з push_cron (той самий, що для пошти й гео).
--    Коли автопідбір вимкнено, функція одразу виходить — база майже не навантажується.
create table if not exists public.push_cron (id int primary key, token text not null);
insert into public.push_cron (id, token) values (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
    on conflict (id) do nothing;
alter table public.push_cron enable row level security;
revoke all on public.push_cron from anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'fura-dispatch-tick';
select cron.schedule(
    'fura-dispatch-tick',
    '*/2 * * * *',
    $$ select net.http_post(
           url     := 'https://prbfscwmemshwigiftha.supabase.co/functions/v1/fura-dispatch',
           headers := jsonb_build_object('content-type', 'application/json', 'x-push-token', (select token from public.push_cron where id = 1)),
           body    := '{"action":"tick"}'::jsonb) $$
);

select table_name from information_schema.tables
 where table_schema = 'public' and table_name in ('dispatch_settings', 'dispatch_runs', 'dispatch_events')
 order by 1;
