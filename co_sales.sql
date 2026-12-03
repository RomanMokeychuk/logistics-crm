-- FURA: кілька Sales на запит, ліда і клієнта (напр. спільний клієнт із контейнерним відділом).
-- Головний Sales лишається в sales_id (звіти, сповіщення працюють як раніше),
-- усі Sales разом — у новій колонці sales_ids. Кожен із них бачить і веде цього ліда / клієнта.
-- Supabase → SQL Editor → New query → вставити весь файл → Run (можна повторно).
-- Спершу мають бути виконані leads_access.sql (доступ до лідів) — він уже виконаний.

-- 1. Нові колонки
alter table public.requests add column if not exists sales_ids text[];
alter table public.leads    add column if not exists sales_ids text[];
create index if not exists leads_sales_ids_idx    on public.leads    using gin (sales_ids);
create index if not exists requests_sales_ids_idx on public.requests using gin (sales_ids);

-- заповнюємо з головного Sales, щоб усе було однаково
update public.requests set sales_ids = array[sales_id::text] where sales_ids is null and sales_id is not null;
update public.leads    set sales_ids = array[sales_id::text] where sales_ids is null and sales_id is not null;

-- 2. Хто бачить ліда / клієнта: як раніше + будь-хто з sales_ids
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
    if me_roles ~ '(^|[^a-z_])sales([^a-z_]|$)' or me_role = 'sales' then
        return coalesce(p_sales_id = me_id, false) or me_id = any(coalesce(p_sales_ids, '{}'::text[]));
    end if;
    return false;
end;
$$;
grant execute on function public.lead_visible(text, text, text[]) to authenticated;

drop policy if exists "leads_select" on public.leads;
drop policy if exists "leads_update" on public.leads;
drop policy if exists "leads_delete" on public.leads;
create policy "leads_select" on public.leads for select to authenticated
    using (public.lead_visible(sales_id::text, created_by, sales_ids));
create policy "leads_update" on public.leads for update to authenticated
    using (public.lead_visible(sales_id::text, created_by, sales_ids))
    with check (public.is_active_staff());
create policy "leads_delete" on public.leads for delete to authenticated
    using (public.lead_visible(sales_id::text, created_by, sales_ids));

-- 3. Перевірка дублів — теж з урахуванням кількох Sales
create or replace function public.lead_find_duplicate(p_edrpou text, p_name text, p_exclude text default null)
returns table (id text, name text, sales text, visible boolean)
language sql
stable
security definer
set search_path = ''
as $$
    select l.id::text, l.name, l.sales, public.lead_visible(l.sales_id::text, l.created_by, l.sales_ids)
      from public.leads l
     where public.is_active_staff()
       and (p_exclude is null or l.id::text <> p_exclude)
       and (
            (nullif(trim(p_edrpou), '') is not null and regexp_replace(coalesce(l.edrpou, ''), '\D', '', 'g') = regexp_replace(p_edrpou, '\D', '', 'g'))
         or (nullif(trim(p_name), '') is not null and lower(trim(l.name)) = lower(trim(p_name)))
       )
     limit 1;
$$;
grant execute on function public.lead_find_duplicate(text, text, text) to authenticated;

-- 4. Загальний список лідів/клієнтів (leads_dir) — перебудовуємо з новою колонкою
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
           and (coalesce(s.roles::text, '') ~ '(^|[^a-z_])(head|admin|sales)([^a-z_]|$)' or s.role in ('head', 'admin', 'sales'))
    );
$$;

do $$
declare
    -- ці поля видно в усіх клієнтів; РЕШТА (контакти, реквізити, договори, нотатки…) — лише у своїх
    open_cols text[] := array['id', 'name', 'full_name', 'edrpou', 'status', 'sales', 'sales_id', 'logist_id',
        'city', 'country', 'region_ukr', 'directions', 'destinations', 'trade_types', 'cargo', 'trailer_type',
        'routes', 'source', 'created_at', 'created_by', 'updated_at', 'rating', 'sales_ids'];
    cols text;
begin
    select string_agg(
             case when a.attname = any(open_cols) then format('l.%I', a.attname)
                  else format('case when v.mine then l.%I else %s end as %I', a.attname,
                       case when format_type(a.atttypid, a.atttypmod) = 'jsonb' then '''[]''::jsonb'
                            else 'null::' || format_type(a.atttypid, a.atttypmod) end,
                       a.attname)
             end, ', ' order by a.attnum)
      into cols
      from pg_attribute a
     where a.attrelid = 'public.leads'::regclass and a.attnum > 0 and not a.attisdropped;
    execute 'drop view if exists public.leads_dir';
    execute format(
        'create view public.leads_dir with (security_invoker = false) as
           select %s, v.mine as _mine
             from public.leads l
             cross join lateral (select public.lead_visible(l.sales_id::text, l.created_by, l.sales_ids) as mine) v
            where public.lead_can_list()', cols);
end $$;

revoke all on public.leads_dir from anon;
grant select on public.leads_dir to authenticated;

-- Перевірка: select name, sales, phone, _mine from public.leads_dir limit 10;


select 'Кілька Sales: готово ✅' as result;
