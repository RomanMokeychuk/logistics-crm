-- ================================================================
-- FURA — Контейнери: доступ для всього контейнерного відділу
-- Бачать і редагують: роль «Контейнерний відділ» (cont) або «Розробник» (dev).
-- Запустити один раз: Supabase → SQL Editor → вставити все → Run.
-- ================================================================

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

drop policy if exists "cont_bls_dev"  on public.cont_bls;
drop policy if exists "cont_bls_team" on public.cont_bls;
create policy "cont_bls_team" on public.cont_bls for all to authenticated
    using (public.fura_is_cont()) with check (public.fura_is_cont());

drop policy if exists "cont_units_dev"  on public.cont_units;
drop policy if exists "cont_units_team" on public.cont_units;
create policy "cont_units_team" on public.cont_units for all to authenticated
    using (public.fura_is_cont()) with check (public.fura_is_cont());
