-- FURA · Етап 1 · Перевірка безпеки бази (ЛИШЕ ЧИТАННЯ — нічого не змінює)
-- Supabase → SQL Editor → New query → вставити → Run.
-- Результат — одна таблиця «що знайдено». Натисніть «Download CSV» (або виділіть усе й скопіюйте) і надішліть Claude.
-- Паролів, ключів і особистих даних у результаті немає — лише назви таблиць, правил і функцій.

with
t as (  -- таблиці схеми public
    select c.oid, c.relname as tbl, c.relrowsecurity as rls, c.relforcerowsecurity as force_rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p')
),
pol as (
    select tablename as tbl, policyname, cmd, roles::text as roles, permissive,
           coalesce(qual, '') as qual, coalesce(with_check, '') as wcheck
    from pg_policies where schemaname = 'public'
),
f as (  -- функції public
    select p.oid, p.proname as fn, pg_get_function_identity_arguments(p.oid) as args,
           p.prosecdef as definer, p.proconfig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
),
v as (  -- представлення (view) public
    select c.oid, c.relname as vw, coalesce(c.reloptions::text, '') as opts
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'v'
),
findings as (
    -- 1. Таблиця без RLS — її може читати/змінювати будь-хто з доступом до API
    select 1 as ord, 'КРИТИЧНО' as level, 'Таблиця без захисту RLS' as problem, tbl as object,
           'Увімкнути RLS і додати правила' as details
    from t where not rls

    union all
    -- 2. Права для гостя (anon — без входу) на таблиці
    select 2, 'КРИТИЧНО', 'Гість без входу (anon) має права на таблицю', table_name,
           string_agg(privilege_type, ', ' order by privilege_type)
    from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'
    group by table_name

    union all
    -- 3. Правила, що пускають гостя або «усіх» (public)
    select 3, 'КРИТИЧНО', 'Правило пускає гостя / усіх', tbl || ' · ' || policyname,
           cmd || ' для ' || roles || ' · умова: ' || left(qual, 120)
    from pol where roles ~ '(anon|public)'

    union all
    -- 4. Правило «усім авторизованим без умови» (USING true) — будь-який залогінений бачить усе
    select 4, 'ПЕРЕВІРИТИ', 'Правило без умови (усім, хто увійшов)', tbl || ' · ' || policyname,
           cmd || ' для ' || roles
    from pol where (qual in ('true', '(true)') or (cmd in ('INSERT') and wcheck in ('true', '(true)')))

    union all
    -- 5. Функції з правами власника (SECURITY DEFINER), які може викликати гість
    select 5, 'КРИТИЧНО', 'Гість може викликати функцію з правами власника', fn || '(' || args || ')',
           'Забрати execute у anon або додати перевірку всередині'
    from f where definer and has_function_privilege('anon', oid, 'execute')

    union all
    -- 6. Такі функції, доступні всім, хто увійшов (може бути нормально — перевіряємо по одній)
    select 6, 'ПЕРЕВІРИТИ', 'Функція з правами власника для всіх, хто увійшов', fn || '(' || args || ')',
           case when proconfig is null then 'без фіксованого search_path' else 'search_path задано' end
    from f where definer and has_function_privilege('authenticated', oid, 'execute')

    union all
    -- 7. Функції з правами власника без фіксованого search_path (відома діра)
    select 7, 'ВИПРАВИТИ', 'Функція з правами власника без search_path', fn || '(' || args || ')',
           'Додати set search_path = '''''
    from f where definer and (proconfig is null or not exists (select 1 from unnest(proconfig) x where x like 'search_path=%'))

    union all
    -- 8. Представлення без security_invoker — обходять RLS таблиць під ними
    select 8, 'ПЕРЕВІРИТИ', 'Представлення (view) обходить RLS', vw,
           'Доступ: anon=' || has_table_privilege('anon', oid, 'select')::text ||
           ', authenticated=' || has_table_privilege('authenticated', oid, 'select')::text
    from v where opts not like '%security_invoker=true%' and opts not like '%security_invoker=on%'
      and (has_table_privilege('anon', oid, 'select') or has_table_privilege('authenticated', oid, 'select'))

    union all
    -- 9. Публічні сховища файлів (будь-хто з посиланням бачить файли)
    select 9, 'ПЕРЕВІРИТИ', 'Публічне сховище файлів (Storage)', id, 'public = true'
    from storage.buckets where public

    union all
    -- 10. Правила на storage.objects (хто може читати/класти файли)
    select 10, 'ІНФО', 'Правило сховища файлів', policyname,
           cmd || ' для ' || roles::text || ' · ' || left(coalesce(qual, with_check, ''), 120)
    from pg_policies where schemaname = 'storage' and tablename = 'objects'

    union all
    -- 11. Хто може змінювати таблицю співробітників (ризик: підвищити собі роль)
    select 11, 'ПЕРЕВІРИТИ', 'Зміна таблиці staff (ролі)', policyname,
           cmd || ' для ' || roles || ' · умова: ' || left(qual || ' ' || wcheck, 160)
    from pol where tbl = 'staff' and cmd in ('UPDATE', 'INSERT', 'DELETE', 'ALL')

    union all
    -- 12. Правила для поштових скриньок (мають бачити лише власника)
    select 12, 'ПЕРЕВІРИТИ', 'Правило поштових таблиць', tbl || ' · ' || policyname,
           cmd || ' для ' || roles || ' · ' || left(qual, 140)
    from pol where tbl ilike '%mail%'

    union all
    -- 13. Деактивовані співробітники, які заходили останні 14 днів
    select 13, 'КРИТИЧНО', 'Деактивований співробітник заходив нещодавно', s.full_name,
           'останній вхід: ' || to_char(u.last_sign_in_at, 'DD.MM.YYYY HH24:MI')
    from public.staff s join auth.users u on lower(u.email) = lower(s.email)
    where not coalesce(s.active, false) and u.last_sign_in_at > now() - interval '14 days'

    union all
    -- 14. Обмеження спроб PIN: чи є в базі лічильник спроб
    select 14, 'ІНФО', 'Лічильник невдалих спроб PIN',
           coalesce((select string_agg(table_name || '.' || column_name, ', ')
                     from information_schema.columns
                     where table_schema = 'public' and (column_name ilike '%attempt%' or column_name ilike '%fail%') and table_name ilike '%pin%'),
                    'не знайдено'),
           'Якщо «не знайдено» — PIN можна підбирати без обмежень'

    union all
    -- 15. Підсумок
    select 99, 'ІНФО', 'Підсумок',
           (select count(*) from t)::text || ' таблиць, ' || (select count(*) from t where rls)::text || ' з RLS, ' ||
           (select count(*) from pol)::text || ' правил, ' || (select count(*) from f where definer)::text || ' функцій з правами власника',
           'перевірено ' || to_char(now() at time zone 'Europe/Kiev', 'DD.MM.YYYY HH24:MI')
)
select level as "рівень", problem as "що знайдено", object as "де", details as "деталі"
from findings
order by ord, object;
