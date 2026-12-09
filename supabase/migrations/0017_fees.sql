-- Fees (admin, boss and director only).
--   fee_plans         one per batch: monthly (amount due on a day of each month) or installments (a fixed list)
--   fee_installments  the installments of an installment plan
--   fee_overrides     a custom fee for one student in one batch (monthly amount, or course total for installments)
--   fee_dues          what each student owes, created by the app from the plans (one row per month / installment)
--   fee_payments      money received against a due (part payments allowed)
-- Fee reminders go by WhatsApp through the notifications queue (template `fee_reminder`).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Run it BEFORE deploying the new code.

create table if not exists fee_plans (
  batch_id        uuid primary key references batches (id) on delete cascade,
  mode            text not null check (mode in ('monthly', 'installments')),
  monthly_amount  numeric(10, 2) check (monthly_amount is null or monthly_amount >= 0),
  due_day         smallint check (due_day is null or due_day between 1 and 28),
  start_month     date,          -- first day of the first month that is charged
  updated_at      timestamptz not null default now(),
  check (mode <> 'monthly' or (monthly_amount is not null and due_day is not null and start_month is not null))
);

create table if not exists fee_installments (
  id        uuid primary key default gen_random_uuid(),
  batch_id  uuid not null references fee_plans (batch_id) on delete cascade,
  label     text not null,
  amount    numeric(10, 2) not null check (amount >= 0),
  due_date  date not null
);
create index if not exists fee_installments_batch on fee_installments (batch_id, due_date);

create table if not exists fee_overrides (
  student_id  uuid not null references students (id) on delete cascade,
  batch_id    uuid not null references batches (id) on delete cascade,
  amount      numeric(10, 2) not null check (amount >= 0),
  note        text,
  primary key (student_id, batch_id)
);

create table if not exists fee_dues (
  id           uuid primary key default gen_random_uuid(),
  student_id   uuid not null references students (id) on delete cascade,
  batch_id     uuid references batches (id) on delete set null,
  -- 'm:2026-12' for a month, 'i:<installment id>' for an installment, 'x:<uuid>' for a charge added by hand.
  period_key   text not null,
  label        text not null,  -- e.g. "XII Accounts B1 (I) · Dec 2026"
  amount       numeric(10, 2) not null check (amount >= 0),
  due_date     date not null,
  paid_amount  numeric(10, 2) not null default 0,
  waived       boolean not null default false,
  note         text,
  created_at   timestamptz not null default now(),
  unique (student_id, period_key)
);
create index if not exists fee_dues_due_date on fee_dues (due_date);
create index if not exists fee_dues_batch on fee_dues (batch_id);

create table if not exists fee_payments (
  id           uuid primary key default gen_random_uuid(),
  due_id       uuid not null references fee_dues (id) on delete cascade,
  amount       numeric(10, 2) not null check (amount > 0),
  paid_on      date not null,
  method       text not null default 'cash' check (method in ('cash', 'upi', 'bank', 'cheque', 'other')),
  reference    text,
  received_by  uuid references staff (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index if not exists fee_payments_due on fee_payments (due_id);
create index if not exists fee_payments_paid_on on fee_payments (paid_on);

-- When a student joined a batch: monthly fees start from that month (or the plan's start month, if later).
-- Students already in batches have no date: they are charged from the plan's start month.
alter table student_batches add column if not exists joined_on date;
alter table student_batches alter column joined_on set default current_date;

-- Admin roles only (is_admin covers admin, boss and director since 0011). Teachers and kiosks see nothing.
do $$
declare t text;
begin
  foreach t in array array['fee_plans', 'fee_installments', 'fee_overrides', 'fee_dues', 'fee_payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists admin_all on %I', t);
    execute format('create policy admin_all on %I for all using (is_admin()) with check (is_admin())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
end $$;

-- Automatic reminders: off until the `fee_reminder` template is approved.
alter table app_settings add column if not exists fee_auto_reminders boolean not null default false;
alter table app_settings add column if not exists fee_remind_days_before smallint not null default 3
  check (fee_remind_days_before between 0 and 30);
alter table app_settings add column if not exists fee_remind_overdue_days smallint not null default 7
  check (fee_remind_overdue_days between 0 and 60);

alter table notifications drop constraint if exists notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('login_details', 'class_cancelled', 'attendance_report', 'fee_reminder'));
