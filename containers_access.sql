-- ================================================================
-- FURA — Контейнерний відділ: права доступу
--  • Контейнери: керівник відділу (Контейнерний + Керівник/Адмін) і Розробник бачать УСІ коносаменти;
--    решта людей відділу — лише ті, що створили самі.
--  • Ліди і клієнти: люди відділу бачать усіх (обох відділів) у списку,
--    але телефони, пошту, реквізити — лише своїх (як Sales в авто-відділі).
-- Запустити: Supabase → SQL Editor → New query → вставити все → Run. Можна повторно.
-- ================================================================

-- 1. Хто з контейнерного відділу / хто його керівник
create or replace function public.fura_is_cont()
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.staff s
         where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
           and s.active
           and coalesce(s.roles::text, '') ~ '(^|[^a-z_])(dev|cont)([^a-z_]|$)'
    );
$$;
grant execute on function public.fura_is_cont() to authenticated;

create or replace function public.fura_is_cont_boss()
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.staff s
         where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
           and s.active
           and (coalesce(s.roles::text, '') ~ '(^|[^a-z_])dev([^a-z_]|$)'
                or (coalesce(s.roles::text, '') ~ '(^|[^a-z_])cont([^a-z_]|$)'
                    and coalesce(s.roles::text, '') ~ '(^|[^a-z_])(head|admin)([^a-z_]|$)'))
    );
$$;
grant execute on function public.fura_is_cont_boss() to authenticated;

-- 2. Коносаменти: керівник — усі, інші — свої
drop policy if exists "cont_bls_dev"  on public.cont_bls;
drop policy if exists "cont_bls_team" on public.cont_bls;
create policy "cont_bls_team" on public.cont_bls for all to authenticated
    using (public.fura_is_cont() and (public.fura_is_cont_boss()
           or lower(coalesce(created_by, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))))
    with check (public.fura_is_cont());

-- Контейнери — за своїм коносаментом
drop policy if exists "cont_units_dev"  on public.cont_units;
drop policy if exists "cont_units_team" on public.cont_units;
create policy "cont_units_team" on public.cont_units for all to authenticated
    using (exists (select 1 from public.cont_bls b where b.id = bl_id))
    with check (exists (select 1 from public.cont_bls b where b.id = bl_id));

-- 3. Ліди і клієнти: людина контейнерного відділу = як Sales (свої — повністю, чужі — без контактів)
create or replace function public.lead_visible(p_sales_id text, p_created_by text, p_sales_ids text[])
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare me_id text; me_roles text; me_role text;
begin
    select s.id::text, coalesce(s.roles::text, ''), coalesce(s.role, '')
      into me_id, me_roles, me_role
      from public.staff s
     where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', '')) and s.active
     limit 1;
    if me_id is null then return false; end if;
    if me_roles ~ '(^|[^a-z_])(head|admin)([^a-z_]|$)' or me_role in ('head', 'admin') then return true; end if;
    if me_roles ~ '(^|[^a-z_])(sales|cont)([^a-z_]|$)' or me_role = 'sales' then
        return coalesce(p_sales_id = me_id, false) or me_id = any(coalesce(p_sales_ids, '{}'::text[]));
    end if;
    return false;
end;
$$;
grant execute on function public.lead_visible(text, text, text[]) to authenticated;

create or replace function public.lead_can_list()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1 from public.staff s
         where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
           and s.active
           and (coalesce(s.roles::text, '') ~ '(^|[^a-z_])(head|admin|sales|cont)([^a-z_]|$)' or s.role in ('head', 'admin', 'sales'))
    );
$$;
