-- FURA · Бот (автоматичний обхід Lardi API): позначка в картці + облік у звіті «хто скільки пробив»
-- Supabase → SQL Editor → New query → вставити → Run (можна повторно). Спершу має бути carrier_activity.sql.

-- 1. Що і коли додав бот
alter table public.carriers add column if not exists bot_updated_at timestamptz;
alter table public.carriers add column if not exists bot_fields     text[];

-- 2. Журнал: дії людей (як і раніше) + дії бота окремим рядком «🤖 FURA (авто, Lardi API)»
create or replace function public.carrier_activity_log()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
    em text := lower(coalesce(auth.jwt() ->> 'email', ''));
    nm text;
    act text;
    skip constant text[] := array['updated_at', 'checked_at', 'checked_by', 'checked_how', 'lardi_checked_at', 'lardi_found', 'notes_updated_at', 'bot_updated_at', 'bot_fields'];
    o jsonb; n jsonb; k text;
begin
    if em = '' then
        -- сервер: пишемо лише те, що додав бот Lardi
        if tg_op = 'UPDATE' and new.bot_updated_at is distinct from old.bot_updated_at and new.bot_updated_at is not null then
            insert into public.carrier_activity (carrier_id, carrier_name, edrpou, action, by_email, by_name)
            values (new.id::text, new.name, new.edrpou, 'bot', null, '🤖 FURA (авто, Lardi API)');
        end if;
        return new;
    end if;
    if tg_op = 'INSERT' then
        act := 'add';
    else
        o := to_jsonb(old); n := to_jsonb(new);
        foreach k in array skip loop o := o - k; n := n - k; end loop;
        if o is distinct from n then act := 'edit';
        elsif new.checked_how = 'lardi' and new.checked_at is distinct from old.checked_at then act := 'lardi';
        else return new;
        end if;
    end if;
    if exists (select 1 from public.carrier_activity a
                where a.carrier_id = new.id::text and a.by_email = em and a.action = act and a.at > now() - interval '3 minutes') then
        return new;
    end if;
    select s.full_name into nm from public.staff s where lower(s.email) = em limit 1;
    insert into public.carrier_activity (carrier_id, carrier_name, edrpou, action, by_email, by_name)
    values (new.id::text, new.name, new.edrpou, act, em, coalesce(nm, split_part(em, '@', 1)));
    return new;
end $$;

-- перевірка
select column_name from information_schema.columns
 where table_schema = 'public' and table_name = 'carriers' and column_name in ('bot_updated_at', 'bot_fields');
