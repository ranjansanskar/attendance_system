-- Reschedule one class of a batch, or schedule an extra class.
--
-- A batch_sessions row can now carry its own timing for that date. When start_time/end_time are set,
-- the batch meets on that date at that time, whatever its weekly timetable says:
--   kind 'moved' = a class moved here (moved_from = the original date; same date = only the time changed)
--   kind 'extra' = an extra class on top of the timetable
-- The original date of a moved class is marked cancelled with moved_to set, so no attendance is taken
-- and no absent alerts go out for it.
-- Safe to run more than once. The app works before this runs (no overrides are read).

alter table batch_sessions
  add column if not exists start_time time,
  add column if not exists end_time   time,
  add column if not exists kind       text not null default 'regular',
  add column if not exists moved_from date,
  add column if not exists moved_to   date,
  add column if not exists changed_by uuid references staff (id) on delete set null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'batch_sessions_kind_check') then
    alter table batch_sessions add constraint batch_sessions_kind_check check (kind in ('regular', 'moved', 'extra'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'batch_sessions_times_check') then
    alter table batch_sessions add constraint batch_sessions_times_check check (
      (start_time is null and end_time is null) or (start_time is not null and end_time is not null and end_time > start_time)
    );
  end if;
end $$;

comment on column batch_sessions.start_time is 'Timing for this date only (rescheduled or extra class); null = use the weekly timetable.';
comment on column batch_sessions.moved_to is 'Set on the original date of a rescheduled class: the date it moved to.';
