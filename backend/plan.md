# Backend plan: remaining phases

The backend implements the API the frontend already calls. `frontend/src/api/http.ts` fixes every path and method, and `frontend/src/mocks/README.md` documents the rules, error codes, audit actions and notifications. Where the mock and PRODUCT.md disagree, the backend follows PRODUCT.md (see [Decisions](#decisions-to-confirm)).

## Where we are

| Phase | Scope | Status |
|---|---|---|
| 0 | PostgreSQL, feature modules, `schema.sql`, clock, row locks, transitions, audit log, notifications, rule settings, deactivate | Merged (#12) |
| 1 | Profiles, tags, career path, availability, admin settings (E2) | Merged (#12) |
| 2 | Mentor search, a mentor's page, suggestions, pagination (E3) | Merged (#13) |
| 3 | Mentoring requests, the scheduled jobs, the `mentorships` table (E4) | Merged (#14) |
| 4 | Mentorships, messages, sessions and feedback (E5) | Done, on `mentorships-and-sessions` |
| 5 | Safety and admin: reports, blocks, users, suspension, audit log (E6) | Done, on `safety-and-admin` |
| 6 | Admin insights and CSV export (E6) | Done, on `admin-insights` |
| 7 | Seed data, migrations, deployment, frontend switch-over | Started: the seed command, the contract test and the walk-through are done. No deployment for now: it runs on localhost |

Phase 3 completed the Sprint 1 core loop: a verified student finds a mentor, sends a request, and the mentor accepts it, which starts a mentorship. With Phase 6, the backend answers every call the frontend makes.

## How each phase is built

Follow the steps in `README.md` ("Code layout"):

1. Create `app/modules/<area>/` with `constants.py` (table names, enums, limits, lifecycles, audit actions), `models.py`, `schemas.py` and `service.py`.
2. Register the models in `app/db/registry.py`, run `python -m app.db.schema`, and commit `schema.sql` with the change.
3. Put the routes in the module's `router.py` (and `admin_router.py` for `/admin`), keep them thin, and include them in `app/api/v1/router.py`. Tests go in `tests/<area>/`.

In a service, a status change follows the same steps every time:

1. Lock the row with `get_for_update`.
2. Check the change with `require_transition`, which refuses unlisted changes with 409.
3. Write `audit.record(...)` and `notify(...)` whoever should hear about it.
4. Commit once.

Read rule numbers from `get_rules(db)` on every call, never from constants.

Every phase adds tests for:

- **Transitions (R13):** one allowed and one refused test for each status change, and a refused test for each pair PRODUCT.md §3 doesn't list.
- **Ownership:** another pair's request, mentorship or session returns 404, not 403, so its existence isn't revealed.
- **Privacy:** no other user's email in any response (R7); admins see counts and statuses, never content (R9, D-12).
- **Time:** deadlines, through `clock.advance(days=...)` rather than sleeping.

## Placeholders

Earlier phases read facts about tables that didn't exist yet. Each placeholder returned the correct answer for a database without those tables, and the owning phase replaced its body. None are left.

Phase 3 filled in every placeholder that depends on requests or mentorships, because accepting a request already creates the mentorship:

- pending requests, cooldowns, mentorships and the ongoing count in `student_links`;
- `median_reply_days`;
- `places_used_by`, with R3's refusal of a capacity below the places in use;
- `_mentor_is_linked`;
- deactivation's knock-on effects (R10).

Phase 4 filled in `rating_summary`. Phase 5 filled in the blocks: `blocked_by`, `is_blocked_pair` and `student_links` in `discovery/links.py`.

---

## Phase 3: Mentoring requests (E4)

**Done.** This section describes what was built, for reference.

### Tables

- **`mentoring_requests`** (module `requests`):
  - `id`, `student_id`, `mentor_id`
  - `decision_tag_id` (an active PATHWAY tag), `already_tried`, `question`, `mode`
  - `status`, `decline_reason`, `decline_note`, `referred_mentor_id`
  - `created_at`, `expires_at`, `decided_at`, `reminders_sent`
  - A partial unique index on `(student_id, mentor_id) WHERE status = 'PENDING'` (R2).
- **`mentorships`**: created here because accepting a request starts one; its endpoints come in Phase 4.
  - `id`, `request_id` (unique, so an accept can't be processed twice), `student_id`, `mentor_id`
  - `mode`, `status`, `started_at`, `ended_at`, `end_reason`, `last_activity_at`, `nudged_at`

### Endpoints

| Endpoint | Who | Rules |
|---|---|---|
| `POST /requests` | Verified, active student | See [Creating a request](#creating-a-request) below. Expires after `request_expiry_days`. Notifies the mentor (`REQUEST_RECEIVED`) |
| `GET /requests` | Student, mentor | Sent (student) or received (mentor), newest first, `?status=` |
| `GET /requests/{id}` | Its student, its mentor, admin | Includes `mentorship_id` once accepted, and `can_request_again_at` after a decline or expiry |
| `POST /requests/{id}/accept` | The mentor it was sent to | See [Accepting a request](#accepting-a-request) below. Notifies the student (`REQUEST_ACCEPTED`) |
| `POST /requests/{id}/decline` | The mentor it was sent to | `reason` (`OUTSIDE_EXPERIENCE`, `NO_TIME`, `NOT_A_FIT`, `OTHER`), an optional note cut to 300 characters, and an optional `referred_mentor_id`, which must be another discoverable mentor (US-05). Starts the cooldown. Notifies the student, naming any referral |
| `POST /requests/{id}/withdraw` | Its student | PENDING → WITHDRAWN. No cooldown |

Status changes: PENDING → ACCEPTED, DECLINED, WITHDRAWN, EXPIRED (by the expiry job) or CANCELLED (when a participant is deactivated or suspended). Every other status is final.

#### Creating a request

1. Validate the input:
   - the decision is an active PATHWAY tag;
   - `already_tried` is 10 to 1000 characters;
   - the question is `question_min_chars` to `question_max_chars` (D-06);
   - the mode is one the mentor offers. If not, return 400 `VALIDATION` with `fields.mode = "not_offered"`.
2. Run `discovery.service.check_eligibility`, so the error code matches `request_eligibility`.
3. For an ONGOING request, also check the ongoing limit (`ONGOING_LIMIT`, R4).

#### Accepting a request

1. The request must be PENDING, and the mentor active and verified.
2. Refuse with `MENTOR_FULL` at capacity (R3).
3. Refuse an ongoing request with `ONGOING_LIMIT` when the student is at the limit (R4).
4. Refuse with `ALREADY_MENTORED` if the pair has an ACTIVE, PAUSED or SUSPENDED mentorship (R2).
5. Create an ACTIVE mentorship of the request's mode.

### Concurrency (REQUIREMENTS-ANALYSIS.md §2, integrity constraints)

- **Create:** lock the student's user row before counting pending requests (R1). Requests to different mentors must share this lock.
- **Accept:** lock the student, then the mentor profile. The capacity (R3), ongoing-limit (R4) and existing-mentorship (R2) checks and the inserts happen under those locks.
- **Lock order:** always the student before the mentor, to avoid deadlocks.
- **Test:** a student with `pending_request_limit - 1` pending requests sends two at once; exactly one succeeds.

### Scheduled jobs

`app/modules/requests/jobs.py` has a `sweep(db)` that does two things:

- **Expiry:** expires PENDING requests at `expires_at`. The audit row's actor is null (SYSTEM), and the student gets `REQUEST_EXPIRED`.
- **Reminders:** reminds the mentor on `reminder_first_day` and `reminder_second_day` (`REQUEST_REMINDER`, once each, tracked by `reminders_sent`).

The sweep runs in two places:

1. At the start of every request and mentor read, so an expired request never shows as pending.
2. In a background loop started in the app's lifespan, every few minutes.

Rows are taken with `FOR UPDATE SKIP LOCKED`, so overlapping sweeps don't do the same work twice.

### Filling in

- `student_links`: pending requests, `pending_count` and cooldowns. A cooldown ends `rerequest_cooldown_days` after a DECLINED or EXPIRED request's `decided_at`.
- `median_reply_days`: from ACCEPTED and DECLINED requests.
- `_mentor_is_linked`: the student sent this mentor a request, or they share a mentorship.
- `deactivate`: cancel the user's pending requests, sent and received (R10).

---

## Phase 4: Mentorships, messages, sessions and feedback (E5)

**Done.** This section describes what was built, for reference. Messages are in `modules/mentorships/`; sessions and feedback are in `modules/sessions/`.

### Tables

- `messages`: `mentorship_id`, `sender_id`, `body`, `created_at`.
- `sessions`: `mentorship_id`, `scheduled_at`, `duration_min`, `meet_link`, `agenda`, `shared_notes`, `status`, `proposed_by_id`, `confirmed_at`, `created_at`, `completed_at`.
- `feedback`: `session_id`, `given_by_id`, `rating`, `comment`, `created_at`. Unique on `(session_id, given_by_id)` (R8).

### Mentorships

| Endpoint | Rules |
|---|---|
| `GET /mentorships` | Your mentorships: active, paused, suspended, completed, ended, then by latest activity. `?status=` |
| `GET /mentorships/{id}` | A participant gets the full view. It adds `agreed_session_count`, `pending_proposals`, `next_session`, `one_off_used`, `blocked_by_me` and `is_stale`. An admin gets only `{mentorship_status, agreed_session_count}` on the same route (R9, D-12) |
| `POST /mentorships/{id}/pause`, `/resume`, `/complete`, `/end` | ACTIVE ⇄ PAUSED; ACTIVE or PAUSED → COMPLETED or ENDED. `end` needs a reason of 5 to 300 characters. Notifies the other participant (`MENTORSHIP_CHANGED`) |
| `GET`, `POST /mentorships/{id}/messages` | Oldest first. 1 to 2000 characters, while ACTIVE or PAUSED (otherwise `THREAD_CLOSED`), and not if either has blocked the other (`BLOCKED`). Notifies the other participant with an 80-character preview |

ACTIVE and PAUSED mentorships count against the mentor's capacity (R3); ongoing ones also count against the student's ongoing limit (R4).

### Sessions (D-13, R15)

| Endpoint | Rules |
|---|---|
| `GET`, `POST /mentorships/{id}/sessions` | A future time, 15 to 180 minutes, an agenda of 3 to 500 characters, and an optional `https://` link. The mentorship and both accounts must be ACTIVE (`NOT_ACTIVE`), with no block between the two (`BLOCKED`). For a one-off mentorship, refuse once a session has been confirmed (`ONE_OFF_USED`) or while a proposal is waiting (`PROPOSAL_PENDING`) |
| `POST /sessions/{id}/confirm` | Only the participant who didn't propose it. PROPOSED → SCHEDULED, which makes it an agreed session. The ACTIVE, block and one-off checks run again, and the proposed time must not have passed (`TOO_LATE`). Notifies both |
| `POST /sessions/{id}/decline` | Only the participant who didn't propose it. Notifies the proposer |
| `POST /sessions/{id}/cancel` | A proposal can be withdrawn by its proposer only; a booked session can be cancelled by either participant before it starts |
| `POST /sessions/{id}/complete` | SCHEDULED → COMPLETED, once its time has passed (`TOO_EARLY`). Opens feedback for `feedback_window_days`. Completes a one-off mentorship |
| `POST /sessions/{id}/missed` | SCHEDULED → MISSED, once its time has passed |
| `PATCH /sessions/{id}` | Agenda, meeting link, and shared notes (cut to 4000 characters), while ACTIVE or PAUSED |
| `POST /sessions/{id}/feedback` | A rating of 1 to 5 and a comment cut to 500 characters, for a COMPLETED session, once per person (`FEEDBACK_EXISTS`), within the window (`FEEDBACK_CLOSED`). Can't be edited |
| `GET /me/feedback-summary` | Mentors. Counts students' ratings only. The average stays `null` below `rating_min_count` (D-07) |

The one-off allowance:

- Lock the mentorship row when a session is proposed and when one is confirmed.
- Declined and withdrawn proposals don't use the allowance up.
- Once a session has been confirmed, the allowance stays used, even if that session is later cancelled or missed.

### Activity and the inactivity job (R12, D-08)

- Messages, session actions, resuming and an admin's reinstatement each update `last_activity_at`.
- The sweep nudges both participants once after `inactivity_nudge_days` without activity (`INACTIVITY_NUDGE`).
- `is_stale` (no activity for `stale_flag_days`) is worked out when read. Nothing ends automatically.

### Filling in

- `rating_summary`: students' ratings.
- The `mentorships` table, `places_used_by`, the ongoing count and deactivation's ending of mentorships already exist from Phase 3. Phase 4 adds the lifecycle endpoints and the inactivity job on top of them.

---

## Phase 5: Safety and admin (E6)

**Done.** This section describes what was built, for reference. Reports and blocks are in `modules/safety/`. The other admin routes are in the `admin_router.py` of the module they act on: `accounts`, `profiles`, `mentorships` and `audit`.

### Tables

- `reports`: `reporter_id`, `reported_user_id`, `mentorship_id`, `reason`, `status`, `admin_action`, `created_at`, `resolved_at`, `resolved_by_id`. Reports carry no message content (D-12).
- `blocks`: `blocker_id`, `blocked_id` (together the primary key), `created_at`.

### Endpoints

| Endpoint | Rules |
|---|---|
| `POST /reports` | A student or mentor reports another student or mentor (not themselves or an admin), 20 to 1000 characters. An optional `mentorship_id` must be their mentorship with that person |
| `POST`, `DELETE /blocks/{id}` | Not yourself or an admin. Blocking twice does nothing new. A block works both ways for requests, messages and sessions; only the blocker sees `blocked_by_me` |
| `GET /admin/reports` | Newest first, `?status=` |
| `POST /admin/reports/{id}/resolve` | OPEN → RESOLVED with `NONE`, `WARNING` or `SUSPENSION`. `SUSPENSION` also suspends the reported user if they're still active. `WARNING` is only recorded: there is no notification for it |
| `GET /admin/users` | Search by name, role and account status, 20 per page. Each row has `hidden` and its count of `open_reports`. No emails |
| `POST /admin/users/{id}/suspend` | ACTIVE students and mentors only. Cancels their pending requests, sent and received, and suspends their ACTIVE and PAUSED mentorships (R10) |
| `POST /admin/users/{id}/reinstate` | SUSPENDED → ACTIVE. Their mentorships stay suspended until an admin reinstates each one |
| `POST /admin/profiles/{id}/hide`, `/unhide` | Mentors only. Hidden mentors drop out of search and suggestions (R5). Hiding a hidden mentor changes nothing and writes no audit row |
| `POST /admin/mentorships/{id}/suspend` | ACTIVE or PAUSED → SUSPENDED. Needs an open report on that mentorship or between its two people, or a suspended participant |
| `POST /admin/mentorships/{id}/reinstate` | SUSPENDED → ACTIVE, only while the mentor is under capacity (R3, `MENTOR_FULL`) and, for an ongoing one, the student is under the ongoing limit (R4, `ONGOING_LIMIT`). The mock checks neither |
| `POST /admin/mentorships/{id}/end` | SUSPENDED → ENDED, with a reason |
| `GET /admin/audit-log` | Newest first, `?entity_type=` and `?entity_id=`, 25 per page. Read-only (R11) |

R2: a SUSPENDED mentorship also stops a new request or acceptance for the pair. The mock checks only ACTIVE and PAUSED.

### Concurrency

Suspending locks the user, then changes their requests and mentorships and tells the other people. Anything that takes those locks in another order could deadlock with it, so:

- **Suspending or deactivating a mentor** first holds the rows of the students who have a pending request or an open mentorship with them (`accounts.service.lock_leaving`): students before mentors, as when accepting.
- **Sending a request** holds the mentor's row and checks them again, so a request can't reach a mentor who was suspended a moment earlier. **Withdrawing** holds the student's row first.
- **The scheduled jobs** hold the people before the requests and mentorships, and pass over anyone who is locked. The next run picks those up.
- **Reinstating a mentorship** takes the same locks as accepting a request, so the two can't both take a mentor's last place.

---

## Phase 6: Insights (E6)

Admins only. `period` is `30d`, `term` (the last 120 days) or `all` (the default). Insights read counts and ratings, never message, note, agenda or feedback-comment text (D-12).

| Endpoint | Returns |
|---|---|
| `GET /admin/insights/funnel` | Requests sent and accepted, mentorships with a first agreed session, mentorships with two or more, and the count of requests in each status |
| `GET /admin/insights/mentor-load` | Each available mentor's places used, capacity and availability, fullest first, and the number of stale mentorships |
| `GET /admin/insights/response-times` | Median days to accept or decline, and counts under 1 day, 1 to 3 days, 3 or more, and expired with no reply |
| `GET /admin/insights/unmet-demand` | Pathway and domain tags verified students chose where no mentor with that tag has a free place. Ignores `period` |
| `GET /admin/insights/feedback` | The number of ratings, the average, and the count for each rating from 5 to 1 |
| `GET /admin/insights/performance` | Mentors and students banded `HIGH`, `STEADY`, `LOW` or `NEW`, with the counts and plain-language reasons. The thresholds match `frontend/src/utils/health.ts`, so the page's legend stays true |
| `GET /admin/insights/activity` | Students who signed in on each of the last 30 days (each once a day), how many different students that is out of the active student accounts, and each of the last 12 weeks' sign-ups, verifications, requests and agreed sessions. Days are India time and weeks start on Monday. Ignores `period` (D-16) |
| `GET /admin/insights/export` | All of the above as one CSV (`section,metric,value`), as `text/csv` |

Tests: the bands at the edges of each threshold, that the thresholds match the frontend's, the period filter, admin-only access, and no content text in any response.

The activity counts come from the `sign_ins` table: one row, user and time, for every sign-in and sign-up, written next to `last_login_at`. A refused sign-in writes nothing. The scheduled job deletes rows older than 90 days (D-16).

The CSV differs from the mock's first version in two ways, and the mock now does the same: places used are written `1 of 2`, because a spreadsheet reads `1/2` as a date, and a name that a spreadsheet would run as a formula gets a leading `'`.

---

## Phase 7: Seed data, migrations, deployment and switch-over

- **Seed data (done):** the same people and story the frontend was built against, in PostgreSQL.
  - `npm run export:mock-data` writes the mock's data as JSON, and `python -m app.seed` loads it next to what's there. `--reset` starts again, keeping accounts made through Google. See `README.md`, "The demo people in PostgreSQL".
  - Dates move forward by the days since the export.
  - The demo logins in `frontend/README.md` sign in through `DEV_FAKE_GOOGLE`.
- **Migrations:** switch from `create_all` to Alembic before the shared demo database holds data worth keeping, with the first migration matching `schema.sql`.
- **Deployment (not for now; the app runs on localhost):**
  - Neon or Supabase for PostgreSQL (TA reply, 1 Nov), and a host for the API.
  - Meet the production checklist in `README.md`.
  - Set up the Google OAuth client and real `ADMIN_EMAILS`.
- **API spec:** export the OpenAPI document as Swagger-compatible YAML each sprint, as the project statement asks.
- **Contract test (done):** `tests/test_openapi.py` checks that every call in `frontend/src/api/http.ts` has a route.
- **Switch-over:**
  - Done on 7 Dec: the main journey in the browser against the real backend, from sign-up to feedback, with the admin pages, and the rules in PRODUCT.md §1, §3 and §4 over HTTP. The one difference from PRODUCT.md was decision 3 below: mentors can list mentors. PRODUCT.md now records it as D-15 (Proposed), limited to verified mentors.
  - Fix the mock's three known differences from PRODUCT.md, so tests on both sides agree.

---

## Cosine similarity for mentor suggestions (US-10)

**Implemented in the API and frontend mock.** Weighted cosine similarity ranks up to three mentors shown in **Suggested for you** (`GET /api/v1/mentors/suggestions`). The staging comparison and pilot review are pending.

### Scoring

Use the current database tag IDs as vector dimensions. Each active tag attached to a profile contributes a weight of 3 for a pathway, 2 for a domain or 1 for a skill. Deduplicate IDs. Define `weight(tags)` as the sum of those weights.

```text
similarity = weight(student_tags ∩ mentor_tags)
             / sqrt(weight(student_tags) × weight(mentor_tags))
```

This is cosine similarity with each present tag's vector coordinate set to the square root of its weight. The result ranges from 0 to 1. An empty tag set, or a pair with nothing shared or related (see [Semantic matching](#semantic-matching-d-18)), scores 0 and produces no suggestion. For example, if a student picks one pathway, domain and skill, a mentor with exactly those tags scores `1.0`. A mentor with those three plus two additional domains scores `6 / sqrt(6 × 10) ≈ 0.775`. Compare both cases during the pilot because mentors with broader profiles can still be relevant.

### Implementation

1. In [discovery/service.py](app/modules/discovery/service.py), reuse `MATCH_WEIGHTS` and the batched profile tag lookup. Build the student's active tag set and total weight once, then calculate each eligible mentor's score from their active tags. Compute from the existing database rows on every request so profile edits and admin-created tags take effect on the next fresh read. Renames preserve tag identity. Retired tags drop out of both scoring and suggestions' reasons.
2. Apply the existing eligibility checks before ranking. Candidates must be verified, active and visible mentors who are accepting requests and have capacity. Exclude mentors who have a pending request, an existing mentorship, a cooldown or a block with the student. Sort by descending cosine similarity, then descending weighted active overlap, then lowercase name and mentor ID. Return up to three positive matches.
3. Keep the response's integer `score` field and fill it with the weighted overlap of active tags. Use the order of the returned array to convey the cosine ranking. Build up to four reasons from active shared tags, using the existing reason wording. Keep the directory's `best` sort on its current overlap scoring for this rollout.
4. Mirror the rules in the [frontend mock API](../frontend/src/mocks/api.ts). Document the ranking and `score` semantics in the route docstring and [mock API guide](../frontend/src/mocks/README.md). Regenerate `openapi.yaml` after updating the route description.

### Verification and rollout

- Extend the backend and frontend mock tests with the same example in which equal overlap gives different cosine scores. Cover empty and disjoint profiles, tie order, the top-three limit, and reasons that name only active shared tags. [Backend discovery tests](tests/discovery/test_discovery.py), [frontend mock tests](../frontend/tests/mocks/api.test.ts)
- Create a tag through the admin API and assign it to a student and mentor whose other tags do not overlap. Verify that the mentor appears in suggestions, the reason uses the new name after a rename, and the mentor drops out after deactivation. Exercise existing exclusions for hidden, unverified, full and blocked mentors, mentors who have stopped accepting requests, and mentors with pending requests, mentorships or cooldowns.
- In staging, run both rankings over representative profiles. Compare top-three relevance and the share of students with a suggestion by pathway, paying particular attention to students with few tags and mentors with broad profiles. During the pilot, track how often a request sent to a suggested mentor leads to a first agreed session. Keep the prior overlap ranking available for rollback until the pilot review.

### Semantic matching (D-18)

**Implemented in the API and frontend mock.** Tag IDs alone can't see that a student interested in Data science and an AI engineer belong together. Related terms now count for part of a shared tag:

- [related_fields.json](app/modules/discovery/related_fields.json) groups tag names and job titles into 14 fields (data science, AI, analytics, software and so on) and lists which fields are close, from 0.5 to 0.8. Two different terms in the same field count 0.8.
- [semantics.py](app/modules/discovery/semantics.py) first takes the shared tags, then pairs each remaining student interest or skill with at most one of the mentor's, closest first. A pair adds `closeness × sqrt(student weight × mentor weight)` to the top of the formula above. With no related terms the result is exactly the cosine above, and it never goes over 1.
- The mentor's job title counts as one more interest (weight 2), but only when that raises the score, so a title never counts against a mentor.
- Pathways match only when they're the same.
- `score` stays the overlap of shared tags, so it's 0 for a mentor who is only related. Each related pair gives a reason, such as "Related: Data science and AI engineer".

A table was chosen over text embeddings because every match can be explained and corrected in review, it needs no model download or outside service, and results don't change between runs. **Limit:** a term that isn't in the table matches only the same tag. During the pilot, review the terms students add and put the common ones in the table. Reconsider embeddings if that list keeps growing.

### Interests and skills students add (D-18)

**Implemented in the API, the student profile page and the mock.** `POST /api/v1/tags` takes an interest or skill, never a pathway. [terms.py](app/modules/tags/terms.py) gives it one name: spaces tidied, the last word made singular, common abbreviations expanded and usual capitals applied, so "ML" and "machine learning" are one tag. A term that matches an existing tag reuses it, and one that matches a retired tag is refused. New tags show for everyone at once, are in the audit log under the student, and can be renamed or retired in Admin → Tags.

The two word lists, `related_fields.json` and `terms.json`, have identical copies in `frontend/src/mocks/`. Backend tests fail if they differ.

---

## Decisions to confirm

| # | Decision | Proposal | Status |
|---|---|---|---|
| 1 | Run tests on PostgreSQL, not SQLite | Yes, so the locks and the audit trigger are tested on the demo's database | Needs a PRODUCT.md decision log entry |
| 2 | When the mock and PRODUCT.md disagree | Follow PRODUCT.md. Built in Phase 3: refusing a capacity below the places in use; counting SUSPENDED in R2 when sending and accepting; deactivation ending SUSPENDED mentorships. Built in Phase 5: the capacity check on reinstatement | Proposed |
| 3 | Mentors listing mentors to refer a student (gap 1) | Allowed for verified mentors only, leaving out the caller; `NOT_VERIFIED` for other mentors, in the backend and the mock (built in Phase 2, limited in #30) | Proposed; D-15 in PRODUCT.md |
| 4 | Rule values in the UI's copy (gap 3) | A small read-only `GET /rules` for any logged-in user | Proposed |
| 5 | Running the scheduled jobs | The sweep on reads plus a background loop in the API process; a separate worker only if the API runs more than one process | Proposed |
| 6 | Reinstating an ongoing mentorship when the student is already at the ongoing limit | Refuse it with `ONGOING_LIMIT`, as when sending or accepting an ongoing request: R4 is a rule that always holds (built in Phase 5) | Agreed; in PRODUCT.md §3 |
