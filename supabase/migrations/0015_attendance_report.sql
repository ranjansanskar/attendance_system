-- WhatsApp attendance report to parents (Reports page → "Send this report to parents").
-- Uses the approved template `attendance_report`: {{1}} student, {{2}} period, {{3}} attended, {{4}} held, {{5}} percentage.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('login_details', 'class_cancelled', 'attendance_report'));
