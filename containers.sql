-- ================================================================
-- FURA — Контейнерний відділ (ЧЕРНЕТКА, бачить лише роль «Розробник»)
-- Коносамент (B/L) → кілька контейнерів.
-- Запустити один раз: Supabase → SQL Editor → вставити все → Run.
-- Можна запускати повторно — нічого не зламає.
-- ================================================================

-- 1. Хто має роль «Розробник» (dev). Ставить її лише адмін на сторінці «Співробітники».
create or replace function public.fura_is_dev()
returns boolean language sql stable security definer set search_path = '' as $$
    select exists (
        select 1 from public.staff s
         where lower(s.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
           and s.active
           and coalesce(s.roles::text, '') ~ '(^|[^a-z_])dev([^a-z_]|$)'
    );
$$;
grant execute on function public.fura_is_dev() to authenticated;

-- 2. Коносаменти / ЖД-накладні
create table if not exists public.cont_bls (
    id          uuid primary key default gen_random_uuid(),
    bl_no       text not null,
    kind        text not null default 'sea',      -- sea | rail
    line        text,                             -- лінія / оператор
    client_name text,
    pol         text,                             -- звідки (порт / станція)
    pod         text,                             -- куди
    vessel      text,                             -- судно / поїзд
    eta         date,
    note        text,
    created_by  text default (auth.jwt() ->> 'email'),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);
create index if not exists cont_bls_bl_no_idx on public.cont_bls (lower(bl_no));

-- 3. Контейнери всередині коносамента
create table if not exists public.cont_units (
    id           uuid primary key default gen_random_uuid(),
    bl_id        uuid not null references public.cont_bls(id) on delete cascade,
    container_no text not null,
    ctype        text,                            -- 20DV, 40HC, 40RF…
    cargo        text,
    status       text default 'sea',              -- sea | rail | port | warehouse | delivered | returned
    location     text,
    free_until   date,                            -- останній безкоштовний день
    return_depot text,
    pos          int default 0,
    created_at   timestamptz not null default now()
);
create index if not exists cont_units_bl_idx on public.cont_units (bl_id);
create index if not exists cont_units_no_idx on public.cont_units (upper(container_no));

-- 4. Доступ — ЛИШЕ «Розробник». Іншим таблиці порожні й недоступні.
alter table public.cont_bls   enable row level security;
alter table public.cont_units enable row level security;

drop policy if exists "cont_bls_dev" on public.cont_bls;
create policy "cont_bls_dev" on public.cont_bls for all to authenticated
    using (public.fura_is_dev()) with check (public.fura_is_dev());

drop policy if exists "cont_units_dev" on public.cont_units;
create policy "cont_units_dev" on public.cont_units for all to authenticated
    using (public.fura_is_dev()) with check (public.fura_is_dev());

grant select, insert, update, delete on public.cont_bls, public.cont_units to authenticated;
