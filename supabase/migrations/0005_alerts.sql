-- Phase 5: automatic absent marking, WhatsApp absent alerts, selfie clean-up.
-- Run once in Supabase: SQL Editor → New query → paste → Run.
-- Then run the setup_attendance_cron(...) line at the bottom with your own values.

-- 'sending' lets two overlapping runs never send the same alert twice.
alter type alert_status add value if not exists 'sending';

alter table app_settings
  add column whatsapp_enabled boolean not null default false, -- off until Meta approves the template
  add column contact_phone    text,                           -- shown in the message: "For queries, please call …"
  add column cleanup_last_run date;                            -- last day old selfies were deleted

-- batch_sessions.alerts_sent_at now means: "absentees for this class were marked (and alerts queued)".
comment on column batch_sessions.alerts_sent_at is 'Set when the absent cutoff passed and absentees were marked; the job runs once per class.';

create index if not exists alerts_status_idx on alerts (status, created_at);

-- ---------- Scheduler ----------
-- Vercel's free plan only runs scheduled jobs once a day, so Supabase calls the app every 5 minutes.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- (Re)creates the 5-minute job. Run again if the app's address changes (e.g. after moving to your domain).
create or replace function public.setup_attendance_cron(app_url text, cron_secret text)
returns text language plpgsql security definer set search_path = public, extensions as $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'attendance-tick';
  perform cron.schedule(
    'attendance-tick',
    '*/5 * * * *',
    format(
      $job$ select net.http_post(url := %L, headers := %L::jsonb, body := '{}'::jsonb, timeout_milliseconds := 55000) $job$,
      rtrim(app_url, '/') || '/api/cron/tick',
      json_build_object('Authorization', 'Bearer ' || cron_secret, 'Content-Type', 'application/json')::text
    )
  );
  return 'Scheduled: every 5 minutes → ' || rtrim(app_url, '/') || '/api/cron/tick';
end;
$$;
revoke execute on function public.setup_attendance_cron(text, text) from public, anon, authenticated;

-- ▼ After deploying, run this line with YOUR Vercel address and the same CRON_SECRET you put in Vercel:
-- select setup_attendance_cron('https://YOUR-PROJECT.vercel.app', 'YOUR-CRON-SECRET');
--
-- Check it is running:   select jobname, schedule from cron.job;
-- Recent runs:           select status, return_message, start_time from cron.job_run_details order by start_time desc limit 5;
-- Recent HTTP results:   select status_code, content, created from net._http_response order by created desc limit 5;
