-- ================================================================
-- FURA — Контейнерний відділ: права доступу
--  • Контейнери: керівник відділу (Контейнерний + Керівник/Адмін) і Розробник бачать УСІ коносаменти;
--    решта людей відділу — лише ті, що створили самі.
--  • Ліди і клієнти: усі бачать список обох відділів; контакти й картку — лише свої.
--    Керівник контейнерного відділу — ще й усіх, кого ведуть люди контейнерного відділу.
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

-- 3. Ліди і клієнти
--  • Sales контейнерного відділу: у списку бачать усіх (обох відділів), але телефон / пошту /
--    реквізити й картку — лише своїх.
--  • Керівник контейнерного відділу (Контейнерний + Керівник): у списку бачить усіх,
--    а відкрити повністю може лише тих, кого ведуть / занесли люди контейнерного відділу.
--  • Керівник / адмін БЕЗ позначки «Контейнерний відділ» — як і раніше, усіх.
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
    -- свій лід / клієнт — завжди
    if coalesce(p_sales_id = me_id, false) or me_id = any(coalesce(p_sales_ids, '{}'::text[])) then return true; end if;
    -- контейнерний відділ
    if me_roles ~ '(^|[^a-z_])cont([^a-z_]|$)' then
        if me_roles ~ '(^|[^a-z_])(head|admin)([^a-z_]|$)' then
            return exists (
                select 1 from public.staff t
                 where coalesce(t.roles::text, '') ~ '(^|[^a-z_])cont([^a-z_]|$)'
                   and (t.id::text = p_sales_id
                        or t.id::text = any(coalesce(p_sales_ids, '{}'::text[]))
                        or (nullif(trim(p_created_by), '') is not null
                            and (lower(t.full_name) = lower(trim(p_created_by)) or lower(t.email) = lower(trim(p_created_by)))))
            );
        end if;
        return false;
    end if;
    -- авто-відділ: керівник / адмін — усіх
    if me_roles ~ '(^|[^a-z_])(head|admin)([^a-z_]|$)' or me_role in ('head', 'admin') then return true; end if;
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
