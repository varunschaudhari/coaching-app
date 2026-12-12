# Coaching app

Management app for an 11th–12th Science coaching class (JEE, NEET, MHT-CET): a web admin for the
owner, front desk and teachers, three Android/iOS apps for students, teachers and parents, and one
Node.js API on MySQL. Everything is built to run on a **cPanel shared hosting plan**: the API runs
under _Setup Node.js App_ (Phusion Passenger), the web admin is plain static files in
`public_html`, and nothing needs Docker, Redis or a worker process.

## What is in the repo

```
apps/
  api/          Node.js API: Fastify + Drizzle ORM + mysql2, bundled into one file for cPanel
  web-admin/    Web admin: Vite + React + React Router + TanStack Query + Tailwind (static build)
  student/      Student app (Expo / React Native)
  teacher/      Teacher app (Expo / React Native)
  parent/       Parent app (Expo / React Native)
packages/
  types/        Roles, permissions, Zod schemas and phone helpers shared by every app
  api-client/   Typed fetch client used by the web admin and the mobile apps
  mobile/       Screens, design and logic shared by the three apps; each app is one line
scripts/
  bundle-deploy.mjs   Collects built files into deploy/ for upload to cPanel
```

Tooling: pnpm workspaces, TypeScript (strict), ESLint, Prettier, Vitest, GitHub Actions CI.

## Done so far: sign-in and roles

- **Mobile number and password** for everyone, on the web admin and in all three apps. There is no
  OTP and no SMS at sign-in, and nobody signs up on their own.
- **The super admin adds every account.** Adding someone makes a one-time password (like
  `k7m2-p9qx-4hdt`) that is shown once to the admin to hand over. At first sign-in the person must
  pick their own password before they can do anything else. Students and parents are added
  together on the admission form, so each parent is linked to their child from the start.
- **Forgot password**: only an admin can reset it. A reset makes a new one-time password, signs the
  person out everywhere and clears any lock.
- **Six roles**: `super_admin`, `owner`, `front_desk`, `teacher`, `student`, `parent`. Only the super
  admin holds `users.manage` and `staff.manage`, so only the super admin adds, edits, deactivates
  and resets accounts and admits students (admitting makes logins). The owner keeps everything
  else. What each role may do lives in the `role_permissions` table, seeded from
  `packages/types/src/permissions.ts`, so a role can be given more without code changes.
- **Passwords** are stored as scrypt hashes, never in plain text. A new password needs 8 or more
  characters with a letter and a digit, and may not contain the mobile number.
- **Sign-in limits**: 5 wrong tries for one number, or 50 from one network, within 15 minutes lock
  sign-in for 15 minutes. The error is the same for an unknown number and a wrong password, so it
  does not reveal who has an account. Old attempts are cleared by the cron job.
- **Sessions** are random tokens; only their SHA-256 hash is stored. Mobile apps send the token as
  `Authorization: Bearer …` and keep it in the phone's secure storage. The web admin uses the
  httpOnly `sid` cookie the API sets, so its JavaScript never holds the token. Changing a password
  ends the person's other sessions; deactivating an account ends all of them.
- **Scholarship tests**: the office adds each candidate, which makes an access code for the family.
  Families sign in on the test page with the mobile number and that code.

### API endpoints

| Method | Path                        | Who                                         | What                                                   |
| ------ | --------------------------- | ------------------------------------------- | ------------------------------------------------------ |
| GET    | `/health`                   | anyone                                      | `{ "status": "ok" }`                                   |
| POST   | `/auth/login`               | anyone                                      | `{ phone, password }` starts a session                 |
| GET    | `/auth/me`                  | signed in                                   | current user, permissions, `mustChangePassword`        |
| POST   | `/auth/password`            | signed in                                   | `{ currentPassword, newPassword }`                     |
| POST   | `/auth/logout`              | signed in                                   | ends the session                                       |
| GET    | `/users`                    | `users.read`                                | list users                                             |
| POST   | `/users`                    | `users.manage` + `staff.manage`             | add staff; returns the one-time password once          |
| PATCH  | `/users/:id`                | `users.manage` (+ `staff.manage` for staff) | edit name, mobile, role, or deactivate                 |
| POST   | `/users/:id/reset-password` | `users.manage` (+ `staff.manage` for staff) | new one-time password, signs the person out everywhere |
| POST   | `/users/:id/sign-out`       | `users.manage` (+ `staff.manage` for staff) | ends all of the person's sessions                      |
| POST   | `/admissions`               | `admissions.manage` + `users.manage`        | admit a student with parents; returns their logins     |

Until a new person picks their own password, every other call answers
`403 password_change_required`.

Errors always look like `{ "error": { "code": "…", "message": "…" } }`.

## Local setup

You need Node.js 20.19+ (22 recommended, see `.nvmrc`), pnpm 10 (`corepack enable`), and MySQL 8
or MariaDB 10.6+.

```bash
pnpm install

# 1. Create a database (utf8mb4 so Marathi and Hindi names store correctly)
mysql -uroot -e "CREATE DATABASE coaching CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
  CREATE USER 'coaching'@'localhost' IDENTIFIED BY 'change-me';
  GRANT ALL ON coaching.* TO 'coaching'@'localhost';"

# 2. Configure the API
cp apps/api/.env.example apps/api/.env
#    then set DATABASE_URL, AUTH_SECRET and SUPER_ADMIN_NAME / SUPER_ADMIN_PHONE

# 3. Create tables, default permissions and the super admin account
pnpm db:migrate
pnpm db:seed

# 4. Run the API (port 3000) and the web admin (port 5173) in two terminals
pnpm dev:api
pnpm dev:web
```

The seed prints the super admin's one-time password in the terminal, once. Open
http://localhost:5173, sign in with that mobile number and password, and pick your own password.
Then add the rest of the staff from **Users**, and students with their parents from **Admit a
student**. If the one-time password is lost, run `pnpm --filter @coaching/api reset-password 98XXXXXXXX`
for a new one.

Mobile apps: copy `apps/<app>/.env.example` to `.env`, set `EXPO_PUBLIC_API_URL` to your
computer's LAN address (and `PUBLIC_API_URL` in the API's `.env` to the same, so the payment
page links work on the phone), then run `pnpm --filter @coaching/student-app start` and open it
in Expo Go or a development build. The parent and teacher apps start the same way. Each app
signs in only its own kind of user: a parent's number in the student app is turned away with a
note saying which app to use.

### Everyday commands

```bash
pnpm test          # all tests; API database tests run when TEST_DATABASE_URL is set:
# TEST_DATABASE_URL=mysql://user:pass@127.0.0.1:3306/coaching_test pnpm test
# (the user needs rights to create databases named coaching_test*; CI uses a MariaDB service)
pnpm lint          # ESLint
pnpm typecheck     # TypeScript in every package
pnpm format        # Prettier
pnpm build         # API bundle + web admin static build
pnpm db:generate   # after changing apps/api/src/db/schema.ts, writes a new SQL migration
```

## Deploying to cPanel

Before the first deploy, check on the client's plan: _Setup Node.js App_ offers Node.js 20 or
newer, MySQL 8 or MariaDB 10.6+, and SSH or the cPanel Terminal is available.

The examples assume the web admin at `https://example.com` and the API at
`https://api.example.com`.

### 1. Build the files

Either download the `deploy-bundle` artifact from the latest CI run on GitHub (set the repository
variable `VITE_API_URL` to `https://api.example.com` first), or build locally:

```bash
VITE_API_URL=https://api.example.com pnpm build
pnpm bundle:deploy
```

This gives you:

- `deploy/api/` – `app.js`, `dist/` and `drizzle/`. The API is bundled with all its
  dependencies, so the server never runs `npm install`.
- `deploy/public_html/` – the web admin, including `.htaccess` for page routing.

### 2. Database

In cPanel → _MySQL Databases_: create a database and a user, and give the user _All privileges_ on
it. Build the connection string as `mysql://CPANELUSER_dbuser:PASSWORD@localhost:3306/CPANELUSER_dbname`
(URL-encode special characters in the password).

### 3. API (Setup Node.js App)

1. Create the subdomain `api.example.com` in cPanel → _Domains_.
2. cPanel → _Setup Node.js App_ → _Create application_:
   - Node.js version: 22 (or the newest 20+ offered)
   - Application mode: Production
   - Application root: `coaching-api` (outside `public_html`)
   - Application URL: `api.example.com`
   - Application startup file: `app.js`
3. Add the environment variables from `apps/api/.env.example`: `NODE_ENV=production`,
   `DATABASE_URL`, `AUTH_SECRET`, `CORS_ORIGINS=https://example.com`, `COOKIE_DOMAIN=example.com`,
   and `SUPER_ADMIN_NAME` / `SUPER_ADMIN_PHONE` for the first account. Sign-in needs no SMS; add
   the MSG91 settings (`SMS_PROVIDER=msg91`, `MSG91_AUTH_KEY`, `MSG91_SMS_TEMPLATE_ID`) once the
   account is ready, for notices and alerts.
4. Upload the contents of `deploy/api/` into `~/coaching-api/` (File Manager, or
   `rsync -av deploy/api/ user@host:coaching-api/`).
5. Open SSH or cPanel _Terminal_ and run the migrations and seed once, inside the app's
   environment (cPanel shows this `source` command at the top of the app's page):

   ```bash
   source ~/nodevenv/coaching-api/22/bin/activate && cd ~/coaching-api
   node dist/migrate.cjs
   node dist/seed.cjs
   ```

   The seed prints the super admin's one-time password in this terminal only. Sign in with it and
   pick your own password. To give an account a new one-time password from the terminal (for
   example if the super admin forgets theirs), run `node dist/reset-password.cjs 98XXXXXXXX`.
   To set a password you choose instead (it is never printed), run
   `node dist/set-password.cjs 98XXXXXXXX <new password>`; in cPanel's _Run JS script_, pick
   `set-password` and type the number and password as the parameters.

6. Click _Restart_ on the app, then check `https://api.example.com/health`.
7. cPanel → _Cron Jobs_: add a job every 2 minutes (`*/2 * * * *`) that runs the background work
   (reminders, absent alerts, WhatsApp and SMS, result processing):

   ```bash
   cd ~/coaching-api && ~/nodevenv/coaching-api/22/bin/node dist/cron.cjs >> ~/coaching-api/cron.log 2>&1
   ```

   Each run handles at most 200 jobs and exits; a run that starts while another is still working
   exits straight away. Settings → System in the web admin shows whether the cron is running.

Every later deploy: upload `deploy/api/` again, run `node dist/migrate.cjs`, and restart.

### 4. Web admin

Upload the contents of `deploy/public_html/` (including the hidden `.htaccess`) into
`public_html/`. Put Cloudflare's free plan in front of the domain for caching and SSL.

The web admin is an installable app (PWA): staff can add it to a phone's home screen or install it
on a computer, and it opens fast even on a weak connection. Always upload the new `.htaccess` with
it, because it stops browsers keeping an old `sw.js`. See [docs/pwa.md](docs/pwa.md).

## Roles and permissions

Defaults (edit `DEFAULT_ROLE_PERMISSIONS`, then run the seed, which only adds missing rows):

| Role       | Main app               | Permissions now                                                                                          |
| ---------- | ---------------------- | -------------------------------------------------------------------------------------------------------- |
| Owner      | Web admin              | everything                                                                                               |
| Front desk | Web admin              | users.read, users.manage, enquiries, admissions, batches, timetable, attendance, fee collection, notices |
| Teacher    | Teacher app, web admin | timetable, attendance, tests, homework, study material, answering doubts                                 |
| Student    | Student app            | timetable                                                                                                |
| Parent     | Parent app             | timetable                                                                                                |

Rows can also be changed directly in the `role_permissions` table; the API picks changes up within
a minute.

## Progress

Each module is its own pull request, stacked on the one before. None are merged; review and
merge them in order.

| PR  | Module                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | State            |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| #1  | Monorepo, phone OTP login, roles, CI, cPanel deploy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Ready for review |
| #2  | Foundations: settings, audit log, cron job runner, MSG91 / WhatsApp / Expo push behind interfaces, brand theme, Hindi and Marathi language packs, new admin design                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Ready for review |
| #3  | Academics: centres, rooms, academic years, courses, subjects with chapters and topics, batches with teachers, weekly timetable with clash checks, dated classes (cancel, move, extra, mark taken)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Ready for review |
| #4  | Front desk: enquiry pipeline with follow-ups, demo lectures, duplicate check, website form, funnel report; admission wizard with consents and admission numbers; students, parents (siblings share a login) and batch enrolment                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Ready for review |
| #5  | Fees: fee plans in instalments, discounts with owner approval above a limit, 18% GST added per instalment (CGST and SGST, or IGST), collection by cash, UPI, card, cheque or transfer, numbered GST receipts to print or save as PDF, voids, refunds with credit notes, dues list with reminders, collections report, Razorpay online payment (test mode until keys are set)                                                                                                                                                                                                                                                                                                                                                                                                                     | Ready for review |
| #6  | Attendance: tap-to-mark sheet per class (present, absent, late, on leave, notes), same-day WhatsApp or SMS to parents of absent students (once per absence), teachers can correct for 3 days, unmarked classes list and an evening reminder to teachers, batch report with low-attendance flags and CSV download, attendance on the student profile                                                                                                                                                                                                                                                                                                                                                                                                                                              | Ready for review |
| #7  | Tests: question bank with maths (KaTeX) by chapter and topic, paper tests with marks entry by subject, online tests with timer, shuffle and negative marking (taken in the student app, which comes in #9), ranks with ties and subject ranks, results to students and parents on WhatsApp, merit list CSV, question analysis, printable report cards with attendance                                                                                                                                                                                                                                                                                                                                                                                                                            | Ready for review |
| #8  | Homework, syllabus, notices and reports: homework with files (PDF, photos, Office) for one or more batches, submissions from the student app (late ones flagged), checking by grade or marks with remarks and redo; syllabus tracking per batch from classes taken plus manual ticks, with pace against the year; notices to everyone, staff, families, batches or courses by app, WhatsApp or SMS, with pinning, expiry and read counts; a real dashboard for each role (admissions, collections chart, dues, today's classes, things to finish, low attendance); seven Excel reports (students, collections with GST split, dues, attendance, results, homework, enquiries)                                                                                                                    | Ready for review |
| #9  | Student, parent and teacher apps on one shared package, in the institute's colours: phone OTP sign-in (password too for teachers); students and parents get a home screen with the next class, fees due, homework, latest result and new notices, a weekly timetable, attendance with how many classes can be missed, homework with photo or file hand-in, online tests with a timer, question palette, mark for review and autosave, results by subject with rank, notices, syllabus progress, fees with instalments, online payment through a secure page on the API, and GST receipts; parents switch between children; teachers get today's classes, tap-to-mark attendance, homework checking with grades and remarks, and syllabus ticking; push notifications once an Expo project is set | Ready for review |
| #10 | Study material, recorded lectures and doubts: notes, practice sheets (DPP), PDFs, links and videos by subject and chapter for one or more batches, with a push to students when shared; recorded lectures from YouTube (unlisted) or VdoCipher (DRM, when an account is set up) on a protected player page with the student's name moving over the video, resume where they stopped, and watch progress per student; doubts asked from the app with photos or a voice note, sent to the subject's teacher in that batch, answered by text, photo or voice, with similar answered doubts suggested before asking and to the teacher, resolve and follow-up, an owner view of response times, and a dashboard count                                                                                | Ready for review |
| #11 | Live classes: a Zoom, Google Meet, YouTube Live or Teams link on a weekly timetable class or on one class, a Join button in the student and parent apps that opens a few minutes before the start (Start for teachers), a push reminder to the batch, a log of who joined and when, attendance filled in from joins after the class (present, late or absent, unless the teacher marked it first), the recording shared to Study material from a YouTube link, and a Live classes page with joins per class                                                                                                                                                                                                                                                                                      | Ready for review |
| #12 | Question papers and practice: a paper generator from a blueprint (subjects, chapters, number of questions, easy/medium/hard mix, question types), leaving out questions used in recent tests, with previous-year questions by source; print the paper with an answer key and solutions, or make it an online test; bulk import of questions from a CSV made in Excel or Google Sheets, checked row by row before anything is added and skipping duplicates; chapter analysis per batch and per student from online tests and practice, with weak students per chapter; practice sets in the student and parent apps on weak chapters, checked question by question with the solution                                                                                                             | Ready for review |
| #13 | Scholarship test: a public page per test where parents register children with a phone code, pay an optional test fee (with GST) online or at the desk, and children take an online test in a time window (timer, autosave, closes itself) or sit a paper test at a centre with marks entered by staff; discount slabs by rank, top percent or score; a merit list with percentiles; every candidate becomes an enquiry with the score and a follow-up; results to parents on WhatsApp and SMS; the award applied when the fee is added after admission                                                                                                                                                                                                                                           | Ready for review |
| #14 | Teacher payroll: a pay rule per teacher (fixed, per lecture, per hour, or fixed plus per lecture, with separate online and centre rates and TDS); a monthly run that counts the classes actually held and marked, with cancelled, unmarked and substitute classes shown; bonuses, deductions and advances taken back oldest first; the owner approves, teachers get their payslip on WhatsApp and in the teacher app; printable payslips; pay visible to the owner and that teacher only                                                                                                                                                                                                                                                                                                         | Ready for review |
| #15 | Leaderboards and badges: weekly points from attendance, homework on time, daily practice (with a bonus every 7 days in a row) and published test scores, rebuilt nightly so corrections count; boards per batch and across a course, with the top 10 shown to students and parents by first name and their own place; parents can hide their child's name; badges for practice streaks, full marks, a month without missing class, homework on time and points totals, with a push to the family; a staff leaderboard page with a podium and each student's badges, settings to switch boards off, and a leaderboard screen in the student and parent apps                                                                                                                                       | Ready for review |
| #16 | QR attendance: the teacher shows a QR code from the web sheet or the teacher app, which changes every 20 seconds with a 6-digit code to type as a fallback; students scan it in the student app and are marked present, or late after a set number of minutes; only students on that class's roster count, a scan from one phone for two students is flagged, the teacher sees scans arrive live, and closing the window (by hand or when the class ends) can mark everyone who didn't scan absent and tell their parents                                                                                                                                                                                                                                                                        | Ready for review |
| #17 | Parent-teacher meetings: the office sets up a meeting day for chosen batches and teachers, at the centre or by video; the app splits each teacher's time into slots with optional breaks; opening booking tells every family, parents book one time per teacher for each child with no clashes and can give a time back, teachers take breaks and see their schedule, a reminder goes out the evening before, teachers note how each meeting went (staff only), and cancelling tells the booked families; a Parent meetings page on the web and screens in the parent and teacher apps                                                                                                                                                                                                           | Ready for review |
| #18 | Hindi and Marathi in the phone apps: a language switch on the sign-in screen and under More, with tabs, home, sign-in and menus translated; the choice is saved on the account, so app notifications (fee, attendance, test, homework, meeting and other family messages) also come in Hindi or Marathi                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Ready for review |
| #19 | More than one centre: a centre switch in the admin's top bar that narrows students, enquiries, batches, fee dues and the home screen; the owner can tie front-desk and teacher accounts to the centres they work at, and those staff then see only those centres (walk-in enquiries with no centre yet show at every desk); a Centres page compares each centre's month: students, admissions, enquiries, money collected, overdue fees and attendance                                                                                                                                                                                                                                                                                                                                           | Ready for review |
| #20 | iPhone release notes: a guide in `docs/ios.md` to putting the three apps on the App Store (what is set up, the Apple account, building without a Mac, Apple's review), build settings for each app, and a demo sign-in for store reviewers that is off unless switched on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Ready for review |
| #21 | Sign-in by mobile number and password for everyone, with no OTP: a super admin role adds every account, the app makes a one-time password that must be changed at first sign-in, only an admin resets a password, parents are added with the student on the admission form, scholarship candidates are added by the office, and sign-in is limited after wrong tries                                                                                                                                                                                                                                                                                                                                                                                                                             | Ready for review |

Defaults in use until the client decides otherwise: a neutral brand (change it in Settings →
Branding), fees quoted excluding GST with 18% added on top, Razorpay in test mode, console stubs
for SMS, WhatsApp and push, and separate parent and student logins with parents linked to their
children.

## Needs your accounts or money

Nothing here is paid for or signed up yet. The code works with stubs until these exist.

- **MSG91** (or another SMS provider): account, DLT registration of the sender ID and the notice
  templates (sign-in needs no SMS). DLT approval takes days, so start early. Then set `SMS_PROVIDER=msg91`.
- **WhatsApp Business** through MSG91: a number, Meta business verification, and approval of the
  templates listed in `apps/api/src/notify/templates.ts` (same names and parameter order).
- **Razorpay**: business account and KYC; live keys go in `RAZORPAY_KEY_ID`,
  `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET`. In the Razorpay dashboard, add a webhook
  to `https://api.<your-domain>/webhooks/razorpay` for `payment.captured` and `payment.failed`,
  with the same secret. Until the keys are set, online payment runs in a local test mode, and
  in production it stays switched off.
- **GST details**: the institute's legal name, GSTIN, PAN and state go in Settings → Institute,
  and the receipt prefix and GST rate in Settings → Fees. A CA should confirm the SAC code
  (999293 by default) and whether the fees are taxable for this institute.
- **Google Play** developer account (one-time fee) for the three Android apps, and an Expo account
  for EAS builds. An Apple developer account (yearly fee) only if iOS is wanted; `docs/ios.md`
  lists the steps, including the demo sign-in that Apple's reviewers need.
- **Push notifications**: run `eas init` in each app folder with that Expo account; it fills
  `extra.eas.projectId` in `app.json`. Until then the apps skip push and everything else works.
  Android push also needs a Firebase project (free) for FCM, uploaded to EAS.
- **App icons and splash**: the apps use Expo's defaults until the client's logo is added to each
  `app.json`. The app colours already follow Settings → Branding.
- **Domain and Cloudflare**: the admin and `api.` subdomain on the client's cPanel plan, with
  Cloudflare's free plan in front.
- **Sentry and an uptime check** (free tiers) once the app is live.
- **File storage**: homework and notice files are kept on the server's disk in `UPLOAD_DIR`
  (included in the cPanel plan's space and backups). If uploads outgrow the plan, move them to
  S3-compatible storage such as Cloudflare R2, which needs an account and a card.
- **WhatsApp templates** for homework and notices (`homework_assigned`, `homework_checked`,
  `general_notice`) need Meta's approval like the others.
- **VdoCipher** (paid, optional): for lectures that must not be downloaded, an account and its
  API secret in `VDOCIPHER_API_SECRET`. Until then, use unlisted YouTube links; VdoCipher videos
  play in a local test mode, and in production they stay switched off.
- **WhatsApp templates** for study material and doubts (`material_added`, `staff_doubt_asked`)
  need Meta's approval like the others.
- **Zoom or Google Meet** for live classes: the institute's own accounts. Teachers paste a
  recurring meeting link per weekly class; no API key is needed. Free plans cut meetings off
  (Zoom at 40 minutes, Google Meet at 60 minutes for groups), so full-length classes need a paid
  plan. YouTube Live is free for larger audiences, but has no passcode.
- **Website enquiry form**: the institute's website can post to `POST /public/enquiries`
  (student name, mobile, class, course, message). Whoever runs the website adds the form.
- **Scholarship test**: the WhatsApp templates `scholarship_registered` and `scholarship_result`
  need Meta's approval like the others. Test-fee receipts are numbered `STF-00001` and are not
  GST tax invoices; a CA should confirm how the test fee is to be invoiced.
- **Teacher payroll**: the WhatsApp template `payslip_ready` needs Meta's approval like the others.
  TDS defaults to 10% under section 194J (professional fees) for teachers paid by the lecture or
  hour; a CA should confirm whether any teacher is an employee (salary TDS under section 192
  instead), and the institute needs a TAN to deposit TDS and file Form 26Q each quarter. The app
  works out the amounts; depositing and filing stay with the CA.
- **Leaderboards**: badge alerts go by app push only, so no WhatsApp approval is needed. The
  template `badge_earned` is defined in case the institute wants them on WhatsApp later. Check
  with the centre whether ranking students publicly suits its families; boards can be switched
  off for students and parents in Settings → Leaderboards.
- **QR attendance**: needs no account. Scanning has to be tried on a real phone, because the
  camera doesn't work in an emulator without setup. The student app asks for the camera the
  first time a student scans; the permission text is in `apps/student/app.json`, and Apple and
  Google both read it at review.
- **Parent meetings**: the WhatsApp templates `ptm_booked`, `ptm_published`, `ptm_reminder`
  and `ptm_cancelled` need Meta's approval like the others (`ptm_teacher_booked` goes by app push only).
- **Hindi and Marathi messages**: app notifications already go out in each person's chosen
  language. WhatsApp and SMS still go in English, because each Hindi or Marathi version needs its
  own approval: a WhatsApp template per language with Meta, and an SMS template per language on
  the DLT portal. Once they are approved, the sender needs a small change to pick the approved
  template for the person's language. A Hindi or Marathi speaker should also read the
  translations in `packages/i18n/src/hi.ts`, `mr.ts` and `apps/api/src/notify/translations.ts`
  before launch.
- **More than one centre**: needs no account. Tying staff to centres narrows lists, fee dues and
  home-screen totals; reports downloads, attendance sheets and dropdowns still show every centre,
  so give a centre's staff only the permissions they need.
