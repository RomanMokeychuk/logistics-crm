-- FURA ТЕСТ · Етап 6 · Радар: готове зведення «проїхали кордон» за 60 днів (один рядок на тягач).
-- Навіщо: зараз Радар щоразу рахує 104 тис. записів заново, база не встигає (ліміт часу),
--         і Радар показує лише ~12 останніх днів. Тепер база рахує це сама раз на 10 хв у фоні,
--         а Радар лише читає готове й потім дозавантажує тільки змінене.
-- Що робить: ДОДАЄ нову таблицю radar_passed_cache, функцію її оновлення й фонову задачу раз на 10 хв.
--            Нічого не видаляє й не змінює в наявних таблицях. Робочу CRM не зачіпає.
-- Виконати один раз: Supabase → SQL Editor → New query → вставити → Run. Можна запускати повторно.

-- 1. Таблиця-зведення
create table if not exists public.radar_passed_cache (
    k             text primary key,            -- номер тягача ВЕЛИКИМИ
    tractor       text,
    trailer       text,
    checkpoint    text,
    country       text,
    qtype         text,
    carrier       text,
    edrpou        text,
    trailer_body  text,
    trailer_model text,
    ua            boolean,
    entry_at      text,
    passed_at     timestamptz,
    hist          jsonb,                       -- усі виїзди за 60 днів: [[час, пункт, країна], …]
    updated_at    timestamptz not null default now()
);
create index if not exists radar_passed_cache_upd_idx on public.radar_passed_cache (updated_at);

-- 2. Доступ: читати можуть лише активні співробітники; змінює тільки сама база
alter table public.radar_passed_cache enable row level security;
drop policy if exists radar_passed_cache_read on public.radar_passed_cache;
create policy radar_passed_cache_read on public.radar_passed_cache for select to authenticated
    using ((select public.is_active_staff()));
revoke all on public.radar_passed_cache from public, anon, authenticated;
grant select on public.radar_passed_cache to authenticated;
grant all on public.radar_passed_cache to service_role;

-- 3. Оновлення зведення (оновлює лише ті рядки, що справді змінились)
create or replace function public.radar_cache_refresh()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
    n_up  integer := 0;
    n_del integer := 0;
begin
    with p as (
        select * from public.echerha_passed e
         where e.passed_at >= now() - interval '60 days'
           and coalesce(e.ua, true)
           and coalesce(e.tractor, '') <> ''
    ),
    h as (
        select upper(p.tractor) as k,
               jsonb_agg(jsonb_build_array(p.passed_at, p.checkpoint, p.country) order by p.passed_at desc) as hist
          from p group by 1
    ),
    l as (
        select distinct on (upper(p.tractor)) upper(p.tractor) as k, p.*
          from p order by upper(p.tractor), p.passed_at desc
    ),
    up as (
        insert into public.radar_passed_cache as c
              (k, tractor, trailer, checkpoint, country, qtype, carrier, edrpou, trailer_body, trailer_model, ua, entry_at, passed_at, hist, updated_at)
        select l.k, l.tractor, l.trailer, l.checkpoint, l.country, l.qtype, l.carrier, l.edrpou,
               l.trailer_body, l.trailer_model, l.ua, l.entry_at, l.passed_at, h.hist, now()
          from l join h using (k)
        on conflict (k) do update set
               tractor = excluded.tractor, trailer = excluded.trailer, checkpoint = excluded.checkpoint,
               country = excluded.country, qtype = excluded.qtype, carrier = excluded.carrier, edrpou = excluded.edrpou,
               trailer_body = excluded.trailer_body, trailer_model = excluded.trailer_model, ua = excluded.ua,
               entry_at = excluded.entry_at, passed_at = excluded.passed_at, hist = excluded.hist, updated_at = now()
         where (c.tractor, c.trailer, c.checkpoint, c.country, c.qtype, c.carrier, c.edrpou, c.trailer_body,
                c.trailer_model, c.ua, c.entry_at, c.passed_at, c.hist)
               is distinct from
               (excluded.tractor, excluded.trailer, excluded.checkpoint, excluded.country, excluded.qtype, excluded.carrier,
                excluded.edrpou, excluded.trailer_body, excluded.trailer_model, excluded.ua, excluded.entry_at,
                excluded.passed_at, excluded.hist)
        returning 1
    )
    select count(*) into n_up from up;

    delete from public.radar_passed_cache where passed_at < now() - interval '61 days';
    get diagnostics n_del = row_count;

    return jsonb_build_object('updated', n_up, 'deleted', n_del);
end;
$$;
revoke all on function public.radar_cache_refresh() from public, anon, authenticated;
grant execute on function public.radar_cache_refresh() to service_role;

-- 4. Фонова задача: раз на 10 хв (без ключів — виконується всередині бази)
select cron.unschedule(jobid) from cron.job where jobname = 'fura-radar-cache';
select cron.schedule('fura-radar-cache', '*/10 * * * *', $$select public.radar_cache_refresh()$$);

-- 5. Перше заповнення й перевірка (має показати ~39 тис. машин)
select public.radar_cache_refresh() as refresh;
select count(*) as trucks, max(passed_at) as newest, min(passed_at) as oldest from public.radar_passed_cache;
