-- FURA · Етап 1 · Крок 2: доступ лише для активних співробітників + закрити службові функції
-- Supabase → SQL Editor → New query → вставити → Run. Можна запускати повторно. Дані НЕ змінюються.
--
-- 1. На 45 таблиць, де ще не було, додається обов'язкове правило «лише активні співробітники»
--    (як уже стоїть на запитах, угодах, перевізниках). Деактивований співробітник із ще живим входом
--    або чужий обліковий запис більше нічого з них не прочитає. Для співробітників нічого не зміниться:
--    їхні звичайні правила (хто що бачить) лишаються як були. Боти й кабінети ходять службовим ключем — їх не зачіпає.
-- 2. Переписка в запитах: читати можна лише повідомлення тих запитів, які ви й так бачите
--    (раніше будь-який співробітник міг прочитати переписку чужого відділу).
-- 3. Службові функції (об'єднання перевізників, завантаження митних даних тощо) — лише для автоматики,
--    не для кнопок у браузері. У CRM їх ніхто не викликає вручну, тож нічого не зламається.

-- 1. «Лише активні співробітники» — обов'язкове правило
do $$
declare t text;
begin
    foreach t in array array[
        'backup_carrier_routes_20261107', 'backup_carriers_destinations_20261107', 'broadcast_optout', 'broadcast_recipients',
        'broadcasts', 'carrier_activity', 'carrier_free', 'carrier_goods', 'carriers_deleted', 'client_errors',
        'comm_channels', 'comm_messages', 'comm_threads', 'cont_bls', 'cont_units', 'customs_plates',
        'dispatch_events', 'dispatch_runs', 'dispatch_settings', 'echerha_hist', 'fav_carriers', 'fuel_prices',
        'fura_allowed_countries', 'geo_places', 'lardi_blocked', 'lardi_cargo', 'lardi_directions', 'lardi_pause',
        'lardi_runs', 'lardi_trucks', 'leads', 'mail_contacts', 'mail_push_state', 'mail_reminders', 'mail_signature',
        'my_requests', 'plate_carrier', 'push_config', 'push_cron', 'push_subs', 'return_hint_log',
        'rop_reports', 'rop_settings', 'rop_tasks', 'staff_mailboxes']
    loop
        if to_regclass('public.' || t) is not null then
            execute format('drop policy if exists fura_staff_only on public.%I', t);
            execute format('create policy fura_staff_only on public.%I as restrictive for all to authenticated
                            using ((select public.is_active_staff())) with check ((select public.is_active_staff()))', t);
        end if;
    end loop;
end $$;

-- 2. Переписка в запиті — лише по видимих вам запитах (правила запитів діють і тут)
drop policy if exists request_messages_select on public.request_messages;
create policy request_messages_select on public.request_messages for select to authenticated
    using (exists (select 1 from public.requests r where r.id = request_messages.request_id));
drop policy if exists request_messages_insert on public.request_messages;
create policy request_messages_insert on public.request_messages for insert to authenticated
    with check (exists (select 1 from public.requests r where r.id = request_messages.request_id));

-- 3. Службові функції — лише для автоматики (службовий ключ, розклад), не з браузера
do $$
declare r record;
begin
    for r in
        select p.oid::regprocedure as sig
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public'
          and p.proname in ('carriers_group_merge', 'carriers_group_fill_region', 'carriers_group_sync', 'carriers_registry_fill',
                            'fura_load_customs_month', 'fura_refresh_plate_carrier', 'fura_sync_adr')
    loop
        execute format('revoke execute on function %s from public, anon, authenticated', r.sig);
        execute format('grant execute on function %s to service_role', r.sig);
    end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Перевірка (надішліть Claude)
-- ---------------------------------------------------------------------------
with out as (
    select 1 as ord, 'Таблиць без «лише співробітники»' as what,
           coalesce(string_agg(t.tablename, ', '), 'немає') as detail
    from pg_tables t
    where t.schemaname = 'public'
      and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = t.tablename
                      and p.permissive = 'RESTRICTIVE' and p.qual ~ '(is_active_staff|is_staff)')
    union all
    select 2, 'Функції, які ще може викликати гість (anon)',
           coalesce(string_agg(p.proname || ' [' || pg_get_userbyid(p.proowner) || ']', ', ' order by p.proname), 'немає')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
    union all
    select 3, 'Службові функції закриті від браузера',
           string_agg(p.proname || ': ' || case when has_function_privilege('authenticated', p.oid, 'execute') then 'ВІДКРИТА' else 'закрита' end, ', ')
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('carriers_group_merge', 'carriers_group_fill_region', 'carriers_group_sync',
          'carriers_registry_fill', 'fura_load_customs_month', 'fura_refresh_plate_carrier', 'fura_sync_adr')
)
select what as "перевірка", detail as "результат" from out order by ord;
