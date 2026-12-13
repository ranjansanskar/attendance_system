# Ranjan Tutorials — Attendance System

Web app (installable PWA) for automatic attendance: rotating QR + face check on students' phones,
a kiosk for students without smartphones, and WhatsApp alerts to parents when a student is absent.

Stack: Next.js 15 + TypeScript + Tailwind · Supabase (Postgres, Auth, Storage, pgvector) · Vercel.

## Status

| Phase | What | Status |
|---|---|---|
| 0 | Accounts, domain, WhatsApp setup | **Your steps below** |
| 1 | Schema, staff login, batches, students, CSV import, holidays, settings, PWA shell | **Done** |
| 2 | Rotating QR kiosk, student login, device lock, GPS check | **Done**: see setup below |
| 3 | Face enrollment + selfie/blink verification | **Done**: see setup below |
| 4 | Kiosk B (no smartphone) + teacher override | **Done**: see setup below |
| 5 | WhatsApp absent alerts + selfie clean-up | **Built**: needs Meta approval to switch on |
| 6 | Reports + exports | **Done** |

---

## Phase 0 — setup steps (one-time, ~1 hour)

### 1. Supabase (database + login) — free
1. Go to https://supabase.com → sign up with Google → **New project**.
   - Name: `ranjan-attendance` · Region: **Mumbai (ap-south-1)** · set a strong database password and save it.
2. When it's ready: **SQL Editor → New query**, paste the whole of
   [`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql), click **Run**. It should say "Success".
3. **Project Settings → API**: copy the **Project URL** and the **anon public** key.
4. In this folder, copy `.env.example` to `.env.local` and paste those two values.

### 2. Create your admin login
1. Supabase → **Authentication → Users → Add user → Create new user**: your email + a password,
   tick **Auto Confirm User**.
2. **SQL Editor**, run (change the email and name):
   ```sql
   insert into staff (id, name, role)
   select id, 'Sanskar Ranjan', 'admin' from auth.users where email = 'YOUR-EMAIL@example.com';
   ```
   To add a **teacher** later: same two steps, with `'teacher'` instead of `'admin'`.
3. Recommended: **Authentication → Sign In / Providers → Email** → turn **off** "Allow new users to sign up",
   so only accounts you create can log in.

### 3. Run it on your laptop
```bash
cd web
npm install
npm run dev
```
Open http://localhost:3000 → **Staff login**.

### 4. GitHub + Vercel (hosting) — free
1. Create a **private** repository on https://github.com and push this `web` folder to it.
2. https://vercel.com → sign up with GitHub → **Add New → Project** → import the repository.
3. Under **Environment Variables** add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` → **Deploy**.

### 5. Your domain: attendance.ranjantutorials.com
1. Vercel → your project → **Settings → Domains** → add `attendance.ranjantutorials.com`.
2. Vercel shows a **CNAME** record (usually `cname.vercel-dns.com`). At your domain registrar
   (where you bought ranjantutorials.com), open DNS settings and add:
   `Type: CNAME · Name: attendance · Value: cname.vercel-dns.com`
3. Wait 5–30 minutes. HTTPS is set up automatically. Your existing website is not affected.
4. Supabase → **Authentication → URL Configuration** → Site URL: `https://attendance.ranjantutorials.com`.

### 6. WhatsApp Business (start now — approval takes 1–3 days; used in Phase 5)
1. Get a **new SIM** that has never been used on WhatsApp (not even WhatsApp Business app).
2. https://business.facebook.com → create a Business account for "Ranjan Tutorials",
   website `https://ranjantutorials.com`.
3. https://developers.facebook.com → **Create App** → type **Business** → add the **WhatsApp** product.
4. In WhatsApp → **API Setup**, add your new number and verify it by SMS/call.
5. **WhatsApp Manager → Message templates → Create**: category **Utility**, name `student_absent`,
   language English, body:
   ```
   {{1}}: {{2}} was absent from the {{3}} batch today ({{4}}). For queries, please call {{5}}.
   ```
   Example values: Ranjan Tutorials / Riya Sharma / 4:00 PM Physics / 27 Nov / 98XXXXXXXX. Submit for review.
6. Optional but recommended: **Business Settings → Security Center → Start verification** (needs a business
   document such as GST or shop registration). Unverified accounts still work, with a lower daily limit.

### 7. Collect before Phase 3
- Signed **consent forms** from parents (face data + WhatsApp messages), collected and kept **at the office**. The app does not track them.
- A student list for the CSV import (Students page → Bulk import).

---

## Phase 1 — what's in the app now

- **Staff login** (`/login`) — admins and teachers; everything under `/admin` requires login.
- **Dashboard** — active students, batches, today's batches and whether any are cancelled.
- **Batches** — days, timings, late cutoff, absent cutoff; deactivate; per-batch student list.
- **Holidays / cancellations** — for one batch or all batches on a date; no attendance or alerts that day.
- **Students** — add/edit, parent WhatsApp number (any Indian format, stored as +91…), batches,
  check-in method (phone or kiosk), deactivate when a student leaves.
- **Import from Excel** (Students → Import from Excel) — upload .xlsx or .csv, see every row checked before anything is
  saved (new / update / problem), fix problems in place (e.g. "Did you mean XII Accounts B1 (I)?"), then import.
  The downloadable template has batch dropdowns of the real batch names. Column names are flexible (Roll no / Enrollment no,
  Parent phone / Father no…). Existing roll numbers are updated: only filled-in cells change, batches are only added.
- **Batches in bulk** — Students page: tick students (or select all the filters show) → add to a batch, remove from one,
  move between batches, mark inactive. Batch page: search & add, paste roll numbers, copy another batch, remove.
- **Settings** — institute name, GPS location + allowed radius (used from Phase 2), staff list.
- **PWA** — manifest, icons, service worker; installs to the home screen once deployed on HTTPS.

Security: every table has Row Level Security. Only staff can read; only admins can change setup data;
teachers can mark attendance.

## Phase 2: setup (about 10 minutes)

1. **Database:** Supabase → SQL Editor → New query → paste
   [`supabase/migrations/0002_student_login.sql`](supabase/migrations/0002_student_login.sql) → Run.
2. **Local secrets:** Supabase → Project Settings → API → copy the **service_role** key (click Reveal) and paste it
   after `SUPABASE_SERVICE_ROLE_KEY=` in `.env.local`. `APP_SECRET` is already filled in locally.
   Never share the service_role key or put it in a `NEXT_PUBLIC_` variable.
3. **Vercel:** Project → Settings → Environment Variables → add
   - `SUPABASE_SERVICE_ROLE_KEY` = the same service_role key
   - `APP_SECRET` = a new random value (run `openssl rand -base64 48` in Terminal and paste the output)

   Then Deployments → ⋯ on the latest → **Redeploy** (or push the new code to GitHub).
4. **Institute location:** Admin → Settings → enter latitude/longitude (Google Maps → long-press the entrance).
   Until it is set, the GPS check is skipped.

## Phase 2: how it works

- **Kiosk (`/kiosk`):** log in as staff on the entrance laptop, open *Open kiosk ↗*, press *Full screen*.
  The QR changes every 15 s; a scanned code works for at most 30 s. A side panel shows who just checked in.
- **Student app (`/s`):** a student logs in with **roll number + 6-digit PIN**. Each phone they log in on is added to
  their account, up to 3 (the office can remove old ones on the student's page); one phone cannot be used by two students.
  If a student gets a new phone and all 3 are used: Admin → student → *Remove* next to the old phone.
- **PINs:** Admin → Students → *Generate PINs for students without one* → *Print slips*. Or one at a time on a
  student's page (*Generate PIN / Reset PIN*). 5 wrong PINs lock the account for 15 minutes.
- **Check-in:** *Scan QR to check in* → camera scans the kiosk QR → phone sends its GPS location → the server checks
  the QR is fresh, the phone is registered, the student is within the radius, and a batch is open. A batch is open from
  **15 min before start until it ends**. After the late cutoff the student is marked **Late**. Scanning the kiosk QR with the
  phone's normal camera app also works (it opens the check-in link).
- **Cancelled/holiday** batches refuse check-in.
- Admin → a batch's page shows today's status per student; a student's page shows their recent attendance and
  distance from the institute at each check-in.

**iPhone note:** an app added to the iPhone home screen keeps its own login, separate from Safari. Students should add
the app to the home screen **first** and log in there. If they logged in in Safari first, use *Reset phone*.

### Test it yourself
1. Create a batch whose time includes *now* (for example, start 15 minutes from now).
2. Add a student in that batch → generate a PIN.
3. On the laptop: open `/kiosk`. On your phone: open your Vercel URL (`https://<project>.vercel.app/s/login`),
   log in with the roll number + PIN, tap *Scan QR to check in*, scan the laptop screen.
4. The kiosk panel shows the check-in; the batch page shows the student as present.

Camera and GPS need HTTPS, so test phones against the Vercel URL, not `http://<laptop-ip>:3000`.

## Phase 3: setup (5 minutes)

1. **Database:** Supabase → SQL Editor → run [`supabase/migrations/0003_face.sql`](supabase/migrations/0003_face.sql).
   It adds face settings, the private `faces` and `selfies` storage buckets, and the `nearest_faces` function.
2. `npm install` (copies the face models into `public/models/human`; Vercel does this automatically on deploy).
3. Push to GitHub so Vercel redeploys.

## Phase 3: how it works

- **Register a face:** Admin → student → *Register face*. Capture 5 photos
  (straight, slightly left, slightly right, with glasses, chin down), ideally at the entrance in normal light.
  A photo is refused if it doesn't match the student's earlier photos, and flagged if it matches **another** student
  (stops one person being registered twice; *Save anyway* exists for twins).
- **Live match readout:** while registering, the page shows the live match % against the saved photos. Point it at the
  student (should be well above the required level) and at someone else (should be well below) to sanity-check.
- **Check-in:** scan QR → location → **selfie step**: front camera, *blink once*, done (~3–5 s). The phone computes the
  face embedding; the server compares it with the stored ones and keeps a ~30 KB selfie for review.
  The QR gives a 2-minute ticket, so a slow selfie doesn't need a new scan.
- **Learns over time:** very confident matches are added as extra samples (max 5), so haircuts, glasses and lighting
  changes are handled.
- **Settings → Face check:** *Only for students with a registered face* (default, for rollout) → switch to
  *Required for everyone* when all faces are registered. **Match level** starts at 50%.
- **Review:** a student's page shows the face match % and selfie for each check-in.

**Tune during the pilot:** the 50% default comes from the face library's guidance, not from your students. In the first
week, look at the match % of genuine check-ins and of the "someone else" test. Set the level comfortably between them.

**Not yet built:** automatic deletion of selfies after 30 days (comes with the scheduled jobs in Phase 5).

## Phase 4: setup (5 minutes)

1. **Database:** Supabase → SQL Editor → run [`supabase/migrations/0004_kiosk_role.sql`](supabase/migrations/0004_kiosk_role.sql).
2. Push to GitHub so Vercel redeploys.
3. **Kiosk login:** Admin → Settings → *Add a login* → role **Kiosk device** (for example `kiosk@ranjantutorials.com`).
   Log in with it on the entrance laptop and the spare phone. A kiosk login can only open the kiosk screens, so
   nothing else is exposed if a student picks up the device.
4. Teachers: add each teacher in the same place with role **Teacher**. No SQL needed any more.

## Phase 4: how it works

- **Kiosk QR (`/kiosk`)**, on the entrance laptop: unchanged.
- **No-phone kiosk (`/kiosk/face`)**, on the spare phone: shows the names of students in the batch(es) open right
  now. The student taps their name (or searches), looks at the camera, blinks, done. The face must match the tapped
  name, so tapping a friend's name doesn't work. Students already checked in are greyed out. Any student can use it,
  including phone users whose phone is dead. Students without a registered face can't use it; the teacher marks them.
- **Attendance (`/admin/today`)**, for teachers and admins: pick a batch and date (defaults to the batch running now).
  Each student shows their status, method (phone / kiosk / teacher / auto), time, face match % and distance, with
  their **registered photo next to today's selfie**. Rows with a low face match or doubtful liveness scores are
  highlighted with *Check photo*. Mark **Present / Late / Absent** (optional reason) or **Clear**; every manual mark
  records the teacher's name. Teachers can correct the last 7 days; admins any past date.
- **Settings → Logins:** add, remove, or change the password of admins, teachers and kiosk devices.

## Phase 5: setup

### A. Now (before Meta approval): automatic absent marking + selfie clean-up
1. **Database:** Supabase → SQL Editor → run [`supabase/migrations/0005_alerts.sql`](supabase/migrations/0005_alerts.sql).
2. **Vercel → Environment Variables:** add `CRON_SECRET` = output of `openssl rand -hex 32`. Push the code to redeploy.
3. **Start the scheduler:** Supabase → SQL Editor → run (your Vercel address + the same secret):
   ```sql
   select setup_attendance_cron('https://YOUR-PROJECT.vercel.app', 'YOUR-CRON-SECRET');
   ```
   Check after 5–10 minutes: `select status_code, content from net._http_response order by created desc limit 3;`
   should show `200` and `{"ok":true,…}`. (When you move to attendance.ranjantutorials.com, run the line again with
   the new address.)
4. Admin → **Alerts** → "Absent job last ran …" appears after the first batch cutoff passes.

With alerts OFF (the default), absentees are still marked automatically and each one is logged as "Not sent".

### B. After Meta approves the number and the `student_absent` template
1. Meta for Developers → your app → **WhatsApp → API Setup**: copy the **Phone number ID**.
2. Create a **permanent token**: Meta Business Settings → Users → **System users** → Add (Admin) → *Add assets* →
   your app (full control) → **Generate new token** → permissions `whatsapp_business_messaging` and
   `whatsapp_business_management`. (The temporary token on the API Setup page expires in 24 hours.)
3. Vercel → Environment Variables: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` → redeploy.
4. Admin → **Alerts** → *Send test* to your own number. When it arrives: fill the contact number, tick
   **Send WhatsApp alerts**, Save.
5. Optional, for delivered/read ticks: Meta app → WhatsApp → **Configuration → Webhook**: callback URL
   `https://YOUR-PROJECT.vercel.app/api/whatsapp/webhook`, verify token = any string; put the same string in Vercel as
   `WHATSAPP_VERIFY_TOKEN`, and the app secret (App settings → Basic) as `WHATSAPP_APP_SECRET`; subscribe to `messages`.

## Phase 5: how it works

- Every 5 minutes Supabase calls `/api/cron/tick`. When a batch's **absent cutoff** (start + "absent after" minutes,
  default 20) has passed, every student with no check-in is marked **Absent (Auto)**. Each class is processed once.
- Each absent record (auto, or marked by a teacher before the cutoff) gets **one** WhatsApp alert to the parent,
  within about 5 minutes. No alert on holidays or cancelled classes.
- If the student turns up late after being marked absent, they're upgraded to **Late**, and an alert not yet sent
  is cancelled.
- Failed sends retry up to 3 times (network or rate-limit errors); wrong numbers are not retried. Admin → Alerts shows
  every alert with its status and error, with a *Retry* button.
- Once a day the job deletes check-in selfies older than **30 days**.
- Cost: roughly ₹0.12–0.15 per alert (Meta's utility rate in India; check current pricing).

## Phase 6: reports

No setup needed (no database changes). Push to GitHub to deploy.

- **Admin → Reports** (admins and teachers): choose a date range (*This month* / *Last month* shortcuts), one batch
  or all, and the "flag below" level (default **75%**).
  - Overall attendance %, present / late / absent totals.
  - **Daily attendance** chart (days under the level in amber).
  - **Below 75%** list, then every student: classes held, present, late, absent, attendance %. Lowest first.
  - **By batch**: classes held and average attendance.
- **Download Excel:** *Summary* sheet (one row per student, below-level rows in red, with filters), *By batch*, and
  a **register sheet per batch** (students × dates with P / L / A, absences in red, late in amber).
- **Download PDF:** printable summary table, then one landscape **register page per batch**.
- **Dashboard** now shows today's live present / late / absent / not-yet counts per batch, and how many students
  still have no registered face.

How the % is calculated: (present + late) ÷ classes held. A class counts as *held* once anyone is marked for it
(holidays and cancelled classes never count). A student with no record for a held class shows as "not marked" and
counts as absent. Students added to a batch mid-month are counted from the start of the range.

## Batches with different timings on different days

A batch can have several timings, e.g. **Wed & Fri 4:00–5:00 PM and Sun 8:30–9:30 AM**. Each weekday can be in
only one timing. Check-in windows, late/absent cutoffs, the kiosks, the teacher panel, WhatsApp messages and reports
all use that day's timing.

**Setup (order matters):**
1. Supabase → SQL Editor → run [`supabase/migrations/0006_batch_schedule.sql`](supabase/migrations/0006_batch_schedule.sql)
   **before** deploying the new code. It copies every batch's current timing into the new format; nothing is lost.
2. Push the code so Vercel deploys it.
3. Merge batches that were set up as two: open e.g. *XII Accounts B1 (Wed/Fri)* → **Merge another batch into this
   one** → choose *XII Accounts B1 (Sun)* → name `XII Accounts B1` → Merge. Timings, students and past attendance
   move over; the other batch is deleted. Batches that meet on the same weekday can't be merged.

After merging, CSV imports should use the new single name (e.g. `XII Accounts B1`).

## Teachers see only their own batches

Each batch has one or more teachers. A teacher sees and marks attendance only for their batches: the dashboard,
Attendance, Batches, Students, Reports (and downloads) and Alerts all show just those. Admins still see everything,
and the kiosks work for all batches as before.

**Setup (order matters):**
1. Supabase → SQL Editor → run [`supabase/migrations/0007_batch_teachers.sql`](supabase/migrations/0007_batch_teachers.sql)
   **before** deploying the new code.
2. Push the code so Vercel deploys it.
3. **Assign teachers right away:** from step 1 until this is done, teachers see no batches. Open each batch → **Teachers**
   → tick its teachers → **Save teachers**. The Batches list shows "None yet" for batches still without a teacher.

Teacher accounts are added in **Settings** with the role *teacher*. When two batches are merged, the teachers of
both stay on the merged batch.

## Guests: attending another batch's class (additional class)

A teacher can send a student to another batch's class, e.g. to cover a backlog. It always counts as an **additional
class**: it never replaces the student's own class. If they miss their own class they are still marked absent and
their parents get the WhatsApp alert.

- **Added first (recommended):** Attendance → pick the visiting batch and date → **Add a guest**. The student taps
  that batch on the kiosk and scans; it counts at once. A teacher can also press **Mark present** for them.
- **Not added first:** the student scans that batch's QR, confirms "Check in as a guest", and the visit waits for
  approval. A teacher of that batch (or an admin) approves or rejects it on the Dashboard or the Attendance page.
  Adding the student as a guest afterwards also approves it.
- Guest visits are left out of every batch's counts, percentages and kiosk counters (shown as "+N guests"), and appear
  as **Additional classes** on the student's page, their phone and in Reports (Excel/PDF too).

**Setup:** Supabase → SQL Editor → run [`supabase/migrations/0008_guest_attendance.sql`](supabase/migrations/0008_guest_attendance.sql)
**before** deploying the new code.

## Project layout
```
supabase/migrations/   SQL schema (run in Supabase SQL editor)
src/app/login/         staff login
src/app/admin/         dashboard, batches, students, settings
src/app/kiosk/         rotating QR screen; kiosk/face = no-phone check-in
src/app/admin/today/   teacher attendance panel (override + photo review)
src/app/admin/alerts/  WhatsApp settings, test message, alert log
src/lib/jobs.ts        5-minute job: absentees, alerts, selfie clean-up
src/lib/reports.ts     report calculations; report-export.ts = Excel + PDF
src/lib/schedule.ts    batch timings per weekday (used everywhere a batch's time matters)
src/app/s/             student app: login, home, QR scanner
src/app/api/           check-in (start → complete) and kiosk endpoints
src/components/face/   face AI in the browser: models, blink detector, selfie + enrollment UIs
src/lib/               Supabase clients, auth guards, time (IST), phone + CSV helpers
public/sw.js           service worker
```

## Students register their own face (teacher reviews it)

Students without a registered face see **Register your face** on their phone's home screen. They take 3 photos of
themselves (straight, a little left, a little right), each with a blink check, and send them. The photos are **not used
for check-in** until a teacher of the student's batch (or an admin) approves them under **Face reviews** (also linked
from the Dashboard and the student's page). The review shows the new photos next to the student's recent check-in
selfies, warns if the face looks like another student, and lets the reviewer reject with a reason the student sees.

- Approved photos become the student's registered face, exactly like registering it in the office.
- To redo an approved face, an admin deletes the face data on the student's page; the student can then register again.

**Setup:** Supabase → SQL Editor → run [`supabase/migrations/0009_face_requests.sql`](supabase/migrations/0009_face_requests.sql)
**before** deploying the new code.

## Several centres

Each batch belongs to one **centre**, and phone check-in only works within that centre's radius (instead of the
single location in Settings). Only admins add or edit centres: **Settings → Centres** (name, address, map location,
radius). A centre can't be deleted while batches use it. Choose a batch's centre on its page; the Batches list shows
each batch's centre once there is more than one.

**Setup:** Supabase → SQL Editor → run [`supabase/migrations/0010_centres.sql`](supabase/migrations/0010_centres.sql).
It creates **Main centre** from the current Settings location and puts every batch in it, so nothing changes until
you add more centres. Rename Main centre (e.g. to Kaushambi), add the others and set each batch's centre. Until the
migration runs, the app keeps using the Settings location.

## Logins: boss, director, admin, teacher, kiosk

| | Boss / Director (equal) | Admin | Teacher |
|---|---|---|---|
| Change own password (**My account**) | ✓ | ✓ | ✓ |
| Change anyone's password (Settings) | ✓ | – | – |
| Add / remove teacher and kiosk logins | ✓ | ✓ | – |
| Add / remove admin, director, boss logins | ✓ | – | – |
| Everything else in the admin panel | ✓ | ✓ | their batches only |

Nobody can remove their own login, and the last boss/director can't be removed.

**Setup:** Supabase → SQL Editor → run [`supabase/migrations/0011_boss_director.sql`](supabase/migrations/0011_boss_director.sql),
then make at least one login a boss or director:
`update staff set role = 'boss' where id = (select id from auth.users where email = 'name@example.com');`

## WhatsApp: login details and class-cancelled notices

Besides absent alerts, the app WhatsApps:
- **Login details** (roll number + PIN): automatically when a student is added (form or CSV) and when a PIN is reset;
  to the parent's number and the student's own number when different. Students page → **Send login details to N
  students** sends them once to everyone who hasn't received them; a student's page has **Send login details**.
- **Class cancelled / holiday**: when an admin cancels a class or marks a holiday (today or later) with **Notify
  students' parents** ticked. An all-batches holiday sends one message per student.

Each needs an approved **Utility** template (YCloud → Templates), language English (en_US):
- `student_welcome`: Welcome to {{1}}. {{2}} can mark attendance in the Ranjan Tutorials app: {{3}} Roll number: {{4}} PIN: {{5}} Please change the PIN after the first login.
- `class_cancelled`: Dear parent, {{1}}'s class ({{2}}) on {{3}} is cancelled: {{4}}. For any query, call {{5}}.

Messages are queued and sent by the 5-minute job (a single student's straight away); the Alerts page lists them with
delivery ticks. Nothing is sent while WhatsApp is off. The PIN is removed from the stored message once sent.
**Setup:** run [`supabase/migrations/0012_notifications.sql`](supabase/migrations/0012_notifications.sql) in Supabase first.

## Drop-in batches (doubts / test)

Tick **Drop-in batch** on a batch (migration `0013_drop_in_batches.sql`) for classes students attend only when they need to,
such as "Kaushambi Doubts & Test" (8 AM–8 PM, every day, every student of the centre):

- nobody is marked Late or Absent automatically, and no absent WhatsApp alert is sent;
- when a regular class and the drop-in batch are both open, a phone check-in without a batch QR goes to the regular class;
- visits count as additional classes in reports and are left out of the attendance %.
- students join their centre's drop-in batches automatically when they are added to any regular batch of that centre
  (migration `0014_auto_drop_in.sql`); taking them out is still done by hand on the batch page.

## Reports page

- Quick periods (Today, This week, This month, Last month, Last 30 days, This session from 1 April) and centre tabs.
- A summary sentence (with Copy) comparing the period with the same number of days before.
- Students by attendance: one bar split 90%+ / 75–89% / 60–74% / below 60%; tap a band to list its students.
- Reasons grouped into kinds (Sick, School / exam, Travel, Family / function, Online class, Traffic / late, Other).
- Click any student's name for their report card: % per batch, calendar, reasons, Call / WhatsApp the parent, and a
  one-page PDF for the parent (`/api/reports/student`).
- Print: a clean A4 layout with the logo (sidebar, buttons and filters hidden, always light).
- Send this report to parents (admins): one WhatsApp per student using the approved template `attendance_report`
  (migration `0015_attendance_report.sql`; template name can be changed with `WHATSAPP_TEMPLATE_REPORT`):
  "Dear parent, here is {{1}}'s attendance at Ranjan Tutorials for {{2}}: {{3}} of {{4}} classes attended ({{5}})."

## Fees (admin, boss and director only)

Setup:
1. Supabase → SQL Editor → run `supabase/migrations/0017_fees.sql` (if not run yet), then `0018_fees_v2.sql`, **before**
   deploying. 0018 keeps everything already entered: each student gets their own fee row (with any custom fee), old
   payments become receipts, and month dues of students in two batches are fixed (they used to share one key).
2. Fees → **Accounts & settings**: add where money is received (bank accounts, UPI IDs, cash desks).
3. Fees → **Fee setup**: per batch, a default (amount, due day 1–28, first month) for students who join, and a table to
   set **each student's own fee and due day** (and optional last month / stop charging).
4. WhatsApp: in YCloud create a **Utility** template `fee_reminder` (English US), body values `{{1}}` student,
   `{{2}}` what for, `{{3}}` amount due (₹), `{{4}}` due date, `{{5}}` contact. Example:
   > Dear Parent, this is a reminder that the fee for {{1}} ({{2}}) of {{3}} is due on {{4}}. Please ignore if already paid. For queries, call {{5}}. – Ranjan Tutorials

   Name can be changed with `WHATSAPP_TEMPLATE_FEE`. When approved, turn on automatic reminders (Accounts & settings).

How it works:
- **Dues**: one per student per batch per month on the student's own due day, created up to 7 days ahead. A fee change
  applies to unpaid dues from this month on. One-off charges can be added per student.
- **Receipts**: amount, date, mode (cash / UPI / NEFT-IMPS / cheque / card), account it went into, UTR or cheque number
  (required for UPI, bank and cheque), receipt number. One receipt can pay several fees (oldest first, ticked ones only).
  **Cheques** count only once marked cleared; a bounced cheque makes the fees unpaid again (and reopens follow-up).
- **Follow-up cases** (one per student): open automatically when a fee becomes overdue, close automatically once the
  overdue fees are received (or waived / student left). Staff add notes: call / WhatsApp / in person, who answered,
  outcome (promised, more time, not reachable, dispute), promised date + amount, next follow-up date, remarks. Payments,
  reminders and cheque updates are added to the history by the app. The **Follow-ups** tab lists what to do today:
  broken promises first, then follow-ups due, then new cases nobody has called.
- **Report**: collections by account and by mode for any dates (match against bank statements), every receipt,
  outstanding per student with promise and last note, and every case with its full history. Filters: batch, centre,
  account, mode. Excel download (Summary, Receipts, Outstanding, Follow-ups) and print.
- **Reminders**: manual (one student or every family listed) and automatic N days before / on / N days after the due date.
  One per family per day. They appear on the Alerts page and in the case history.
