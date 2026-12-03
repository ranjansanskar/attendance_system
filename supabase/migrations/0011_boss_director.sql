-- Two top roles, "boss" and "director" (equal to each other): everything an admin can do, plus they are the only
-- ones who can change other people's passwords and add/remove admin, director and boss logins.
-- Admins keep every other admin feature; everyone changes their own password under "My account".
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.
-- Who becomes boss/director is set afterwards (not in this file, so no emails end up in the code).

-- The role was an enum; new enum values can't be used in the same run they're added, so use text + a check.
alter table staff alter column role drop default;
alter table staff alter column role type text using role::text;
alter table staff alter column role set default 'teacher';
alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check check (role in ('boss', 'director', 'admin', 'teacher', 'kiosk'));

-- Boss and director count as admins everywhere the database checks (all data, all batches).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where id = auth.uid() and role in ('admin', 'director', 'boss'));
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where id = auth.uid() and role in ('admin', 'director', 'boss', 'teacher'));
$$;
