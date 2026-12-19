# Mentor Connect API

FastAPI backend. Every route is versioned under `/api/v1`. Everyone signs in with an IITM Google account, so the backend stores no passwords.

What's built so far and what comes next, phase by phase: [plan.md](plan.md).

## Setup

Needs Python 3.11 or later. PostgreSQL 15 or later is needed for real data and for the tests, but not for the mock-data mode.

**Quickest start, no PostgreSQL: mock-data mode.** The API answers from the demo data (the same people as the frontend's mock) instead of a database:

```bash
cd frontend && npm install && npm run export:mock-data   # writes backend/mock_data/ (gitignored)
cd ../backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
# In .env set USE_MOCK_DATA=true and ADMIN_EMAILS=mentoring.admin@study.iitm.ac.in
# (DEV_FAKE_GOOGLE=true is already set, so the frontend's dev sign-in works).
python -m app                                            # http://localhost:8000
```

Changes last until the backend restarts; see [Mock data](#mock-data). For real data, set up PostgreSQL as below.

**Optional: the local text model.** Matching by meaning and the request coach's fit check use a small model that runs on this machine (bge-small-en-v1.5, about 35 MB). Nothing leaves the server. Without it, both fall back to tags and related fields.

```bash
python -m app.modules.discovery.embeddings download   # into models/ (gitignored), checked against SHA-256
python scripts/compare_matching.py                    # how it ranks mentors against the tag-based cosine
python scripts/calibrate_tag_duplicates.py            # how well the duplicate-tag signals do on known pairs
```

**With PostgreSQL:**

**1. Start PostgreSQL and create the databases (once).** On macOS with Homebrew:

```bash
brew install postgresql@15            # skip if it's installed
brew services start postgresql@15     # or start Postgres.app
until pg_isready -q; do sleep 1; done # it takes a few seconds to accept connections
psql -d postgres -c "CREATE ROLE mentor_connect LOGIN PASSWORD 'mentor_connect'"
createdb -O mentor_connect mentor_connect        # the app's database
createdb -O mentor_connect mentor_connect_test   # the tests' database; tests empty it every run
```

**2. Run the API.**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt   # or: pip install -e ".[dev]" (the same pins, from pyproject.toml)
cp .env.example .env            # DEV_FAKE_GOOGLE=true lets you sign in without Google
python -m app                   # http://localhost:8000, or the PORT in .env; reloads on changes in development
```

- Demo people to try it with: see [The demo people in PostgreSQL](#the-demo-people-in-postgresql)
- Interactive docs: http://localhost:8000/docs
- Health check: http://localhost:8000/api/v1/health
- Tests: `pytest`. They use the `mentor_connect_test` database and a fake Google, so they never touch the network. To use another database, set `TEST_DATABASE_URL`. Its name must end in `_test`, because the tests rebuild it once per run and empty every table before each test.

Missing tables are created on startup. There are no migrations yet, so after a schema change, drop and recreate your local database (`dropdb mentor_connect && createdb -O mentor_connect mentor_connect`). Once the schema settles, switch to Alembic migrations.

## API documentation

[openapi.yaml](openapi.yaml) documents every endpoint in OpenAPI 3.1: paths, parameters, request and response bodies, the `ApiError` body every error uses, the `mc_session` cookie, and which routes are public. Open it in any OpenAPI viewer, or use the interactive docs at http://localhost:8000/docs while the backend runs.

The file is generated from the code, so it can't drift:

```bash
python -m app.openapi_doc            # rewrite openapi.yaml after changing a route
python -m app.openapi_doc --check    # fail if it's stale; tests/test_openapi.py checks this too
```

## Database schema

Each module in `app/modules/` keeps its schema's structure in its `constants.py`: table names, enums (each stored as `VARCHAR` with a `CHECK` listing its values), field limits, lifecycles and audit actions. Its `models.py` builds the tables from those constants, and its `schemas.py` uses the same limits, so a column and the request validation can't disagree.

[`app/db/schema.sql`](app/db/schema.sql) is the whole schema in one file, generated from the models. It's the same DDL the app runs on startup. After changing a model, regenerate it and commit it with the change:

```bash
python -m app.db.schema           # rewrite app/db/schema.sql
python -m app.db.schema --check   # fail if it's stale; tests/test_schema.py checks this too
```

- **Audit log (R11).** Every status change writes one `audit_log` row in the same transaction as the change. A trigger refuses `UPDATE` and `DELETE` on `audit_log`, so nobody can rewrite history, including admins.
- **Rule settings (R14).** Every number in PRODUCT.md §4 is a row in `rule_settings`. A rule with no row uses its default from `app/modules/rules/constants.py`, so a new database needs no seeding. `auto_verify_students` (D-17) is a switch, off by default: it's stored as 1 while it's on and has no row while it's off, so the table and its 1 to 1000 check stay as they are.
- **Row locks.** A check that must not race, such as a status change or a limit, first locks the row with `SELECT ... FOR UPDATE` (`app/common/locks.py`). A second request then waits for the first one and sees its result. The same file gives the order to take locks in, so that two changes can't deadlock.

## Mock data

For local development and demos, the API can answer from mock data instead of PostgreSQL: the same demo people as the frontend's mock mode (students, mentors, tags, profiles, requests, mentorships, messages, sessions, feedback, reports, the audit log, notifications).

1. Write the data, from `frontend/`: `npm run export:mock-data`. It fills `backend/mock_data/`, one `<table>.json` per table. The folder is gitignored.
2. In `backend/.env`, set `USE_MOCK_DATA=true` and `ADMIN_EMAILS=mentoring.admin@study.iitm.ac.in`, keep `DEV_FAKE_GOOGLE=true`, then start the backend.
3. Sign in as a demo person with the frontend's dev sign-in (`VITE_DEV_SIGN_IN=true`), for example the student `22f1000101@ds.study.iitm.ac.in` or the mentor `meera.iyer@alumni.iitm.ac.in`.

How it works:
- On every start, the files are loaded into a throwaway SQLite copy (`app/db/mock_data.py`). It's deleted when the app stops.
- Every endpoint and rule works as usual, writes included. Changes last until the next restart.
- PostgreSQL isn't used at all, so your real data is never touched.
- The app won't start if the folder is missing, and `USE_MOCK_DATA` is refused when `APP_ENV=production`.

### The demo people in PostgreSQL

To keep your changes between restarts, or to use your own Google account next to the demo people, put the demo into your PostgreSQL database instead. Write the data as in step 1 above, leave `USE_MOCK_DATA` off, and list `mentoring.admin@study.iitm.ac.in` in `ADMIN_EMAILS`. Then, from `backend/`:

```bash
python -m app.seed                # adds the demo next to whatever is already there
python -m app.seed --new-people   # adds only the demo people who aren't there yet
python -m app.seed --reset        # empties the database and starts the demo again
```

- Nothing already there is changed by the first two commands. The first refuses to add the demo twice.
- `--new-people` is for when the demo has gained people since you added it. It matches people by email, and adds the missing ones with their profiles, mentorships, sessions, messages and history. Export the data again first.
- `--reset` deletes everything except accounts made through Google. Those keep their profile, but lose their requests, mentorships and history. Accounts made with the dev sign-in are deleted.
- Loading moves every date forward by the days since the export, so an old export still looks recent.
- It's refused when `APP_ENV=production`.

## Sign-in and sign-up

1. The frontend shows Google's "Sign in with Google" button and gets an ID token (`credential`).
2. `POST /api/v1/auth/google {credential}`: the backend checks the token with Google, then checks the email:
   - Google has verified the email address.
   - The account belongs to an IITM Google Workspace domain (the `hd` claim). An address that only *ends* in an IITM domain isn't enough.
   - The email's structure decides the role (table below).
3. If the account exists, the response is `{status: "LOGGED_IN", user}` and a session cookie is set.
4. If it doesn't, the response is `{status: "SIGNUP_REQUIRED", signup_token, role, email, name, avatar_url}`. The frontend then shows the form for that role and submits it with `google_signup_token`:
   - students: `POST /auth/register`
   - mentors: `POST /auth/mentor-applications`

   The token lasts 10 minutes. No account exists until the form is submitted.
5. New students and mentors start `PENDING` until an admin verifies them (D-11). While an admin has `auto_verify_students` on, a new student is verified as soon as their profile has a pathway and a domain; students already in the queue, rejected students and mentors still wait for an admin (D-17).

| Role | Email structure (default) | Example |
|---|---|---|
| Student | Roll number (year, `f` or `ds`, 6 or 7 digits) at a programme subdomain of `study.iitm.ac.in` | `23f1000123@ds.study.iitm.ac.in`, `22ds1000456@es.study.iitm.ac.in` |
| Mentor | Their IITM alumni address | `jane.doe@alumni.iitm.ac.in` |
| Admin | A staff address at `study.iitm.ac.in` that's also listed in `ADMIN_EMAILS`; created and verified on first sign-in | `mentoring.admin@study.iitm.ac.in` |

Anything else is refused with `EMAIL_NOT_ALLOWED`. The patterns are settings (`STUDENT_EMAIL_PATTERN`, `MENTOR_EMAIL_PATTERN`, `ADMIN_EMAIL_PATTERN`, `ALLOWED_GOOGLE_DOMAINS`; a listed domain also allows its subdomains), so you can change them without changing code.

**Profile photos.** `avatar_url` is the Google account's photo. It's refreshed on every sign-in and returned in `/me` and in person summaries. In the frontend, render it with `<img referrerPolicy="no-referrer">`, because Google's photo URLs can refuse requests that send a referrer.

**Sessions.** The session lives in a signed, HttpOnly, `SameSite=Lax` cookie (`mc_session`, 7 days) that holds only the user ID. The user is reloaded on every request, so suspending an account logs it out at once. An admin removed from `ADMIN_EMAILS` loses admin access straight away.

## Endpoints

| Method | Path | Who | What |
|---|---|---|---|
| GET | `/api/v1/health` | Anyone | Liveness check |
| POST | `/api/v1/auth/google` | Guest | Check a Google ID token, then log in or start sign-up |
| POST | `/api/v1/auth/register` | Guest with a student sign-up token | Create a student account (PENDING) |
| POST | `/api/v1/auth/mentor-applications` | Guest with a mentor sign-up token | Create a mentor account (PENDING) |
| POST | `/api/v1/auth/logout` | Anyone | End the session |
| GET, PATCH | `/api/v1/me` | Logged in | Read your account, or change your name (a profile edit; it never changes verification status) |
| POST | `/api/v1/me/resubmit-verification` | Student or mentor | REJECTED → PENDING after a profile edit saved since the rejection; clears the reason and returns the account to the admin queue. 409 `INVALID_TRANSITION` if not REJECTED, 409 `NO_EDIT_SINCE_REJECTION` if nothing was saved since |
| POST | `/api/v1/me/deactivate` | Student or mentor | ACTIVE → DEACTIVATED, then logs out. The account can't sign in again (`ACCOUNT_DEACTIVATED`) |
| GET | `/api/v1/me/notifications` | Logged in | Your notifications, newest first |
| GET | `/api/v1/me/notifications/stream` | Logged in | Server-sent events: stays open and sends `change` on connecting and whenever you have something new. Then fetch the list: the event carries no details |
| POST | `/api/v1/me/notifications/{id}/read` | Logged in | Mark one of yours read (404 for anyone else's) |
| POST | `/api/v1/me/notifications/read-all` | Logged in | Mark all of yours read |
| GET, PUT | `/api/v1/me/student-profile` | Student | Level, expected graduation, summary (cut to 600) and active tags, grouped into `pathways`, `domains` and `skills` |
| GET, PUT | `/api/v1/me/mentor-profile` | Mentor | The application's fields, active tags and the career path (at most 8 steps, newest first; omit `career` to keep it). Includes `capacity`, `accepting_requests` and `places_used` |
| PATCH | `/api/v1/me/mentor-profile/availability` | Mentor | `capacity` from 1 to the `max_capacity` setting, and `accepting_requests` |
| GET | `/api/v1/students/{id}` | Mentor or admin | A student's profile without contact details. A mentor sees only students who requested them or share a mentorship (403 otherwise) |
| GET | `/api/v1/tags` | Logged in | Active tags sorted by name (`?type=PATHWAY\|DOMAIN\|SKILL`) |
| GET | `/api/v1/tags/matches` | Student | Suggestions while typing an interest or skill (`?type=DOMAIN\|SKILL&q=…`): up to 6 active tags, best first (the same term, names that start with the text, names with a word that does, then tags that may be the same thing, using the local model when it's there). `term` is what adding the text would save; `can_add` is false when a tag already has it or it was retired |
| POST | `/api/v1/tags` | Student | Add an interest (`DOMAIN`) or `SKILL`. The name is tidied first ("neural networks" → "Neural network", "ML" → "Machine learning"), and an existing tag with that name is returned instead of a new one. 409 `TAG_INACTIVE` if it was retired (D-18) |
| GET | `/api/v1/mentors` | Student, mentor, admin | Verified, active, visible mentors other than you (R5), as `{items, total, page, page_size}`. Filters: `q` (every word must appear in the name, role, organisation, experience, career path or tag names), `pathway`, `domain`, `skill`, `mode`. `sort`: `best` (open first, then match score, then name), `free` or `recent`. 9 per page, at most 100. Mentors can search so they can refer a student |
| GET | `/api/v1/mentors/suggestions` | Student | Up to 10 open mentors who share active tags with you or work in a related field, such as Data science and an AI engineer (D-18), ranked by weighted cosine similarity. Each has a `tier`: `STRONG` shares your pathway with a cosine of at least 0.5, `RELATED` is anything else. Strong matches come first and keep 6 places while related fields can fill the rest. The `score` reports weighted overlap (3 per shared pathway, 2 per domain, 1 per skill), with up to 4 `reasons`. Leaves out mentors you have a pending request, mentorship, cooldown or block with |
| GET | `/api/v1/mentors/{id}` | Student or admin | The card plus experience, career, `rating`, `median_reply_days`, `request_eligibility` and `ongoing_limit_reached`. Admins can also open hidden and inactive mentors |
| POST | `/api/v1/requests` | Verified student | Ask a discoverable mentor for help: an active PATHWAY decision tag, what you've already tried (10 to 1000), a question of `question_min_chars` to `question_max_chars` (D-06), and a mode the mentor offers. Refused with the code the mentor's `request_eligibility` shows, or `ONGOING_LIMIT` (R4). Expires after `request_expiry_days`. Notifies the mentor |
| POST | `/api/v1/requests/coach` | Student | Tips on a draft request: is the question clear and specific, does "what I've tried" say enough, does the decision match the mentor's pathways, and how close the question is to the mentor's experience (the local text model, or related fields without it), naming up to 2 open mentors who are closer when it's weak. Saves nothing and never blocks sending |
| GET | `/api/v1/requests` | Student or mentor | Requests you sent or received, newest first (`?status=`) |
| GET | `/api/v1/requests/{id}` | Its student, its mentor, admin | 404 for anyone else. Includes `mentorship_id` once accepted and `can_request_again_at` after a decline or expiry |
| POST | `/api/v1/requests/{id}/accept` | The mentor it was sent to | PENDING → ACCEPTED, starting an ACTIVE mentorship. 409 `MENTOR_FULL` (R3), `ONGOING_LIMIT` (R4) or `ALREADY_MENTORED` (R2). Notifies the student |
| GET | `/api/v1/requests/{id}/referrals` | The mentor it was sent to | While it's PENDING: who to refer the student to (US-05). `suggestions` has up to 3 mentors, the closest to their question first, each with up to 3 `reasons`; `others` has everyone else on the request's pathway. Only open mentors the student could ask now, who offer the kind of help they asked for. Saves nothing |
| POST | `/api/v1/requests/{id}/decline` | The mentor it was sent to | PENDING → DECLINED with a reason, an optional note (cut to 300) and an optional referral to another mentor (US-05). Starts the cooldown (D-03). Notifies the student |
| POST | `/api/v1/requests/{id}/withdraw` | The student who sent it | PENDING → WITHDRAWN. No cooldown |
| GET | `/api/v1/mentorships` | Student or mentor | Your mentorships: active, paused, suspended, completed, ended, then latest activity first (`?status=`) |
| GET | `/api/v1/mentorships/{id}` | Its student or mentor; admin | Participants get all of it, with `agreed_session_count`, `pending_proposals`, `next_session`, `one_off_used`, `blocked_by_me` and `is_stale`. An admin gets only `{mentorship_status, agreed_session_count}` (R9, D-12). 404 for anyone else |
| POST | `/api/v1/mentorships/{id}/pause`, `/resume`, `/complete`, `/end` | Its student or mentor | ACTIVE ⇄ PAUSED; ACTIVE or PAUSED → COMPLETED or ENDED. `end` needs a reason of 5 to 300. Notifies the other participant |
| GET, POST | `/api/v1/mentorships/{id}/messages` | Its student or mentor | The thread, oldest first. Post 1 to 2000 characters while ACTIVE or PAUSED (409 `THREAD_CLOSED` otherwise). Notifies the other participant with a preview |
| GET, POST | `/api/v1/mentorships/{id}/sessions` | Its student or mentor | List sessions, latest time first; or propose a future time (with a UTC offset), 15 to 180 minutes, an agenda of 3 to 500 and an optional `https://` link. 409 `NOT_ACTIVE` unless the mentorship and both accounts are ACTIVE; for a one-off, `ONE_OFF_USED` or `PROPOSAL_PENDING` (D-13) |
| PATCH | `/api/v1/sessions/{id}` | Its student or mentor | Agenda, meeting link (empty removes it) and shared notes (cut to 4000), while the mentorship is ACTIVE or PAUSED |
| POST | `/api/v1/sessions/{id}/confirm`, `/decline` | The participant who didn't propose it | PROPOSED → SCHEDULED, which makes it an agreed session (R15) and notifies both; or DECLINED. 409 `TOO_LATE` to confirm a time that has passed |
| POST | `/api/v1/sessions/{id}/cancel` | The proposer, or either once booked | Withdraw a proposal, or cancel a booked session before it starts (409 `TOO_LATE` after) |
| POST | `/api/v1/sessions/{id}/complete`, `/missed` | Its student or mentor | SCHEDULED → COMPLETED or MISSED, once its time has passed (409 `TOO_EARLY` before). Completing opens feedback and completes a one-off mentorship |
| POST | `/api/v1/sessions/{id}/feedback` | Its student or mentor | A rating of 1 to 5 and an optional comment (cut to 500) for a COMPLETED session, once each (409 `FEEDBACK_EXISTS`), within `feedback_window_days` (`FEEDBACK_CLOSED`). Can't be edited (R8) |
| GET | `/api/v1/me/feedback-summary` | Mentor | Students' ratings of you: `count`, `min_count`, and `average`, null until there are `rating_min_count` (D-07) |
| POST | `/api/v1/reports` | Student or mentor | Report another student or mentor to the admins in 20 to 1000 characters, with an optional `mentorship_id` (yours with that person). Messages are never attached (D-12), and the person isn't told |
| POST, DELETE | `/api/v1/blocks/{user_id}` | Student or mentor | Block or unblock another student or mentor. Whoever blocked, neither can message the other or book a session, the student can't send the mentor a request (409 `BLOCKED`), and the mentor isn't suggested. Only the blocker sees `blocked_by_me` |
| GET | `/api/v1/admin/verification-queue` | Admin | Students and mentors waiting for verification (`?role=STUDENT\|MENTOR`) |
| POST | `/api/v1/admin/users/{id}/verify` | Admin | PENDING → VERIFIED. Notifies the user |
| POST | `/api/v1/admin/users/{id}/reject` | Admin | PENDING → REJECTED, with a reason. Notifies the user with the reason |
| GET | `/api/v1/admin/users` | Admin | Every account by name, 20 per page, with `hidden` and its count of `open_reports`. Filters: `q` (part of a name), `role`, `account_status`. No emails |
| POST | `/api/v1/admin/users/{id}/suspend`, `/reinstate` | Admin | ACTIVE ⇄ SUSPENDED, for students and mentors. See "Suspending and deactivating" below |
| POST | `/api/v1/admin/profiles/{id}/hide`, `/unhide` | Admin | Take a mentor out of search and suggestions, or put them back (R5) |
| GET | `/api/v1/admin/reports` | Admin | Every report, newest first (`?status=OPEN\|RESOLVED`) |
| POST | `/api/v1/admin/reports/{id}/resolve` | Admin | OPEN → RESOLVED with the `action` taken. `SUSPENSION` also suspends the reported account if it's still active; `NONE` and `WARNING` are only recorded |
| POST | `/api/v1/admin/mentorships/{id}/suspend` | Admin | ACTIVE or PAUSED → SUSPENDED. Needs an open report on it or between its two people, or a suspended participant. Notifies both |
| POST | `/api/v1/admin/mentorships/{id}/reinstate` | Admin | SUSPENDED → ACTIVE. 409 `MENTOR_FULL` without a free place (R3), or `ONGOING_LIMIT` (R4). Notifies both |
| POST | `/api/v1/admin/mentorships/{id}/end` | Admin | SUSPENDED → ENDED, with a reason of 5 to 300 that both participants see. Notifies both |
| GET, POST | `/api/v1/admin/tags` | Admin | Every tag, inactive ones included; or create one (name 2 to 40, unique in its type ignoring case: 409 `TAG_EXISTS`) |
| PATCH | `/api/v1/admin/tags/{id}` | Admin | Rename a tag, or switch it off and on. An inactive tag stays on profiles but can't be picked. Switching a merged tag back on makes it its own term again |
| GET | `/api/v1/admin/tags/duplicates` | Admin | Up to 50 pairs of active tags of one type that may name the same thing, strongest first: each with its `signal` (`SAME_TERM`, `INITIALS`, `SHORTENED`, `SPELLING`, or `MEANING` from the local model when it's there), a `score` and each tag's `uses`, the more used first. Pairs marked as not the same are left out ([docs/TAGS.md](../docs/TAGS.md)) |
| POST | `/api/v1/admin/tags/duplicates/dismissals` | Admin | `tag_ids`: two tags of one type that are not the same, left out of the list from now on. 204, also when said twice |
| POST | `/api/v1/admin/tags/{id}/merge` | Admin | Merge the tag into `into_id` of the same type: profiles and request decisions move to the kept tag, the merged one is switched off and audited (`MERGE`), and a student who types its name later gets the kept tag. 409 `TAG_INACTIVE` when the tag to keep is off |
| GET, PUT | `/api/v1/admin/settings` | Admin | The rule values. PUT takes any subset; values are whole numbers from 1 to 1000 and dependent rules must stay in order, except `auto_verify_students`, which is `true` or `false` (D-17) |
| GET | `/api/v1/admin/insights/funnel` | Admin | Of the requests sent in the period: how many were accepted, led to a first agreed session and to a second, and how many are in each status |
| GET | `/api/v1/admin/insights/mentor-load` | Admin | Each mentor students can find, with places used, capacity and availability, fullest first; and the number of open mentorships with no activity for `stale_flag_days`. Always the current state |
| GET | `/api/v1/admin/insights/response-times` | Admin | Median days to accept or decline, the replies grouped by how long they took, and the requests that expired with no reply |
| GET | `/api/v1/admin/insights/unmet-demand` | Admin | The pathways and domains that verified students chose but no mentor with a free place covers. Always the current state |
| GET | `/api/v1/admin/insights/feedback` | Admin | The number of ratings given, their average, and the count of each from 5 to 1. Never the comments |
| GET | `/api/v1/admin/insights/performance` | Admin | Mentors, and students with a mentorship, banded `HIGH`, `LOW`, `STEADY` or `NEW`, with the counts and reasons. Students also get their Progress Index, trend and flags, and how much they did on each of the last 30 days. See "Insights" below |
| GET | `/api/v1/admin/insights/export` | Admin | Every insight as one CSV (`section,metric,value`) |
| GET | `/api/v1/admin/audit-log` | Admin | One row per change, newest first, 25 per page. Filters: `entity_type`, `entity_id`. `actor` is null for the system. Read-only (R11) |

Every status change above writes an audit row (R11), and so do hiding a mentor, tag changes and each changed setting (`SET <key>`). Blocks don't.

**Scheduled jobs (D-02, D-08).**

- **Expiry:** an unanswered request expires at `expires_at`, which starts the cooldown and tells the student.
- **Reminders:** the mentor is reminded on `reminder_first_day` and `reminder_second_day`.
- **Inactivity nudge:** both participants hear once when an ACTIVE or PAUSED mentorship has had no activity for `inactivity_nudge_days`. New activity re-arms it. Nothing ends automatically.
- **When they run:** before every request, mentor, notification and audit log read, and every insight about requests, so nothing overdue is ever shown; and every `JOB_INTERVAL_SECONDS` (default 300) in the background (`app/jobs.py`).

**Insights (US-09, US-11).** Worked out from the current rows on every read: counts and ratings only, never what anyone wrote (D-12).

- **Period:** `?period=30d`, `term` (the last 120 days) or `all` (the default). Requests count by when they were sent, sessions by when they were due and ratings by when they were given.
- **Mentors' bands:** judged on students' ratings and on answering requests before they expire. The thresholds are in `app/modules/insights/constants.py`. They match `frontend/src/utils/health.ts`, which the page's legend uses, and a test fails if the two drift apart.
- **Students' Progress Index** (`app/modules/insights/progress.py`, explained with worked numbers in `docs/PROGRESS-INDEX.md`): a 0–100 index from attendance (the centre of its Wilson interval, 36%), mentors' rating (Bayesian average, only from `rating_min_count` ratings, 27%), weekly activity against their usual (EWMA, 27%) and the share of agreed sessions they proposed (Wilson centre, 10%). A session only the mentor missed doesn't count against the student. It's as of now, from all their history, whatever the period. Weekly activity counts sessions, messages (counted, never read) and feedback; sign-ins aren't used (D-16).
  - **Flags:** an overdue session (a gap with under a 5% chance at their own rhythm, or 30 days while fewer than two have been held), a sustained drop (CUSUM against their first 8 weeks), an attendance part under 0.60 from 4 due sessions (one miss is never enough), or a rating under 3.5. Only an ACTIVE mentorship raises the first two, and a booked session clears an overdue one.
  - **Band:** any flag is `LOW`. Otherwise 75+ is `HIGH`, 50–74 `STEADY` and under 50 `LOW`, once there are 4 due sessions, or at least one and a usable rating or 4 weeks of activity; before that it's `NEW`. With no session due yet there's no index (null).
  - **Matching the mock:** `frontend/tests/fixtures/progress-cases.json` holds cases both `tests/insights/test_progress.py` and the mock's tests check.
- **CSV:** people choose their own names, so one that a spreadsheet would run as a formula is exported with a leading `'`.

**Suspending and deactivating (R10).** Both log the user out at once and cancel their pending requests, sent and received. The other people are told.

- An admin **suspending** an account also suspends its ACTIVE and PAUSED mentorships. Reinstating the account leaves them suspended until an admin reinstates each one.
- A user **deactivating** their own account ends their mentorships. It can't be undone.

**Profile edits (D-11).** A saved change to a student or mentor profile, or to your name, counts as a profile edit, which lets a rejected account resubmit (D-11). Saving the same values again doesn't, and nor does changing availability.

Errors use the frontend's shape: `{"code", "message", "fields"?}`. Validation errors are `400 VALIDATION`, as in the mock API.

## Code layout

```
app/
  main.py            ASGI entry point (uvicorn app.main:app)
  __main__.py        python -m app: runs uvicorn on PORT from .env
  factory.py         create_app(): CORS, sessions, error handlers, routers
  config.py          Settings from the environment or .env
  errors.py          ApiError and the error JSON shape
  deps.py            Settings, DB session, the Google verifier, DueJobs
  middlewares/       auth.py: the current user and role guards
  common/            clock (tests move time), row locks, status transitions, pagination, the base body model
  db/                Base and column helpers, engine and session, registry of every table, schema.sql
  api/v1/router.py   Mounts every module's router.py, and admin_router.py under /admin
  modules/<area>/    router.py (+ admin_router.py), constants.py (schema structure), models.py, schemas.py,
                     service.py (the rules)
    auth/            /auth routes; Google token check, email rules, sign-up tokens, sessions
    accounts/        users, sign-up, verification, suspension and deactivation, the admin's user list
    profiles/        student and mentor profiles, profile tags, career path, availability
    tags/            the pathway, domain and skill lists; admins manage them, students can add domains and skills
    discovery/       mentor search, a mentor's page, suggestions, match scores and request eligibility;
                     links.py gathers what links a student to mentors (requests, mentorships, blocks, ratings)
    requests/        mentoring requests, their limits (R1 to R6), and jobs.py: expiry and reminders
    mentorships/     the mentorship lifecycle and message thread, and jobs.py: the inactivity nudge
    sessions/        sessions both participants agree to, and feedback after them
    safety/          reports, which admins resolve, and blocks between two people
    insights/        the admin's counts and ratings, performance bands, the Progress Index and CSV export
    audit/           append-only audit log (R11)
    notifications/   in-app notifications
    rules/           admin-editable rule settings (R14)
  jobs.py            Scheduled jobs: run before the reads that need them, and on a background loop
  seed.py            python -m app.seed: puts the demo people into PostgreSQL
tests/
  <area>/            one folder per module, mirroring app/modules/
```

To add an area such as requests:

1. Create `app/modules/requests/` with `constants.py`, `models.py`, `schemas.py` and `service.py`.
2. Import its models in `app/db/registry.py` and run `python -m app.db.schema`.
3. Create `app/modules/requests/router.py` with `router = APIRouter(prefix="/requests", tags=["requests"])` and include it in `app/api/v1/router.py`.
4. Put its tests in `tests/requests/`.

In a service, lock the row before checking a status (`get_for_update`), check the change with `require_transition`, write `audit.record(...)` for the status change, `notify(...)` whoever should hear about it, then commit once.

## Connecting the frontend

CORS allows the origins in `CORS_ORIGINS` (default `http://localhost:5173`) and allows credentials. The two ports have to agree:

| Setting | File | Default |
|---|---|---|
| `PORT` | `backend/.env` | `8000` |
| `CORS_ORIGINS` | `backend/.env` | `http://localhost:5173`, which must match `FRONTEND_PORT` |
| `FRONTEND_PORT` | `frontend/.env` | `5173` (Vite stops if it's taken, rather than moving to a port CORS refuses) |
| `VITE_API_BASE_URL` | `frontend/.env` | `http://localhost:8000/api/v1`, which must match `PORT` |

In `frontend/.env`, also set `VITE_USE_MOCKS=false`.

Use `localhost` for both the frontend and the backend, not `127.0.0.1`, so the browser treats them as the same site and sends the cookie.

## Google Cloud setup

1. In Google Cloud Console, create a project and set up the OAuth consent screen: External, scopes `openid`, `email` and `profile` only.
2. Create an OAuth client ID of type **Web application**. Under authorised JavaScript origins, add `http://localhost:5173`, `http://localhost` and the deployed frontend URL. You don't need a redirect URI or a client secret.
3. Put the client ID in `GOOGLE_CLIENT_ID` here and in `VITE_GOOGLE_CLIENT_ID` in the frontend. It isn't a secret. Then set `DEV_FAKE_GOOGLE=false`, or keep it `true` locally to use both (below).
4. While the app's publishing status is "Testing", only listed test users can sign in.
5. On the first real student sign-in, check the `hd` claim and adjust `ALLOWED_GOOGLE_DOMAINS` if needed.

**Real Google and the dev sign-in together (local development).** With `DEV_FAKE_GOOGLE=true` and `GOOGLE_CLIENT_ID` set, the backend takes both: a `dev:<email>` credential signs in without Google, and anything else is checked with Google as usual. In the frontend, set `VITE_DEV_SIGN_IN=true` and `VITE_GOOGLE_CLIENT_ID`; the login page then shows Google's button and a "Dev sign-in, without Google" button. Sign in with your real IITM account through Google, and play the other roles with made-up addresses through the dev sign-in. An address belongs to whichever sign-in created its account, and the other one is refused with `EMAIL_TAKEN`. So the dev sign-in can't get into an account made through Google, and an address you try out with the dev sign-in can't later be used with Google (reset the database to free it). Production still refuses `DEV_FAKE_GOOGLE`.

## Production checklist

The app refuses to start in production unless all of these hold:

- `APP_ENV=production`
- `SECRET_KEY` is a random value of at least 32 characters
- `SESSION_HTTPS_ONLY=true`
- `DEV_FAKE_GOOGLE=false`
- `CORS_ORIGINS` lists only the real frontend origin


## Bounded Playwright API load probe

The backend has pytest/TestClient functional tests; the optional Playwright probe sends real HTTP requests to a running backend using Playwright's `APIRequestContext`. It measures throughput and p50/p95/p99 latency for the public liveness endpoint. It does not exercise authenticated business flows or replace a production load-testing tool.

Install the optional dependency and start the backend using the setup above:

```bash
cd backend
pip install -r requirements-load.txt
python -m app
```

In another terminal, from `backend/`:

```bash
python scripts/playwright_load.py --base-url http://127.0.0.1:8000 --requests 100 --concurrency 10
```

The probe is deliberately bounded (at most 5,000 requests and 25 concurrent requests). Run only against an environment you own or are authorized to test. Start with the defaults, monitor server/database resource use, and increase load only with explicit approval. Results are environment-specific; do not treat one run as a production capacity claim.


## Continuous integration and Playwright API checks

GitHub Actions runs the complete pytest suite against a disposable PostgreSQL 15 test database for backend pull requests. It then starts the API and runs bounded Playwright `APIRequestContext` probes against the health endpoint and the unauthenticated access guards for `/api/v1/me` and `/api/v1/admin/insights/performance`.

For a local or staging API you are authorized to test:

```bash
cd backend
pip install -r requirements-load.txt
python scripts/playwright_load.py --base-url http://127.0.0.1:8000 --path /api/v1/health --expected-status 200 --requests 100 --concurrency 10
python scripts/playwright_load.py --base-url http://127.0.0.1:8000 --path /api/v1/me --expected-status 401 --requests 30 --concurrency 5
```

The probe reports request throughput and min/mean/p50/p95/p99/max latency. It checks one GET route per run, validates the expected HTTP status, and is intentionally bounded. It does not replace authenticated workload testing, database stress testing, or a sustained load test. Never point it at production without explicit authorization.
