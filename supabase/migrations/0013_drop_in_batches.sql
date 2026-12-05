-- Drop-in batches (e.g. "Kaushambi Doubts & Test"): open all day, students come when they need to.
--   • nobody is marked absent automatically and no absent WhatsApp alert is sent
--   • nobody is marked late; everyone who checks in is Present
--   • not counted in a student's attendance %; visits are shown as additional classes
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

alter table batches add column if not exists drop_in boolean not null default false;
