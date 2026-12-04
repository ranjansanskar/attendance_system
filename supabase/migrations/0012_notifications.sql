-- WhatsApp notifications besides absent alerts:
--   login_details    roll number + PIN, to the parent (and the student's own number when different)
--   class_cancelled  to every student's parent when an admin cancels a class or marks a holiday
-- Each kind uses its own approved template (set up in YCloud / Meta). Sent by the 5-minute job, like alerts.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

create table if not exists notifications (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('login_details', 'class_cancelled')),
  student_id     uuid references students (id) on delete cascade,
  to_phone       text not null,
  -- Template body values in order. A PIN in here is replaced by "******" once the message is sent or given up.
  params         jsonb not null,
  status         text not null default 'queued'
                   check (status in ('queued', 'sending', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  wa_message_id  text,
  error          text,
  attempts       integer not null default 0,
  -- Stops the same message being queued twice (e.g. cancelling the same class again).
  dedupe_key     text not null unique,
  created_by     uuid references staff (id) on delete set null,
  created_at     timestamptz not null default now(),
  sent_at        timestamptz
);
create index if not exists notifications_status_idx on notifications (status, created_at);
create index if not exists notifications_wa_idx on notifications (wa_message_id);

alter table notifications enable row level security;
drop policy if exists admin_read on notifications;
drop policy if exists admin_write on notifications;
create policy admin_read on notifications for select using (is_admin());
create policy admin_write on notifications for all using (is_admin()) with check (is_admin());

-- When login details were last queued for a student (for the "send to students who haven't received them" button).
alter table students add column if not exists login_sent_at timestamptz;
