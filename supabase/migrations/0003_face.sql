-- Phase 3: face enrollment + selfie/blink verification.
-- Run once in Supabase: SQL Editor → New query → paste → Run.

alter table app_settings
  -- off          = no face check
  -- if_enrolled  = check the face only for students who have enrolled photos (useful during rollout)
  -- required     = students without enrolled photos cannot check in by phone
  add column face_mode      text not null default 'if_enrolled' check (face_mode in ('off', 'if_enrolled', 'required')),
  -- Similarity needed to accept a selfie (0–1). Tune during the pilot week.
  add column face_threshold real not null default 0.5 check (face_threshold between 0.2 and 0.95);

-- Liveness details for each check-in (blink seen, anti-spoof and liveness model scores).
alter table attendance add column face_meta jsonb;

-- Private storage buckets: enrollment photos and check-in selfies.
-- Files are only reachable through short-lived signed links created on the server.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('faces',   'faces',   false, 512000, array['image/jpeg']),
  ('selfies', 'selfies', false, 512000, array['image/jpeg'])
on conflict (id) do nothing;

-- Closest enrolled faces to a probe embedding, one row per student (euclidean distance).
-- Used to stop one face being registered under two students, and later for kiosk face lookup.
create or replace function public.nearest_faces(query vector(1024), exclude_student uuid default null, max_results int default 3)
returns table (student_id uuid, l2 double precision)
language sql stable set search_path = public, extensions as $$
  select f.student_id, min(f.embedding <-> query) as l2
  from face_embeddings f
  where exclude_student is null or f.student_id <> exclude_student
  group by f.student_id
  order by l2
  limit max_results;
$$;
revoke execute on function public.nearest_faces(vector, uuid, int) from public, anon, authenticated;
