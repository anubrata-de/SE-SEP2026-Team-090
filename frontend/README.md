# Mentor Connect: frontend

The React frontend for Team 090's Student Mentoring & Career Support Platform. It talks to the FastAPI backend in [backend/](../backend/README.md), or, with one setting, runs entirely in the browser on a mock API that enforces the same rules (PRODUCT.md §3 and §4).

**Stack (D-14):** React 18, TypeScript (strict), Vite, React Router 7, TanStack Query, Tailwind CSS, [shadcn/ui](https://ui.shadcn.com) components on Radix primitives, [lucide-react](https://lucide.dev) icons and Sonner toasts.

## Setup

**Prerequisites:** Node.js 22.22.2 or a later 22.x, 24.15 or a later 24.x, or 26 or newer (tested on Node 24), and npm 10 or newer. These are the versions the test environment, jsdom, supports; Node 20 isn't supported. For the real-backend modes, the backend running locally ([backend/README.md, Setup](../backend/README.md#setup)).

**1. Install.**

```bash
cd frontend
npm install
```

**2. Choose a mode** in `frontend/.env.local`. Copy `.env.example`, which lists every option; `.env.local` is gitignored.

| Mode | `frontend/.env.local` | Needs |
|---|---|---|
| Real backend, dev sign-in (the usual one for development) | `VITE_USE_MOCKS=false`<br>`VITE_API_BASE_URL=http://localhost:8000/api/v1`<br>`VITE_DEV_SIGN_IN=true` | The backend on port 8000 with `DEV_FAKE_GOOGLE=true` |
| Real backend, real Google sign-in | `VITE_USE_MOCKS=false`<br>`VITE_API_BASE_URL=http://localhost:8000/api/v1`<br>`VITE_GOOGLE_CLIENT_ID=<the client ID>` | The backend with the same `GOOGLE_CLIENT_ID` |
| Real backend, real Google and dev sign-in together (one real account, made-up ones for the other roles) | `VITE_USE_MOCKS=false`<br>`VITE_API_BASE_URL=http://localhost:8000/api/v1`<br>`VITE_DEV_SIGN_IN=true`<br>`VITE_GOOGLE_CLIENT_ID=<the client ID>` | The backend with `DEV_FAKE_GOOGLE=true` and the same `GOOGLE_CLIENT_ID` |
| Mock only, no backend | `VITE_USE_MOCKS=true` | Nothing else |

**3. Run.**

```bash
npm run dev    # http://localhost:5173
```

Sign in with the **Student**, **Mentor** or **Admin** shortcut on the sign-in page (dev sign-in and mock mode), or with "Sign in with Google". Use `localhost`, not `127.0.0.1`, so the backend's session cookie is sent. All open tabs share that session: signing in or out in one tab does the same in the others straight away.

| Command | What it does |
|---|---|
| `npm run dev` | Start the dev server on `FRONTEND_PORT` (default 5173) |
| `npm run build` | Type-check, then build to `dist/` (must pass with no TypeScript errors before zipping) |
| `npm run preview` | Serve the built `dist/` locally, on the same port |
| `npm run typecheck` | Type-check only |
| `npm run lint` | ESLint: TypeScript, React hooks and fast-refresh rules (`lint:fix` fixes what it can) |
| `npm test` | Run all the tests (Vitest) |
| `npm run test:coverage` | Run the tests and report coverage; fails if coverage drops below the thresholds in `vite.config.ts` |

## Demo logins

Everyone signs in with an IITM Google account; there are no passwords. In mock mode, "Sign in with Google" opens a pretend account chooser: pick a demo account, or type any IITM email to try signing up. The log-in page also has one-click buttons for each role; the other demo people are in the account chooser.

The email's structure decides the role. Students use their roll number at their programme's subdomain (`23f1000123@ds.study.iitm.ac.in`, `22ds1000456@es.study.iitm.ac.in`); mentors use their IITM alumni address (`jane.doe@alumni.iitm.ac.in`); admins use a staff address (`@study.iitm.ac.in`) that's on the admin allowlist. Anything else, such as a personal Gmail, is refused.

| Role | Email | What you'll see |
|---|---|---|
| Student | `22f1000101@ds.study.iitm.ac.in` (Aarav Sen) | Pending requests, an ongoing and a one-off mentorship, booked and proposed sessions, feedback to give |
| Mentor | `meera.iyer@alumni.iitm.ac.in` | Two waiting requests, a session to confirm, capacity 1 of 2, average rating 4.6 |
| Mentor | `vikram.rao@alumni.iitm.ac.in` (Vikram Rao) | An ongoing mentorship, and a one-off one with Aarav Sen |
| Admin | `mentoring.admin@study.iitm.ac.in` | Insights, 17 accounts to verify, 2 open reports, settings, audit log |
| Student | `23f1000207@ds.study.iitm.ac.in` (Neha Bose) | The "waiting for an admin" page, until an admin verifies her |
| Mentor | `tarun.bhat@alumni.iitm.ac.in` (Tarun Bhat) | The rejection reason, then edit profile and resubmit, until an admin verifies him |

With the real backend (`VITE_USE_MOCKS=false`), set `VITE_GOOGLE_CLIENT_ID` to the backend's Google client ID; the page then shows Google's own button.

All people in the mock data are generated. Names are random combinations and no record describes a real person.

Your changes are kept in this browser's local storage, so the demo survives a reload. Use **Reset demo data** in the page footer to start again from the original sample data.

## Things to try

1. **Student:** Find mentors, filter by pathway, open a suggested mentor and send a request. The question counter enforces 50 to 600 characters, and sending is disabled with the reason once you have 3 pending requests (D-01, D-06).
2. **Student:** Open the one-off mentorship with Vikram Rao. His first proposal was declined, so you can propose again; once you do, Propose locks until he replies (D-13).
3. **Mentor:** Accept, decline with a reason, or refer a request to another mentor. Lower your capacity or switch off "Accepting new requests" and watch the student side change (D-04, R5).
4. **Admin:** Verify or reject accounts, resolve a report (its mentorship shows only status and agreed-session count), change a rule setting, then find the change in the audit log.
5. **Tarun Bhat (rejected mentor):** Resubmit is disabled until you save a profile change (D-11).
6. **Student or mentor:** The dashboard calendar marks each session by colour: amber needs you, green is agreed, blue is waiting for the other person, grey was held, red was missed. Pick a day to see its sessions, or use the arrow keys.
7. **Mentor:** Add a step to **Career path** on your profile. Students see it as a timeline, newest first, ending with your verified BS graduation.
8. **Admin:** On Insights, the top numbers turn green, amber or red against targets, and **Who's doing well, and who needs support** bands every mentor and student. Filter by band, switch the period, and select a student's score to see how it was worked out.

## Pages

All 22 routes from `frontend/DESIGN.md` are built, plus a mentorship list and a 404 page.

| Route | Page | Role |
|---|---|---|
| `/`, `/login` | The home page: sign in with Google (in mock mode and with the dev sign-in, the account chooser lists the demo people). There's no separate sign-up | Guest |
| `/welcome/student`, `/welcome/mentor` | A first sign-in's profile for its role; the name comes from Google. Saving it creates the account and opens the full profile | Guest, straight after a first sign-in |
| `/pending` | Waiting for verification, or rejected with a reason and Resubmit | Student, mentor |
| `/student`, `/mentors`, `/mentors/:id`, `/student/requests`, `/student/profile` | Dashboard, search and suggestions, mentor profile with request form, my requests, profile | Student |
| `/mentor`, `/mentor/requests`, `/mentor/profile` | Dashboard, request inbox, profile with capacity | Mentor |
| `/mentorships`, `/mentorships/:id` | Mentorship list; thread, sessions, feedback, report and block | Student, mentor |
| `/notifications` | Notifications | Any logged-in user |
| `/admin`, `/admin/verification`, `/admin/users`, `/admin/reports`, `/admin/tags`, `/admin/settings`, `/admin/audit-log` | Insights, verification queue, users, safety reports, tags, rule settings, audit log | Admin |

Unverified students and mentors can only reach the pending, profile and notification pages. A new account goes to its profile first: once that has at least one pathway and one domain, saving it sends the account to the admin's verification queue and opens `/pending`. While an admin has **Verify new students automatically** on in Settings, that save verifies a new student at once and opens their dashboard instead (D-17). Each role's pages load on demand.

## How data flows

```
page ──► src/api/index.ts ──► VITE_USE_MOCKS !== "false" ? src/mocks (in-browser) : src/api/http.ts (/api/v1)
```

- `src/api/contract.ts` declares one typed function per capability in REQUIREMENTS-ANALYSIS.md §3. The mock layer and the HTTP client both implement it, so screens don't change when the backend arrives.
- Every status is a TypeScript string union from PRODUCT.md §3 (`src/types/status.ts`).
- Failures are thrown as `ApiError` with the HTTP status and a code such as `PENDING_LIMIT`, `MENTOR_FULL` or `ONE_OFF_USED`, and screens show the message.
- The mock handlers (`src/mocks/api.ts`) apply the rules: the pending, capacity and ongoing limits, the 30-day cooldown, expiry with reminders, allowed transitions only (409 otherwise), ACTIVE-only and one-off session rules, R10 knock-on effects, verification retry, and the admin allowlist. A short artificial delay makes loading states visible.
- `tests/mocks/api.test.ts` covers the acceptance scenarios in DESIGN.md, including concurrent proposals and confirmations.
- [src/mocks/README.md](src/mocks/README.md) documents the mock in full: every function, the rules and error codes, the scheduled jobs, saved data and the sample data.

### Running against the real backend

The app calls the real backend by default. Run the backend first (see [backend/README.md](../backend/README.md), including "Mock data" for the demo people, with or without PostgreSQL), then create `frontend/.env.local`:

```bash
VITE_USE_MOCKS=false
VITE_API_BASE_URL=http://localhost:8000/api/v1  # the backend's PORT, on localhost (not 127.0.0.1)
VITE_DEV_SIGN_IN=true                           # sign in without Google (the backend's DEV_FAKE_GOOGLE)
```

- **Signing in.** With `VITE_DEV_SIGN_IN=true`, "Sign in with Google" opens the account chooser with the demo people, as in mock mode. It's `npm run dev` only, so a build never contains it. Without it, the page shows Google's real button, which needs `VITE_GOOGLE_CLIENT_ID`. With both set, the page shows Google's button and a "Dev sign-in, without Google" button that opens the chooser.
- **What's built.** Everything: the backend answers every call in `src/api/http.ts`.
- **Mock mode.** `VITE_USE_MOCKS=true` runs the in-browser mock instead, with no backend. Use it for the mock-mode build.
- **Times.** Every date and time is shown in IST (`src/utils/format.ts`), whatever the viewer's time zone. The API itself sends UTC.

If `FRONTEND_PORT` is taken, Vite stops rather than moving to a port the backend's CORS refuses. Requests are sent with cookies (`credentials: 'include'`).

## Project layout

```
src/
  api/          contract, HTTP client, ApiError, the mock/HTTP switch
  mocks/        seed data, in-memory database, rule-enforcing handlers, tests
  types/        statuses and API shapes
  routes/       the router, split by role, and the route guards
  context/      who's logged in (AuthProvider)
  cachingClient/  the React Query client and useAction()
  components/
    ui/         shadcn/ui components, new-york style for Tailwind 3 (components.json is set up for the shadcn CLI)
    layout/     header, navigation, notification bell, demo footer
    <Name>/     shared pieces, one folder each: status badges, cards, form fields
  pages/<role>/<Screen>/   index.tsx plus the screen's own components/ and hooks/
  hooks/        hooks shared by several pages
  utils/        formatting, cn(), career sorting, insight thresholds (health.ts)
  constants/    labels, colour key (tone.ts), rule values for copy, IITM email rules
tests/          Vitest tests, outside src/, in folders that mirror src/ (see Tests)
```

The layout follows the npcyf-react feature-module pattern, and imports always use the `@/` alias.

Styling is Tailwind utilities and shadcn/ui only. The one stylesheet, `src/index.css`, holds the Tailwind directives and the shadcn theme tokens. Colours follow one key, set out in [DESIGN.md](DESIGN.md#colour-key) and `src/constants/tone.ts`.

The look is soft UI (neumorphism): the page and every surface share one colour, and depth comes from paired shadows set up in `tailwind.config.ts`. Use `shadow-neu-*` for something raised off the page (cards, buttons, status pills) and `shadow-neu-inset-*` for something pressed into it (fields, wells, the active tab or nav item), rather than borders or tinted backgrounds. See [DESIGN.md](DESIGN.md#soft-ui).

## Tests

`npm test` runs every test in `tests/`, whose folders mirror `src/`. The file extension decides where a test runs:

- `*.test.ts` run in Node: plain functions, the HTTP client, and the mock API's rules (`tests/mocks/`).
- `*.test.tsx` run in jsdom with React Testing Library: they render a page on the mock API, act as a user would (click, type, choose) and check what's on screen. `tests/setup/render.tsx` has the helpers (`renderApp(path, as)` signs in as a demo account and opens a page); `tests/setup/dom.ts` resets the mock database, storage and toasts between tests.

`npm run test:coverage` adds a coverage report (text, plus `coverage/lcov.info`). The run fails if statements, branches, functions or lines fall below the thresholds in `vite.config.ts`.

## Design source

The visual design comes from the team's **Claude Design** canvas "Mentor Connect UI": log in, waiting for verification, student dashboard, find a mentor, mentor profile and request form, my requests, mentor request inbox, mentorship, admin insights and admin verification. The other pages (landing, sign-up, mentor application, profiles, mentor dashboard, notifications, and the remaining admin pages) were built in the same visual language. Record this split in the M2 report, as DESIGN.md asks.

## Notes for the backend

Building against the API list surfaced four gaps to settle before Sprint 1:

1. **Referrals:** mentors need to list other mentors to refer a student (US-05), but `GET /mentors` was student and admin only. Now proposed as D-15 in PRODUCT.md: verified mentors can list mentors, leaving out themselves, in the backend and the mock.
2. **Read-all notifications:** the UI calls `POST /me/notifications/read-all`, which isn't in the list yet.
3. **Rule values for copy:** students see "2 of 3 allowed", but only admins can read settings. The UI uses PRODUCT.md's defaults (`src/constants/rules.ts`) while the API enforces the live values. A small public settings endpoint would fix this.
4. **Admin mentorship view:** `getMentorshipAsAdmin` calls the same `GET /mentorships/{id}` and expects only `mentorship_status` and `agreed_session_count`.

The mentor's UI review added two things, both now on the backend:

5. **Career path:** `career` on the mentor profile (`GET`/`PUT /me/mentor-profile`, `GET /mentors/{id}`), stored as up to 8 steps per mentor. The rules are in [src/mocks/README.md](src/mocks/README.md#career-path).
6. **Performance insight:** `GET /admin/insights/performance`, which bands mentors and students from ratings, replies and attendance. The thresholds are in `src/utils/health.ts` and, with the same values, in `backend/app/modules/insights/constants.py`. Change both together so the page's legend stays true.


## Browser tests and frontend load probe

The Python Playwright checks exercise the interactive frontend in mock mode, using Chromium. Start the Vite dev server with the mock API enabled:

```bash
cd frontend
python -m pip install -r requirements-e2e.txt
python -m playwright install chromium
VITE_USE_MOCKS=true VITE_MOCK_DELAY_MS=0 npm run dev -- --host 127.0.0.1
```

In another terminal:

```bash
cd frontend
FRONTEND_BASE_URL=http://127.0.0.1:5173 python -m pytest -q e2e
python scripts/playwright_load.py --base-url http://127.0.0.1:5173 --requests 30 --concurrency 5
```

The end-to-end suite checks Student, Mentor and Admin sign-in/navigation, session persistence, role-based access and guest redirects. CI builds and type-checks the production bundle separately; browser interaction tests use the mock-mode dev server so the mock authentication flow is tested directly. The bounded navigation probe measures browser document-navigation latency and throughput; it is not an API/database load test, a Core Web Vitals audit, or a sustained production load test. Start with the documented low request count and use only a local or staging environment you are authorized to test.

GitHub Actions runs the frontend typecheck, lint, complete Vitest suite with configured coverage thresholds, production build, Chromium end-to-end suite and bounded navigation probe on frontend pull requests. A separate full-stack job runs the same browser suite against the real backend API with development sign-in enabled.
