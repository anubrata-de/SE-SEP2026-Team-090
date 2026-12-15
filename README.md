# SE-SEP2026-Team-090

Student Mentoring & Career Support Platform.

- **Product design and rules:** [PRODUCT.md](PRODUCT.md)
- **Requirements, data entities and API list:** [REQUIREMENTS-ANALYSIS.md](REQUIREMENTS-ANALYSIS.md)
- **Frontend (Milestone 2):** [frontend/README.md](frontend/README.md) has install and run steps and the demo logins.
- **Backend:** [backend/README.md](backend/README.md) covers the FastAPI app, IITM Google sign-in and the `/api/v1` endpoints.

## Quick start

Run both locally on the demo data, with no PostgreSQL and no Google setup:

1. **Backend:** follow "Quickest start" in [backend/README.md](backend/README.md#setup). The API runs at http://localhost:8000.
2. **Frontend:** follow [frontend/README.md](frontend/README.md#setup) with the "Real backend, dev sign-in" mode, open http://localhost:5173, and use the Student, Mentor or Admin shortcut.

For PostgreSQL, the tests and real Google sign-in, see each README.

After that first setup, one command starts both from the repository root:

```bash
./start-local.sh
```

It checks the setup and the ports, starts PostgreSQL if the backend needs it and Homebrew manages it, and reinstalls the frontend's packages when `package-lock.json` has changed. Then it runs the backend and the frontend with labelled output, and prints the addresses once both answer. Ctrl-C stops both; PostgreSQL keeps running.

## Architecture

The main parts of the app and how they connect. Each code box links to its source file, and there is an [interactive version on GitDiagram](https://gitdiagram.com/anubratade2109/se-sep2026-team-090). For the details, see [backend/ARCHITECTURE.md](backend/ARCHITECTURE.md) and [frontend/ARCHITECTURE.md](frontend/ARCHITECTURE.md).

```mermaid
%% Based on https://gitdiagram.com/anubratade2109/se-sep2026-team-090, with missing links added from the code
flowchart TD

subgraph group_identity_profiles["Identity and profiles"]
  node_auth_router["Auth router<br/>[router.py]"]
  node_accounts_service["Accounts service<br/>[service.py]"]
  node_profiles_service["Profiles service<br/>[service.py]"]
  node_database_store[("Database models<br/>[base.py]")]
end

subgraph group_matching_requests["Discovery and requests"]
  node_discovery_service["Mentor discovery<br/>[service.py]"]
  node_requests_service["Mentoring requests<br/>[service.py]"]
  node_tags_service["Tags service<br/>[service.py]"]
end

subgraph group_mentorship_sessions["Mentorship and sessions"]
  node_mentorships_service["Mentorships lifecycle<br/>[service.py]"]
  node_sessions_service["Sessions service<br/>[service.py]"]
  node_notifications_service["Notifications service<br/>[service.py]"]
end

subgraph group_admin_governance["Admin and governance"]
  node_rules_service["Rules settings<br/>[service.py]"]
  node_safety_service["Safety reports<br/>[service.py]"]
  node_insights_service["Insights service<br/>[service.py]"]
  node_audit_service["Audit log<br/>[service.py]"]
end

subgraph group_frontend_experience["Frontend experience"]
  node_frontend_app["Frontend app<br/>[App.tsx]"]
  node_frontend_routes["Frontend routes<br/>[index.tsx]"]
  node_api_http["API HTTP client<br/>[http.ts]"]
  node_find_mentors_page["Find mentors page<br/>[index.tsx]"]
  node_mentor_inbox_page["Mentor inbox page<br/>[index.tsx]"]
  node_mentorship_detail_page["Mentorship detail page<br/>[index.tsx]"]
end

node_student_actor(("Student actor"))
node_mentor_actor(("Mentor actor"))
node_admin_actor(("Admin actor"))
node_google_signin["IITM Google sign-in"]

node_auth_router -->|"calls"| node_accounts_service
node_google_signin -.->|"authenticates via"| node_auth_router
node_accounts_service -->|"uses"| node_profiles_service
node_accounts_service -->|"records audit via"| node_audit_service
node_accounts_service -->|"notifies via"| node_notifications_service
node_accounts_service -->|"suspends and ends via"| node_mentorships_service
node_accounts_service -->|"cancels requests via"| node_requests_service
node_accounts_service -->|"reads"| node_rules_service
node_profiles_service -->|"reads"| node_rules_service
node_profiles_service -->|"manages"| node_tags_service
node_profiles_service -->|"records audit via"| node_audit_service
node_profiles_service -->|"verifies new students via"| node_accounts_service
node_discovery_service -->|"searches"| node_profiles_service
node_discovery_service -->|"reads"| node_rules_service
node_discovery_service -->|"filters by"| node_tags_service
node_requests_service -->|"checks matches via"| node_discovery_service
node_requests_service -->|"creates mentorship via"| node_mentorships_service
node_requests_service -->|"notifies via"| node_notifications_service
node_requests_service -->|"reads profiles via"| node_profiles_service
node_requests_service -->|"reads"| node_rules_service
node_requests_service -->|"records audit via"| node_audit_service
node_mentorships_service -->|"notifies via"| node_notifications_service
node_mentorships_service -->|"records audit via"| node_audit_service
node_mentorships_service -->|"reads profiles via"| node_profiles_service
node_mentorships_service -->|"reads"| node_rules_service
node_sessions_service -->|"operates within"| node_mentorships_service
node_sessions_service -->|"notifies via"| node_notifications_service
node_sessions_service -->|"reads"| node_rules_service
node_sessions_service -->|"records audit via"| node_audit_service
node_safety_service -->|"acts on"| node_accounts_service
node_safety_service -->|"acts on"| node_mentorships_service
node_safety_service -->|"records audit via"| node_audit_service
node_rules_service -->|"records audit via"| node_audit_service
node_insights_service -->|"aggregates"| node_discovery_service
node_insights_service -->|"aggregates"| node_mentorships_service
node_insights_service -->|"reads profiles via"| node_profiles_service
node_insights_service -->|"reads"| node_rules_service
node_tags_service -->|"records audit via"| node_audit_service
node_accounts_service -->|"persists to"| node_database_store
node_profiles_service -->|"persists to"| node_database_store
node_mentorships_service -->|"persists to"| node_database_store
node_student_actor -.->|"uses"| node_frontend_app
node_mentor_actor -.->|"uses"| node_frontend_app
node_admin_actor -.->|"uses"| node_frontend_app
node_api_http -.->|"calls over HTTP"| node_auth_router
node_api_http -.->|"calls over HTTP"| group_matching_requests
node_api_http -.->|"calls over HTTP"| group_mentorship_sessions
node_api_http -.->|"calls over HTTP"| group_admin_governance
node_frontend_app -.->|"renders"| node_frontend_routes
node_frontend_app -->|"checks the session via"| node_api_http
node_frontend_routes -->|"opens"| node_find_mentors_page
node_frontend_routes -->|"opens"| node_mentor_inbox_page
node_frontend_routes -->|"opens"| node_mentorship_detail_page
node_find_mentors_page -->|"loads data via"| node_api_http
node_mentor_inbox_page -->|"loads data via"| node_api_http
node_mentorship_detail_page -->|"loads data via"| node_api_http

click node_auth_router "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/auth/router.py"
click node_accounts_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/accounts/service.py"
click node_profiles_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/profiles/service.py"
click node_database_store "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/db/base.py"
click node_discovery_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/discovery/service.py"
click node_requests_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/requests/service.py"
click node_tags_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/tags/service.py"
click node_mentorships_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/mentorships/service.py"
click node_sessions_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/sessions/service.py"
click node_notifications_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/notifications/service.py"
click node_rules_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/rules/service.py"
click node_safety_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/safety/service.py"
click node_insights_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/insights/service.py"
click node_audit_service "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/backend/app/modules/audit/service.py"
click node_frontend_app "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/frontend/src/App.tsx"
click node_frontend_routes "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/frontend/src/routes/index.tsx"
click node_api_http "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/frontend/src/api/http.ts"
click node_find_mentors_page "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/frontend/src/pages/student/FindMentors/index.tsx"
click node_mentor_inbox_page "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/frontend/src/pages/mentor/Inbox/index.tsx"
click node_mentorship_detail_page "https://github.com/anubratade2109/se-sep2026-team-090/blob/main/frontend/src/pages/mentorship/Detail/index.tsx"

classDef toneNeutral fill:#f8fafc,stroke:#334155,stroke-width:1.5px,color:#0f172a
classDef toneBlue fill:#dbeafe,stroke:#2563eb,stroke-width:1.5px,color:#172554
classDef toneAmber fill:#fef3c7,stroke:#d97706,stroke-width:1.5px,color:#78350f
classDef toneMint fill:#dcfce7,stroke:#16a34a,stroke-width:1.5px,color:#14532d
classDef toneRose fill:#ffe4e6,stroke:#e11d48,stroke-width:1.5px,color:#881337
classDef toneIndigo fill:#e0e7ff,stroke:#4f46e5,stroke-width:1.5px,color:#312e81
classDef toneTeal fill:#ccfbf1,stroke:#0f766e,stroke-width:1.5px,color:#134e4a
class node_auth_router,node_accounts_service,node_profiles_service,node_database_store toneBlue
class node_discovery_service,node_requests_service,node_tags_service toneAmber
class node_mentorships_service,node_sessions_service,node_notifications_service toneMint
class node_rules_service,node_safety_service,node_insights_service,node_audit_service toneRose
class node_frontend_app,node_frontend_routes,node_api_http,node_find_mentors_page,node_mentor_inbox_page,node_mentorship_detail_page,node_student_actor,node_mentor_actor,node_admin_actor,node_google_signin toneIndigo
```
