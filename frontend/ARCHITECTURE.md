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
├── tailwind.config.ts    The theme: colours from the shadcn tokens in src/index.css, IBM Plex Sans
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
├── router.tsx            Every route, its guard, and lazy-loaded pages, so each role downloads only its own screens
├── index.css             Tailwind directives and the shadcn theme tokens: the only stylesheet
├── vite-env.d.ts         Types for import.meta.env
│
├── api/                  The single entry point for data
├── mocks/                The in-browser backend used in mock mode
├── types/                Statuses and API shapes
├── auth/                 Who's logged in, route guards, Google sign-in
├── pages/                One folder per area; one file per screen
├── components/           Shared pieces, shadcn/ui primitives and the app shell
├── hooks/                Data hooks shared by several pages
└── lib/                  Formatting, labels, query helpers, the colour key, rule values for copy
```

### `src/api/`: data access

```
api/
├── contract.ts           The Api interface: one typed function per backend capability
├── http.ts               The real client (fetch with cookies). Holds the method and path of every function
├── errors.ts             ApiError and the list of error codes, shared with the backend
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
├── clock.ts              The mock's "now", which tests move forward
├── google.ts             A pretend Google sign-in: builds a credential from an email
└── api.test.ts           Acceptance tests (Vitest) that call mockApi directly
```

The mock enforces the same rules as the backend (PRODUCT.md §3 and §4), so the app behaves the same in either mode.

### `src/types/`: shared types

```
types/
├── status.ts             Every status as a string union (PRODUCT.md §3), plus roles, modes, tag types
├── models.ts             The API's request and response shapes; field names match the backend
└── index.ts              Re-exports both
```

### `src/auth/`: who's logged in

```
auth/
├── AuthProvider.tsx      Loads the current user (getMe); useAuth() gives it to pages
├── guards.tsx            RequireAuth (role and verification checks), GuestOnly, homePath(), profilePath()
├── GoogleSignInButton.tsx   "Sign in with Google", or the mock chooser in mock mode
├── MockGoogleButton.tsx  The pretend Google account chooser used in mock mode
├── useGoogleSignIn.ts    Sends the Google credential, then logs in or carries the sign-up to /register or /apply
└── google-identity.d.ts  Types for Google Identity Services
```

### `src/pages/`: screens

```
pages/
├── LandingPage.tsx       /
├── NotificationsPage.tsx /notifications
├── ErrorPages.tsx        Not found and route errors
├── auth/                 LoginPage, RegisterPage (students), ApplyPage (mentors), GoogleSignup (step 1),
│                         PendingPage (waiting for or rejected from verification), AuthLayout
├── student/              StudentDashboard, FindMentorsPage, MentorProfilePage (and the request form),
│                         MyRequestsPage, StudentProfilePage
├── mentor/               MentorDashboard, MentorInboxPage, MentorProfileEditPage
├── mentorship/           MentorshipsPage, MentorshipPage, MessageThread, SessionItem,
│                         ProposeSessionDialog, SafetyActions (report and block)
└── admin/                AdminInsightsPage (+ PerformancePanel), AdminVerificationPage, AdminUsersPage,
                          AdminReportsPage, AdminTagsPage, AdminSettingsPage, AdminAuditLogPage
```

### Routes and guards (`src/router.tsx`)

| Path | Page | Who |
|---|---|---|
| `/` | LandingPage | Anyone |
| `/login`, `/register`, `/apply` | LoginPage, RegisterPage, ApplyPage | Guests only (`GuestOnly`) |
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
├── mentors/              MentorCard, CapacityPanel, CareerEditor, CareerTimeline, DeclineDialog, StudentDialog
├── profile/              AccountCard (name, email, deactivate), VerificationBanner (resubmit)
├── charts/               BarList: a one-series horizontal bar chart
├── QueryState.tsx        Loading, error and data states for one query; spinners
├── StatusBadge.tsx       A status shown in the colour key
├── StatCard.tsx, SessionSummary.tsx, MentorshipRow.tsx, SessionCalendar.tsx
├── TagPicker.tsx         Toggle chips for admin-managed tags
├── Field.tsx, PageHeader.tsx, EmptyState.tsx, ConfirmButton.tsx
└── PersonAvatar.tsx, Logo.tsx, GoogleLogo.tsx
```

### `src/hooks/` and `src/lib/`

```
hooks/
└── useUpcomingSessions.ts   Every session across a user's mentorships, for dashboards and the calendar

lib/
├── query.ts              The QueryClient, and useAction(): a mutation that toasts and refreshes every query
├── format.ts             Dates and times ("6 Nov", "7:30 PM")
├── labels.ts             Display text and colour for each status
├── tone.ts               The colour key: success, default, warning, destructive, neutral
├── health.ts             Thresholds for the admin performance bands (the backend copies them)
├── rules.ts              Rule values for copy such as "2 of 3 allowed". The API enforces the live values
├── career.ts             Career path limits and newest-first sorting
├── iitmEmail.ts          Which IITM emails may sign in, for hints. The backend decides
├── useTitle.ts           Sets the browser tab title per page
└── utils.ts              cn(): merges Tailwind classes
```

## How data flows

```
page (pages/*)
  → useQuery(...) or useAction(...)       lib/query.ts: caching, toasts, refresh after every change
  → api.someFunction(...)                 src/api/index.ts
       ├─ VITE_USE_MOCKS != "false"  → mocks/api.ts      in the browser, saved to local storage
       └─ VITE_USE_MOCKS == "false"  → api/http.ts       fetch(VITE_API_BASE_URL + path, cookies included)
                                                         → backend /api/v1 (backend/ARCHITECTURE.md)
  ← typed result (types/models.ts), or a thrown ApiError {status, code, message, fields}
  → QueryState shows loading and errors; useAction toasts the result
```

Every action refreshes every query, so counts in the header, dashboards and lists never disagree after a change.

## Frontend ↔ backend

| `src/api` functions (contract.ts) | Backend router (`backend/app/api/v1/`) |
|---|---|
| Sign-in, sign-up, logout | `auth.py` |
| `getMe`, `updateMe`, `deactivateMe`, `resubmitVerification` | `me.py` |
| Notifications | `notifications.py` |
| Student and mentor profile, availability | `profiles.py` |
| `getStudent` | `students.py` |
| `listTags` | `tags.py` |
| `listMentors`, `getMentor`, `getMentorSuggestions` | `mentors.py` |
| Requests | `requests.py` |
| Admin verification, tags and settings | `admin/` |
| Mentorships, sessions, feedback, safety, the other admin functions, insights | Not built yet: backend phases 4 to 6 (`backend/plan.md`) |

## Where new code goes

| You're adding | Put it in |
|---|---|
| A screen | `src/pages/<area>/<Name>Page.tsx`, with a route in `router.tsx` under the right guard, and a link in `components/layout/nav.ts` if it belongs in the menu |
| A backend call | `api/contract.ts`, `api/http.ts` and `mocks/api.ts` (see `mocks/README.md`) |
| A type or status | `types/models.ts` or `types/status.ts` |
| A piece used by more than one screen | `src/components/` (by area if it has one) |
| A data hook used by more than one screen | `src/hooks/` |
| Display text, colours or formatting | `lib/labels.ts`, `lib/tone.ts`, `lib/format.ts` |
| A shadcn/ui primitive | `src/components/ui/`, using the shadcn CLI (`components.json`) |
| A mock rule or its test | `mocks/api.ts` and `mocks/api.test.ts` |
