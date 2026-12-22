-- FURA · Етап 1 · Крок 1: закрити доступ «гостю без входу» (anon) + уточнення для кроку 2
-- Supabase → SQL Editor → New query → вставити → Run. Можна запускати повторно.
--
-- ЩО РОБИТЬ (база спільна з робочою CRM — але нічого в роботі не зміниться):
--  • Гість без входу (anon) втрачає права на всі таблиці й функції. Зараз його вже не пускають правила RLS,
--    але права «про запас» лишались, зокрема TRUNCATE (очистити таблицю), на яке RLS не діє.
--    Ніхто з CRM гостем не працює: сторінки вимагають входу, кабінети й боти ходять через свої функції.
--  • У тих, хто увійшов, забираються лише непотрібні права TRUNCATE / TRIGGER / REFERENCES.
--  • Нові таблиці й функції більше не отримуватимуть права для гостя автоматично.
--  • Дані НЕ змінюються.
-- Внизу — таблиця для Claude (крок 2): надішліть її так само, як минулого разу.

-- 1. Таблиці й послідовності: гостю — нічого
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate, trigger, references on all tables in schema public from authenticated;

-- 2. Функції: за замовчуванням їх може викликати будь-хто (роль PUBLIC). Забираємо в усіх,
--    повертаємо тим, хто увійшов, і службовим функціям — для них нічого не змінюється.
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated, service_role;

-- 3. Надалі: нові таблиці/функції без прав для гостя
alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon;
alter default privileges for role postgres in schema public grant execute on functions to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- КРОК 2 — уточнення (лише читання). Надішліть цю таблицю Claude.
-- ---------------------------------------------------------------------------
with
pol as (
    select tablename as tbl, policyname, cmd, permissive, roles::text as roles,
           coalesce(qual, '') as qual, coalesce(with_check, '') as wcheck
    from pg_policies where schemaname = 'public'
),
fn as (
    select p.proname as name, pg_get_functiondef(p.oid) as def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and p.proname in ('carriers_group_merge', 'carriers_group_fill_region', 'carriers_group_sync', 'carriers_registry_fill',
                        'fura_load_customs_month', 'fura_refresh_plate_carrier', 'fura_sync_adr', 'geo_missing',
                        'lead_find_duplicate', 'registry_best', 'notebook_owners', 'close_stale_trips', 'rotate_trip_code',
                        'recent_password_login', 'check_my_pin', 'set_my_pin', 'protect_admin_staff')
),
guarded as (  -- таблиці, де є «лише активні співробітники» як ОБОВ'ЯЗКОВЕ (restrictive) правило
    select distinct tbl from pol
    where permissive = 'RESTRICTIVE' and (qual ~ '(is_active_staff|is_staff)' or wcheck ~ '(is_active_staff|is_staff)')
),
out as (
    select 1 as ord, 'ГОСТЬ' as section,
           'anon: таблиць з правами ' || (select count(distinct table_name) from information_schema.role_table_grants
                                          where table_schema = 'public' and grantee = 'anon')::text ||
           ', функцій ' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute'))::text as what,
           'має бути 0 і 0' as detail
    union all
    select 2, 'ПРАВИЛО', tbl || ' · ' || policyname || ' · ' || cmd || ' · ' || permissive,
           left('USING: ' || qual || ' | CHECK: ' || wcheck, 400)
    from pol where tbl in ('staff', 'carriers', 'requests', 'request_messages', 'leads', 'deals', 'staff_pins', 'portal_accounts')
    union all
    select 3, 'БЕЗ «ЛИШЕ СПІВРОБІТНИКИ»', t.tablename, 'немає обов''язкового правила is_active_staff/is_staff'
    from pg_tables t where t.schemaname = 'public' and t.tablename not in (select tbl from guarded)
    union all
    select 4, 'VIEW leads_dir', 'визначення', left(pg_get_viewdef('public.leads_dir'::regclass, true), 600)
    union all
    select 5, 'ФУНКЦІЯ', name,
           'перевірка ролі: ' || case when def ~ '(is_active_staff|is_staff|is_head|is_admin|is_dev|fura_is_boss|my_staff_id)' then 'так' else 'НІ' end ||
           ' · auth.uid/jwt: ' || case when def ~ 'auth\.(uid|jwt)' then 'так' else 'ні' end ||
           ' · лічильник спроб: ' || case when def ~ 'failed' then 'так' else 'ні' end
    from fn
)
select section as "розділ", what as "що", detail as "деталі" from out order by ord, what;
