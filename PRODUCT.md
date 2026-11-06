# Product Design: Student Mentoring & Career Support Platform

> **Status:** Draft for team review, 4 Nov 2026. Proposed by Samyabrata Roy (backend).
> **How to review:** comment on the pull request that adds this file. Decisions move from **Proposed** to **Team-agreed** after review, and to **Client-confirmed** after the TA (our client) signs off.
> **Built from:** problem statement Option 2, our Milestone 1 report (US-01 to US-11, Q-01 to Q-08), and the course's 22 Oct note on administrator requirements.

## Contents

1. [Roles and permissions](#1-roles-and-permissions)
2. [What the system stores](#2-what-the-system-stores)
3. [Lifecycles](#3-lifecycles)
4. [Rules that always hold](#4-rules-that-always-hold)
5. [Open questions for the client](#5-open-questions-for-the-client)
6. [Decision log](#6-decision-log)

---

## 1. Roles and permissions

| Role | Who | How they get the role |
|---|---|---|
| Guest | Anyone not logged in | Sees the landing, login and register pages only |
| Student | IITM BS student (mentee) | Signs up with an IITM email |
| Mentor | Alumni and recent graduates | Applies; an admin verifies them |
| Admin | Program team | Created by a setup script; never signs up |
| System | Scheduled background jobs | Expires requests, sends reminders, computes match scores, writes the audit log |

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:483eb1a88f2a8fca295979f90632211cce5b8a1aa599140595efdfb4e8f4540f -->

One account has exactly one role. Student access requires proof of ownership of the IITM email address through email verification or an equivalent verified identity control; a matching domain alone is insufficient.

<!-- /coderabbit-ai-generated:v1 -->

### Permission matrix

✓ allowed · **Own** only their own records · — not allowed

| Action | Student | Mentor | Admin | Source / rule |
|---|---|---|---|---|
| **Profiles** | | | | |
| Write mentoring needs (pathways, decision, interests, skills) | Own | — | — | US-02 |
| Write mentor profile (expertise, capacity, availability) | — | Own | — | US-03, US-08 |
| View mentor profiles | Verified only | Own | All | R5 |
| View student profiles | Own | Students who requested them, and own mentees (limited fields) | All | |
| Verify mentors; hide or suspend a profile | — | — | ✓ | Course note, 22 Oct |
| **Discovery and requests** | | | | |
| Search mentors; see suggestions with reasons | ✓ | — | ✓ | US-01, US-10 |
| Send a structured request | ✓ | — | — | US-04; R1, R2, R6 |
| Withdraw a request | Own, while pending | — | — | |
| Accept, decline (with reason) or refer to another mentor | — | Own, while pending | — | US-05; R3 |
| Expire stale requests | — | — | — | System only (D-02) |
| **Mentorship** | | | | |
| Pause, resume, complete or end a mentorship | Own | Own | Suspend only | US-07 |
| Message thread | Own | Own | Counts only | US-06; R9 |
| Schedule or log a session; shared notes | Own | Own | Sees that it happened, not what was said | R9 |
| Give feedback | Own | Own | — | R8 |
| See feedback | What they gave | Average only, after 3 ratings | All | D-07 |
| **Safety and admin** | | | | |
| Report or block a user | ✓ | ✓ | — | M1 Q-07 |
| Review reports; warn or suspend users | — | — | ✓ | |
| Manage tag lists (pathways, domains, skills) | — | — | ✓ | |
| Change rule settings | — | — | ✓ | D-09 |
| Insights dashboard and CSV export | — | Own stats | ✓ | US-09, US-11; course note, 22 Oct |
| View the audit log | — | — | Read-only | R11 |

**Checking the role is not enough.** Every endpoint checks two things: the caller's role, and that the record belongs to the caller. Example: Mentor B accepting a request sent to Mentor A returns 403. Each of these checks becomes a test case in Milestone 3.

---

## 2. What the system stores

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:66fa6a8d68370388fb4a03e4919d2044b061a3f6c0bfb323207e8f4f13e25756 -->

| Entity | What it is | Key fields | Belongs to |
|---|---|---|---|
| User | One account, one role | email, name, role, account_status | — |
| StudentProfile | The student's situation | level, expected_graduation, pathways, interests, skills, is_hidden (default false) | User (1:1) |
| MentorProfile | What the mentor offers | graduation_year, current_role, organisation, pathways, expertise, experience, modes_offered, capacity, accepting_requests, verification_status, is_hidden (default false) | User (1:1) |
| Tag | Admin-controlled vocabulary | type (pathway / domain / skill), name | Many-to-many with both profiles |
| MentoringRequest | A student asking one mentor | decision_type, already_tried, question, mode, status, expires_at, decline_reason | Student → Mentor |
| Mentorship | Created when a request is accepted | mode (one-off / ongoing), status, started_at, ended_at, end_reason | One accepted request |
| Message | Asynchronous thread, not live chat | sender, body, created_at | Mentorship |
| Session | One call | scheduled_at, meet_link, agenda, shared_notes, status | Mentorship |
| Feedback | Rating after a session | rating (1–5), comment, given_by | Session (one per participant) |
| Report | A safety complaint | reason, status, admin_action | Reporter, reported user, optional mentorship |
| Notification | In-app alert | type, payload, read_at | User |
| AuditLog | Every status change | actor (user or SYSTEM), entity, entity_id, from_status, to_status, reason, created_at | Any entity |
| Setting | Admin-editable rule values | key, value | — |

<!-- /coderabbit-ai-generated:v1 -->

**Design choices**

- A one-off call is a mentorship with exactly one session, so both modes share one flow instead of two systems.
- Match scores are not stored. They are computed from tags when a student searches, so they never go stale.
- `accepting_requests` is an on/off field, not a status. Making it a status would multiply states ("verified-and-paused", "verified-and-full").
- Tags come from admin-managed lists, not free text, so "ML" and "Machine Learning" don't become different skills.

---

## 3. Lifecycles

Any transition not listed in this section is refused (R13).

### MentoringRequest

```mermaid
stateDiagram-v2
    [*] --> PENDING: student sends
    PENDING --> ACCEPTED: mentor accepts
    PENDING --> DECLINED: mentor declines
    PENDING --> WITHDRAWN: student withdraws
    PENDING --> EXPIRED: system, after 7 days
    PENDING --> CANCELLED: system, a user is suspended or deactivated
    ACCEPTED --> [*]
    DECLINED --> [*]
    WITHDRAWN --> [*]
    EXPIRED --> [*]
    CANCELLED --> [*]
```

| From → To | Who | Only if | Also happens |
|---|---|---|---|
| PENDING → ACCEPTED | The mentor it was sent to | Mentor is verified and under capacity (R3) | Creates a Mentorship (ACTIVE) |
| PENDING → DECLINED | That mentor | A reason is chosen from a list | May suggest another mentor; 30-day block (D-03) |
| PENDING → WITHDRAWN | The student who sent it | — | — |
| PENDING → EXPIRED | System | 7 days without a reply (D-02) | Student is nudged to the next match; 30-day block (D-03) |
| PENDING → CANCELLED | System | Either user is suspended or deactivated | — |

Every status except PENDING is final. A mentor cannot undo an acceptance; ending things happens on the mentorship instead (answers M1 Q-03).

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:993a371501afb8d30c93e0b8c61bd3b127b3984c0a9bcae99cf0f60360427486 -->

### Mentorship

```mermaid
stateDiagram-v2
    [*] --> ACTIVE: request accepted
    ACTIVE --> PAUSED: either participant
    PAUSED --> ACTIVE: either participant
    ACTIVE --> COMPLETED: either participant, or system for one-off
    PAUSED --> COMPLETED: either participant
    ACTIVE --> ENDED: either participant, with reason
    PAUSED --> ENDED: either participant, with reason
    ACTIVE --> SUSPENDED: admin, open report
    PAUSED --> SUSPENDED: admin, open report
    SUSPENDED --> ACTIVE: admin, under capacity (R3)
    SUSPENDED --> ENDED: admin, or system on deactivation
    COMPLETED --> [*]
    ENDED --> [*]
```

| From → To | Who | Only if |
|---|---|---|
| ACTIVE → PAUSED, PAUSED → ACTIVE | Either participant | — |
| ACTIVE or PAUSED → COMPLETED | Either participant; System for a one-off mentorship once its session is COMPLETED | — |
| ACTIVE or PAUSED → ENDED | Either participant | A reason is given |
| ACTIVE, PAUSED or SUSPENDED → ENDED | System | A participant deactivates their account (R10) |
| ACTIVE or PAUSED → SUSPENDED | Admin | There is an open report, or a participant is suspended (R10) |
| SUSPENDED → ACTIVE | Admin | Mentor is under capacity (R3) |
| SUSPENDED → ENDED | Admin | — |

After COMPLETED or ENDED, the message thread stays readable but closed to new messages. To start again, the student sends a new request (answers M1 Q-05).

<!-- /coderabbit-ai-generated:v1 -->

### Session

A session can be created only while the mentorship is ACTIVE. A one-off mentorship allows exactly one session.

| From → To | Who | Only if | Also happens |
|---|---|---|---|
| SCHEDULED → COMPLETED | Either participant | The scheduled time has passed | Opens feedback for 14 days (D-07); for a one-off mentorship, System completes the mentorship |
| SCHEDULED → MISSED | Either participant | The scheduled time has passed | — |
| SCHEDULED → CANCELLED | Either participant | Before the scheduled time | — |

### Mentor verification

| From → To | Who | Only if |
|---|---|---|
| PENDING → VERIFIED | Admin | — |
| PENDING → REJECTED | Admin | A reason is given |
| REJECTED → PENDING | Mentor | After editing their profile |

### User account

| From → To | Who | Also happens |
|---|---|---|
| ACTIVE → SUSPENDED | Admin | R10 |
| SUSPENDED → ACTIVE | Admin | — |
| ACTIVE → DEACTIVATED | The user | R10 |

### Report

| From → To | Who | Only if |
|---|---|---|
| OPEN → RESOLVED | Admin | The action taken is recorded: none, warning or suspension |

---

## 4. Rules that always hold

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f8fc46960fae358be0d3a54fe8817b70593d38b9be1ce5caf479e3fbc60ccc43 -->

| ID | Rule | Decision |
|---|---|---|
| R1 | A student has at most 3 pending requests. | D-01 |
| R2 | At most one pending request per student–mentor pair, and no new request or acceptance while they already have an ACTIVE, PAUSED or SUSPENDED mentorship. After a decline or expiry, the same mentor can't be requested again for 30 days. | D-03 |
| R3 | A mentor's ACTIVE plus PAUSED mentorships never exceed their capacity (1–5, default 2). | D-04 |
| R4 | A student has at most 2 ongoing mentorships. One-off calls don't count. | D-05 |
| R5 | Only verified mentors with active accounts can receive requests. Search and suggestions exclude hidden profiles. Visible mentors who are full or not accepting still appear in search with a label, but the request button is disabled. | |
| R6 | A request needs a decision type, "what I've already tried", and a question of 50–600 characters. | D-06 |
| R7 | Contact details never leave the server. The message thread and session Meet links are the only channels. | |
| R8 | Feedback is one per participant per COMPLETED session, given within 14 days, and can't be edited. A mentor sees their average only once they have at least 3 ratings. | D-07 |
| R9 | Admins see counts and dates, never the content of messages or notes, except messages attached to a report, for that report only. | |
| R10 | Suspending a user cancels their pending requests and suspends their ACTIVE or PAUSED mentorships. Deactivating cancels their pending requests and ends their mentorships. | |
| R11 | Every status change writes one AuditLog row. Nobody can edit or delete AuditLog rows, including admins. | |
| R12 | A mentorship with no message or session for 30 days nudges both participants; at 60 days it is flagged as stale on the admin dashboard. It is never ended automatically. | D-08 |
| R13 | Any transition not listed in section 3 is refused with HTTP 409. Example: accepting an EXPIRED request. | |
| R14 | Every number in these rules is an admin-editable Setting, not a hard-coded constant. | D-09 |

<!-- /coderabbit-ai-generated:v1 -->

R13 makes the test list finite: each row in section 3 needs one "allowed" test, and each combination that isn't listed needs one "refused" test.

---

## 5. Open questions for the client

| ID | Question | Our proposal |
|---|---|---|
| OQ-1 | Who counts as a mentor: only graduates, or also Degree-level students with work experience? | Graduates only |
| OQ-2 | How are mentors verified? (M1 Q-01) | An admin checks each application against alumni records |
| OQ-3 | Can a student have more than one ongoing mentor at a time? | Up to 2 (D-05) |
| OQ-4 | Can a graduate's student account become a mentor account? | Yes: an admin converts it after graduation, and the student history stays read-only |
| OQ-5 | Are the numbers in D-01 to D-08 acceptable? | As proposed |
| OQ-6 | What may admins see? (M1 Q-06) | Counts and dates; content only for reported messages (R9) |

---

## 6. Decision log

Every decision gets a row here. Code that implements a decision references its ID in a comment (for example `# D-01`), and Jira stories link to the IDs they depend on.

**Status:** Proposed → Team-agreed → Client-confirmed

| ID | Date | Decision | Why | Rejected | Status |
|---|---|---|---|---|---|
| D-01 | 2026-11-04 | At most 3 pending requests per student | If a mentor accepts about half the time (to be measured), 3 requests give an 88% chance of at least one acceptance; 5 give 97% but put 67% more load on mentors | 1; 5 or more | Proposed |
| D-02 | 2026-11-04 | Requests expire after 7 days; the mentor is reminded on days 3 and 6 | Alumni reply when they have time (M1); a week always includes a weekend | 3 days; 14 days | Proposed |
| D-03 | 2026-11-04 | After a decline or expiry, the same mentor can't be requested again for 30 days | Protects mentors from repeated requests | No block | Proposed |
| D-04 | 2026-11-04 | Mentor capacity is 1–5, default 2; ACTIVE and PAUSED mentorships both count | Mentor time is the scarcest resource, and most people keep the default | Default 3; no cap | Proposed |
| D-05 | 2026-11-04 | At most 2 ongoing mentorships per student; one-off calls don't count | Fair share of scarce mentors | Unlimited; exactly 1 | Proposed |
| D-06 | 2026-11-04 | A request needs a decision type, "what I've already tried", and a 50–600 character question | Alumni find vague requests hard to answer (M1) | A single free-text box | Proposed |
| D-07 | 2026-11-04 | Feedback within 14 days of a session; a mentor sees their average only after 3 ratings | Students rate honestly only if they can't be identified | Showing individual ratings | Proposed |
| D-08 | 2026-11-04 | No activity for 30 days: nudge both; 60 days: flag as stale for admins; never end automatically | Answers M1 Q-04 without surprising users | Auto-pause; auto-end | Proposed |
| D-09 | 2026-11-04 | Every number above is an admin-editable setting | These are estimates; the client must be able to tune them | Hard-coded constants | Proposed |
