-- ================================================================
-- FURA — Запити контейнерного відділу бачить лише контейнерний відділ
--  • Запит контейнерного відділу = його Sales (головний або один із Sales) — людина з позначкою «Контейнерний відділ».
--  • Керівник контейнерного відділу (Контейнерний + Керівник) — усі запити свого відділу.
--  • Інші люди контейнерного відділу — лише запити, де вони стоять як Sales.
--  • Авто-відділ: звичайні працівники запитів контейнерного відділу НЕ бачать;
--    керівники / адміни без позначки «Контейнерний» (напр. комерційний директор обох відділів) — бачать усі.
-- Запустити: Supabase → SQL Editor → New query → вставити все → Run. Можна повторно.
-- ================================================================

create or replace function public.request_visible(p_sales_id text, p_sales_ids text[])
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

    -- запит «свій» — завжди
    if coalesce(p_sales_id = me_id, false) or me_id = any(coalesce(p_sales_ids, '{}'::text[])) then return true; end if;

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

    -- авто-відділ
    if not is_cont_req then return true; end if;
    return me_roles ~ '(^|[^a-z_])(head|admin|dev)([^a-z_]|$)' or me_role in ('head', 'admin');
end;
$$;
grant execute on function public.request_visible(text, text[]) to authenticated;

drop policy if exists "requests_select_authenticated" on public.requests;
drop policy if exists "requests_select_dept"          on public.requests;
create policy "requests_select_dept" on public.requests for select to authenticated
    using (public.request_visible(sales_id::text, sales_ids));

drop policy if exists "requests_update_authenticated" on public.requests;
drop policy if exists "requests_update_dept"          on public.requests;
create policy "requests_update_dept" on public.requests for update to authenticated
    using (public.request_visible(sales_id::text, sales_ids)) with check (true);

drop policy if exists "requests_delete_authenticated" on public.requests;
drop policy if exists "requests_delete_dept"          on public.requests;
create policy "requests_delete_dept" on public.requests for delete to authenticated
    using (public.request_visible(sales_id::text, sales_ids));

-- Перевірка: має бути видно лише ці правила (requests_select_dept, requests_update_dept,
-- requests_delete_dept, requests_insert_authenticated). Якщо є ще якесь «select» — скажіть Claude.
select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'requests' order by cmd, policyname;
