-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- Then add your admin email at the bottom (or insert it later).

-- ===== Webinar settings (single row, edited from /admin) =====
create table if not exists public.settings (
  id           int primary key default 1 check (id = 1),
  topic        text not null default E'Emotional Intelligence at Work:\nTransforming Emotions into Safety Excellence'
                 check (char_length(topic) between 3 and 200),
  webinar_date date not null default '2026-10-10',
  updated_at   timestamptz not null default now()
);
insert into public.settings (id) values (1) on conflict (id) do nothing;

-- ===== Feedback responses =====
create table if not exists public.feedback (
  id           bigint generated always as identity primary key,
  created_at   timestamptz not null default now(),
  topic        text check (char_length(topic) <= 200),
  webinar_date date,
  name         text not null check (char_length(name) between 2 and 60),
  email        text not null check (char_length(email) <= 120),
  phone        text check (char_length(phone) <= 20),
  organization text check (char_length(organization) <= 120),
  designation  text check (char_length(designation) <= 80),
  overall      smallint not null check (overall between 1 and 5),
  content      smallint not null check (content between 1 and 5),
  speaker      smallint not null check (speaker between 1 and 5),
  recommend    text not null check (recommend in ('yes', 'maybe', 'no')),
  liked        text check (char_length(liked) <= 1000),
  suggestions  text check (char_length(suggestions) <= 1000)
);

-- ===== Who counts as an admin =====
create table if not exists public.admins (
  email text primary key
);

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admins
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

-- ===== Access rules =====
alter table public.settings enable row level security;
alter table public.feedback enable row level security;
alter table public.admins   enable row level security;  -- no policies: not readable through the API

revoke all on public.settings, public.feedback, public.admins from anon, authenticated;
grant select on public.settings to anon, authenticated;
grant update on public.settings to authenticated;
grant insert on public.feedback to anon, authenticated;
grant select, delete on public.feedback to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

drop policy if exists "Anyone can read settings" on public.settings;
create policy "Anyone can read settings" on public.settings
  for select to anon, authenticated using (true);

drop policy if exists "Admins can update settings" on public.settings;
create policy "Admins can update settings" on public.settings
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "Anyone can submit feedback" on public.feedback;
create policy "Anyone can submit feedback" on public.feedback
  for insert to anon, authenticated with check (true);

drop policy if exists "Admins can read feedback" on public.feedback;
create policy "Admins can read feedback" on public.feedback
  for select to authenticated using (public.is_admin());

drop policy if exists "Admins can delete feedback" on public.feedback;
create policy "Admins can delete feedback" on public.feedback
  for delete to authenticated using (public.is_admin());

-- ===== Your admin account =====
-- Replace with the email of the user you create under Authentication -> Users.
-- insert into public.admins (email) values ('admin@example.com') on conflict do nothing;
