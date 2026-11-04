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

| Priority | Route | Page | Role |
|---|---|---|---|
| P0 | `/login` | Log in, with a demo role switcher (student, mentor, admin) | Guest |
| P0 | `/register` | Student sign-up (IITM email) | Guest |
| P0 | `/pending` | "Your account is waiting for admin verification" (D-11) | Student, mentor |
| P0 | `/student` | Student dashboard: pending requests, active mentorships, upcoming sessions | Student |
| P0 | `/mentors` | Search and filter mentors, plus suggested mentors with reasons | Student |
| P0 | `/mentors/:id` | Mentor profile and the structured request form | Student |
| P0 | `/student/requests` | My requests, with statuses and expiry countdown | Student |
| P0 | `/mentor/requests` | Request inbox: accept, decline with reason, refer | Mentor |
| P0 | `/mentorships/:id` | Mentorship: message thread, sessions (propose, confirm, decline), feedback | Student, mentor |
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
| P2 | `/admin/tags` | Manage pathway, domain and skill tags | Admin |
| P2 | `/admin/settings` | Rule values (D-09) | Admin |
| P2 | `/admin/audit-log` | Read-only status history | Admin |

UI pages are worth 20 of the 60 M2 peer-review marks. Finish **all P0 pages** before starting P1.

## States every screen must show

These come from PRODUCT.md §3 and §4. If a screen can't show one of these, the backend will later return a state the UI can't display.

- **Request:** PENDING (with "expires in N days"), ACCEPTED, DECLINED (with the reason), WITHDRAWN, EXPIRED, CANCELLED.
- **Request form:** decision type (a pathway from a dropdown), "What I've already tried", a question of 50–600 characters with a live counter, and the mode (one-off call or ongoing). Disable sending when the student already has 3 pending requests, and say why (D-01, D-06).
- **Mentor card:** verified mentors only. Show a "Full" or "Not accepting requests" label, with the request button disabled and the reason shown (R5).
- **Mentorship:** ACTIVE, PAUSED, COMPLETED, ENDED, SUSPENDED. The thread is read-only once COMPLETED or ENDED.
- **Session:** PROPOSED (the other participant sees Confirm and Decline), SCHEDULED, DECLINED, COMPLETED (feedback form open for 14 days), MISSED, CANCELLED (D-13).
- **Mentor rating:** the average appears only once there are at least 3 ratings (D-07).
- **Admin screens:** counts and statuses only, **never message or note content** (D-12).
- **Privacy:** no phone numbers or emails of other users anywhere (R7).

## Mock API layer

- `src/api/index.ts` exports one typed function per capability in REQUIREMENTS-ANALYSIS.md §3, for example `listMentors`, `getMentor`, `createRequest`, `acceptRequest`, `proposeSession` and `confirmSession`. Entity and status types live in `src/types/`.
- When `VITE_USE_MOCKS=true`, each function reads and writes in-memory data loaded from typed files in `src/mocks/`, with a short artificial delay. Otherwise it calls `/api/v1/...`. Errors are thrown as a typed `ApiError` with the HTTP status and a code such as `PENDING_LIMIT`.
- The mock functions apply the same rules as the backend will: the 3-pending limit, mentor capacity, allowed status changes, and the 409 errors. That way the UI handles errors from day one.
- Mock data: about 30 mentors, 60 students, 1 admin, and about 40 requests covering every status, plus 10 mentorships with sessions and feedback. All names and emails are generated, never real people.

## README for the M2 ZIP

It must cover: Node version, `npm install`, `npm run dev`, that mock mode is on by default, and the demo logins for each role. `npm run build` must pass with no TypeScript errors before we zip it.
