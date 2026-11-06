# Requirements Analysis: Feasibility, Data Entities and API Capabilities

> **Jira:** CH090-48 · **Owner:** Samyabrata Roy (backend) · **Date:** 4 Nov 2026 · **Status:** Draft for team review
> **Built from:** problem statement Option 2, our Milestone 1 report, the course's 22 Oct note on administrator requirements, and [PRODUCT.md](PRODUCT.md) (roles, lifecycles, rules R1–R14, decisions D-01 to D-09).

## Contents

1. [Requirements feasibility note](#1-requirements-feasibility-note)
2. [Candidate data entities](#2-candidate-data-entities)
3. [Draft API capability list](#3-draft-api-capability-list)

---

## 1. Requirements feasibility note

**Scale:** Effort S = under 2 days for one person, M = 2–5 days, L = more than a week. Epics are E1–E7 in Jira; Sprint 1 = M3 (8–22 Nov), Sprint 2 = M4 (23 Nov – 6 Dec).

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:8e0c69dbee7d8b62f9e60ad30a09838403c5a45676d42299f878f61f63d0b30d -->

| # | Requirement | Source | Feasible? | Effort | How we'll do it, and the main risk | Epic, sprint |
|---|---|---|---|---|---|---|
| 1 | Students describe their mentoring needs | Brief; US-02 | Yes | S | Profile form using admin-managed tags | E2, S1 |
| 2 | Mentors publish what they can help with, and their availability | Brief; US-03, US-08 | Yes | S | Mentor profile, capacity and an on/off switch (D-04) | E2, S1 |
| 3 | Search and filter mentors | Brief; US-01 | Yes | S | Database filters on tags. **Risk:** few mentors means empty results, so we need seed data | E3, S1 |
| 4 | Suggested matches with reasons | Brief; US-10 | Yes, simplified | M | Weighted tag-overlap score worked out at search time; no machine learning. **Risk:** the weights are guesses, so always show the reasons and keep search available | E3, S1 |
| 5 | Structured requests: send, accept, decline, withdraw, expire | Brief; US-04, US-05 | Yes | M | Lifecycle in PRODUCT.md §3. Expiry needs a scheduled job | E4, S1 |
| 6 | Mentor verification by admins | Course note, 22 Oct | Yes, done by hand | S | Admin review queue. **Must be in Sprint 1:** only verified mentors can receive requests (R5), so E4 can't be tested end to end without it. Checking against real alumni records isn't feasible (we have no access), see OQ-2 | E1, S1 |
| 7 | At least two roles with their own permissions | Common expectations | Yes | M | Role check plus ownership check on every endpoint | E1, S1 |
| 8 | Manage mentoring relationships | Brief; US-07 | Yes | M | Mentorship lifecycle in PRODUCT.md §3 | E5, S2 |
| 9 | Communicate without sharing phone numbers | M1 research; US-06 | Yes, as a message thread | M | Stored messages, loaded when the page opens. **Real-time chat isn't feasible** in our time (live connections, moderation) | E5, S2 |
| 10 | Track mentoring activity | Brief | Yes | S | Sessions with Meet links; no calendar sync | E5, S2 |
| 11 | Participation insights for admins | Brief; US-09, US-11 | Yes | M | Counts and funnels from requests, mentorships and sessions | E6, S2 |
| 12 | Effectiveness insights (feedback analysis) | Brief; course note, 22 Oct | Partly | M | Ratings after sessions. **Risk:** few ratings per mentor, so averages only after 3 (D-07), and the demo needs seed data | E6, S2 |
| 13 | Profile management and safety reports for admins | Course note, 22 Oct; M1 Q-07 | Yes | M | Hide or suspend profiles; report queue with an action recorded | E6, S2 |
| 14 | APIs with validation, error handling and access control | Common expectations | Yes | M | One action endpoint per transition (section 3); Swagger YAML each sprint | All |
| 15 | Records and history | Common expectations | Yes | S | Append-only AuditLog written from Sprint 1 (R11) | E6, from S1 |
| 16 | Automated tests | Common expectations | Yes | M | pytest; one "allowed" and one "refused" test per transition (R13) | All |
| 17 | Security and data integrity | Common expectations | Yes, with care | M | Password hashing, input validation, no contact details in any response (R7). **Risk:** one user acting on another user's records, so write ownership tests | E1, S1 |
| 18 | Usable interface for three roles | Common expectations | Yes, if kept small | L | About 18 pages shared between two frontend people. **This is the biggest delivery risk** | All |
| 19 | Log in with an IITM Google account | Nice to have | Possible | M | Needs Google sign-in set up. Start with email and password restricted to IITM email domains, with proof of email ownership (email verification or an equivalent verified identity control) required before student access is granted | E1, later |
| 20 | Email notifications | Nice to have | Possible | M | Needs an email service. Start with in-app notifications | Later |

<!-- /coderabbit-ai-generated:v1 -->

### Technical constraints

| Constraint | Where it comes from | What it means for the design |
|---|---|---|
| Five part-time students; one primary backend and one primary frontend developer | Team roles on the portal | Keep scope to the core loop; second-preference roles take real tasks |
| Fixed sprint windows ending 22 Nov, 6 Dec and 20 Dec | Course timeline | Features that miss a sprint move, they don't stretch the sprint |
| Swagger-compatible YAML, pytest, frontend without the backend in M2 | Project statement | Frontend calls go through one API file with a mock-mode switch |
| No access to real IITM student or alumni data | Our situation | All demos and tests use generated seed data |
| Mentors don't want to share personal contact details | M1 research | R7 and R9 |
| Mentor time is scarce; replies are slow | M1 research | Capacity, expiry and reminders (D-02, D-04) |
| Cloud-hosted PostgreSQL (Neon or Supabase) is allowed | TA reply, 1 Nov | Tests run on a local SQLite file; the shared demo uses PostgreSQL |

### Technical decisions still open

Log each of these in the PRODUCT.md decision log once the team agrees:

- **Stack:** Python backend (Flask or FastAPI) with Vue or React. FastAPI would generate the Swagger spec automatically.
- **Login method:** session cookies or tokens.
- **Scheduled jobs:** a small periodic job for expiry, reminders and inactivity, plus a check whenever a request is read, so an expired request never shows as pending.
- **Hosting** for the backend and the demo database.

---

## 2. Candidate data entities

This is the detailed version of the table in PRODUCT.md §2, written for the M2 database design. If the two ever disagree, fix both in the same pull request.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:e13208d1b4ee7dc0a2f624d2c11f10af95f09cff1feaa6315c9ef52371a0df77 -->

```mermaid
erDiagram
    USER {
        int id PK
        string email UK "IITM domain for students"
        string name
        string password_hash
        string role "STUDENT, MENTOR or ADMIN"
        string account_status "ACTIVE, SUSPENDED or DEACTIVATED"
        datetime created_at
    }
    STUDENT_PROFILE {
        int user_id PK, FK
        string level "FOUNDATION, DIPLOMA or DEGREE"
        string expected_graduation
        text summary
        bool is_hidden "default false"
    }
    MENTOR_PROFILE {
        int user_id PK, FK
        int graduation_year
        string current_role
        string organisation
        text experience
        string modes_offered "ONE_OFF, ONGOING or BOTH"
        int capacity "1 to 5, default 2"
        bool accepting_requests
        bool is_hidden "default false"
        string verification_status "PENDING, VERIFIED or REJECTED"
        string rejection_reason
        int verified_by FK
        datetime verified_at
    }
    TAG {
        int id PK
        string type "PATHWAY, DOMAIN or SKILL"
        string name
        bool active
    }
    PROFILE_TAG {
        int user_id PK, FK
        int tag_id PK, FK
    }
    MENTORING_REQUEST {
        int id PK
        int student_id FK
        int mentor_id FK
        int decision_tag_id FK "a PATHWAY tag"
        text already_tried
        text question "50 to 600 characters"
        string mode "ONE_OFF or ONGOING"
        string status "PENDING, ACCEPTED, DECLINED, WITHDRAWN, EXPIRED or CANCELLED"
        string decline_reason
        int referred_mentor_id FK
        datetime created_at
        datetime expires_at
        datetime decided_at
    }
    MENTORSHIP {
        int id PK
        int request_id FK, UK
        int student_id FK
        int mentor_id FK
        string mode
        string status "ACTIVE, PAUSED, COMPLETED, ENDED or SUSPENDED"
        datetime started_at
        datetime ended_at
        string end_reason
        datetime last_activity_at
    }
    MESSAGE {
        int id PK
        int mentorship_id FK
        int sender_id FK
        text body
        datetime created_at
    }
    SESSION {
        int id PK
        int mentorship_id FK
        datetime scheduled_at
        string meet_link
        text agenda
        text shared_notes
        string status "SCHEDULED, COMPLETED, MISSED or CANCELLED"
        int created_by FK
    }
    FEEDBACK {
        int id PK
        int session_id FK
        int given_by FK
        int rating "1 to 5"
        text comment
        datetime created_at
    }
    REPORT {
        int id PK
        int reporter_id FK
        int reported_user_id FK
        int mentorship_id FK "optional"
        text reason
        string status "OPEN or RESOLVED"
        string admin_action "NONE, WARNING or SUSPENSION"
        int resolved_by FK
        datetime resolved_at
    }
    REPORT_MESSAGE {
        int report_id PK, FK
        int message_id PK, FK
    }
    BLOCK {
        int blocker_id PK, FK
        int blocked_id PK, FK
        datetime created_at
    }
    NOTIFICATION {
        int id PK
        int user_id FK
        string type
        json payload
        datetime created_at
        datetime read_at
    }
    AUDIT_LOG {
        int id PK
        int actor_id FK "empty means SYSTEM"
        string entity_type
        int entity_id
        string action
        string from_status
        string to_status
        string reason
        datetime created_at
    }
    SETTING {
        string key PK
        string value
        int updated_by FK
        datetime updated_at
    }

    USER ||--o| STUDENT_PROFILE : has
    USER ||--o| MENTOR_PROFILE : has
    USER ||--o{ PROFILE_TAG : "is tagged"
    TAG ||--o{ PROFILE_TAG : "tags"
    USER ||--o{ MENTORING_REQUEST : "sends or receives"
    TAG ||--o{ MENTORING_REQUEST : "decision type"
    MENTORING_REQUEST ||--o| MENTORSHIP : creates
    MENTORSHIP ||--o{ MESSAGE : has
    MENTORSHIP ||--o{ SESSION : has
    SESSION ||--o{ FEEDBACK : "gets at most 2"
    USER ||--o{ REPORT : files
    REPORT ||--o{ REPORT_MESSAGE : attaches
    MESSAGE ||--o{ REPORT_MESSAGE : "attached to"
    USER ||--o{ BLOCK : blocks
    USER ||--o{ NOTIFICATION : receives
    USER |o--o{ AUDIT_LOG : "acts in"
```

<!-- /coderabbit-ai-generated:v1 -->

**Gap found:** blocking a user is in the PRODUCT.md permission matrix, but **BLOCK** and **REPORT_MESSAGE** are missing from PRODUCT.md §2. Add them there too.

### Integrity constraints

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ef86529735c10ef954a9a68930e6aaf0c487a821b0fbe162f032c1c443b9ec60 -->

| Constraint | Enforced by | Why it matters |
|---|---|---|
| One PENDING request per student–mentor pair | Partial unique index on (student_id, mentor_id) where status = PENDING | R2. Works in both PostgreSQL and SQLite |
| One mentorship per accepted request | Unique request_id on MENTORSHIP | Stops an accept being processed twice |
| One feedback per participant per session | Unique (session_id, given_by) on FEEDBACK | R8 |
| Mentor capacity and the student's pending limit | Application code: serialize the pending-limit check and request insertion by student in one transaction (student profile row lock or equivalent isolation), including requests to different mentors. Serialize capacity checks and transitions into ACTIVE by mentor in one transaction (mentor profile row lock or equivalent isolation). Every capacity change must reject a proposed capacity below the combined count of existing ACTIVE and PAUSED mentorships (R3). Perform the count check and capacity update in the same transaction, using the same mentor profile row lock or equivalent isolation as transitions into ACTIVE | R1 and R3 can't be pure database constraints. Concurrent requests must not exceed R1; concurrent accepts or reinstatements must not exceed R3 |
| Student ongoing mentorship limit | Serialize the R4 count check and any write that can increase the student’s count of ongoing mentorships, including acceptance of ongoing requests, using the same student profile row lock or equivalent isolation. Recheck the count and configured limit after acquiring it, reject writes that would exceed the limit, and hold it through commit; one-off calls do not count | Prevents concurrent acceptances by different mentors from exceeding R4 |
| Request creation and acceptance respect existing mentorships | Both operations acquire the same student–mentor-pair lock or equivalent isolation before checking R2. Hold it through the existing-mentorship check and all writes: request insertion for creation; request acceptance and mentorship creation for acceptance. Recheck after acquiring the lock and commit atomically | Prevents a request from being inserted based on a stale check while acceptance creates an ACTIVE mentorship; preserves the ACTIVE, PAUSED and SUSPENDED restrictions in R2 |
| Request cooldown | Creation, decline and expiry acquire the same student–mentor-pair lock used by creation and acceptance, or equivalent isolation, and hold it through commit. Creation checks the 30-day cooldown (D-03) after acquiring the lock and before inserting the request; decline and expiry record the status change that starts the cooldown in the same transaction | Prevents a new request from bypassing R2 after a concurrent decline or expiry |
| Tags come only from the admin list | Foreign keys to TAG | Matching depends on everyone using the same vocabulary |
| Audit rows never change | No update or delete endpoints; optionally a database trigger | R11 |

<!-- /coderabbit-ai-generated:v1 -->

---

## 3. Draft API capability list

All paths start with `/api/v1`. "Own" means the record must belong to the caller. The last column links each capability to a rule, decision or M1 story. **New** marks a capability with no M1 story yet, which needs one in Jira.

### Conventions

- **Each status change is its own action endpoint**, for example `POST /requests/{id}/accept`, not a general "update status" call. Each transition then has one permission check and one pair of tests (R13).
- **Errors:** 400 invalid input · 401 not logged in · 403 wrong role or not the owner · 404 not found or not visible to the caller · 409 the action isn't allowed in the current status, or a limit is reached (R1–R4, R13). Every error body carries a machine-readable code, for example `PENDING_LIMIT`.
- Every list is paginated, and every action writes one AuditLog row.

### Accounts and roles (E1)

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f315f6a5804f74738ec3a78054220358cd0dca651364bb1a83e43f237105b6b4 -->

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| POST | /auth/register | Guest | Register with an IITM email; grant student access only after proof of email ownership via email verification or an equivalent verified identity control | New |
| POST | /auth/mentor-applications | Guest | Create a mentor account with a PENDING profile | New |
| POST | /auth/login | Guest | Log in | New |
| POST | /auth/logout | Any | Log out | New |
| GET | /me | Any | Current user and role | New |
| PATCH | /me | Any | Update name or password | New |
| POST | /me/deactivate | Student, mentor | Deactivate own account | R10 |
| GET | /admin/mentor-applications | Admin | List mentors awaiting verification | Course note |
| POST | /admin/mentors/{id}/verify | Admin | PENDING → VERIFIED | R5 |
| POST | /admin/mentors/{id}/reject | Admin | PENDING → REJECTED, with a reason | |

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:0ae49843abef8ca2b32632eb8f77142c8a8cdcdbb16bf9c85c38b42937c56814 -->

### Profiles (E2)

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| GET, PUT | /me/student-profile | Student | Read or update own mentoring needs and tags | US-02 |
| GET, PUT | /me/mentor-profile | Mentor | Read or update own mentor profile and tags | US-03 |
| POST | /me/mentor-profile/resubmit | Mentor, own | REJECTED → PENDING after editing own profile | New; mentor verification lifecycle |
| PATCH | /me/mentor-profile/availability | Mentor | Set capacity and accepting-requests | US-08; D-04 |
| GET | /students/{id} | Mentor (students who requested them, own mentees), admin | View a student profile, with limited fields for mentors | Permission matrix |
| GET | /tags | Any logged-in user | List active tags by type | |

<!-- /coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:0ab52d9b857872498cd6accdcd3a462206abb85041ccc864d07103c8dd0eb081 -->

### Discovery and matching (E3)

Both profile types persist `is_hidden` (default false). Admin hide/unhide actions set this field to true/false. Mentor search and suggestions exclude hidden profiles; visible profiles retain the R5 verification, active-account and availability behavior. Hiding does not change verification or account status.

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| GET | /mentors | Student, admin | Search and filter verified mentors by pathway, domain, skill and mode | US-01; R5 |
| GET | /mentors/{id} | Student, admin | View a mentor's profile, including whether they're full | US-01 |
| GET | /mentors/suggestions | Student | Ranked suggestions, each with its reasons | US-10 |

<!-- /coderabbit-ai-generated:v1 -->

### Mentoring requests (E4)

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| POST | /requests | Student | Send a structured request | US-04; R1, R2, R5, R6 |
| GET | /requests | Student (sent), mentor (received) | List own requests, filtered by status | US-04, US-05 |
| GET | /requests/{id} | The two participants, admin | View one request | |
| POST | /requests/{id}/accept | Mentor, own | PENDING → ACCEPTED and create the mentorship | US-05; R3 |
| POST | /requests/{id}/decline | Mentor, own | PENDING → DECLINED, with a reason and an optional referral | US-05; D-03 |
| POST | /requests/{id}/withdraw | Student, own | PENDING → WITHDRAWN | M1 Q-03 |
| — | Scheduled job | System | Expire requests after 7 days; send reminders on days 3 and 6 | D-02 |

### Mentorships, sessions and feedback (E5)

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| GET | /mentorships | Participants | List own mentorships, filtered by status | US-07 |
| GET | /mentorships/{id} | Participants; admin sees details without content | View one mentorship | US-07; R9 |
| POST | /mentorships/{id}/pause, /resume, /complete, /end | Participants, own | Lifecycle actions; end needs a reason | US-07 |
| GET, POST | /mentorships/{id}/messages | Participants, own | Read or post in the thread (closed once completed or ended) | US-06; R7 |
| GET, POST | /mentorships/{id}/sessions | Participants, own | List or schedule sessions (one only for one-off) | New |
| PATCH | /sessions/{id} | Participants, own | Edit agenda, Meet link or shared notes | New |
| POST | /sessions/{id}/complete, /missed, /cancel | Participants, own | Session lifecycle actions | New |
| POST | /sessions/{id}/feedback | Participants, own | Give a rating within 14 days of completion | New; R8, D-07 |
| GET | /me/feedback-summary | Mentor | Own average rating, shown only after 3 ratings | New; D-07 |
| — | Scheduled job | System | Nudge after 30 days without activity; flag after 60 | D-08 |

### Admin insights, safety and audit (E6)

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| POST | /reports | Student, mentor | Report a user, optionally attaching messages | New; M1 Q-07 |
| POST, DELETE | /blocks/{user_id} | Student, mentor | Block or unblock a user | New |
| GET | /admin/reports | Admin | List reports | New |
| POST | /admin/reports/{id}/resolve | Admin | OPEN → RESOLVED, with the action taken | New |
| POST | /admin/users/{id}/suspend, /reinstate | Admin | Account actions, with the knock-on effects in R10 | R10 |
| POST | /admin/mentorships/{id}/suspend, /reinstate, /end | Admin | Mentorship actions for an open report | |
| POST | /admin/profiles/{id}/hide, /unhide | Admin | Hide a profile from search | Course note |
| GET, POST, PATCH | /admin/tags | Admin | Manage the tag lists | |
| GET, PUT | /admin/settings | Admin | Read or change rule values | D-09 |
| GET | /admin/insights/funnel | Admin | Requests sent → accepted → first session → continued, for a date range | US-09, US-11 |
| GET | /admin/insights/mentor-load | Admin | Active mentorships per mentor against capacity | US-11 |
| GET | /admin/insights/response-times | Admin | Time from request to decision | US-11 |
| GET | /admin/insights/unmet-demand | Admin | Pathways students ask about that no mentor covers | US-11 |
| GET | /admin/insights/feedback | Admin | Rating distribution and averages | Course note |
| GET | /admin/insights/export | Admin | Download insights as CSV | US-11 |
| GET | /admin/audit-log | Admin | Read-only audit history, filtered by record and date | R11 |

### Notifications

| Method | Path | Who | What it does | Links |
|---|---|---|---|---|
| GET | /me/notifications | Any logged-in user | List own notifications | New |
| POST | /me/notifications/{id}/read | Any logged-in user, own | Mark one as read | New |

**What the "New" rows tell us:** 17 of the 53 capabilities above have no M1 user story behind them, mostly accounts, sessions, feedback, safety and notifications. They need stories in Jira before Sprint 1 planning on 8 Nov, or the M3 YAML won't be able to map them to user stories.
