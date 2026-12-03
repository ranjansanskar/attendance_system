-- Guests: a student attending another batch's class as an ADDITIONAL class.
--   • A teacher of the visiting batch adds the guest first → the student's check-in counts at once ("approved").
--   • Not added first → the check-in is kept as "pending" until a teacher of that batch or an admin approves it.
-- Guest attendance never changes the student's own batch: if they miss their own class they are still marked
-- absent and their parents get the alert. Guest records are left out of every batch's counts and percentages and
-- shown separately as "additional classes".
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

-- ---------- Guest marker on attendance ----------
-- null = a normal record for one of the student's own batches.
alter table attendance
  add column if not exists guest_status text check (guest_status in ('approved', 'pending', 'rejected')),
  add column if not exists reviewed_by  uuid references staff (id) on delete set null,
  add column if not exists reviewed_at  timestamptz;
alter table attendance drop constraint if exists attendance_guest_not_absent;
alter table attendance add constraint attendance_guest_not_absent check (guest_status is null or status <> 'absent');
create index if not exists attendance_guest_idx on attendance (guest_status) where guest_status is not null;

-- ---------- Guests added by a teacher in advance ----------
create table if not exists batch_guests (
  id            uuid primary key default gen_random_uuid(),
  batch_id      uuid not null references batches (id) on delete cascade,
  student_id    uuid not null references students (id) on delete cascade,
  session_date  date not null,
  added_by      uuid references staff (id) on delete set null,
  created_at    timestamptz not null default now(),
  unique (batch_id, student_id, session_date)
);
create index if not exists batch_guests_date_idx on batch_guests (session_date);

alter table batch_guests enable row level security;
drop policy if exists staff_read on batch_guests;
drop policy if exists admin_write on batch_guests;
create policy staff_read on batch_guests for select using (can_see_batch(batch_id));
create policy admin_write on batch_guests for all using (is_admin()) with check (is_admin());

-- ---------- A visiting batch's teacher can see their guests ----------
create or replace function public.can_see_student(st uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin()
    or exists (
      select 1 from student_batches sb join batch_teachers bt on bt.batch_id = sb.batch_id
      where sb.student_id = st and bt.staff_id = auth.uid()
    )
    or exists (
      select 1 from batch_guests g join batch_teachers bt on bt.batch_id = g.batch_id
      where g.student_id = st and bt.staff_id = auth.uid()
    )
    or exists (
      select 1 from attendance a
      join batch_sessions bs on bs.id = a.session_id
      join batch_teachers bt on bt.batch_id = bs.batch_id
      where a.student_id = st and a.guest_status is not null and bt.staff_id = auth.uid()
    );
$$;

-- ---------- Merging batches keeps the source batch's teachers and guests ----------
-- Same as 0007, plus one step that copies batch_guests to the target before the source is deleted.
create or replace function public.merge_batches(target_id uuid, source_id uuid, new_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  t batches;
  s batches;
  t_days int[];
  s_days int[];
begin
  if target_id = source_id then
    raise exception 'Pick two different batches.';
  end if;
  select * into t from batches where id = target_id for update;
  select * into s from batches where id = source_id for update;
  if t.id is null or s.id is null then
    raise exception 'Batch not found.';
  end if;

  select coalesce(array_agg(d::int), '{}') into t_days
    from jsonb_array_elements(t.schedule) r, jsonb_array_elements_text(r -> 'days') d;
  select coalesce(array_agg(d::int), '{}') into s_days
    from jsonb_array_elements(s.schedule) r, jsonb_array_elements_text(r -> 'days') d;
  if t_days && s_days then
    raise exception 'Both batches meet on the same weekday. Change one of the timings first.';
  end if;
  if exists (
    select 1 from batch_sessions a join batch_sessions b on a.session_date = b.session_date
    where a.batch_id = target_id and b.batch_id = source_id
  ) then
    raise exception 'Both batches have a class recorded on the same date, so they cannot be merged.';
  end if;

  update batch_sessions set batch_id = target_id where batch_id = source_id;
  insert into student_batches (student_id, batch_id)
    select student_id, target_id from student_batches where batch_id = source_id
    on conflict do nothing;
  insert into batch_teachers (batch_id, staff_id)
    select target_id, staff_id from batch_teachers where batch_id = source_id
    on conflict do nothing;
  insert into batch_guests (batch_id, student_id, session_date, added_by, created_at)
    select target_id, student_id, session_date, added_by, created_at from batch_guests where batch_id = source_id
    on conflict do nothing;
  update batches set schedule = t.schedule || s.schedule where id = target_id;
  delete from batches where id = source_id;
  if nullif(trim(new_name), '') is not null then
    update batches set name = trim(new_name) where id = target_id;
  end if;
end;
$$;
revoke execute on function public.merge_batches(uuid, uuid, text) from public, anon, authenticated;
