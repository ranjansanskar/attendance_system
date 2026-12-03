-- Students register their own face; a teacher of their batch (or an admin) reviews it.
-- The photos wait in face_requests / face_request_photos and are NOT used for check-in until approved.
-- On approval they are copied into face_embeddings (source 'enrollment'), the same as an admin registration.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

create table if not exists face_requests (
  id               uuid primary key default gen_random_uuid(),
  student_id       uuid not null references students (id) on delete cascade,
  status           text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  -- Another student whose registered face looks very similar (for the reviewer; never blocks on its own).
  duplicate_of     uuid references students (id) on delete set null,
  duplicate_score  real,
  note             text,          -- reason shown to the student when rejected
  reviewed_by      uuid references staff (id) on delete set null,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now()
);
-- At most one request waiting at a time per student.
create unique index if not exists face_requests_one_pending on face_requests (student_id) where status = 'pending';
create index if not exists face_requests_status_idx on face_requests (status, created_at);

create table if not exists face_request_photos (
  id          uuid primary key default gen_random_uuid(),
  request_id  uuid not null references face_requests (id) on delete cascade,
  embedding   vector(1024) not null,
  photo_path  text not null,    -- in the private "faces" bucket, under requests/<student id>/
  created_at  timestamptz not null default now()
);
create index if not exists face_request_photos_request_idx on face_request_photos (request_id);

-- Staff read through can_see_student (teachers: their batches' students); only admins write directly.
-- The app writes with the server key after checking the reviewer may see the student.
alter table face_requests enable row level security;
alter table face_request_photos enable row level security;
drop policy if exists staff_read on face_requests;
drop policy if exists admin_write on face_requests;
drop policy if exists staff_read on face_request_photos;
drop policy if exists admin_write on face_request_photos;
create policy staff_read on face_requests for select using (can_see_student(student_id));
create policy admin_write on face_requests for all using (is_admin()) with check (is_admin());
create policy staff_read on face_request_photos for select using (
  exists (select 1 from face_requests r where r.id = request_id and can_see_student(r.student_id))
);
create policy admin_write on face_request_photos for all using (is_admin()) with check (is_admin());
