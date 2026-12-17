# Frontend architecture

How the frontend's files are laid out, what each one is for, and how data moves through them. For setup, the demo logins and the page list, see [README.md](README.md). For the design brief and the colour key, see [DESIGN.md](DESIGN.md).

## At a glance

- **Stack:** React 18 and TypeScript (strict), Vite, React Router, TanStack Query, Tailwind CSS 3 with shadcn/ui, and Vitest.
- **Data:** every screen gets its data through one module, `src/api`. That module calls either an in-browser mock of the backend (the default) or the real backend at `/api/v1`, chosen by `VITE_USE_MOCKS`.

```
frontend/
├── .env.example          FRONTEND_PORT, VITE_USE_MOCKS, VITE_API_BASE_URL, VITE_GOOGLE_CLIENT_ID,
│                         VITE_MOCK_DELAY_MS. Copy it to .env
├── .gitignore
├── ARCHITECTURE.md       This file
├── DESIGN.md             The Milestone 2 design brief, tools, colour key and acceptance scenarios
├── README.md             Running it, demo logins, pages, how data flows, notes for the backend
├── components.json       shadcn/ui CLI settings (new-york style, Tailwind 3)
├── index.html            The HTML page Vite serves; the app mounts on #root
├── package.json          Scripts: dev, build (type-check, then bundle), preview, typecheck, test
├── package-lock.json
├── postcss.config.js     Tailwind and Autoprefixer
├── tailwind.config.ts    The theme: colours from the shadcn tokens in src/index.css, the soft-UI shadows, IBM Plex Sans
├── tsconfig.json         Strict TypeScript, with the @/ alias for src/
├── vite.config.ts        Dev server on FRONTEND_PORT (fails if it's taken), the @/ alias, Vitest
├── public/
│   └── favicon.svg
└── src/                  The application (below)
```

## `src/`: the application

```
src/
├── main.tsx              Loads the font and index.css, and mounts <App />
├── App.tsx               Providers: React Query, auth, tooltips, the router, toasts
├── index.css             Tailwind directives and the shadcn theme tokens: the only stylesheet
├── vite-env.d.ts         Types for import.meta.env
│
├── api/                  The single entry point for data
├── mocks/                The in-browser backend used in mock mode
├── types/                Statuses, API shapes, Google Identity Services types
├── routes/               Every route, split by role, and the route guards
├── context/              App-wide state: who's logged in
├── cachingClient/        The React Query client and useAction()
├── pages/                One folder per role; one folder per screen (npcyf-react feature modules)
├── components/           Shared pieces (one folder each), shadcn/ui primitives and the app shell
├── hooks/                Hooks shared by several pages
├── utils/                Formatting, cn(), career sorting, insight thresholds
└── constants/            Labels, the colour key, rule values for copy, IITM email rules
```

Imports always use the `@/` alias (`@/components/StatusBadge`, never `../../components/...`). The tests live outside `src/`, in `frontend/tests/`.

### `src/api/`: data access

```
api/
├── contract.ts           The Api interface: one typed function per backend capability
├── http.ts               The real client (fetch with cookies). Holds the method and path of every function
├── errors.ts             ApiError and the list of error codes, shared with the backend
├── live.ts               watchServer(): the notification stream (server-sent events), connected only while the tab
│                         is visible. watchMock(): a 30-second timer instead, in mock mode
└── index.ts              Picks mockApi or httpApi by VITE_USE_MOCKS and re-exports every function
```

Screens never call `fetch` or the mocks directly. A new backend call is added in three places:

1. `contract.ts`;
2. `http.ts`;
3. `mocks/api.ts`.

TypeScript fails the build until all three agree.

### `src/mocks/`: the mock backend

```
mocks/
├── README.md             The mock in full: every function, rule, error code, scheduled job and the sample data
├── index.ts              Public exports: mockApi, DEMO_ACCOUNTS, mockGoogleCredential, clock, resetDb
├── api.ts                The handlers: validation, rules, side effects
├── core.ts               The store, handle(), the scheduled-job sweep, auth checks, the view builders
├── db.ts                 Row types for each table, local-storage saving, id sequences
├── seed.ts               Sample data and demo accounts, generated from a fixed random seed
├── semantics.ts          How close two terms are, for suggestions; relatedFields.json is a copy of the backend's table
├── terms.ts              One spelling for the terms students add; terms.json is a copy of the backend's word lists
├── coach.ts              Tips on a draft request; coach.json is a copy of the backend's word lists
├── clock.ts              The mock's "now", which tests move forward
└── google.ts             A pretend Google sign-in: builds a credential from an email
```

Its acceptance tests are in `frontend/tests/mocks/api.test.ts` (Vitest); they call `mockApi` directly.

The mock enforces the same rules as the backend (PRODUCT.md §3 and §4), so the app behaves the same in either mode.

### `src/types/`: shared types

```
types/
├── status.ts             Every status as a string union (PRODUCT.md §3), plus roles, modes, tag types
├── models.ts             The API's request and response shapes; field names match the backend
├── google-identity.d.ts  Types for Google Identity Services
└── index.ts              Re-exports status.ts and models.ts
```

### `src/context/` and `src/cachingClient/`

```
context/
└── AuthProvider.tsx      Loads the current user (getMe); useAuth() gives it to pages

cachingClient/
└── query.ts              The QueryClient, and useAction(): a mutation that toasts and refreshes every query
```

### `src/pages/`: screens

Each screen is a folder whose `index.tsx` is the page, following the npcyf-react feature-module pattern. A piece only that screen uses sits in its `components/` (or `hooks/`); a piece several screens of one role use sits in the role's `components/`.

```
pages/
├── Notifications/        /notifications
├── Errors/               Not found and route errors
├── auth/
│   ├── Login/            The one way in: Sign in with Google
│   ├── Register/  Apply/  A first sign-in's profile for a student or a mentor (/welcome/student, /welcome/mentor)
│   ├── Pending/          Waiting for or rejected from verification
│   ├── components/       AuthLayout, SignupIdentity (the Google name and email), GoogleSignInButton, MockGoogleButton, GoogleLogo
│   └── hooks/            useGoogleSignIn: sends the credential, then logs in or opens the first-time profile
├── student/
│   ├── Dashboard/  FindMentors/  MentorProfile/ (and the request form)  MyRequests/  Profile/
│   └── components/       MentorCard
├── mentor/
│   ├── Dashboard/
│   ├── Inbox/            + components/ DeclineDialog, StudentDialog
│   ├── ProfileEdit/      + components/ CareerEditor
│   └── components/       CapacityPanel
├── mentorship/
│   ├── List/
│   └── Detail/           + components/ MessageThread, SessionItem, ProposeSessionDialog, SafetyActions
└── admin/
    ├── Insights/         + components/ PerformancePanel, BarList
    └── Verification/  Users/  Reports/  Tags/  Settings/  AuditLog/
```

### Routes and guards (`src/routes/`)

```
routes/
├── index.tsx             The router: public and guest routes, the logged-in shell, and each role's routes
├── student.tsx  mentor.tsx  mentorship.tsx  admin.tsx   Each role's lazy-loaded pages
├── guards.tsx            RequireAuth (role and verification checks), GuestOnly, homePath(), profilePath()
└── lazyPage.ts           page(): loads a screen only when its route is first visited
```

| Path | Page | Who |
|---|---|---|
| `/`, `/login`, `/welcome/student`, `/welcome/mentor` | LoginPage (the home page; signed-in users go to their dashboard); RegisterPage and ApplyPage (a first sign-in's profile; `/register` and `/apply` redirect to `/login`) | Guests only (`GuestOnly`) |
| `/pending`, `/notifications` | PendingPage, NotificationsPage | Any logged-in user, verified or not |
| `/student/profile` | StudentProfilePage | Students, verified or not (so a rejected student can fix their profile) |
| `/mentor/profile` | MentorProfileEditPage | Mentors, verified or not |
| `/student`, `/mentors`, `/mentors/:id`, `/student/requests` | Student pages | Verified students |
| `/mentor`, `/mentor/requests` | Mentor pages | Verified mentors |
| `/mentorships`, `/mentorships/:id` | Mentorship pages | Verified students and mentors |
| `/admin`, `/admin/verification`, `/admin/users`, `/admin/reports`, `/admin/tags`, `/admin/settings`, `/admin/audit-log` | Admin pages | Admins |
| `*` | NotFoundPage | Anyone |

Logged-in pages render inside `components/layout/Shell.tsx`, which provides the header, navigation and footer.

### `src/components/`: shared pieces

```
components/
├── ui/                   shadcn/ui primitives (button, card, dialog, select, table, tabs, ...). Don't edit for one screen
├── layout/               Shell (header, main, footer), nav.ts (links per role), useNavBadges,
│                         NotificationBell, UserMenu, DemoFooter (mock-mode notice and reset)
├── QueryState/           Loading, error and data states for one query; spinners
├── StatusBadge/          A status shown in the colour key
├── StatCard/  SessionSummary/  MentorshipRow/  SessionCalendar/  CareerTimeline/
├── TagPicker/            Toggle chips for picking tags
├── AccountCard/          Name, email, deactivate.   VerificationBanner/   Resubmit after a rejection
└── Field/  PageHeader/  EmptyState/  ConfirmButton/  PersonAvatar/  Logo/
```

Each shared component is a folder holding `<Name>.tsx` and an `index.ts` that re-exports it, so it's imported as `@/components/<Name>`.

### `src/hooks/`, `src/utils/` and `src/constants/`

```
hooks/
├── useUpcomingSessions.ts   Every session across a user's mentorships, for dashboards and the calendar
├── useLiveNotifications.ts  Refreshes notifications and open message threads when the server says something is new
└── useTitle.ts           Sets the browser tab title per page

utils/
├── format.ts             Dates and times ("6 Nov", "7:30 PM")
├── cn.ts                 cn(): merges Tailwind classes (the shadcn CLI's "utils" alias)
├── career.ts             Career path limits and newest-first sorting
└── health.ts             Thresholds for the admin performance bands (the backend copies them)

constants/
├── labels.ts             Display text and colour for each status
├── tone.ts               The colour key: success, default, warning, destructive, neutral
├── rules.ts              Rule values for copy such as "2 of 3 allowed". The API enforces the live values
└── iitmEmail.ts          Which IITM emails may sign in, for hints. The backend decides
```

## How data flows

```
page (pages/*)
  → useQuery(...) or useAction(...)       cachingClient/query.ts: caching, toasts, refresh after every change
  → api.someFunction(...)                 src/api/index.ts
       ├─ VITE_USE_MOCKS != "false"  → mocks/api.ts      in the browser, saved to local storage
       └─ VITE_USE_MOCKS == "false"  → api/http.ts       fetch(VITE_API_BASE_URL + path, cookies included)
                                                         → backend /api/v1 (backend/ARCHITECTURE.md)
  ← typed result (types/models.ts), or a thrown ApiError {status, code, message, fields}
  → QueryState shows loading and errors; useAction toasts the result
```

Every action refreshes every query, so counts in the header, dashboards and lists never disagree after a change.

## Frontend ↔ backend

| `src/api` functions (contract.ts) | Backend router (`backend/app/modules/`) |
|---|---|
| Sign-in, sign-up, logout | `auth/router.py` |
| `getMe`, `updateMe`, `deactivateMe`, `resubmitVerification` | `accounts/router.py` |
| Notifications | `notifications/router.py` |
| Student and mentor profile, availability | `profiles/router.py` |
| `getStudent` | `profiles/students_router.py` |
| `listTags` | `tags/router.py` |
| `listMentors`, `getMentor`, `getMentorSuggestions` | `discovery/router.py` |
| Requests | `requests/router.py` |
| Admin verification, users, suspending and reinstating accounts | `accounts/admin_router.py` |
| `hideProfile`, `unhideProfile` | `profiles/admin_router.py` |
| Admin tags and settings | `tags/` and `rules/` `admin_router.py` |
| Mentorships and messages | `mentorships/router.py` |
| Sessions, feedback and `getFeedbackSummary` | `sessions/router.py` |
| `createReport`, `blockUser`, `unblockUser` | `safety/router.py` |
| Admin reports | `safety/admin_router.py` |
| Admin suspending, reinstating and ending a mentorship | `mentorships/admin_router.py` |
| `getAuditLog` | `audit/admin_router.py` |
| Insights and the CSV export | `insights/admin_router.py` |

## Where new code goes

| You're adding | Put it in |
|---|---|
| A screen | `src/pages/<role>/<Name>/index.tsx`, with a route in that role's `routes/<role>.tsx` (under the right guard in `routes/index.tsx`), and a link in `components/layout/nav.ts` if it belongs in the menu |
| A piece only one screen uses | That screen's `components/` (or `hooks/`) folder |
| A piece several screens of one role use | `src/pages/<role>/components/` |
| A piece used across roles | `src/components/<Name>/` with `<Name>.tsx` and an `index.ts` |
| A backend call | `api/contract.ts`, `api/http.ts` and `mocks/api.ts` (see `mocks/README.md`) |
| A type or status | `types/models.ts` or `types/status.ts` |
| A hook used by more than one screen | `src/hooks/` |
| Display text, colours or formatting | `constants/labels.ts`, `constants/tone.ts`, `utils/format.ts` |
| A shadcn/ui primitive | `src/components/ui/`, using the shadcn CLI (`components.json`) |
| A mock rule or its test | `mocks/api.ts` and `tests/mocks/api.test.ts` |
