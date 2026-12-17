# Frontend Design Brief (Milestone 2)

> **Jira:** CH090-54 (Sayantan, with Anubrata on the admin pages) · **Date:** 4 Nov 2026 · **Due:** 7 Nov
> **Source of truth:** [PRODUCT.md](../PRODUCT.md) for roles, statuses and rules; [REQUIREMENTS-ANALYSIS.md](../REQUIREMENTS-ANALYSIS.md) §3 for the API list the mock layer copies.

## What Milestone 2 asks for

No backend. The project statement says: *"If you are using a framework like Vue.js or React.js, the pages should be connected and redirection implemented. Submit the frontend folder without integration with backend APIs, and provide a README file to run the frontend code."*

So for M2 we need:
1. Most of the pages, connected to each other, with working navigation.
2. All data from **mock data**, never real people.
3. A README with install and run steps.

To avoid redoing the frontend in Sprint 1, all data goes through **one API module with a mock switch** (`VITE_USE_MOCKS=true`). In M2 the switch is on. In Sprint 1 we turn it off, and the same screens talk to the real backend.

## Tools

- **Visual design:** Google Stitch or Claude Design.
- **The app itself:** React 18 + TypeScript, built by the team (D-14).

AI design tools produce screens, not a working app with routing and mock data, so the team still assembles the app. Note in the M2 report which tool produced which screens.

**Stack (D-14):** React 18 + TypeScript in strict mode, with Vite, React Router, TanStack Query and Tailwind CSS. Every status is a TypeScript string union taken from PRODUCT.md §3, so a status the design doesn't allow fails to compile.

## Pages, in build order

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:30444f2a69dd2955dfec96e976f1767f94f86d1a8b37d989a96b5b08a02a4c66 -->

| Priority | Route | Page | Role |
|---|---|---|---|
| P0 | `/login` | Log in with Google; in mock mode the account chooser lists the demo people | Guest |
| P0 | `/register` | Student sign-up (IITM email) | Guest |
| P0 | `/pending` | "Your account is waiting for admin verification" (D-11) | Student, mentor |
| P0 | `/student` | Student dashboard: pending requests, active mentorships, upcoming sessions | Student |
| P0 | `/mentors` | Search and filter mentors, plus suggested mentors with reasons | Student |
| P0 | `/mentors/:id` | Mentor profile and the structured request form | Student |
| P0 | `/student/requests` | My requests, with statuses and expiry countdown | Student |
| P0 | `/mentor/requests` | Request inbox: accept, decline with reason, refer | Mentor |
| P0 | `/mentorships/:id` | Mentorship: message thread, sessions (propose, confirm, decline, cancel, complete, mark missed), feedback; report the other participant and block/unblock them | Student, mentor |
| P1 | `/student/profile` | Mentoring needs, pathways, interests, skills | Student |
| P1 | `/mentor` | Mentor dashboard: load against capacity, upcoming sessions, average rating | Mentor |
| P1 | `/mentor/profile` | Mentor profile, capacity (1–5, default 2) and accepting-requests switch (D-04) | Mentor |
| P1 | `/admin` | Insights: funnel, mentor load, response times, unmet demand, feedback | Admin |
| P1 | `/admin/verification` | Queue of students and mentors awaiting verification: verify or reject | Admin |
| P2 | `/apply` | Mentor application (graduates only, D-10) | Guest |
| P2 | `/` | Landing page | Guest |
| P2 | `/notifications` | Notification list | Any logged-in user |
| P2 | `/admin/users` | Users: hide, suspend, reinstate | Admin |
| P2 | `/admin/reports` | Safety reports: resolve with an action | Admin |
| P2 | `/admin/tags` | Manage pathway, domain and skill tags, and merge possible duplicates | Admin |
| P2 | `/admin/settings` | Rule values (D-09) | Admin |
| P2 | `/admin/audit-log` | Read-only status history | Admin |

<!-- /coderabbit-ai-generated:v1 -->

UI pages are worth 20 of the 60 M2 peer-review marks. Finish **all P0 pages** before starting P1.

## States every screen must show

These come from PRODUCT.md §3 and §4. If a screen can't show one of these, the backend will later return a state the UI can't display.

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:d2db2bc7b37ab815be308c71317b42d6b469a563ca9c4d9a55691d4f771ae9a6 -->

- **Request:** PENDING (with "expires in N days"), ACCEPTED, DECLINED (with the reason), WITHDRAWN, EXPIRED, CANCELLED.
- **Request form:** decision type (a pathway from a dropdown), "What I've already tried", a question of 50–600 characters with a live counter, and the mode (one-off call or ongoing). Disable sending when the student already has 3 pending requests, and say why (D-01, D-06).
- **Mentor card:** verified mentors only. Show a "Full" or "Not accepting requests" label, with the request button disabled and the reason shown (R5).
- **Mentorship:** ACTIVE, PAUSED, COMPLETED, ENDED, SUSPENDED. The thread is read-only once COMPLETED or ENDED.

- **Session:** PROPOSED only while the mentorship and both accounts are ACTIVE (the other participant sees Confirm and Decline), SCHEDULED, DECLINED, COMPLETED (feedback form open for 14 days), MISSED, CANCELLED (D-13). Disable Confirm while the mentorship or either account is non-ACTIVE; retain pending proposals until resumption. Allow the proposer to cancel a PROPOSED session; for SCHEDULED sessions, either participant may cancel before the scheduled time or mark complete or missed after it. For one-off, re-enable Propose after decline or unconfirmed cancellation only when ACTIVE with no pending proposal and no previously confirmed session. Keep history visible; once confirmed, never re-enable Propose, including after cancellation or MISSED.
- **Verification retry:** rejected students and mentors see the rejection reason on their profile page, save corrections, then use Resubmit for verification. Call /me/resubmit-verification, clear the displayed reason on success and navigate to /pending; the mock admin queue includes them again.
- **Participant safety:** on /mentorships/:id, Report opens a written-description form without message attachments and calls POST /reports; show confirmation and add an OPEN report to the mock admin queue. Block/unblock calls POST/DELETE /blocks/{user_id}; persist the pair in mock memory and update the control label. Admin report resolution remains on /admin/reports.
- **Mentor rating:** the average appears only once there are at least 3 ratings (D-07).
- **Admin screens:** counts and statuses only, **never message or note content** (D-12).
- **Privacy:** no phone numbers or emails of other users anywhere (R7).

<!-- /coderabbit-ai-generated:v1 -->

## Colour key

Every status, stat and marker uses one of five tones, so a colour means the same thing on every page. The tones live in `src/constants/tone.ts` and each status's tone in `src/constants/labels.ts`.

| Tone | Means | Examples |
|---|---|---|
| Green | Working: agreed, active, verified, on track | ACTIVE mentorship, SCHEDULED session, VERIFIED, mentor has room, High band |
| Blue | Waiting for a reply | PENDING request, PROPOSED session you sent, Steady band |
| Amber | On hold or needs attention | PAUSED, Full, a proposal waiting for *you*, request expiring within 2 days, pending verification, Watch |
| Red | Refused or failed | DECLINED, REJECTED, MISSED, SUSPENDED, Needs support band |
| Grey | Finished or no longer relevant | COMPLETED, ENDED, WITHDRAWN, CANCELLED, Not enough data |

Rules:

- **Colour is never the only signal.** Badges carry their label, stat cards carry a word ("On track", "Watch", "Needs attention"), and calendar markers have a legend and full text for screen readers.
- **A card that stands for one record** (request, mentorship, session) gets a 4px bar in its tone on its left side (`toneEdge()`).
- **Stat cards get a tone only when the number is judged**: a limit reached, a reply due, or an admin metric against the thresholds in `src/utils/health.ts`. Plain counts stay uncoloured.
- **Dots and edge bars use the `-mark` shades** (`success-mark`, `warning-mark`), which keep at least 3:1 contrast on the page colour (#E4E9F1). Text uses the darker `success` and `warning` tokens.
- **Deadlines get louder as they near** (`deadlineTone()`): a reply or feedback deadline is blue while there's time, amber within 2 days and red on its last day, so the most urgent item on a page is the one that stands out.
- **Actions that can't be undone are red text**: Cancel session, End early, Block. The confirm button inside their dialog is red too.
- **The dashboards' colour key folds away** (`FoldingColourKey`): it shows for 3 seconds after the page loads, then folds into a dot made of the key's own colours. Clicking the dot opens it, clicking the open key folds it, and it stays put while the pointer is on it or once someone has clicked it.
- **Suggested mentors are coloured by tier**: a strong match (shares your pathway, close tags) is green and a related field is blue, on the card's edge bar and its badge, with the tier always written on the card. Every suggested mentor is open, so on suggestions the colour shows the tier instead of availability. On Find a mentor they scroll sideways in a carousel, with a key beside the panel's title showing how many of each there are. The dashboard shows only as many as the student has request places left (R1), and none once every place is taken.
- **Navigation counts say how urgent they are** (`COUNT_TONE`): open safety reports are red, queues waiting on you (requests to answer, accounts to verify) are amber, both with white text.

## Soft UI

The app uses the soft-UI (neumorphic) look from the "Mentor Connect — Neumorphic UI" canvas. The page and every surface share one colour, #E4E9F1, and depth comes from two shadows: a dark one below-right (#C3CBD8) and a light one above-left (white). The shadow utilities live in `tailwind.config.ts`.

| Use | Utility | Examples |
|---|---|---|
| Raised off the page | `shadow-neu-xs` to `shadow-neu-xl` | Status pills, buttons, avatars, cards, the header bar, the log-in card |
| Pressed into the page | `shadow-neu-inset-xs` to `shadow-neu-inset` | Fields, tag chips, wells inside cards, tab tracks, the active nav item, progress tracks |
| Dialogs | `shadow-neu-modal` | Dialogs over the dimmed backdrop |

Rules:

- **Depth, not lines.** Separate things with a raised or pressed shadow, not a border or a tinted fill. Thin dividers inside one card are fine.
- **Pressed in means chosen.** A toggle chip, tab or nav item is raised when off and pressed in, with accent text, when on. Buttons press in while held.
- **Tints are kept for messages that must stand out:** success, warning and error alerts.
- **Text keeps its contrast** on #E4E9F1: body #141B24, secondary #56606B (5.3:1) and the accent #3347C6 (6:1).

## Mock API layer

<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:9cef25589286f0f1f577f3ca134d6b365c038427b3a7e5109fc017ca35c71f41 -->

- `src/api/index.ts` exports one typed function per capability in REQUIREMENTS-ANALYSIS.md §3, for example `listMentors`, `getMentor`, `createRequest`, `acceptRequest`, `proposeSession` and `confirmSession`. Entity and status types live in `src/types/`.
- When `VITE_USE_MOCKS=true`, each function reads and writes in-memory data loaded from typed files in `src/mocks/`, with a short artificial delay. Otherwise it calls `/api/v1/...`. Errors are thrown as a typed `ApiError` with the HTTP status and a code such as `PENDING_LIMIT`.

- The mock functions apply the same rules as the backend will: the 3-pending limit, mentor capacity, allowed status changes, and the 409 errors. Enforce ACTIVE mentorship/accounts for proposeSession and confirmSession, and the one-off pending/ever-confirmed checks atomically, retaining confirmed_at and proposal history. Match the admin mentorship response allowlist in PRODUCT.md §1. That way the UI handles errors from day one.

## Required acceptance scenarios (mock in M2; API and database in M3)

- In an ACTIVE one-off mentorship, propose A → decline A → propose B → confirm B → complete B. A remains DECLINED with no confirmed_at; exactly one session has confirmed_at and exactly one actual call is recorded. The mentorship completes after B.
- After confirming B, a fresh proposal returns 409 and leaves rows unchanged; the UI disables Propose. Repeat after B is cancelled or missed. Two concurrent proposals or confirmations must not bypass the one-off allowance.
- Propose and confirm return 409 on PAUSED, SUSPENDED, COMPLETED and ENDED mentorships or non-ACTIVE participant accounts. Suspend with a pending proposal: it stays PROPOSED, confirmation is refused, and confirmation succeeds only after reinstatement to ACTIVE with ACTIVE accounts.
- For both student and mentor, report creates an OPEN mock report without attached messages; block/unblock updates the mock pair and control label.
- For both roles, reject → edit profile → resubmit returns PENDING, clears rejection_reason and restores the admin queue entry; resubmit without edits or outside REJECTED returns 409.
- Admin GET mentorship returns only mentorship_status and agreed_session_count; assert absence of session records, meet_link, agenda, shared_notes and message content.

- Mock data: about 30 mentors, 60 students, 1 admin, and about 40 requests covering every status, plus 10 mentorships with sessions and feedback. All names and emails are generated, never real people.

<!-- /coderabbit-ai-generated:v1 -->

## README for the M2 ZIP

It must cover: Node version, `npm install`, `npm run dev`, that mock mode is on by default, and the demo logins for each role. `npm run build` must pass with no TypeScript errors before we zip it.
