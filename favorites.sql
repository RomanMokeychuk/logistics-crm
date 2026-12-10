-- FURA: «сердечка»
-- 1) Радар: обрані перевізники (кожен бачить і змінює лише свої)
-- 2) Блокнот: позначка «постійний запит» (my_requests.pinned)
-- Supabase → SQL Editor → New query → вставити → Run. Можна запускати повторно.

create table if not exists public.fav_carriers (
    user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
    edrpou     text not null,
    name       text,
    created_at timestamptz not null default now(),
    primary key (user_id, edrpou)
);
alter table public.fav_carriers enable row level security;
drop policy if exists "fav_carriers_own" on public.fav_carriers;
create policy "fav_carriers_own" on public.fav_carriers for all to authenticated
    using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.my_requests add column if not exists pinned boolean not null default false;
