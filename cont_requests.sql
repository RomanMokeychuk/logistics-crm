-- ================================================================
-- FURA — Запити контейнерного відділу бачить лише контейнерний відділ
--  • Запит контейнерного відділу = його Sales (головний або один із Sales) — людина з позначкою «Контейнерний відділ».
--  • Керівник контейнерного відділу (Контейнерний + Керівник) — усі запити свого відділу.
--  • Інші люди контейнерного відділу — лише запити, де вони стоять як Sales.
--  • Будь-хто (з будь-якого відділу), кого додали в запит як Sales або Логіста, — бачить цей запит.
--  • Авто-відділ: кожен бачить лише свої запити (де він Sales або Логіст);
--    логісти — ще й нові запити, де логістів поки не призначено;
--    керівники / адміни без позначки «Контейнерний» (напр. комерційний директор обох відділів) — бачать усі.
-- Запустити: Supabase → SQL Editor → New query → вставити все → Run. Можна повторно.
-- ================================================================

drop function if exists public.request_visible(text, text[]) cascade;
create or replace function public.request_visible(p_sales_id text, p_sales_ids text[], p_log_id text, p_log_ids text[])
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me_id text; me_roles text; me_role text; is_cont_req boolean;
begin
    select s.id::text, coalesce(s.roles::text, ''), coalesce(s.role, '')
      into me_id, me_roles, me_role
      from public.staff s
     where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and s.active
     limit 1;
    if me_id is null then return false; end if;

    -- запит «свій» (я Sales або Логіст у ньому) — завжди
    if coalesce(p_sales_id = me_id, false) or me_id = any(coalesce(p_sales_ids, '{}'::text[]))
       or coalesce(p_log_id = me_id, false) or me_id = any(coalesce(p_log_ids, '{}'::text[])) then return true; end if;

    -- чи це запит контейнерного відділу (його Sales — людина з позначкою «Контейнерний відділ»)
    select exists (
        select 1 from public.staff t
         where coalesce(t.roles::text, '') ~ '(^|[^a-z_])cont([^a-z_]|$)'
           and (t.id::text = p_sales_id or t.id::text = any(coalesce(p_sales_ids, '{}'::text[])))
    ) into is_cont_req;

    -- людина контейнерного відділу
    if me_roles ~ '(^|[^a-z_])cont([^a-z_]|$)' then
        return is_cont_req and me_roles ~ '(^|[^a-z_])(head|admin)([^a-z_]|$)';
    end if;

    -- авто-відділ: керівник / адмін — усі запити (і контейнерні теж)
    if me_roles ~ '(^|[^a-z_])(head|admin|dev)([^a-z_]|$)' or me_role in ('head', 'admin') then return true; end if;
    if is_cont_req then return false; end if;
    -- логіст бачить ще й запит авто-відділу, де логістів ПОКИ не призначено (щоб новий запит не загубився)
    if (me_roles ~ '(^|[^a-z_])logist([^a-z_]|$)' or me_role = 'logist')
       and p_log_id is null and coalesce(array_length(p_log_ids, 1), 0) = 0 then return true; end if;
    -- інакше — лише свої (де я Sales або Логіст — перевірено вище)
    return false;
end;
$$;
grant execute on function public.request_visible(text, text[], text, text[]) to authenticated;

drop policy if exists "requests_select_authenticated" on public.requests;
drop policy if exists "requests_select_dept"          on public.requests;
create policy "requests_select_dept" on public.requests for select to authenticated
    using (public.request_visible(sales_id::text, sales_ids::text[], logistician_id::text, logistician_ids::text[]));

drop policy if exists "requests_update_authenticated" on public.requests;
drop policy if exists "requests_update_dept"          on public.requests;
create policy "requests_update_dept" on public.requests for update to authenticated
    using (public.request_visible(sales_id::text, sales_ids::text[], logistician_id::text, logistician_ids::text[])) with check (true);

drop policy if exists "requests_delete_authenticated" on public.requests;
drop policy if exists "requests_delete_dept"          on public.requests;
create policy "requests_delete_dept" on public.requests for delete to authenticated
    using (public.request_visible(sales_id::text, sales_ids::text[], logistician_id::text, logistician_ids::text[]));

-- Перевірка: має бути видно лише ці правила (requests_select_dept, requests_update_dept,
-- requests_delete_dept, requests_insert_authenticated). Якщо є ще якесь «select» — скажіть Claude.
select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'requests' order by cmd, policyname;
