# Backend architecture

How the backend's files are laid out, what each one is for, and how a request moves through them. For setup and the endpoint list, see [README.md](README.md). For what's built and what comes next, see [plan.md](plan.md).

## At a glance

- **Stack:** FastAPI, SQLAlchemy 2 and PostgreSQL (psycopg 3), tested with pytest.
- **Routes:** every route is under `/api/v1`. The frontend calls exactly these paths (`frontend/src/api/http.ts`).
- **Layers:** each feature module (`app/modules/<area>/`) owns its routes, rules and request/response shapes. Shared building blocks live in `app/common/` and `app/db/`; who may call a route is decided in `app/middlewares/`. `app/api/v1/router.py` only mounts each module's routers.

```
backend/
├── .env.example          Every setting with its default. Copy it to .env (not committed)
├── .gitignore
├── ARCHITECTURE.md       This file
├── README.md             Running it, the endpoint list, Google setup, the production checklist
├── plan.md               The phases: what's built, what's next, and the decisions to confirm
├── pyproject.toml        Dependencies ([project], the same pins as requirements*.txt) and pytest settings
├── requirements.txt      Runtime dependencies (pinned)
├── requirements-dev.txt  Adds pytest and httpx for tests
├── app/                  The application (below)
└── tests/                The test suite (below)
```

## `app/`: the application

```
app/
├── __main__.py           `python -m app`: runs uvicorn on PORT, reloading in development
├── main.py               The ASGI entry point (`uvicorn app.main:app`)
├── factory.py            create_app(): engine, session factory, middleware, error handlers,
│                         routers, and the background job loop
├── config.py             Settings from environment variables or .env. Refuses unsafe production
│                         values and accepts only PostgreSQL URLs
├── deps.py               Shared dependencies: settings, DB session, the Google verifier, and DueJobs
│                         (runs overdue jobs before a read)
├── errors.py             ApiError and the error body {code, message, fields}. Validation errors are 400
├── jobs.py               Scheduled jobs: run_due() before reads, run_forever() in the background
│
├── api/v1/               router.py mounts every module's routers under /api/v1; health.py
├── common/               Building blocks with no business rules
├── db/                   The database base, sessions, the table registry and schema.sql
├── middlewares/          Who may call a route: the current user and role guards
└── modules/              The features: routes, tables, rules and request/response shapes
```

### `app/api/v1/`: mounting the routes

```
api/v1/
├── router.py             Mounts every module's router (and admin_router under /admin), in match order
└── health.py             GET /health
```

### `app/modules/`: features

Each feature is a folder with the same set of files, following the npcyf-backend module pattern. A file a module doesn't need is left out.

| File | Holds |
|---|---|
| `router.py` | The module's routes: paths, the role allowed to call each one (a `middlewares/auth.py` guard), and the request and response bodies. Thin: it calls `service.py` |
| `admin_router.py` | The module's `/admin` routes, admins only. `api/v1/router.py` mounts them under `/admin` |
| `constants.py` | The schema's structure: table names, enums, field limits, lifecycles (`{from: {to, ...}}`) and audit actions. Imports nothing from other layers |
| `models.py` | SQLAlchemy tables, built from `constants.py` |
| `schemas.py` | Pydantic request and response bodies. Field names match `frontend/src/types/models.ts` |
| `service.py` | The rules: checks, status changes, audit rows, notifications, commits |
| `jobs.py` | Scheduled work, if the feature has any |

| Module | Tables | Routes | Purpose |
|---|---|---|---|
| `auth/` | none | `/auth`: Google sign-in, student sign-up, mentor application, logout | `google.py` checks Google's ID token (and the dev stand-in `dev:<email>`); `email_rules.py` decides which IITM accounts may sign in and their role; `signup_tokens.py` carries a checked identity to sign-up; `sessions.py` keeps only the user id in the signed cookie |
| `accounts/` | `users` | `/me`: read, rename, resubmit, deactivate. Admin: verification queue, verify, reject | Sign-up, admin creation, verification (D-11), rename, deactivation (R10) |
| `profiles/` | `student_profiles`, `mentor_profiles`, `profile_tags`, `career_steps` | `/me/student-profile`, `/me/mentor-profile`, availability; `students_router.py`: `/students/{id}` | Profiles, profile tags, a mentor's career path, availability, places used (R3) |
| `tags/` | `tags` | `/tags`. Admin: every tag; create, rename, switch on and off | The admin-managed pathway, domain and skill lists |
| `discovery/` | none | `/mentors`: search, suggestions, a mentor's page | Search, a mentor's page, suggestions, match scores, request eligibility. `links.py` gathers what links a student to mentors (requests, mentorships, cooldowns, blocks, ratings) |
| `requests/` | `mentoring_requests` | `/requests`: send, list, read, accept, decline, withdraw | Requests and their limits (R1 to R6). `jobs.py` handles expiry and reminders (D-02) |
| `mentorships/` | `mentorships` | none yet (Phase 4) | Starting a mentorship on accept, and ending them on deactivation. Phase 4 adds the lifecycle |
| `notifications/` | `notifications` | `/me/notifications`: list, mark one read, mark all read | In-app notifications, written in the same transaction as the change they report |
| `audit/` | `audit_log` | none | The append-only audit log (R11). A database trigger refuses UPDATE and DELETE |
| `rules/` | `rule_settings` | Admin: read and change the rule values | Admin-editable rule values (R14), with defaults in `constants.py` |

### `app/middlewares/`: who may call a route

```
middlewares/
└── auth.py               CurrentUser (401 with no session), require_roles() and the role guards:
                          AdminUser, StudentUser, MentorUser, StudentOrMentor, MentorOrAdmin, ...
```

### `app/common/`: building blocks

```
common/
├── clock.py              utcnow(): the app's "now". Tests move it forward with clock.advance()
├── locks.py              get_for_update() (SELECT ... FOR UPDATE) and advisory_lock()
├── transitions.py        require_transition(): an unlisted status change is 409 INVALID_TRANSITION (R13)
├── pagination.py         Page[T] {items, total, page, page_size} and paginate()
└── schemas.py            Model: the base for every request and response body
```

### `app/db/`: database

```
db/
├── base.py               Base with constraint naming, UTCDateTime (timestamptz), enum_column(), fk()
├── session.py            make_engine() (sessions in UTC) and get_db() (one session per request)
├── registry.py           Imports every module's models, so Base.metadata has every table
├── schema.py             `python -m app.db.schema [--check]`: writes or checks schema.sql
├── schema.sql            The whole schema in one file, generated from the models
└── mock_data.py          USE_MOCK_DATA: serves the gitignored mock_data/ folder from a throwaway SQLite copy
```

`schema.sql` is the same DDL the app runs on startup (`metadata.create_all`), so the file and the database can't drift apart. `tests/test_schema.py` fails if the file is stale.

## `tests/`

The tests mirror `app/modules/`: one folder per module.

```
tests/
├── conftest.py           Rebuilds the *_test database once per run and empties it before each test.
│                         Fixtures: app, browser (another cookie jar), client, google, world
├── helpers.py            make_settings(), FakeGoogle, sign-in and sign-up helpers, expect_error()
├── world.py              World: builds students, mentors and requests through the API
├── test_app.py           Health, /api/v1 routing, CORS, the error shape
├── test_schema.py        schema.sql is current; every table and the audit trigger exist
├── accounts/             verification, resubmission, deactivation
├── auth/                 Google sign-in and sign-up, email rules, settings
├── profiles/  tags/  rules/  discovery/  requests/  notifications/  audit/
└── common/               row locks
```

The tests run against a real PostgreSQL database, so row locks and the audit trigger are exercised for real. Time-based rules use `clock.advance()` rather than waiting.

## How a request flows

```
HTTP request
  → CORSMiddleware            only the frontend origin, with cookies
  → SessionMiddleware         reads the signed session cookie
  → modules/<area>/router.py  the matching route; FastAPI resolves its dependencies:
       get_db                 one database session for the whole request
       DueJobs                runs overdue jobs first (request, mentor and notification routes)
       CurrentUser / guard    loads the user from the session: 401 if none, 403 for the wrong role
       body and query         validated against modules/<area>/schemas.py: 400 VALIDATION
  → modules/<area>/service.py
       lock rows              get_for_update(), student before mentor before request
       check                  require_transition(), limits read from get_rules()
       change                 update the rows
       record                 audit.record() for a status change; notify() whoever should know
       commit                 once, so the change, its audit row and its notifications land together
  → response body             a schema from modules/<area>/schemas.py, never a raw table row
                              (that's how other users' emails stay out of responses, R7)

Any ApiError on the way    → {"code", "message", "fields"?} with its HTTP status
```

Scheduled jobs (`app/jobs.py`) run the same services outside a request. `DueJobs` runs them before the reads that depend on them, and `run_forever()` runs them every `JOB_INTERVAL_SECONDS`, started from the app's lifespan in `factory.py`.

## What may import what

```
api/v1/router.py     ──►  every module's router.py and admin_router.py
modules/*/router     ──►  module services, schemas and constants (a model only for a lookup), deps,
                          middlewares, common
modules/*/service    ──►  other modules' services, models, schemas and constants; common; errors; auth helpers
modules/*/schemas    ──►  constants and other modules' schemas; common/schemas.py
modules/*/models     ──►  constants (their own, and other modules' for foreign-key table names); db/base; common/clock
modules/*/constants  ──►  other modules' constants only
modules/auth helpers ──►  config, errors, and the accounts module's constants and User model
common               ──►  errors only
middlewares          ──►  deps, errors, the accounts module's constants and User model, auth sessions
deps.py, jobs.py     ──►  module services and jobs (deps.py also config, db and the Google verifier)
db/registry.py       ──►  every module's models (no other db file imports a module)
```

These rules keep the import graph free of cycles:

- `constants.py` files import only other constants.
- Models refer to another module's table by the name in that module's `constants.py`, and to another module's class only inside `TYPE_CHECKING`.
- Nothing in `common/` or `db/` imports a service, and no service imports a router or `middlewares/`.

## Where new code goes

| You're adding | Put it in |
|---|---|
| A new feature area | `app/modules/<area>/` with `constants.py` first; register its models in `db/registry.py`; run `python -m app.db.schema`; add the module's `router.py` (and `admin_router.py`) and include them in `app/api/v1/router.py` |
| A new endpoint in an existing area | The module's `router.py` (or `admin_router.py`), calling a new function in its `service.py` |
| A table, column, enum value or limit | The module's `constants.py` and `models.py`, then regenerate `schema.sql`. There are no migrations yet: recreate your local database (README) |
| A rule number (a limit, a number of days) | A new key in `modules/rules/constants.py` `DEFAULT_RULES` and a field on `Rules`, never a constant in a service |
| Scheduled work | A `jobs.py` in the module, called from `app/jobs.py` `run_due()` |
| A new error code | Raise `ApiError` in the service, and add the code to `frontend/src/api/errors.ts` |
| Tests | `tests/<area>/test_<topic>.py`, building data with the `world` fixture |
