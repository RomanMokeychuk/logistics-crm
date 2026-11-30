-- FURA: «↩ Зворотні» — підказки логісту, кому з перевізників написати про зворотне завантаження.
-- Машина з вантажем щойно виїхала з України (Черга) → за 1–3 дні розвантажиться в ЄС →
-- пропонуємо їй наш імпортний запит з тієї країни. FURA лише ПІДКАЗУЄ, пише логіст сам (зі свого Viber).
--
-- Ця таблиця — журнал: кому вже написали / кого пропустили. Потрібен для правил проти спаму:
--   • одному перевізнику — не частіше 1 разу на добу (від усіх логістів разом);
--   • по одному запиту одному перевізнику — не більше 2 разів;
--   • «Пропустити» ховає перевізника для цього запиту на 7 днів.
-- Виконати один раз: Supabase → SQL Editor → New query → вставити → Run (можна повторно).
-- Потрібні раніше: echerha.sql, echerha_passed.sql, carrier_bids.sql, dispatch.sql (поле dispatch_blocked).

create table if not exists public.return_hint_log (
    id          bigserial primary key,
    created_at  timestamptz not null default now(),
    carrier_id  text not null,                  -- carriers.id (як текст)
    edrpou      text,
    request_id  uuid references public.requests(id) on delete cascade,
    action      text not null check (action in ('sent', 'skip')),  -- написали у Viber / пропустили
    phone       text,                           -- на який номер відкрили чат
    plate       text,                           -- машина, через яку підказали
    score       numeric(6, 1),                  -- бал підбору на момент підказки (для аналізу)
    staff_id    text,
    staff_email text not null default lower(coalesce(auth.jwt() ->> 'email', ''))
);
create index if not exists return_hint_log_carrier_idx on public.return_hint_log (carrier_id, created_at desc);
create index if not exists return_hint_log_request_idx on public.return_hint_log (request_id);
create index if not exists return_hint_log_time_idx    on public.return_hint_log (created_at desc);

alter table public.return_hint_log enable row level security;

-- Читають усі активні співробітники: щоб два логісти не написали одному перевізнику того ж дня
drop policy if exists return_hint_log_read on public.return_hint_log;
create policy return_hint_log_read on public.return_hint_log for select to authenticated
    using (public.is_active_staff());

-- Додає запис лише сам співробітник і лише від свого імені; змінювати й видаляти не можна (це журнал)
drop policy if exists return_hint_log_insert on public.return_hint_log;
create policy return_hint_log_insert on public.return_hint_log for insert to authenticated
    with check (public.is_active_staff() and staff_email = lower(coalesce(auth.jwt() ->> 'email', '')));

revoke all on public.return_hint_log from anon;
revoke update, delete on public.return_hint_log from authenticated;
grant select, insert on public.return_hint_log to authenticated;
grant usage, select on sequence public.return_hint_log_id_seq to authenticated;

-- Результат через місяць: скільки написали → скільки дали ставку → скільки угод (по країні завантаження)
-- select r.load_country,
--        count(*) filter (where l.action = 'sent')                       as написали,
--        count(distinct b.id) filter (where b.status = 'bid')            as ставки,
--        count(distinct d.id)                                             as угоди
--   from public.return_hint_log l
--   join public.requests r on r.id = l.request_id
--   left join public.carrier_bids b on b.request_id = l.request_id and b.carrier_id = l.carrier_id and b.created_at >= l.created_at
--   left join public.deals d on d.request_id = l.request_id and d.carrier_id::text = l.carrier_id
--  where l.created_at > now() - interval '30 days'
--  group by 1 order by 2 desc;

select 'return_hint_log готова' as ok;
