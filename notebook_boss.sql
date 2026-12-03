-- FURA: керівник і адмін бачать «Блокноти» всіх логістів — ЛИШЕ ПЕРЕГЛЯД.
-- Змінювати, додавати й видаляти записи, як і раніше, може тільки сам власник блокнота.
-- Supabase → SQL Editor → New query → вставити весь файл → Run (можна повторно).
-- Спершу має бути виконаний notebook.sql.

-- 1. Хто керівник (head / admin) — та сама перевірка, що й у «Активності колег»
create or replace function public.fura_is_boss()
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.staff s
         where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
           and s.active
           and (coalesce(s.roles::text, '') ~ '(^|[^a-z_])(head|admin)([^a-z_]|$)' or s.role in ('head', 'admin'))
    );
$$;
grant execute on function public.fura_is_boss() to authenticated;

-- 2. Читати чужі записи — лише керівнику. Писати — далі лише своє (політика my_requests_own не змінюється).
drop policy if exists "my_requests_boss_read" on public.my_requests;
create policy "my_requests_boss_read" on public.my_requests for select to authenticated
    using (public.fura_is_boss());

-- 3. Список «чиї блокноти є» для вибору на сторінці (ім'я з довідника співробітників)
create or replace function public.notebook_owners()
returns table (user_id uuid, name text, email text, cnt bigint)
language sql stable security definer set search_path = '' as $$
    select m.user_id,
           coalesce(nullif(max(s.full_name), ''), max(u.email)::text) as name,
           max(u.email)::text as email,
           count(*) as cnt
      from public.my_requests m
      join auth.users u on u.id = m.user_id
      left join public.staff s on lower(s.email) = lower(u.email)
     where public.fura_is_boss()
     group by m.user_id
     order by 2;
$$;
revoke all on function public.notebook_owners() from public, anon;
grant execute on function public.notebook_owners() to authenticated;

select 'Блокноти: керівник бачить усіх (лише перегляд) ✅' as result;
