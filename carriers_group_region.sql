-- =====================================================================
-- FURA · Пов'язані компанії: область
-- Якщо в пов'язаної компанії (напр. ФОП, доданий з Lardi) область порожня —
-- беремо область іншої компанії групи (спершу з тим самим містом).
-- Свою область компанія не втрачає: заповнюємо лише порожню.
-- Supabase → SQL Editor → New query → вставити → Run (можна повторно).
-- =====================================================================

create or replace function public.carriers_group_fill_region() returns trigger
language plpgsql security definer set search_path = public as $$
begin
    if new.group_id is not null and coalesce(trim(new.region_ukr), '') = '' then
        select c.region_ukr into new.region_ukr
          from public.carriers c
         where c.group_id = new.group_id and c.id <> new.id and coalesce(trim(c.region_ukr), '') <> ''
         order by (lower(coalesce(c.city, '')) = lower(coalesce(new.city, ''))) desc
         limit 1;
    end if;
    return new;
end $$;

drop trigger if exists carriers_group_fill_region on public.carriers;
create trigger carriers_group_fill_region before insert or update of group_id, region_ukr, city on public.carriers
    for each row execute function public.carriers_group_fill_region();

-- уже пов'язані компанії без області — заповнити зараз
update public.carriers c
   set region_ukr = (select p.region_ukr from public.carriers p
                      where p.group_id = c.group_id and p.id <> c.id and coalesce(trim(p.region_ukr), '') <> ''
                      order by (lower(coalesce(p.city, '')) = lower(coalesce(c.city, ''))) desc
                      limit 1)
 where c.group_id is not null and coalesce(trim(c.region_ukr), '') = ''
   and exists (select 1 from public.carriers p where p.group_id = c.group_id and p.id <> c.id and coalesce(trim(p.region_ukr), '') <> '');
