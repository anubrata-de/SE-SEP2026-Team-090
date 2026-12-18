#!/usr/bin/env bash
# Starts Mentor Connect on this machine: the backend API and the frontend dev server, and
# PostgreSQL too if the backend needs it and it isn't running.
#
#   ./start-local.sh
#
# Ctrl-C stops the backend and the frontend. PostgreSQL is left running.
#
# Set each side up once first, as its README says: backend/README.md (Setup: .venv, .env and the
# databases) and frontend/README.md (Setup). The ports are the servers' own settings: PORT in
# backend/.env (default 8000) and FRONTEND_PORT in frontend/.env (default 5173).

set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
backend="$root/backend"
frontend="$root/frontend"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'start-local: %s\n' "$*" >&2
  exit 1
}

# The last KEY=value in an env file, read without sourcing the file (it holds secrets).
env_value() {
  [ -f "$1" ] || return 0
  sed -n "s/^[[:space:]]*$2[[:space:]]*=[[:space:]]*//p" "$1" | tail -n 1 | tr -d '\r' |
    sed -e 's/[[:space:]]#.*$//' -e 's/[[:space:]]*$//' -e 's/^"\(.*\)"$/\1/' -e "s/^'\(.*\)'\$/\1/"
}

# A backend setting: the environment wins over backend/.env, as in app/config.py.
backend_setting() {
  local value
  value="$(printenv "$1" || true)"
  [ -n "$value" ] || value="$(env_value "$backend/.env" "$1")"
  printf '%s' "${value:-$2}"
}

# A frontend setting, looked up in the order Vite uses for `npm run dev`.
frontend_setting() {
  local value file
  value="$(printenv "$1" || true)"
  for file in .env.development.local .env.development .env.local .env; do
    [ -n "$value" ] || value="$(env_value "$frontend/$file" "$1")"
  done
  printf '%s' "${value:-$2}"
}

# ---- Checks ---------------------------------------------------------------------------------

[ -x "$backend/.venv/bin/python" ] || fail "backend/.venv is missing. Set up the backend first: backend/README.md, Setup."
[ -f "$backend/.env" ] || fail "backend/.env is missing. Copy backend/.env.example to backend/.env (backend/README.md, Setup)."
command -v npm >/dev/null 2>&1 || fail "npm isn't installed. The frontend needs Node.js: frontend/README.md, Setup."

backend_port="$(backend_setting PORT 8000)"
frontend_port="$(frontend_setting FRONTEND_PORT 5173)"
backend_url="http://localhost:$backend_port"
frontend_url="http://localhost:$frontend_port"

if command -v lsof >/dev/null 2>&1; then
  for port in "$backend_port" "$frontend_port"; do
    if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
      lsof -nP -iTCP:"$port" -sTCP:LISTEN >&2
      fail "port $port is already in use, by the process above. Stop it, or change the port in .env."
    fi
  done
fi

case "$(backend_setting CORS_ORIGINS http://localhost:5173)" in
  *"$frontend_url"*) ;;
  *) say "Note: CORS_ORIGINS in backend/.env doesn't list $frontend_url, so the browser will block the frontend's API calls." ;;
esac

# PostgreSQL, unless the backend answers from the demo data instead (USE_MOCK_DATA=true).
case "$(backend_setting USE_MOCK_DATA false | tr '[:upper:]' '[:lower:]')" in
  true | 1 | yes | on) say "The backend uses the demo data (USE_MOCK_DATA), so PostgreSQL isn't needed." ;;
  *)
    if command -v pg_isready >/dev/null 2>&1; then
      # pg_isready takes the URL without SQLAlchemy's driver name: postgresql+psycopg:// -> postgresql://
      database="$(backend_setting DATABASE_URL '' | sed 's/^postgresql+[a-z0-9]*:/postgresql:/')"
      if ! pg_isready -q -d "$database"; then
        formula="$(brew services list 2>/dev/null | awk '/^postgresql/ { print $1; exit }' || true)"
        if [ -n "$formula" ]; then
          say "Starting PostgreSQL ($formula)…"
          brew services start "$formula" >/dev/null
          for _ in $(seq 30); do
            if pg_isready -q -d "$database"; then break; fi
            sleep 1
          done
        fi
        pg_isready -q -d "$database" ||
          fail "PostgreSQL isn't accepting connections. Start it (backend/README.md, Setup), or set USE_MOCK_DATA=true in backend/.env to run without it."
      fi
    else
      say "Note: pg_isready isn't installed, so PostgreSQL wasn't checked."
    fi
    ;;
esac

# The frontend's packages, installed or brought up to date when the lockfile has changed.
if [ "$frontend/package-lock.json" -nt "$frontend/node_modules/.package-lock.json" ]; then
  say "Installing the frontend's packages (npm ci)…"
  (cd "$frontend" && npm ci --no-audit --no-fund)
fi

# ---- Servers --------------------------------------------------------------------------------

# Each server runs in its own process group, so stopping a group also stops what it started
# (uvicorn's reloader and worker, npm and Vite), and Ctrl-C only reaches this script.
set -m
groups=""

stop() {
  trap - EXIT INT TERM HUP
  set +e # Stop everything, even if a step fails (bash 3.2 would also exit on an ordinary failed check).
  [ -n "$groups" ] || return 0
  say ""
  say "Stopping the backend and the frontend…"
  local group alive
  for group in $groups; do kill -TERM -- "-$group" 2>/dev/null; done
  for _ in $(seq 20); do
    alive=""
    for group in $groups; do
      if kill -0 -- "-$group" 2>/dev/null; then alive=1; fi
    done
    if [ -z "$alive" ]; then return 0; fi
    sleep 0.25
  done
  for group in $groups; do kill -KILL -- "-$group" 2>/dev/null; done
}
trap stop EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
trap 'exit 129' HUP # The terminal closed: the servers aren't in its foreground, so they'd keep running.

# Runs a server with its output labelled, and no terminal input (Vite would stop for it in the background).
# The job leaves bash's job table, so bash doesn't print "Terminated" for it when it stops.
start() {
  local label="$1"
  shift
  "$@" </dev/null 2>&1 | awk -v label="$label" '{ print label $0; fflush() }' &
  groups="$groups $(jobs -p %%)"
  disown %%
}

say "Starting the backend on $backend_url and the frontend on ${frontend_url}…"
start "[backend]  " sh -c 'cd "$1" && exec .venv/bin/python -m app' sh "$backend"
start "[frontend] " sh -c 'cd "$1" && exec npm run dev' sh "$frontend"

up() { curl -fsS -o /dev/null --max-time 2 "$1" 2>/dev/null; }
announced=""
while :; do
  for group in $groups; do
    kill -0 -- "-$group" 2>/dev/null || fail "a server stopped (see its output above), so the other one is stopping too."
  done
  if [ -z "$announced" ] && up "$backend_url/api/v1/health" && up "$frontend_url"; then
    announced=1
    say ""
    say "Mentor Connect is running:"
    say "  App:       $frontend_url"
    say "  API docs:  $backend_url/docs"
    say "Press Ctrl-C to stop both."
    say ""
  fi
  sleep 1
done
