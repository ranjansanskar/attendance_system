-- Teachers see and mark only the batches assigned to them. Admins still see everything.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.
-- After running it, teachers see nothing until an admin assigns them batches (Batches → a batch → Teachers).

-- ---------- Which teacher teaches which batch ----------
create table if not exists batch_teachers (
  batch_id    uuid not null references batches (id) on delete cascade,
  staff_id    uuid not null references staff (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (batch_id, staff_id)
);
create index if not exists batch_teachers_staff_idx on batch_teachers (staff_id);

alter table batch_teachers enable row level security;
drop policy if exists read_batch_teachers on batch_teachers;
drop policy if exists admin_write on batch_teachers;
create policy read_batch_teachers on batch_teachers for select using (is_admin() or staff_id = auth.uid());
create policy admin_write on batch_teachers for all using (is_admin()) with check (is_admin());

-- ---------- Visibility helpers (admins: everything; teachers: their batches) ----------
create or replace function public.can_see_batch(b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (select 1 from batch_teachers where batch_id = b and staff_id = auth.uid());
$$;

create or replace function public.can_see_session(s uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (
    select 1 from batch_sessions bs join batch_teachers bt on bt.batch_id = bs.batch_id
    where bs.id = s and bt.staff_id = auth.uid()
  );
$$;

create or replace function public.can_see_student(st uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_admin() or exists (
    select 1 from student_batches sb join batch_teachers bt on bt.batch_id = sb.batch_id
    where sb.student_id = st and bt.staff_id = auth.uid()
  );
$$;

revoke execute on function public.can_see_batch(uuid) from public, anon;
revoke execute on function public.can_see_session(uuid) from public, anon;
revoke execute on function public.can_see_student(uuid) from public, anon;
-- The policies below call these as the signed-in user.
grant execute on function public.can_see_batch(uuid) to authenticated, service_role;
grant execute on function public.can_see_session(uuid) to authenticated, service_role;
grant execute on function public.can_see_student(uuid) to authenticated, service_role;

-- ---------- Replace "any staff can read everything" with per-batch rules ----------
-- (Admins keep full access through the existing admin_write policies as well.)
drop policy if exists staff_read on batches;
create policy staff_read on batches for select using (can_see_batch(id));

drop policy if exists staff_read on batch_sessions;
create policy staff_read on batch_sessions for select using (can_see_batch(batch_id));

drop policy if exists staff_read on student_batches;
create policy staff_read on student_batches for select using (can_see_batch(batch_id));

drop policy if exists staff_read on students;
create policy staff_read on students for select using (can_see_student(id));

drop policy if exists staff_read on face_embeddings;
create policy staff_read on face_embeddings for select using (can_see_student(student_id));

drop policy if exists staff_read on devices;
create policy staff_read on devices for select using (student_id is not null and can_see_student(student_id));

drop policy if exists staff_read on attendance;
create policy staff_read on attendance for select using (can_see_session(session_id));

drop policy if exists staff_write on attendance;
create policy staff_write on attendance for all using (can_see_session(session_id)) with check (can_see_session(session_id));

drop policy if exists staff_read on alerts;
create policy staff_read on alerts for select using (can_see_student(student_id));

-- ---------- Merging batches keeps the source batch's teachers ----------
-- Same as 0006, plus one step that copies batch_teachers to the target before the source is deleted.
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
  update batches set schedule = t.schedule || s.schedule where id = target_id;
  delete from batches where id = source_id;
  if nullif(trim(new_name), '') is not null then
    update batches set name = trim(new_name) where id = target_id;
  end if;
end;
$$;
revoke execute on function public.merge_batches(uuid, uuid, text) from public, anon, authenticated;
