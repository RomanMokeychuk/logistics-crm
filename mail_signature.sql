-- ================================================================
-- FURA — картинка підпису в листах (у кожного співробітника своя)
-- Запустити один раз: Supabase → SQL Editor → вставити все → Run.
-- ================================================================
create table if not exists public.mail_signature (
    user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
    img        text,                       -- data:image/png;base64,…  (до ~300 КБ)
    img_w      int,                        -- ширина в листі, px
    mode       text not null default 'both', -- both = текст + картинка, img = лише картинка
    updated_at timestamptz not null default now(),
    constraint mail_signature_img_size check (img is null or length(img) < 420000)
);
alter table public.mail_signature enable row level security;
drop policy if exists "mail_signature_own" on public.mail_signature;
create policy "mail_signature_own" on public.mail_signature for all to authenticated
    using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.mail_signature to authenticated;
