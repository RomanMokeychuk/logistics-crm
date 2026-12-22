-- FURA · Етап 2 · Однакові цифри й захист від перезапису + перевірка дублікатів (дані НЕ змінюються)
-- Supabase → SQL Editor → New query → вставити → Run. Можна запускати повторно.
--
-- 1. fura_norms() — норму «відповідь логіста» (з РОП → Пороги) бачать усі сторінки CRM, а не лише керівник:
--    «Прострочено» тепер рахується однаково на головній, у «Запитах» і в задачах РОП.
-- 2. Відмітка «коли змінено» (updated_at) у запитах, угодах і лідах — щоб двоє людей не затирали зміни одне одного.
--    (Якщо ви вже запускали req_speed.sql — для запитів нічого нового, це безпечно.)
-- 3. Внизу — перевірка: дублікати й «загублені» зв'язки. Надішліть таблицю Claude.

-- 1. Норми для всіх співробітників (лише цифри, без інших налаштувань РОП)
create or replace function public.fura_norms()
returns jsonb language sql stable security definer set search_path = '' as $$
    select jsonb_build_object(
        'logist_reply_hours', coalesce((select (settings ->> 'logist_reply_hours')::numeric from public.rop_settings where id = 1), 6),
        'warn_hours', 2
    )
    where public.is_active_staff();
$$;
revoke execute on function public.fura_norms() from public, anon;
grant execute on function public.fura_norms() to authenticated, service_role;

-- 2. «Коли змінено» — ставиться автоматично при кожній зміні
create or replace function public.fura_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

do $$
declare t text;
begin
    foreach t in array array['requests', 'deals', 'leads'] loop
        execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
        execute format('drop trigger if exists %I on public.%I', t || '_touch_updated_at', t);
        execute format('create trigger %I before insert or update on public.%I for each row execute function public.fura_touch_updated_at()',
                       t || '_touch_updated_at', t);
        execute format('create index if not exists %I on public.%I (updated_at)', t || '_updated_at_idx', t);
    end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3. ПЕРЕВІРКА (лише читання) — надішліть Claude
-- ---------------------------------------------------------------------------
with
ld as (select id, name, nullif(regexp_replace(coalesce(edrpou, ''), '\D', '', 'g'), '') as code,
              lower(regexp_replace(coalesce(name, ''), '[^[:alnum:]]', '', 'g')) as nm from public.leads),
cr as (select id, name, nullif(regexp_replace(coalesce(edrpou, ''), '\D', '', 'g'), '') as code from public.carriers),
out as (
    select 1 as ord, 'Ліди з однаковим ЄДРПОУ' as what,
           count(*)::text || ' груп' as n,
           left(string_agg(code || ': ' || names, ' | '), 500) as examples
    from (select code, string_agg(name, ' / ') as names from ld where code is not null group by code having count(*) > 1) x
    union all
    select 2, 'Ліди з однаковою назвою', count(*)::text || ' груп', left(string_agg(names, ' | '), 500)
    from (select nm, string_agg(name, ' / ') as names from ld where length(nm) > 2 group by nm having count(*) > 1) x
    union all
    select 3, 'Перевізники з однаковим ЄДРПОУ', count(*)::text || ' груп', left(string_agg(code || ' ×' || c, ', '), 300)
    from (select code, count(*) as c from cr where code is not null group by code having count(*) > 1) x
    union all
    select 4, 'Запити-двійники (той самий клієнт і маршрут, створені з різницею < 15 хв)', count(*)::text,
           left(string_agg(coalesce(a.req_no::text, '?') || '=' || coalesce(b.req_no::text, '?') || ' ' || coalesce(a.client, ''), ' | '), 400)
    from public.requests a join public.requests b
      on a.id < b.id and lower(coalesce(a.client, '')) = lower(coalesce(b.client, ''))
     and coalesce(a.load_country, '') = coalesce(b.load_country, '') and coalesce(a.unload_country, '') = coalesce(b.unload_country, '')
     and abs(extract(epoch from (a.created_at - b.created_at))) < 900
    union all
    select 5, 'Запити з посиланням на неіснуючого ліда', count(*)::text, left(string_agg(coalesce(r.req_no::text, r.id::text), ', '), 300)
    from public.requests r where r.lead_id is not null and not exists (select 1 from public.leads l where l.id::text = r.lead_id::text)
    union all
    select 6, 'Запити без ліда (клієнт вписаний лише текстом)', count(*)::text, ''
    from public.requests r where r.lead_id is null
    union all
    select 7, 'Угоди з посиланням на неіснуючий запит', count(*)::text, left(string_agg(coalesce(d.number::text, d.id::text), ', '), 300)
    from public.deals d where d.request_id is not null and not exists (select 1 from public.requests r where r.id::text = d.request_id::text)
    union all
    select 8, 'Угоди з посиланням на неіснуючого ліда', count(*)::text, left(string_agg(coalesce(d.number::text, d.id::text), ', '), 300)
    from public.deals d where d.lead_id is not null and not exists (select 1 from public.leads l where l.id::text = d.lead_id::text)
    union all
    select 9, 'Рейси з посиланням на неіснуючу угоду', count(*)::text, ''
    from public.trips t where t.deal_id is not null and not exists (select 1 from public.deals d where d.id::text = t.deal_id::text)
    union all
    select 10, 'Однакові номери угод', count(*)::text, left(string_agg(number::text, ', '), 200)
    from (select number from public.deals where number is not null group by number having count(*) > 1) x
    union all
    select 11, 'Однакові номери запитів', count(*)::text, left(string_agg(req_no::text, ', '), 200)
    from (select req_no from public.requests where req_no is not null group by req_no having count(*) > 1) x
    union all
    select 12, 'Норма «відповідь логіста», год', coalesce((select (settings ->> 'logist_reply_hours') from public.rop_settings where id = 1), '6 (стандарт)'), ''
)
select what as "перевірка", n as "кількість", examples as "приклади" from out order by ord;
