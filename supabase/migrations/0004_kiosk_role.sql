-- Phase 4: a limited "kiosk" login for the entrance devices, plus teacher marking.
-- Run once in Supabase: SQL Editor → New query → paste → Run.

-- A kiosk account can only open the kiosk screens. It cannot see students, batches or reports,
-- so a student who picks up the kiosk phone can't browse anything.
alter type staff_role add value if not exists 'kiosk';

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where id = auth.uid() and role::text in ('admin', 'teacher'));
$$;

-- Every signed-in account may read its own staff row (to learn its role).
create policy read_own_staff_row on staff for select using (id = auth.uid());
