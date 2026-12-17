# Product Design: Student Mentoring & Career Support Platform

> **Status:** Draft for team review, 4 Nov 2026. Proposed by Samyabrata Roy (backend). Updated 4 Nov with team decisions D-10 to D-14.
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
| Student | IITM BS student (mentee) | Signs up with an IITM email; an admin verifies them (D-11), or, while an admin has automatic verification on, they're verified once their profile is filled in (D-17) |
| Mentor | Recent graduates and alumni only; current students can't mentor (D-10) | Applies; an admin verifies them (D-11) |
| Admin | Program team | Created by a setup script; never signs up |
| System | Scheduled background jobs | Expires requests, sends reminders, computes match scores, writes the audit log |

One account has exactly one role. Student access requires proof of ownership of the IITM email address through email verification or an equivalent verified identity control; a matching domain alone is insufficient.

### Permission matrix

✓ allowed · **Own** only their own records · — not allowed

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:af105f16c6158a9b48e5098e0d8113824b1aee752e88de8ee116d9ac90c8458c -->

| Action | Student | Mentor | Admin | Source / rule |
|---|---|---|---|---|
| **Profiles** | | | | |
| Write mentoring needs (pathways, decision, interests, skills) | Own | — | — | US-02 |
| Write mentor profile (expertise, capacity, availability) | — | Own | — | US-03, US-08 |
| View mentor profiles | Verified only | Own; other mentors' search cards only, if verified (D-15) | All | R5 |
| View student profiles | Own | Students who requested them, and own mentees (limited fields) | All | |
| Verify students and mentors; hide or suspend a profile | — | — | ✓ | D-11; course note, 22 Oct |
| **Discovery and requests** | | | | |
| Search mentors; see suggestions with reasons | ✓ | Search only, if verified, to refer a student; never themselves (D-15) | ✓ | US-01, US-10 |
| Send a structured request | ✓ | — | — | US-04; R1, R2, R6 |
| Withdraw a request | Own, while pending | — | — | |
| Accept, decline (with reason) or refer to another mentor | — | Own, while pending | — | US-05; R3 |
| Expire stale requests | — | — | — | System only (D-02) |
| **Mentorship** | | | | |
| Pause, resume, complete or end a mentorship | Own | Own | Suspend only | US-07 |
| Message thread | Own | Own | Counts only | US-06; R9 |
| Propose, confirm or decline a session; shared notes | Own | Own | Count of agreed sessions only | R9, R15 |
| Give feedback | Own | Own | — | R8 |
| See feedback | What they gave | Average only, after 3 ratings | All | D-07 |
| **Safety and admin** | | | | |
| Report or block a user | ✓ | ✓ | — | M1 Q-07 |
| Review reports; warn or suspend users | — | — | ✓ | |
| Manage tag lists (pathways, domains, skills) | — | — | ✓ | |
| Change rule settings | — | — | ✓ | D-09, D-17 |
| Insights dashboard and CSV export | — | Own stats | ✓ | US-09, US-11; course note, 22 Oct |
| View the audit log | — | — | Read-only | R11 |

For `GET /mentorships/{id}`, the admin response contains only `mentorship_status` and `agreed_session_count` (sessions with a non-null confirmed_at). No session records or other fields are returned: `meet_link`, `agenda`, `shared_notes` and all message content are omitted (R9, D-12).

<!-- /coderabbit-ai-generated:v1 -->

**Checking the role is not enough.** Every endpoint checks two things: the caller's role, and that the record belongs to the caller. Example: Mentor B accepting a request sent to Mentor A returns 403. Each of these checks becomes a test case in Milestone 3.

---

## 2. What the system stores

| Entity | What it is | Key fields | Belongs to |
|---|---|---|---|
| User | One account, one role | email, name, role, account_status, verification_status | — |
| StudentProfile | The student's situation | level, expected_graduation, pathways, interests, skills, is_hidden (default false) | User (1:1) |
| MentorProfile | What the mentor offers | graduation_year, current_role, organisation, pathways, expertise, experience, career path (up to 8 work or study steps), modes_offered, capacity, accepting_requests, is_hidden (default false) | User (1:1) |
| Tag | Admin-controlled vocabulary | type (pathway / domain / skill), name | Many-to-many with both profiles |
| MentoringRequest | A student asking one mentor | decision_type, already_tried, question, mode, status, expires_at, decline_reason | Student → Mentor |
| Mentorship | Created when a request is accepted | mode (one-off / ongoing), status, started_at, ended_at, end_reason | One accepted request |
| Message | Asynchronous thread, not live chat | sender, body, created_at | Mentorship |
| Session | One call, agreed by both participants | scheduled_at, meet_link, agenda, shared_notes, status, proposed_by, confirmed_at | Mentorship |
| Feedback | Rating after a session | rating (1–5), comment, given_by | Session (one per participant) |
| Report | A safety complaint, with no message content attached (D-12) | reason, status, admin_action | Reporter, reported user, optional mentorship |
| Block | One user blocking another | blocker, blocked, created_at | Two users |
| Notification | In-app alert | type, payload, read_at | User |
| AuditLog | Every status change | actor (user or SYSTEM), entity, entity_id, from_status, to_status, reason, created_at | Any entity |
| SignIn | One sign-in, kept for 90 days (D-16) | user, signed_in_at | User |
| Setting | Admin-editable rule values, and the automatic verification switch (D-17) | key, value | — |

**Design choices**

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ec511ce80a73df9c847f952ff55d3ad6bca8d45af9399b22f2b43e282f52de28 -->

- A one-off call is a mentorship with at most one agreed session, so both modes share one flow. Declined or cancelled unconfirmed proposals do not consume that allowance; proposal history is retained.
- Match scores are not stored. They are computed from tags when a student searches, so they never go stale.
- `accepting_requests` is an on/off field, not a status. Making it a status would multiply states ("verified-and-paused", "verified-and-full").
- Tags come from shared lists. Admins manage them, and students can add interests and skills (D-18). Added terms are put into one spelling first, so "ML" and "Machine Learning" don't become different skills.

<!-- /coderabbit-ai-generated:v1 -->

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
    SUSPENDED --> ACTIVE: admin, under the limits (R3, R4)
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
| SUSPENDED → ACTIVE | Admin | Mentor is under capacity (R3) and, for an ongoing mentorship, the student is under the ongoing limit (R4) |
| SUSPENDED → ENDED | Admin | — |

After COMPLETED or ENDED, the message thread stays readable but closed to new messages. To start again, the student sends a new request (answers M1 Q-05).

### Session

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:ed14750951e7ff7a86b7f21cee1f2af627bb96dfa66f65863d2017de5a350791 -->

A session can be proposed only while the mentorship is ACTIVE. A session is agreed only when the other participant confirms it (D-13). A one-off mentorship permits at most one agreed session: a fresh proposal is allowed only when no proposal is pending and no session has ever been confirmed. DECLINED and unconfirmed CANCELLED proposals remain terminal history rows and do not consume the allowance. Once confirmed, the allowance stays consumed even if that session is later cancelled or missed; confirmed_at is retained. Creation and confirmation check these conditions atomically.

When a mentorship becomes PAUSED, SUSPENDED, COMPLETED or ENDED, existing proposals remain PROPOSED but cannot be confirmed. Confirmation becomes available again only if the mentorship returns to ACTIVE; COMPLETED and ENDED are terminal. Both participants must also have ACTIVE accounts. This preserves pending proposals without creating a new session transition.

| From → To | Who | Only if | Also happens |
|---|---|---|---|
| (new) → PROPOSED | Either participant | Mentorship and both accounts are ACTIVE; for one-off, no pending proposal and no previously confirmed session | The other participant is notified |
| PROPOSED → SCHEDULED | The other participant | Mentorship and both accounts are ACTIVE; one-off allowance has not been consumed | Both participants are notified; counted as an agreed session in admin insights (D-13) |
| PROPOSED → DECLINED | The other participant | — | The proposer is notified |
| PROPOSED → CANCELLED | The proposer | — | — |
| SCHEDULED → COMPLETED | Either participant | The scheduled time has passed | Opens feedback for 14 days (D-07); for a one-off mentorship, System completes the mentorship |
| SCHEDULED → MISSED | Either participant | The scheduled time has passed | — |
| SCHEDULED → CANCELLED | Either participant | Before the scheduled time | The other participant is notified |

<!-- /coderabbit-ai-generated:v1 -->

### Account verification (students and mentors)

Until an account is VERIFIED, a student can't send requests and a mentor doesn't appear in search (R5, D-11).

After signing up, a new student or mentor goes straight to their profile. The account joins the admin's verification queue only once the profile has at least one pathway and one domain, the tags matching runs on, so admins never review an empty profile.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:f0d411f09154bc1d645e8e26edfbb2c7283d5e98cc1fa2a2f990c013935c7d0d -->

| From → To | Who | Only if |
|---|---|---|
| PENDING → VERIFIED | Admin | — |
| PENDING → REJECTED | Admin | A reason is given |
| REJECTED → PENDING | The user via /me/resubmit-verification | After saving a profile edit since rejection; clears rejection_reason and returns the account to the admin queue |

<!-- /coderabbit-ai-generated:v1 -->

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

| ID | Rule | Decision |
|---|---|---|
| R1 | A student has at most 3 pending requests. | D-01 |
| R2 | At most one pending request per student–mentor pair, and no new request or acceptance while they already have an ACTIVE, PAUSED or SUSPENDED mentorship. After a decline or expiry, the same mentor can't be requested again for 30 days. | D-03 |
| R3 | A mentor's ACTIVE plus PAUSED mentorships never exceed their capacity (1–5, default 2). | D-04 |
| R4 | A student has at most 2 ongoing mentorships. One-off calls don't count. | D-05 |
| R5 | Only verified mentors with active accounts can receive requests, and only verified students can send them. Search and suggestions exclude hidden profiles. Visible mentors who are full or not accepting still appear in search with a label, but the request button is disabled. | D-11 |
| R6 | A request needs a decision type, "what I've already tried", and a question of 50–600 characters. | D-06 |
| R7 | Contact details never leave the server. The message thread and session Meet links are the only channels. | |
| R8 | Feedback is one per participant per COMPLETED session, given within 14 days, and can't be edited. A mentor sees their average only once they have at least 3 ratings. | D-07 |
| R9 | Admins see counts and statuses, never the content of messages or notes, with no exceptions. | D-12 |
| R10 | Suspending a user cancels their pending requests and suspends their ACTIVE or PAUSED mentorships. Deactivating cancels their pending requests and ends their mentorships. | |
| R11 | Every status change writes one AuditLog row. Nobody can edit or delete AuditLog rows, including admins. | |
| R12 | A mentorship with no message or session for 30 days nudges both participants; at 60 days it is flagged as stale on the admin dashboard. It is never ended automatically. | D-08 |
| R13 | Any transition not listed in section 3 is refused with HTTP 409. Example: accepting an EXPIRED request. | |
| R14 | Every number in these rules is an admin-editable Setting, not a hard-coded constant. | D-09 |
| R15 | A session counts as agreed only when the other participant confirms it. Both participants are then notified, and admins see it only as a count. | D-13 |

R13 makes the test list finite: each row in section 3 needs one "allowed" test, and each combination that isn't listed needs one "refused" test.

---

## 5. Open questions for the client

| ID | Question | Answer or proposal | Status |
|---|---|---|---|
| OQ-1 | Who counts as a mentor: only graduates, or also Degree-level students with work experience? | Graduates only (D-10) | Team-agreed |
| OQ-2 | How are mentors verified? (M1 Q-01) | An admin verifies every mentor, and every student too (D-11) | Team-agreed |
| OQ-3 | Can a student have more than one ongoing mentor at a time? | We propose up to 2 (D-05) | Open: asking the TA |
| OQ-4 | Can a graduate's student account become a mentor account? | We propose an admin converts it after graduation, and the student history stays read-only | Open: asking the TA |
| OQ-5 | Are the numbers in D-01 to D-08 acceptable? | D-01, D-02, D-04 and D-07 agreed; D-03, D-05, D-06 and D-08 still proposed | Partly agreed: asking the TA |
| OQ-6 | What may admins see? (M1 Q-06) | Counts and statuses only, never message content (D-12) | Team-agreed |

---

## 6. Decision log

Every decision gets a row here. Code that implements a decision references its ID in a comment (for example `# D-01`), and Jira stories link to the IDs they depend on.

**Status:** Proposed → Team-agreed → Client-confirmed

| ID | Date | Decision | Why | Rejected | Status |
|---|---|---|---|---|---|
| D-01 | 2026-11-04 | At most 3 pending requests per student | If a mentor accepts about half the time (to be measured), 3 requests give an 88% chance of at least one acceptance; 5 give 97% but put 67% more load on mentors | 1; 5 or more | Team-agreed (4 Nov) |
| D-02 | 2026-11-04 | Requests expire after 7 days; the mentor is reminded on days 3 and 6 | Alumni reply when they have time (M1); a week always includes a weekend | 3 days; 14 days | Team-agreed (4 Nov) |
| D-03 | 2026-11-04 | After a decline or expiry, the same mentor can't be requested again for 30 days | Protects mentors from repeated requests | No block | Proposed |
| D-04 | 2026-11-04 | Mentor capacity is 1–5, default 2, and mentors change it from their own dashboard; ACTIVE and PAUSED mentorships both count | Mentor time is the scarcest resource, and most people keep the default | Default 3; default 5; no cap | Team-agreed (4 Nov) |
| D-05 | 2026-11-04 | At most 2 ongoing mentorships per student; one-off calls don't count | Fair share of scarce mentors | Unlimited; exactly 1 | Proposed |
| D-06 | 2026-11-04 | A request needs a decision type, "what I've already tried", and a 50–600 character question | Alumni find vague requests hard to answer (M1) | A single free-text box | Proposed |
| D-07 | 2026-11-04 | Feedback within 14 days of a session; a mentor sees their average only after 3 ratings | Students rate honestly only if they can't be identified | Showing individual ratings | Team-agreed (4 Nov) |
| D-08 | 2026-11-04 | No activity for 30 days: nudge both; 60 days: flag as stale for admins; never end automatically | Answers M1 Q-04 without surprising users | Auto-pause; auto-end | Proposed |
| D-09 | 2026-11-04 | Every number above is an admin-editable setting | These are estimates; the client must be able to tune them | Hard-coded constants | Proposed |
| D-10 | 2026-11-04 | Mentors are recent graduates and alumni only; current Degree students can't mentor | Answers OQ-1 | Degree students with work experience | Team-agreed (4 Nov) |
| D-11 | 2026-11-04 | An admin verifies every mentor and every student before they can receive or send requests | Keeps unverified accounts out of the mentoring flow. **Watch:** every student sign-up waits for an admin, so the queue can grow quickly | Auto-approving accounts with an IITM email | Team-agreed (4 Nov) |
| D-12 | 2026-11-04 | Admins see counts and statuses, never message or note content, with no exceptions | Privacy: students and mentors can speak freely. **Trade-off:** admins handling a report rely on the reporter's description alone | Showing messages attached to a safety report | Team-agreed (4 Nov) |
| D-13 | 2026-11-04 | A session needs both participants to agree; once it's agreed, both are notified and admins see it as a count | Avoids sessions booked by one side only, and gives admins an activity signal without seeing content | Sessions booked by one participant | Team-agreed (4 Nov) |
| D-14 | 2026-11-04 | The frontend is React 18 + TypeScript (strict), with Vite, React Router, TanStack Query and Tailwind CSS | Typed statuses catch mismatches with this design at build time, and Vite provides the `VITE_USE_MOCKS` switch for M2 | Vue 3 | Team-agreed (4 Nov) |
| D-15 | 2026-12-11 | Verified mentors can search mentors, to pick one to refer a student to. They see the same cards students see, never themselves, and never another mentor's full page or suggestions. Mentors who aren't verified can't search | A referral (US-05) needs a way to pick a mentor, and the cards hold nothing a student can't already see. Unverified mentors have no requests to refer, and stay out of the mentoring flow (D-11) | A referral-only endpoint listing a few mentors for one pending request; no picker, only a name in the decline note | Proposed |
| D-16 | 2026-12-12 | Every sign-in is saved as who and when, nothing else, and deleted after 90 days. Admins see counts only: how many students signed in on each of the last 30 days, and each week's sign-ups, verifications, requests and agreed sessions for the last 12 weeks. Days are India time | Admins need to see whether students use the platform (US-11), and `last_login_at` keeps only the latest sign-in, so it can't show a trend. Counts, never names, follow D-12, and 90 days is enough for a term's trend without keeping a long history of when people sign in | Only `last_login_at`; keeping sign-ins for good; listing who signed in | Proposed |
| D-17 | 2026-12-14 | An admin can switch on automatic verification for students. While it's on, a student who signs up is verified as soon as their profile has a pathway and a domain, without waiting in the queue. It's off by default. Students already in the queue when it's switched on, students an admin has rejected, and every mentor still wait for an admin. Amends D-11 | Answers the D-11 watch item: with every student sign-up waiting for an admin, the queue can grow quickly. A student signs in with their IITM Google Workspace account, which already shows they're a student, while a mentor's alumni status needs a person to check it. Each automatic verification is in the audit log, made by the system | Verifying mentors automatically too; verifying the whole queue at once when the switch goes on; on by default | Proposed |
| D-18 | 2026-12-15 | Students can add interests and skills to the shared lists from their profile, put into one spelling first. Pathways stay admin-only, and admins can rename or retire any tag. Suggestions also count related terms, including the mentor's job title, from a table the team maintains, and the reasons name the related pair | A fixed list can't cover every interest, and matching only identical tags misses good mentors: a student interested in Data science should see an AI engineer. A table keeps each match explainable (US-10). **Watch:** added terms show for everyone with no approval step | Admin approval for each new term; text embeddings or a language model; free text on each profile | Team-agreed (15 Dec) |
| D-19 | 2026-12-17 | Keyword search on Find a mentor matches any searched word and ranks the results by cosine similarity (TF-IDF) between the search and each mentor's profile: name, organisation, experience and career, with the role and tags counted twice. Common words such as "the" are ignored, and each card shows the match as a percentage. The tag filters and the other sort orders are unchanged | Teaching-assistant feedback: a keyword search should rank mentors by how closely their profile matches the same keywords. Requiring every word hid good mentors when one word was missing, and rare shared words now count more than common ones | Requiring every word (the old behaviour); text embeddings, which would replace the D-18 table | Proposed |
| D-20 | 2026-12-17 | The admin performance table scores each student against an ideal mentee, out of 100: attendance 40, mentor rating 30, feedback given 20, keeping going for 3 or more sessions 10. A measure counts only once it has happened, and the two biggest gaps are named. Students and mentors never see the score | Teaching-assistant feedback: mentee performance should be measured against an ideal. It uses counts and ratings only (D-12) | Ranking students against each other; showing students their score | Proposed |
| D-21 | 2026-12-17 | The tags section of each profile says what tags are for, with the matching weights: a shared pathway 3 points, an interest 2, a skill 1, related fields part of a point | Teaching-assistant feedback asked for the tags section to be justified, and people choose better tags when they know what they decide | Tag lists with no explanation | Proposed |
| D-22 | 2026-12-17 | Optional AI help on all three portals, through free-tier OpenAI-compatible providers (Groq first, Google Gemini as the backup). Each person gets 30 AI answers a day. AI only drafts, suggests or explains: a person reads and edits every draft, and nothing is sent, saved or changed until they do. Prompts never include email addresses and use first names only. Admin features read counts and statuses only, never messages, notes or feedback comments (D-07, D-12), and feedback comments are never summarised for the other person. With no AI key set, every AI button is hidden | Saves students, mentors and admins time on writing and reviewing, at no cost, without changing any rule | Paid models; AI that acts on its own; embedding search, which would replace the D-18 table | Proposed |
