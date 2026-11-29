-- Batches with different timings on different days, e.g. one batch that meets
-- Wed & Fri 4:00–5:00 PM and Sun 8:30–9:30 AM.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

-- schedule = list of timing rules, each weekday in at most one rule:
--   [{"days":[3,5],"start_time":"16:00","end_time":"17:00"}, {"days":[0],"start_time":"08:30","end_time":"09:30"}]
alter table batches add column if not exists schedule jsonb;

-- Copy every existing batch's single timing into the new format.
update batches
set schedule = jsonb_build_array(jsonb_build_object(
  'days', to_jsonb(days),
  'start_time', left(start_time::text, 5),
  'end_time', left(end_time::text, 5)))
where schedule is null;

alter table batches alter column schedule set not null;
alter table batches drop constraint if exists batches_schedule_check;
alter table batches add constraint batches_schedule_check
  check (jsonb_typeof(schedule) = 'array' and jsonb_array_length(schedule) between 1 and 7);

-- The old single-timing columns are no longer used by the app. They are kept (now optional) so nothing
-- breaks while the new code deploys; a later migration can drop them.
alter table batches
  alter column days drop not null,
  alter column start_time drop not null,
  alter column end_time drop not null;
comment on column batches.days is 'Legacy, replaced by schedule.';
comment on column batches.start_time is 'Legacy, replaced by schedule.';
comment on column batches.end_time is 'Legacy, replaced by schedule.';

-- ---------- Merge two batches into one ----------
-- Moves the source batch's timings, students and past classes (with their attendance) into the target,
-- then deletes the source. All or nothing. Refused if both batches meet on the same weekday.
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
  update batches set schedule = t.schedule || s.schedule where id = target_id;
  delete from batches where id = source_id;
  if nullif(trim(new_name), '') is not null then
    update batches set name = trim(new_name) where id = target_id;
  end if;
end;
$$;
revoke execute on function public.merge_batches(uuid, uuid, text) from public, anon, authenticated;
