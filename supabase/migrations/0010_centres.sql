-- Several centres. Each batch belongs to one centre, and phone check-in verifies the student's location
-- against that centre (its map location and radius) instead of the single location in Settings.
-- Only admins add or edit centres (Settings → Centres).
-- Run once in Supabase: SQL Editor → New query → paste → Run. Safe to run before or after deploying the code:
-- until it runs, the app keeps using the location in Settings.

create table if not exists centres (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  address     text,
  latitude    double precision check (latitude between -90 and 90),
  longitude   double precision check (longitude between -180 and 180),
  radius_m    integer not null default 150 check (radius_m between 20 and 2000),
  created_at  timestamptz not null default now(),
  check ((latitude is null) = (longitude is null))
);

alter table centres enable row level security;
drop policy if exists staff_read on centres;
drop policy if exists admin_write on centres;
create policy staff_read on centres for select using (is_staff());
create policy admin_write on centres for all using (is_admin()) with check (is_admin());

-- A centre can't be deleted while batches use it.
alter table batches add column if not exists centre_id uuid references centres (id) on delete restrict;
create index if not exists batches_centre_idx on batches (centre_id);

-- First centre = today's single location from Settings; every existing batch goes there, so check-in works as before.
insert into centres (name, latitude, longitude, radius_m)
select 'Main centre', latitude, longitude, radius_m from app_settings where id = 1
  and not exists (select 1 from centres);
update batches set centre_id = (select id from centres order by created_at limit 1) where centre_id is null;
