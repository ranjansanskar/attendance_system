-- A student may log in on more than one phone (up to 3, set in the app: MAX_STUDENT_PHONES in src/app/s/actions.ts).
-- One phone still belongs to one student only (device keys stay unique).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

drop index if exists devices_one_active_phone;
create index if not exists devices_student_active on devices (student_id) where revoked_at is null;
