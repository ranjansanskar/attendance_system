-- Students join their centre's drop-in batches (e.g. "Kaushambi Doubts & Test") automatically:
-- whenever a student is added to a regular batch of a centre (new student, bulk import, batch page…),
-- they are also added to every active drop-in batch of that centre. Removing them is still done by hand.
-- Also when a new drop-in batch is created, the centre's current students are added to it.
-- Run once in Supabase: SQL Editor → New query → paste → Run.

create or replace function add_to_centre_drop_ins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into student_batches (student_id, batch_id)
  select new.student_id, d.id
  from batches b
  join batches d on d.centre_id = b.centre_id and d.drop_in and d.active and d.id <> b.id
  where b.id = new.batch_id and not b.drop_in and b.centre_id is not null
  on conflict do nothing;
  return new;
end $$;

drop trigger if exists student_batches_drop_in on student_batches;
create trigger student_batches_drop_in after insert on student_batches
  for each row execute function add_to_centre_drop_ins();

create or replace function fill_drop_in_batch() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.drop_in and new.active and new.centre_id is not null then
    insert into student_batches (student_id, batch_id)
    select distinct sb.student_id, new.id
    from student_batches sb
    join batches b on b.id = sb.batch_id
    join students s on s.id = sb.student_id
    where b.centre_id = new.centre_id and not b.drop_in and b.active and s.active
    on conflict do nothing;
  end if;
  return new;
end $$;

drop trigger if exists batches_fill_drop_in on batches;
create trigger batches_fill_drop_in after insert or update of drop_in, active, centre_id on batches
  for each row execute function fill_drop_in_batch();

-- Catch up anyone added to a centre's batches since the drop-in batches were filled.
insert into student_batches (student_id, batch_id)
select distinct sb.student_id, d.id
from student_batches sb
join batches b on b.id = sb.batch_id
join batches d on d.centre_id = b.centre_id and d.drop_in and d.active
join students s on s.id = sb.student_id
where not b.drop_in and b.active and s.active
on conflict do nothing;
