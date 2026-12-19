# SE-SEP2026-Team-090

Student Mentoring & Career Support Platform.

- **Product design and rules:** [PRODUCT.md](PRODUCT.md)
- **Requirements, data entities and API list:** [REQUIREMENTS-ANALYSIS.md](REQUIREMENTS-ANALYSIS.md)
- **Frontend (Milestone 2):** [frontend/README.md](frontend/README.md) has install and run steps and the demo logins.
- **Backend:** [backend/README.md](backend/README.md) covers the FastAPI app, IITM Google sign-in and the `/api/v1` endpoints.

## Team

Team 090 built this for the Software Engineering Project, September 2026 term, at the Degree level of the IIT Madras BS Degree in Data Science and Application.

| Member | Role | GitHub |
|---|---|---|
| Soumya Mazumdar | Project Manager | [@mazumdarsoumya](https://github.com/mazumdarsoumya) |
| Anubrata De | Scrum Master | [@anubrata-de](https://github.com/anubrata-de) |
| Samyabrata Roy | Backend Developer | [@samyaroy](https://github.com/samyaroy) |
| Sayantan Dey | Frontend Developer | [@22f3002449](https://github.com/22f3002449) |

See [CONTRIBUTING.md](.github/CONTRIBUTING.md) to contribute and [License.md](License.md) for attribution and copyright.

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

## Hosting

The live site is https://mentor-connect-sigma.vercel.app, on free plans:

- **Vercel** (Hobby) runs both halves as one project, set up in [vercel.json](vercel.json): the frontend build serves every page, and requests under `/api/` go to the FastAPI backend, so they share one domain and the session cookie just works. Functions run in Singapore (`sin1`).
- **Neon** (Free) holds the PostgreSQL database, also in Singapore. The backend creates any missing tables when it starts.

**Deploys are manual.** `git.deploymentEnabled: false` in `vercel.json` stops pushes from deploying, to save the free plan's build and function allowance. To publish `main`: in the Vercel dashboard, open the project, go to **Deployments**, choose **Create Deployment**, and enter `main`; or **Redeploy** the latest production deployment to rebuild it with new environment variables.

**Settings** are Vercel environment variables (Project → Settings → Environment Variables), the same names as in `backend/.env.example` and `frontend/.env.example`: `APP_ENV=production`, `DATABASE_URL` (Neon's direct connection, not the `-pooler` one, because live notifications use `LISTEN`), `SECRET_KEY`, `SESSION_HTTPS_ONLY=true`, `CORS_ORIGINS`, `GOOGLE_CLIENT_ID`, `ADMIN_EMAILS`, `JOB_INTERVAL_SECONDS=0` (the scheduled jobs run before each read instead, since functions don't stay running), and for the frontend build `VITE_USE_MOCKS=false` and `VITE_GOOGLE_CLIENT_ID`. `VITE_` values are built into the frontend, so redeploy after changing one.

**Free-plan limits to know:** Neon stores up to 1 GB and pauses the database after 5 idle minutes; the first request after that waits a moment while it wakes. A Vercel function runs for at most 300 seconds, so an open notification stream reconnects every 5 minutes on its own.
