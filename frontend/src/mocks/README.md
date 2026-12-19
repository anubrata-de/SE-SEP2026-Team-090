# Mock API

Until the backend exists, the frontend runs on a mock of it inside the browser. This page covers how the mock works, every function it serves, the rules it enforces and the sample data it starts with. For install steps and the demo logins, see [frontend/README.md](../../README.md).

- Screens call `api` from `src/api`. With mocks on (the default), each call runs a handler in [api.ts](api.ts) against an in-memory database. No HTTP request is made.
- The mock and the real HTTP client ([../api/http.ts](../api/http.ts)) implement the same typed `Api` interface ([../api/contract.ts](../api/contract.ts)), so switching to the backend changes no screen code.
- Handlers enforce the rules in [PRODUCT.md](../../../PRODUCT.md) §3 and §4: limits, allowed status changes, who may do what, and what each role may see.
- The database is saved to the browser's local storage after every call, so it survives a reload.
- Every failure is thrown as an `ApiError` with the HTTP status and error code the backend is expected to return.

## Turning mocks on and off

Set these in `frontend/.env.local` (see `.env.example`):

| Variable | Default | Effect |
|---|---|---|
| `VITE_USE_MOCKS` | on | Mocks stay on unless this is exactly `false` |
| `VITE_API_BASE_URL` | `/api/v1` | Base path of the real backend, used only when mocks are off |
| `VITE_MOCK_DELAY_MS` | `250` | Delay added to each mock call so loading states show. Each call waits a random 60% to 140% of it. `0` turns it off; tests always use 0 |

## Files

| File | What it holds |
|---|---|
| [../api/contract.ts](../api/contract.ts) | The `Api` interface: one typed function per capability in REQUIREMENTS-ANALYSIS.md §3 |
| [../api/index.ts](../api/index.ts) | Chooses `mockApi` or `httpApi` and re-exports each function |
| [../api/http.ts](../api/http.ts) | The real client, which also records the HTTP method and path of each function |
| [../api/errors.ts](../api/errors.ts) | `ApiError`, the error codes and `errorMessage()` |
| [api.ts](api.ts) | The handlers: validation, rules and side effects |
| [core.ts](core.ts) | The store, `handle()`, the scheduled jobs, auth checks, and the view builders that shape responses |
| [db.ts](db.ts) | Row types for each table, local-storage saving and id sequences |
| [seed.ts](seed.ts) | Sample data, demo accounts and default settings |
| [progressCases.ts](progressCases.ts) | The demo students who each show one edge case of the Progress Index |
| [progress.ts](progress.ts) | Students' Progress Index for the admin performance table: the same formulas as the backend's `insights/progress.py` |
| [semantics.ts](semantics.ts), [relatedFields.json](relatedFields.json) | How close two terms are, and how similar a student and a mentor are (D-18). The JSON is a copy of the backend's |
| [terms.ts](terms.ts), [terms.json](terms.json) | One spelling for the terms students add (D-18). The JSON is a copy of the backend's |
| [coach.ts](coach.ts), [coach.json](coach.json) | Tips on a draft request. The JSON is a copy of the backend's word lists |
| [clock.ts](clock.ts) | The mock's "now", which tests can move forward |
| [api.test.ts](../../tests/mocks/api.test.ts) | Acceptance tests (Vitest) |
| [index.ts](index.ts) | Public exports: `mockApi`, `DEMO_ACCOUNTS`, `mockGoogleCredential`, `clock`, `resetDb` |

## How a call runs

`handle()` in [core.ts](core.ts) wraps every handler:

1. It waits for the artificial delay.
2. It runs the scheduled jobs (below), so anything due by now has already happened before the handler reads the data.
3. It runs the handler. The handler body is synchronous, so all its checks and writes happen in one step. Two calls made at the same moment can't both pass a limit: the second one sees the first one's writes.
4. It returns a deep copy of the result, so a screen can't change stored data by accident.
5. It saves the whole database to local storage, including when the handler threw.

Handlers return views, not stored rows. View builders in [core.ts](core.ts) (`meView`, `mentorCard`, `requestView`, `mentorshipView`, `sessionView` and others) build each response. That is how other users' emails stay out of every response (R7). Tags and settings hold nothing private, so they are returned as stored.

### Who is logged in

The mock uses no cookies. The logged-in user is `current_user_id` inside the saved database, so a login survives a reload. `logout` and `deactivateMe` clear it.

Each handler checks the caller's role (403 `FORBIDDEN`). Pending and rejected users can log in. The UI keeps them on the pending, profile and notification pages; in the mock, sending and accepting requests are the calls that check verification (403 `NOT_VERIFIED`).

A new account joins the verification queue once its profile has at least one pathway and one domain. While `auto_verify_students` is on, a student whose profile is filled in for the first time skips the queue: they're verified at once, with a system audit entry and the usual notification. Students already in the queue, rejected students and mentors still wait for an admin (D-17). `profile_complete` on the user says whether it has (always true for admins), and the UI sends a new student or mentor to their profile until then.

### Saved data

- The database is stored under the local-storage key `mentor-connect.mock-db`.
- `DB_VERSION` in [db.ts](db.ts) is `11` (last raised for the Progress Index edge cases). Saved data with another version is ignored and the seed is rebuilt, so bump the version whenever you change the row shapes or the seed.
- **Reset demo data**, in the page footer in mock mode, calls `resetDb()`. It clears the saved copy, rebuilds the seed, empties the query cache and opens the log-in page. From the browser console, `localStorage.removeItem('mentor-connect.mock-db')` followed by a reload does the same.
- If local storage isn't available (a private window, or the quota is full), the mock runs in memory and starts fresh on every reload.
- Each tab saves the whole database after every call, and the other open tabs take up that copy, so open tabs share one database and one login, as tabs share the backend's session cookie. Two calls made at the same moment in two tabs can still overwrite each other's changes.
- There is no Google in mock mode. [google.ts](google.ts) builds a credential from an email and a name and treats it as a verified Google account whose Workspace domain is the email's domain. Sign-up tokens are plain JSON with an expiry, not signed.

### Ids and time

- Each table has its own id sequence, like a database sequence. Ids are never reused.
- `clock.now()` is real time plus an offset. Tests call `clock.advanceDays()` or `clock.advanceHours()` to make deadlines pass. The app always runs at real time.
- Seed dates are relative to the moment the seed was built ("joined 40 days ago").

## Scheduled jobs

The backend runs these on a timer (D-02, D-08, D-16). The mock runs them at the start of every call (`sweep()` in [core.ts](core.ts)), so an expired request is never shown as pending.

| Job | When | What happens |
|---|---|---|
| Request expiry | A pending request reaches its `expires_at` (`request_expiry_days`, default 7) | Status becomes `EXPIRED` at the expiry time, which starts the re-request cooldown. The student is notified. The audit entry has no actor (shown as SYSTEM) |
| Reminders | A pending request is `reminder_first_day` (3) and `reminder_second_day` (6) days old | The mentor is reminded, with the days left. Each reminder is sent once |
| Inactivity nudge | An ACTIVE or PAUSED mentorship has had no activity for `inactivity_nudge_days` (30) | Both participants are notified, once. New activity re-arms the nudge |
| Sign-in clean-up | A sign-in is 90 days old (`SIGN_IN_KEEP_DAYS` in [core.ts](core.ts)) | It is deleted (D-16) |
| Stale flag | No activity for `stale_flag_days` (60) | Not a job: `is_stale` is worked out when read, and counted in the admin mentor-load insight. Nothing is ended automatically |

Activity means a message, any session action (propose, confirm, decline, cancel, complete, mark missed, edit), resuming a mentorship, or an admin reinstating it.

## Rule settings

Admins change these with `updateSettings` (R14, D-09). Handlers read the current values on every call, and error messages quote them. The UI's own copy, such as "2 of 3 allowed", uses the defaults in [../constants/rules.ts](../constants/rules.ts), because only admins can read settings (gap 3 in [frontend/README.md](../../README.md#notes-for-the-backend)).

| Setting | Default | Decision | Controls |
|---|---|---|---|
| `pending_request_limit` | 3 | D-01 | Pending requests per student |
| `request_expiry_days` | 7 | D-02 | When an unanswered request expires |
| `reminder_first_day` | 3 | D-02 | First reminder to the mentor |
| `reminder_second_day` | 6 | D-02 | Second reminder to the mentor |
| `rerequest_cooldown_days` | 30 | D-03 | Wait after a decline or expiry before asking the same mentor again |
| `default_capacity` | 2 | D-04 | Capacity of a new mentor |
| `max_capacity` | 5 | D-04 | Highest capacity a mentor can set |
| `ongoing_mentorship_limit` | 2 | D-05 | Ongoing mentorships per student (one-off calls don't count) |
| `question_min_chars` | 50 | D-06 | Shortest request question |
| `question_max_chars` | 600 | D-06 | Longest request question |
| `feedback_window_days` | 14 | D-07 | How long feedback stays open after a session |
| `rating_min_count` | 3 | D-07 | Ratings needed before a mentor's average is shown |
| `inactivity_nudge_days` | 30 | D-08 | Quiet days before both participants are nudged |
| `stale_flag_days` | 60 | D-08 | Quiet days before a mentorship is flagged as stale |
| `auto_verify_students` | `false` | D-17 | A switch: while it's on, a new student is verified once their profile is filled in |

A save is refused (400) unless every number is a whole number from 1 to 1000, the switch is `true` or `false`, the minimum question length is below the maximum, the default capacity is at most the maximum, the first reminder comes before the second and both come before expiry, and the nudge comes before the stale flag. Each changed value gets its own audit entry (`SET <key>`), with the switch shown as `on` or `off`. New values apply from the next call and don't rewrite existing data: a mentor whose capacity is above a lowered `max_capacity` keeps it until they change it.

## Errors

Every failure is an `ApiError` with:

- `status`: the HTTP status;
- `code`: one of the codes below;
- `message`: a sentence that is safe to show the user as it is;
- `fields`: for validation errors, a map from field name to a short reason such as `required`, `too_long`, `range` or `format`.

Screens show `errorMessage(error)`.

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION` | Missing or bad input. Also a request for a kind of help the mentor doesn't offer (`fields.mode = "not_offered"`) |
| 401 | `UNAUTHENTICATED` | Not logged in |
| 401 | `GOOGLE_AUTH_FAILED` | The Google credential isn't valid |
| 403 | `EMAIL_NOT_ALLOWED` | Not an IITM Google account, an email structure with no role, or a sign-up token for the other role |
| 400 | `SIGNUP_EXPIRED` | The sign-up token is older than 10 minutes or malformed |
| 403 | `ACCOUNT_SUSPENDED`, `ACCOUNT_DEACTIVATED` | Logging in, or sending or accepting a request, with an account that isn't active |
| 403 | `FORBIDDEN` | Wrong role, or acting on something that belongs to someone else, such as accepting another mentor's request or confirming your own proposal |
| 403 | `NOT_VERIFIED` | Sending or accepting a request before verification |
| 404 | `NOT_FOUND` | No such record, or one the caller isn't part of. Another pair's mentorship, request or session returns 404, not 403, so its existence isn't revealed |
| 409 | `INVALID_TRANSITION` | A status change that isn't allowed from the current status (R13) |
| 409 | `EMAIL_TAKEN` | Signing up with an email that already has an account |
| 409 | `PENDING_LIMIT` | The student already has 3 pending requests (R1) |
| 409 | `DUPLICATE_PENDING` | The student already has a pending request to this mentor (R2) |
| 409 | `ALREADY_MENTORED` | The student already has an ACTIVE or PAUSED mentorship with this mentor (R2) |
| 409 | `COOLDOWN` | Less than 30 days since this mentor declined, or a request to them expired (D-03) |
| 409 | `MENTOR_FULL` | All the mentor's places are used, when sending or when the mentor accepts (R3) |
| 409 | `NOT_ACCEPTING` | The mentor has switched off new requests |
| 409 | `ONGOING_LIMIT` | The student already has 2 ongoing mentorships, when sending an ongoing request or when the mentor accepts one (R4) |
| 409 | `BLOCKED` | One of the two blocked the other: applies to requests, messages, and proposing or confirming sessions |
| 409 | `NOT_ACTIVE` | Proposing or confirming a session while the mentorship or either account isn't ACTIVE |
| 409 | `PROPOSAL_PENDING` | A one-off mentorship already has a proposal waiting for a reply |
| 409 | `ONE_OFF_USED` | A one-off mentorship has already had its agreed session (D-13) |
| 409 | `TOO_EARLY` | Completing a session, or marking it missed, before its time |
| 409 | `TOO_LATE` | Confirming a proposal whose time has passed, or cancelling a session that has started |
| 409 | `FEEDBACK_EXISTS` | Feedback was already given for this session (R8) |
| 409 | `FEEDBACK_CLOSED` | The feedback window has closed (R8) |
| 409 | `THREAD_CLOSED` | Messaging, or editing a session, in a mentorship that isn't ACTIVE or PAUSED |
| 409 | `NO_EDIT_SINCE_REJECTION` | Resubmitting for verification without saving a profile change since the rejection (D-11) |
| 409 | `TAG_EXISTS` | A tag of the same type already has this name |
| 409 | `TAG_INACTIVE` | A student added a term that an admin has retired (D-18) |
| 0 | `NETWORK` | HTTP client only: the server couldn't be reached |

`MODE_NOT_OFFERED` is in the code list but not used: the mock returns `VALIDATION` for that case.

## Functions

Every function returns a promise. The HTTP column is what [../api/http.ts](../api/http.ts) calls once mocks are off, relative to `VITE_API_BASE_URL`. "Participant" means the student or mentor of that mentorship. Length limits count characters after trimming.

### Accounts and verification (E1)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `signInWithGoogle(input)` | `POST /auth/google` | Guest | Checks the IITM Google account: Workspace domain, then the email structure decides the role (roll number at a `xx.study.iitm.ac.in` subdomain = student, `@alumni.iitm.ac.in` = mentor, allowlist = admin). An existing account logs in and its Google photo is refreshed; suspended and deactivated accounts get 403. Otherwise returns `SIGNUP_REQUIRED` with a 10-minute sign-up token |
| `register(input)` | `POST /auth/register` | Guest | A student's first sign-in profile, with the sign-up token from `signInWithGoogle`. Name (2 to 80; the app leaves it out, so it's the Google name), level and expected graduation. Creates a PENDING student with an empty profile (`profile_complete` false, so not yet in the queue) and logs them in |
| `applyAsMentor(input)` | `POST /auth/mentor-applications` | Guest | Mentor application with a mentor sign-up token. `confirms_graduate` must be true (D-10); graduation year from 2021 to this year; role and organisation 2 to 80; experience 20 to 1000; modes offered. Starts at the default capacity, accepting requests, with a career path of one current step (the role and organisation, since the graduation year; a role naming a student, MS, MSc or PhD counts as study), and logs in as PENDING |
| `logout()` | `POST /auth/logout` | Anyone | |
| `getMe()` | `GET /me` | Logged in | The only response that contains an email (R7). `can_resubmit` turns true once a rejected user saves a profile change |
| `updateMe(input)` | `PATCH /me` | Logged in | Name (2 to 80; counts as a profile edit for D-11) |
| `deactivateMe()` | `POST /me/deactivate` | Student, mentor | ACTIVE accounts only. Cancels the user's pending requests, ends their ACTIVE and PAUSED mentorships, notifies the other participant of each, and logs out (R10) |
| `resubmitVerification()` | `POST /me/resubmit-verification` | Student, mentor | REJECTED accounts only, and only after a saved profile edit. Moves back to PENDING, clears the reason and marks the account as resubmitted (D-11) |
| `getVerificationQueue(params)` | `GET /admin/verification-queue` | Admin | PENDING students and mentors whose profile has a pathway and a domain, oldest first, filtered by `role`. Each item has profile details, `resubmitted`, and `iitm_email` (whether the email is an IITM address) |
| `verifyUser(id)` | `POST /admin/users/{id}/verify` | Admin | PENDING to VERIFIED. Notifies the user |
| `rejectUser(id, reason)` | `POST /admin/users/{id}/reject` | Admin | PENDING to REJECTED with a reason (5 to 300) that the user sees |

### Profiles and tags (E2)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `getStudentProfile()` | `GET /me/student-profile` | Student | Tags come grouped into `pathways`, `domains` and `skills` |
| `updateStudentProfile(input)` | `PUT /me/student-profile` | Student | Level, expected graduation, summary (cut to 600) and tag ids (active tags only; duplicates dropped). Counts as a profile edit |
| `getMentorProfile()` | `GET /me/mentor-profile` | Mentor | Includes `capacity`, `places_used`, `accepting_requests` and `career` |
| `updateMentorProfile(input)` | `PUT /me/mentor-profile` | Mentor | The application's checks, plus tag ids and an optional `career`. Counts as a profile edit. See [Career path](#career-path) |
| `updateAvailability(input)` | `PATCH /me/mentor-profile/availability` | Mentor | `capacity` from 1 to `max_capacity`, and `accepting_requests`. Capacity may go below the places in use: existing mentorships carry on and the mentor shows as full. Not a profile edit |
| `getStudent(id)` | `GET /students/{id}` | Mentor, admin | A mentor sees only students who sent them a request or share a mentorship with them (403 otherwise). No email |
| `listTags(params)` | `GET /tags` | Logged in | Active tags sorted by name, filtered by `type` |
| `matchStudentTerm(params)` | `GET /tags/matches` | Student | Up to 6 active interests or skills for what's being typed, best first, with the term adding it would save and whether it can be added. Spelling signals only: the demo has no text model ([tagMatches.ts](tagMatches.ts)) |
| `addStudentTerm(input)` | `POST /tags` | Student | Add an interest (`DOMAIN`) or `SKILL`. The name is put into one spelling first ("neural networks" → "Neural network"), and an existing tag with that name is returned instead of a new one (D-18). A retired term is refused with 409 `TAG_INACTIVE`, unless it was merged: then the kept tag is returned |

### Discovery and matching (E3)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `listMentors(params)` | `GET /mentors` | Student, admin, mentor | See below |
| `getMentor(id)` | `GET /mentors/{id}` | Student, admin | The card plus `experience`, `career`, `rating`, `median_reply_days`, `request_eligibility` and `ongoing_limit_reached`. Admins can also open hidden and inactive mentors |
| `getMentorSuggestions()` | `GET /mentors/suggestions` | Student | Up to 10 mentors, each with a `tier` (`STRONG`: shares the student's pathway with a cosine of at least 0.5; `RELATED`: anything else), strong matches first, keeping 6 places while related fields can fill the rest. They are mentors who are accepting requests, have a free place and share at least one active tag with the student or are in a related field (D-18). Weighted cosine similarity sets the order. Mentors the student has a pending request, mentorship, cooldown or block with are left out. Each has a weighted overlap `score` and up to 4 `reasons` |

`listMentors` details:

- **Who appears:** only mentors who are verified, active and not hidden (R5). Mentors who are full or not accepting still appear, labelled through `availability`. A mentor calling it doesn't see themselves; mentors may call it at all only so they can refer a student (gap 1 in [frontend/README.md](../../README.md#notes-for-the-backend)).
- **Filters:** `q` (every word must appear in the name, role, organisation, experience, career titles and organisations, or tag names); `pathway`, `domain` and `skill` (tag ids); `mode` (mentors who offer both match either mode).
- **Sort:** `best` (default) lists open mentors, then full, then not accepting, then by match score and name. `free` puts most free places first. `recent` puts the most recent graduates first.
- **Pages:** 9 per page by default, at most 100.
- **Relationship:** for a student, each card's `relationship` is a pending request, a mentorship or a cooldown end date, or `null`.

#### Career path

A mentor's `career` is a list of steps shown as a timeline on their profile, newest first. Each step has `kind` (`WORK` or `STUDY`), `title` (2 to 80), `organisation` (2 to 80), `start_year` (2015 to this year), `end_year` (null while current, otherwise from the start year to this year) and `summary` (0 to 300). `updateMentorProfile` replaces the whole list when `career` is given and leaves it alone when it's left out. More than 8 steps, or any invalid step, returns 400 `VALIDATION` with the field named, such as `career.0.end_year`. The list is stored and returned sorted: current steps first, then by end year, then by start year (`sortCareer` in [../utils/career.ts](../utils/career.ts)). The BS graduation isn't a step; the profile page adds it from `graduation_year`.

Each shared pathway contributes 3 points, each shared domain 2 and each shared skill 1. The directory's `best` sort uses this overlap score. Suggestions divide the active overlap, plus part of the weight for each related pair such as Data science and an AI engineer (D-18, [semantics.ts](semantics.ts)), by the square root of the product of both profiles' total active tag weights. Ties use active overlap, then lowercase name and mentor ID. The suggestion `score` remains the weighted active overlap, and reasons name the shared active tags first, then the related pairs. Both rankings use the current profiles on every call (US-10).

`request_eligibility` tells the request form whether this student can ask this mentor now, and if not, why. It checks, in this order: the student is verified, the account is active, the mentor is available, no pending request, no mentorship, no cooldown, no block, under the pending limit, the mentor is accepting, and the mentor isn't full. The ongoing limit depends on the kind of help, so it is reported separately as `ongoing_limit_reached`, and the form then offers a one-off call only.

### Mentoring requests (E4)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `coachRequest(input)` | `POST /requests/coach` | Student | The backend's writing checks, word for word. Fit comes from related fields only: the backend also has a local text model that matches by meaning, which the mock doesn't run. A question naming no field gets no fit. Saves nothing |
| `createRequest(input)` | `POST /requests` | Verified, active student | Checks the decision (an active pathway tag), what was already tried (10 to 1000), the question (50 to 600, D-06) and the mode (one the mentor offers). Then makes the `request_eligibility` checks, and the ongoing limit for an ongoing request. Expires after 7 days. Notifies the mentor |
| `listRequests(params)` | `GET /requests` | Student, mentor | Sent (student) or received (mentor), newest first, filtered by `status` |
| `getRequest(id)` | `GET /requests/{id}` | Its student, its mentor, admin | |
| `acceptRequest(id)` | `POST /requests/{id}/accept` | The mentor it was sent to | PENDING only, from an active, verified mentor. Refused at capacity (R3), and for an ongoing request when the student has reached the ongoing limit (R4). Creates an ACTIVE mentorship of the request's mode and notifies the student |
| `getReferrals(id)` | `GET /requests/{id}/referrals` | The mentor it was sent to | While it's PENDING: `suggestions`, up to 3 mentors to refer the student to, best match first, each with up to 3 `reasons`, and `others`, everyone else on the request's pathway. Only open mentors the student could ask now, who offer the kind of help they asked for. The backend ranks by the question's meaning with the local text model; the mock has no model, so it uses tags and the fields the question names |
| `declineRequest(id, input)` | `POST /requests/{id}/decline` | The mentor it was sent to | A reason (`OUTSIDE_EXPERIENCE`, `NO_TIME`, `NOT_A_FIT`, `OTHER`), an optional note (cut to 300) and an optional `referred_mentor_id`, which must be another available mentor (US-05). Starts the cooldown. Notifies the student, naming any referral |
| `withdrawRequest(id)` | `POST /requests/{id}/withdraw` | Its student | PENDING to WITHDRAWN. No cooldown |

A request response includes `mentorship_id` once it is accepted, and `can_request_again_at` after a decline or expiry.

Request statuses: PENDING moves to ACCEPTED or DECLINED (the mentor), WITHDRAWN (the student), EXPIRED (the expiry job) or CANCELLED (a participant was suspended or deactivated). Every other status is final.

### Mentorships and messages (E5)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `listMentorships(params)` | `GET /mentorships` | Student, mentor | Your mentorships in the order active, paused, suspended, completed, ended, then most recent activity. Filtered by `status` |
| `getMentorship(id)` | `GET /mentorships/{id}` | Participant | Adds `agreed_session_count` (sessions ever confirmed), `pending_proposals`, `next_session` (the next booked session, or else the earliest proposal), `one_off_used`, `blocked_by_me` and `is_stale` |
| `getMentorshipAsAdmin(id)` | `GET /mentorships/{id}` | Admin | Only `mentorship_status` and `agreed_session_count` (R9, D-12). Never messages, agendas or notes |
| `pauseMentorship(id)` | `POST /mentorships/{id}/pause` | Participant | ACTIVE to PAUSED |
| `resumeMentorship(id)` | `POST /mentorships/{id}/resume` | Participant | PAUSED to ACTIVE |
| `completeMentorship(id)` | `POST /mentorships/{id}/complete` | Participant | ACTIVE or PAUSED to COMPLETED |
| `endMentorship(id, reason)` | `POST /mentorships/{id}/end` | Participant | ACTIVE or PAUSED to ENDED, with a reason (5 to 300) |
| `listMessages(id)` | `GET /mentorships/{id}/messages` | Participant | Oldest first |
| `postMessage(id, body)` | `POST /mentorships/{id}/messages` | Participant | 1 to 2000 characters, while ACTIVE or PAUSED only (`THREAD_CLOSED` otherwise), and not if either has blocked the other. Notifies the other participant with a preview |

Pausing, resuming, completing and ending notify the other participant and write an audit entry. ACTIVE and PAUSED mentorships count against the mentor's capacity (R3); ACTIVE and PAUSED ongoing mentorships count against the student's ongoing limit (R4).

```text
ACTIVE  <-> PAUSED                   either participant
ACTIVE, PAUSED --> COMPLETED         either participant, or the system when a one-off call's session is completed
ACTIVE, PAUSED --> ENDED             either participant (with a reason), or the system on deactivation
ACTIVE, PAUSED --> SUSPENDED         admin, for an open report; or the system when a participant is suspended
SUSPENDED --> ACTIVE | ENDED         admin
```

### Sessions and feedback (E5, D-13)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `listSessions(id)` | `GET /mentorships/{id}/sessions` | Participant | Latest scheduled time first |
| `proposeSession(id, input)` | `POST /mentorships/{id}/sessions` | Participant | A future time, a duration of 15 to 180 minutes, an agenda (3 to 500) and an optional `https://` meeting link. The mentorship and both accounts must be ACTIVE, and neither person may have blocked the other. For a one-off mentorship: refused once any session has been confirmed, or while a proposal is waiting. Notifies the other participant |
| `confirmSession(id)` | `POST /sessions/{id}/confirm` | The participant who didn't propose it | PROPOSED to SCHEDULED, which makes it an agreed session (R15). The same ACTIVE, block and one-off checks run again, and the proposed time must not have passed. Notifies both |
| `declineSession(id)` | `POST /sessions/{id}/decline` | The participant who didn't propose it | PROPOSED to DECLINED. Notifies the proposer |
| `cancelSession(id)` | `POST /sessions/{id}/cancel` | See note | A proposal can be withdrawn by its proposer only. A booked session can be cancelled by either participant before its start time. Notifies the other participant |
| `completeSession(id)` | `POST /sessions/{id}/complete` | Participant | SCHEDULED to COMPLETED, once the time has passed. Opens feedback for both for 14 days. Completes a one-off mentorship |
| `markSessionMissed(id)` | `POST /sessions/{id}/missed` | Participant | SCHEDULED to MISSED, once the time has passed |
| `updateSession(id, input)` | `PATCH /sessions/{id}` | Participant | Agenda (3 to 500), meeting link (`https://` or empty) and shared notes (cut to 4000), while the mentorship is ACTIVE or PAUSED |
| `giveFeedback(id, input)` | `POST /sessions/{id}/feedback` | Participant | Rating 1 to 5 and an optional comment (cut to 500), for a COMPLETED session, once per person, within the window. Can't be edited (R8) |
| `getFeedbackSummary()` | `GET /me/feedback-summary` | Mentor | `count`, `min_count`, and `average`, which stays `null` below 3 ratings (D-07). Only ratings given by students count |

One-off allowance (D-13): declined and withdrawn proposals don't use it up. Once a session has been confirmed it stays used, even if that session is later cancelled or missed. Proposals made before a mentorship was paused or suspended stay PROPOSED and can be confirmed only once it is ACTIVE again.

Each session response has a `feedback` object: whether feedback is `open` for the caller, when it `closes_at`, and the caller's own feedback, if given, as `mine`.

### Safety (E6)

| Function | HTTP | Who | What the mock does |
|---|---|---|---|
| `createReport(input)` | `POST /reports` | Student, mentor | Report another student or mentor (not yourself or an admin) with a description of 20 to 1000. An optional `mentorship_id` must be your mentorship with that person. No message content is attached (D-12) |
| `blockUser(id)` | `POST /blocks/{id}` | Student, mentor | Not yourself or an admin. Blocking twice does nothing new. It works both ways, whoever blocked: the student can't send that mentor a request, neither can message the other or propose or confirm a session, and the mentor is left out of the student's suggestions. Only the blocker sees `blocked_by_me` |
| `unblockUser(id)` | `DELETE /blocks/{id}` | Student, mentor | Removes your own block |

### Admin (E6)

| Function | HTTP | What the mock does |
|---|---|---|
| `listReports(params)` | `GET /admin/reports` | Newest first, filtered by `status` |
| `resolveReport(id, input)` | `POST /admin/reports/{id}/resolve` | OPEN to RESOLVED with the action taken: `NONE`, `WARNING` or `SUSPENSION`. `SUSPENSION` also suspends the reported user if they are still active |
| `listUsers(params)` | `GET /admin/users` | Search by name (`q`), `role` and `account_status`; 20 per page. Each row has `hidden` and its count of `open_reports`. No emails |
| `suspendUser(id)` | `POST /admin/users/{id}/suspend` | ACTIVE students and mentors only. Cancels their pending requests, both sent and received, and suspends their ACTIVE and PAUSED mentorships (R10) |
| `reinstateUser(id)` | `POST /admin/users/{id}/reinstate` | SUSPENDED to ACTIVE. Their mentorships stay suspended until an admin reinstates each one |
| `hideProfile(id)` | `POST /admin/profiles/{id}/hide` | Mentors only. Hidden mentors drop out of search and suggestions (R5) |
| `unhideProfile(id)` | `POST /admin/profiles/{id}/unhide` | |
| `suspendMentorshipAsAdmin(id)` | `POST /admin/mentorships/{id}/suspend` | ACTIVE or PAUSED to SUSPENDED. Needs an open report on that mentorship or between its two people, or a suspended participant. Notifies both |
| `reinstateMentorshipAsAdmin(id)` | `POST /admin/mentorships/{id}/reinstate` | SUSPENDED to ACTIVE. Notifies both |
| `endMentorshipAsAdmin(id, reason)` | `POST /admin/mentorships/{id}/end` | SUSPENDED to ENDED, with a reason (5 to 300). Notifies both |
| `listAdminTags()` | `GET /admin/tags` | Every tag, including inactive ones, by type and then name |
| `createTag(input)` | `POST /admin/tags` | Type and name (2 to 40), unique within the type regardless of case |
| `updateTag(id, input)` | `PATCH /admin/tags/{id}` | Rename (still unique), or switch active on or off. An inactive tag stays on the profiles that already have it, but it can't be picked, and a profile save that still includes it is refused. Switching a merged tag back on makes it its own term again |
| `listTagDuplicates()` | `GET /admin/tags/duplicates` | Pairs of active tags of one type that may name the same thing, with the reason, a score and each tag's uses, the more used first; up to 50, strongest first. The demo has no text model, so only the spelling signals count ([tagDuplicates.ts](tagDuplicates.ts), [docs/TAGS.md](../../../docs/TAGS.md)) |
| `dismissTagDuplicate(tagIds)` | `POST /admin/tags/duplicates/dismissals` | Two tags are not the same: the pair leaves the list for good |
| `mergeTag(id, intoId)` | `POST /admin/tags/{id}/merge` | Moves the tag's profiles and request decisions to `intoId` (same type, active), switches it off and audits `MERGE`. A student who types its name later gets the kept tag |
| `getSettings()` | `GET /admin/settings` | The rule settings above |
| `updateSettings(input)` | `PUT /admin/settings` | Accepts any subset of the settings; see [Rule settings](#rule-settings) |
| `getAuditLog(params)` | `GET /admin/audit-log` | Newest first, filtered by `entity_type` and `entity_id`; 25 per page |

Every admin function returns 403 for any other role. The admin mentorship functions return only `mentorship_status` and `agreed_session_count`.

### Insights (admin)

`period` is `30d` (the last 30 days), `term` (the last 120 days) or `all` (the default). It filters by when a request was sent, or when feedback was given.

| Function | HTTP | Returns |
|---|---|---|
| `getFunnel(params)` | `GET /admin/insights/funnel` | Requests sent, accepted, mentorships with a first agreed session, mentorships with two or more agreed sessions, and the count of requests in each status |
| `getMentorLoad()` | `GET /admin/insights/mentor-load` | Each available mentor's places used, capacity and availability, fullest first, and the number of stale mentorships |
| `getResponseTimes(params)` | `GET /admin/insights/response-times` | Median days to accept or decline, and counts under 1 day, 1 to 3 days, 3 days or more, and expired with no reply |
| `getUnmetDemand(params)` | `GET /admin/insights/unmet-demand` | Pathway and domain tags that verified students chose but where no mentor with that tag has a free place, with the student count. Ignores `period`; it is always the current state |
| `getFeedbackInsights(params)` | `GET /admin/insights/feedback` | The number of ratings, the average and the count for each rating from 5 to 1, from both students and mentors |
| `getPerformance(params)` | `GET /admin/insights/performance` | Each verified, not-deactivated mentor and each such student with at least one mentorship, banded `HIGH`, `STEADY`, `LOW` or `NEW`, with the counts behind the band and plain-language `reasons`. Students also get their Progress Index. See below |
| `getActivity()` | `GET /admin/insights/activity` | Students who signed in on each of the last 30 days (each once a day), how many different students that is out of the active student accounts, and each of the last 12 weeks' sign-ups, verifications, requests and agreed sessions. Days are India time, weeks start on Monday, and it ignores the period (D-16) |
| `exportInsightsCsv(params)` | `GET /admin/insights/export` | All of the above as one CSV string with the columns `section,metric,value`; performance rows give each person's band, and students' Progress Index and flags. Text that a spreadsheet would run as a formula gets a leading `'` |

`getPerformance` reads counts and ratings only, never message, note, agenda or feedback-comment text (D-12). It uses the thresholds in [../utils/health.ts](../utils/health.ts), which the insights page also uses for its colours and legend. In the period, it counts requests by when they were sent, sessions by when they were due (only COMPLETED and MISSED ones), and ratings by when they were given. A rating average needs `rating_min_count` ratings (D-07), as everywhere else.

Every mock sign-in and sign-up saves a row in `sign_ins`, user and time only, as the backend does; a refused sign-in saves nothing. The seed adds 45 days of sign-ins for the active accounts, so the activity chart has a history in mock mode. Admins see only the counts (D-12, D-16).

- **Mentors:** `LOW` if students' average is under 3.5, or the mentor answered under 50% of requests before they expired (with at least 2 answered or expired). `HIGH` if the average is 4.5 or more and, once there are 2 or more, at least 80% were answered. `NEW` with neither an average nor 2 answered-or-expired requests. Otherwise `STEADY`.
- **Students:** banded by the Progress Index ([progress.ts](progress.ts), the same as the backend's `insights/progress.py`, explained in `docs/PROGRESS-INDEX.md`). It uses all of a student's history, whatever the period: attendance and the share of agreed sessions they proposed, as the centre of their Wilson intervals (a session only the mentor missed doesn't count), mentors' Bayesian-averaged rating (only from `rating_min_count` ratings), and weekly activity (sessions, messages counted but never read, and feedback; no sign-ins) against their usual, as an EWMA with a trend. Flags: an overdue session (Poisson, or 30 days while fewer than two have been held), a sustained drop (CUSUM), low attendance (under 0.60 from 4 due sessions) or a low rating; any flag is `LOW`. Otherwise 75+ is `HIGH`, 50 to 74 `STEADY` and under 50 `LOW`, once there are 4 due sessions, or at least one and a usable rating or 4 weeks of activity; before that `NEW`. With no session due yet the index is null. Each row's `progress` has the index, trend, flags and the four parts. `tests/fixtures/progress-cases.json` holds cases the backend's tests check too.
- Rows come highlighted bands first (`HIGH`, then `LOW`), then `STEADY`, then `NEW`. `students_without_mentorship` counts the verified students left out.

### Notifications

| Function | HTTP | What the mock does |
|---|---|---|
| `listNotifications()` | `GET /me/notifications` | Your notifications, newest first: `id`, `type`, `title`, `body`, `link`, `created_at`, `read_at` |
| `watchNotifications(onChange)` | `GET /me/notifications/stream` | Looks again every 30 seconds. The real backend sends an event when something is new. It's in `src/api/live.ts`, apart from the contract, because it's a stream and not a request |
| `markNotificationRead(id)` | `POST /me/notifications/{id}/read` | Your own notifications only (404 otherwise) |
| `markAllNotificationsRead()` | `POST /me/notifications/read-all` | Not in the API list yet (gap 2 in [frontend/README.md](../../README.md#notes-for-the-backend)) |

| Type | Sent to | When |
|---|---|---|
| `REQUEST_RECEIVED` | Mentor | A student sends a request |
| `REQUEST_ACCEPTED` | Student | The mentor accepts; links to the new mentorship |
| `REQUEST_DECLINED` | Student | The mentor declines (with any referral), or the request is cancelled because the mentor's account is no longer active |
| `REQUEST_EXPIRED` | Student | A request expires; links to search |
| `REQUEST_REMINDER` | Mentor | On days 3 and 6 of a pending request |
| `SESSION_PROPOSED` | The other participant | A session is proposed |
| `SESSION_CONFIRMED` | Both | A session is confirmed |
| `SESSION_DECLINED` | The proposer | A proposal is declined |
| `SESSION_CANCELLED` | The other participant | A proposal is withdrawn, or a booked session is cancelled |
| `FEEDBACK_OPEN` | Both | A session is marked completed |
| `MENTORSHIP_CHANGED` | The other participant; both when an admin suspends, reinstates or ends the mentorship itself | A participant pauses, resumes, completes or ends it; a participant is suspended or deactivates; an admin acts on it |
| `NEW_MESSAGE` | The other participant | A message is posted, with an 80-character preview |
| `ACCOUNT_VERIFIED` | The user | An admin verifies the account, or a new student is verified automatically (D-17) |
| `ACCOUNT_REJECTED` | The user | An admin rejects the account, with the reason |
| `INACTIVITY_NUDGE` | Both | A mentorship has been quiet for 30 days |

## Audit log

Every status change writes one audit row (R11) with the actor (`null` means the system), the entity, the action, the old and new status, and a reason where there is one. No function edits or deletes audit rows.

| Entity | Actions |
|---|---|
| `USER` | `REGISTER`, `VERIFY`, `REJECT`, `RESUBMIT`, `SUSPEND`, `REINSTATE`, `DEACTIVATE`, `HIDE`, `UNHIDE` |
| `MENTORING_REQUEST` | `CREATE`, `ACCEPT`, `DECLINE`, `WITHDRAW`, `EXPIRE`, `CANCEL` |
| `MENTORSHIP` | `CREATE`, `PAUSE`, `RESUME`, `COMPLETE`, `END`, `SUSPEND`, `REINSTATE` |
| `SESSION` | `PROPOSE`, `CONFIRM`, `DECLINE`, `CANCEL`, `COMPLETE`, `MISSED` |
| `REPORT` | `CREATE`, `RESOLVE` |
| `TAG` | `CREATE`, `RENAME`, `ACTIVATE`, `DEACTIVATE` |
| `SETTING` | `SET <key>`, with entity id 0 |

Profile edits, availability changes, messages, feedback and blocks aren't status changes, so they aren't audited.

## Tables

The database in [db.ts](db.ts) follows the entities in REQUIREMENTS-ANALYSIS.md §2: `users` (with verification and the `hidden` flag), `student_profiles`, `mentor_profiles` (with capacity and `accepting_requests`), `tags`, `requests`, `mentorships`, `messages`, `sessions`, `feedback`, `reports`, `blocks`, `notifications`, `audit` and `settings`. Values such as places used, availability, eligibility, ratings, match scores and the stale flag aren't stored; they are worked out on every call.

## Sample data

`createSeed()` in [seed.ts](seed.ts) builds the sample data from a fixed random seed, so every reset gives the same people, ids and story, with dates relative to the moment of the reset. Every person is generated: names are random combinations and no record describes a real person.

Sign in as anyone in the data by typing their email into the mock Google chooser. Emails follow a pattern:

- students: a roll number, `<yy>f2<6 digits>@ds.study.iitm.ac.in` (the demo students use `22f1000101` and `23f1000207`)
- mentors: `first.last@alumni.iitm.ac.in`
- the admin: `mentoring.admin@study.iitm.ac.in`

The log-in page has buttons for three of the six demo accounts in [frontend/README.md](../../README.md#demo-logins); the account chooser lists all of them.

| Data | Count |
|---|---|
| Users | 91: 1 admin; 30 mentors (24 active and verified, 1 hidden, 1 deactivated, 3 pending, 1 rejected); 60 students (44 active and verified, 1 suspended, 14 pending, 1 rejected) |
| Tags | 4 pathways, 10 domains (Blockchain is inactive), 12 skills |
| Requests | 39: 7 pending, 19 accepted, 5 declined, 4 expired, 2 withdrawn, 2 cancelled |
| Mentorships | 19: 9 active, 1 paused, 1 suspended, 7 completed, 1 ended |
| Sessions | 29: 22 completed, 1 scheduled, 3 proposed, 1 declined, 1 missed, 1 cancelled |
| Other | 7 messages, 33 feedback ratings, 4 reports (2 open), 10 notifications, 349 audit rows |

The people the demo story uses:

| Person | Role | Set up to show |
|---|---|---|
| Aarav Sen | Student (demo login) | Pending requests, an ongoing mentorship with Meera, a one-off with Vikram, sessions and feedback to give |
| Neha Bose | Student (demo login) | Waiting for verification |
| Karan Malhotra, Harsh Mehta | Student, mentor | Signed up without a pathway or domain yet, so not in the verification queue |
| Diya Reddy | Student | Rejected |
| Yash Mishra | Student | Suspended |
| Meera Iyer | Mentor (demo login) | 1 of 2 places used, two requests waiting, a session to confirm, 7 student ratings averaging 4.6, a three-step career path. Banded High |
| Vikram Rao | Mentor | 2 of 4 places used; Aarav's one-off call, where the first proposal was declined |
| Rohan Das | Mentor | Full (2 of 2), with one mentorship quiet for over 60 days (stale) |
| Ananya Pillai | Mentor | Full (3 of 3), with ratings. Banded High |
| Priya Sharma | Mentor | Two requests expired without a reply, so she is banded Needs support |
| Imran Qureshi | Mentor | 1 of 2 places used; the tests use him for a fresh one-off mentorship |
| Sana Kapoor | Mentor | A paused mentorship and only 2 ratings, so her average is hidden |
| Kunal Chopra | Mentor | A mentorship suspended while an admin reviews a report |
| Bhavna Desai | Mentor | Hidden from search |
| Farhan Ali | Mentor | Deactivated |
| Kabir Shah, Riya Thomas, Harsh Mehta | Mentors | Waiting for verification |
| Tarun Bhat | Mentor (demo login) | Rejected, so the edit-then-resubmit flow can be tried |

The named mentors have career paths of one to three steps; everyone else has one current step. One generated mentor gets three low ratings (average 2.0), and Rohan's mentee missed one of two sessions, so the performance insight has a mentor and a student to flag. The extra ratings are added at the end of the seed so the random draws before them stay the same.

The generated mentors leave out the Product management, Quantitative finance and Public policy domains on purpose, so the unmet-demand insight has rows to show.

## Tests

`npm test` runs [api.test.ts](../../tests/mocks/api.test.ts): 45 tests that call `mockApi` directly. Before each test, the clock and the database are reset.

| Group | Covers |
|---|---|
| One-off sessions (D-13) | Propose, decline, propose again, confirm, complete; no new proposal after a confirmation, even once that session is cancelled or missed; concurrent proposals and confirmations can't get past the allowance |
| Sessions need ACTIVE | Refused while paused; a proposal survives suspension and can be confirmed only after reinstatement; refused while a participant is suspended; refused on completed and ended mentorships |
| Participant safety | A student and a mentor can each report and block the other, and the admin sees the report |
| Verification retry (D-11) | Reject, edit, resubmit, for a student and for a mentor |
| Admin privacy (R7, R9, D-12) | The admin mentorship view has only status and agreed-session count; no response carries another user's email |
| Request rules | Pending limit (R1), question length (D-06), 30-day cooldown (D-03), capacity and another mentor's request (R3), expiry and accepting an expired request (D-02, R13), rating average hidden below 3 (D-07) |
| Mentor career path | Saved and shown newest first; kept when left out; end before start and more than 8 steps refused; a new mentor starts with their current role |
| Admin performance insights | Mentor bands and students' Progress Index on the seed, highlighted bands first, the index following students as weeks pass but not after their mentorship finishes, the period filter, admin-only, and no message, note, agenda or feedback text (D-12, R7) |
| Progress Index edge cases | Each demo student in [progressCases.ts](progressCases.ts) gets the index, band, trend and flags in `docs/PROGRESS-INDEX.md`, on every day of the week |
| Progress Index | The shared cases match the backend, and the formulas give the hand-worked numbers in `PROGRESS-TRACKING.md` |
| Sign-ins and activity (D-16) | Every sign-in and sign-up saved with who and when only, a refused one not saved, deleted at 90 days; each student counted once a day by the day in India; weekly counts from Monday; admin-only; the same counts in the CSV |

To write a test, sign in with the `as(email)` helper (mock Google sign-in), move time with `clock.advanceDays(n)`, and check failures by `status` and `code`, as the `expectApiError` helper does.

## Changing the mock

To add a function:

1. Add it to `Api` in [../api/contract.ts](../api/contract.ts).
2. Add the HTTP call to [../api/http.ts](../api/http.ts) and the handler to [api.ts](api.ts). TypeScript fails the build until both exist.
3. Add it to the export list in [../api/index.ts](../api/index.ts).

Inside a handler:

- Wrap the body in `handle()`.
- Check the caller with `requireRole`, and with `requireActiveAccount` and `requireVerified` where needed.
- Fail with `invalid`, `conflict`, `forbidden`, `notFound` or `fail`.
- Write an `audit()` row for every status change.
- `notify()` whoever should hear about it.
- Call `touch()` when the action counts as mentorship activity.
- Return a view built in [core.ts](core.ts), never a stored row.

If you change a row shape or the seed, bump `DB_VERSION` in [db.ts](db.ts) so browsers drop their old saved copy.

## Known differences from PRODUCT.md

These came up while writing this page and are not fixed yet:

1. **R2 and suspended mentorships.** PRODUCT.md says a student can't send a new request to, or be accepted by, a mentor they already have an ACTIVE, PAUSED or SUSPENDED mentorship with. The mock checks only ACTIVE and PAUSED, and `acceptRequest` doesn't check for an existing mentorship. So while a mentorship is suspended, the same pair can start a second one.
2. **Reinstating a mentorship ignores capacity.** PRODUCT.md allows SUSPENDED to ACTIVE only while the mentor is under capacity (R3). `reinstateMentorshipAsAdmin` doesn't check, so a mentor can end up over capacity. Nor does it check the student's ongoing limit (R4), which the backend does.
3. **Deactivating leaves suspended mentorships.** PRODUCT.md ends ACTIVE, PAUSED and SUSPENDED mentorships when a participant deactivates (R10). The mock ends only ACTIVE and PAUSED ones.

The four gaps between the UI and the API list are in [frontend/README.md](../../README.md#notes-for-the-backend).

## Limits

- The mock is for the demo and for tests. Its data lives in one browser, and nothing is shared between people or devices.
- The mock code ships in the build even with mocks off: the log-in page and the page footer import from `src/mocks`, and loading the module builds the seed in memory. Nothing is saved to local storage until a mock call runs.
- Times are compared as ISO strings in UTC. The UI formats them in the viewer's time zone.
