-- FURA: постійний номер запиту (№ 1, № 2, …).
-- Кожен запит отримує свій номер один раз — при створенні — і він не змінюється ніколи:
-- ні після відповіді, ні після закриття чи архіву. Наступний новий запит — наступний номер.
-- Старі запити пронумеровано за датою створення (найстаріший — № 1).
-- Виконати один раз: Supabase → SQL Editor → New query → вставити → Run (можна повторно).

create sequence if not exists public.requests_req_no_seq;
alter table public.requests add column if not exists req_no bigint;

-- нумеруємо ті, що вже є (за датою створення), лише якщо номера ще немає
with base as (select coalesce(max(req_no), 0) as m from public.requests),
     todo as (
        select id, row_number() over (order by created_at, id) as rn
          from public.requests where req_no is null
     )
update public.requests r
   set req_no = (select m from base) + todo.rn
  from todo
 where r.id = todo.id;

select setval('public.requests_req_no_seq', greatest((select coalesce(max(req_no), 0) from public.requests), 1),
              (select count(*) > 0 from public.requests where req_no is not null));
alter table public.requests alter column req_no set default nextval('public.requests_req_no_seq');
alter sequence public.requests_req_no_seq owned by public.requests.req_no;
create unique index if not exists requests_req_no_key on public.requests (req_no);
grant usage, select on sequence public.requests_req_no_seq to authenticated, service_role;

-- номер не можна змінити чи стерти (навіть випадково)
create or replace function public.requests_keep_req_no()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    if old.req_no is not null then new.req_no := old.req_no; end if;
    return new;
end;
$$;
drop trigger if exists requests_keep_req_no on public.requests;
create trigger requests_keep_req_no before update on public.requests
    for each row execute function public.requests_keep_req_no();

select 'запитів з номером: ' || count(*) || ', останній № ' || coalesce(max(req_no), 0) as result from public.requests;
