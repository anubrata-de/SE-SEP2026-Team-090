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
