-- FURA: швидше завантаження «Запитів» і дзвіночка.
-- Додає в requests відмітку «коли рядок змінювався» (updated_at) — CRM качатиме лише змінені запити,
-- а не всю таблицю щохвилини. Дані не змінює; робоча CRM на це не зважає. Можна запускати повторно.

alter table public.requests add column if not exists updated_at timestamptz not null default now();

create or replace function public.fura_touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
    new.updated_at := now();
    return new;
end;
$$;

drop trigger if exists requests_touch_updated_at on public.requests;
create trigger requests_touch_updated_at
    before insert or update on public.requests
    for each row execute function public.fura_touch_updated_at();

create index if not exists requests_updated_at_idx on public.requests (updated_at);

-- Перевірка: має показати кількість запитів і час останньої зміни
select count(*) as "запитів", max(updated_at) as "остання зміна" from public.requests;
