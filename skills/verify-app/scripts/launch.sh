#!/usr/bin/env bash
# Start a private your app stack for verification: its own database on the local Postgres, its own
# native minio process (no containers, no Docker), the worker,
# the API and the built web app, all on free ports. Prints the run id; state in $VP_BASE/run-<id>.
# Usage: .claude/skills/verify-app/scripts/launch.sh        (about 1-2 min warm)
set -euo pipefail
VP_SCRIPTS="$(cd "$(dirname "$0")" && pwd)"
. "$VP_SCRIPTS/lib.sh"
[ -n "$VP_ROOT" ] && [ -f "$VP_ROOT/backend/pyproject.toml" ] || { echo "run from inside a your-app worktree" >&2; exit 1; }
# 0. Sweep verify runs untouched for 24 h (owner, 2026-12-21): their stacks hold Postgres connections and ports.
#    cleanup.sh stops only the PIDs a run recorded and drops only its own databases; evidence is kept.
for st in "$VP_BASE"/run-*/state.env; do
  [ -f "$st" ] && [ -n "$(find "$st" -mmin +1440 2>/dev/null)" ] || continue
  old="$(basename "$(dirname "$st")")"; old="${old#run-}"
  "$VP_SCRIPTS/cleanup.sh" "$old" --keep-evidence >/dev/null 2>&1 && echo "swept verify run $old (untouched for 24 h)"
done
ID="$(date +%m%d-%H%M%S)-$$"
RUN="$VP_BASE/run-$ID"; EVID="$VP_EVIDENCE_BASE/$ID"; LOGS="$RUN/logs"
mkdir -p "$LOGS" "$RUN/home" "$EVID"; chmod 700 "$RUN"
NAME="pmverify-$ID"; NAME="${NAME//[^a-zA-Z0-9-]/-}"
DB="pmverify_${ID//[^a-zA-Z0-9]/_}"
PG_PORT=$VP_PG_PORT; MINIO_PORT=$(vp_free_port); API_PORT=${VP_API_PORT:-8100}; WEB_PORT=$(vp_free_port)
API_URL="http://127.0.0.1:$API_PORT"; WEB_URL="http://127.0.0.1:$WEB_PORT"
STATE="$RUN/state.env"
cat >"$STATE" <<EOS
RUN_ID=$ID
VP_ROOT=$VP_ROOT
DB=$DB
RUN=$RUN
EVID=$EVID
NAME=$NAME
API_PORT=$API_PORT
WEB_PORT=$WEB_PORT
PG_PORT=$PG_PORT
MINIO_PORT=$MINIO_PORT
API_URL=$API_URL
WEB_URL=$WEB_URL
EOS
fail() { echo "launch failed: $* (logs: $LOGS). Running cleanup." >&2; "$(dirname "$0")/cleanup.sh" "$ID" --keep-evidence >&2 || true; exit 1; }
trap 'fail "line $LINENO"' ERR

# 1. Toolchains (no-ops when installed). pnpm 12 is pinned; if `pnpm -v` errors ENOEXEC see SKILL.md Gotchas.
[ -x "$VP_ROOT/backend/.venv/bin/your-app" ] || (cd "$VP_ROOT/backend" && uv sync --all-groups --extra computerd >"$LOGS/uv.log" 2>&1)
[ -d "$VP_ROOT/web/node_modules" ] || (cd "$VP_ROOT" && ${PNPM:-pnpm} install --frozen-lockfile >"$LOGS/pnpm.log" 2>&1)

# 2. A database of its own on the local Postgres, and a native minio on a free port (data in the run dir).
#    Nothing shared is restarted; the role `your-app` is created once if missing.
command -v minio >/dev/null || { echo "minio missing: brew install minio" >&2; exit 1; }
vp_psql -c "select 1" >/dev/null
vp_psql -c "do \$\$ begin if not exists (select from pg_roles where rolname='your-app') then create role your-app login createdb password 'your-app'; end if; end \$\$;"
vp_psql -c "create database \"$DB\" owner your-app"
echo "DB_UP=1" >>"$STATE"
# Free Postgres connections: tests on 8 workers need about 80; fewer free means gates must run with fewer workers.
PG_FREE=$(vp_psql -c "select current_setting('max_connections')::int - count(*) from pg_stat_activity")
echo "PG_FREE=$PG_FREE" >>"$STATE"
[ "$PG_FREE" -lt 80 ] && echo "only $PG_FREE Postgres connections free: run gates with GATES_WORKERS=$(( PG_FREE / 10 > 1 ? PG_FREE / 10 : 1 ))"
MINIO_ROOT_USER=your-app MINIO_ROOT_PASSWORD=your-app1234 MINIO_BROWSER=off \
  minio server "$RUN/minio" --address "127.0.0.1:$MINIO_PORT" --console-address "127.0.0.1:$(vp_free_port)" \
  >"$LOGS/minio.log" 2>&1 & echo "MINIO_PID=$!" >>"$STATE"
vp_wait 60 curl -fsS "http://127.0.0.1:$MINIO_PORT/minio/health/ready"
AWS_ACCESS_KEY_ID=your-app AWS_SECRET_ACCESS_KEY=your-app1234 "$VP_ROOT/backend/.venv/bin/python" -I -c '
import sys, boto3
s3 = boto3.client("s3", endpoint_url=sys.argv[1], region_name="us-east-1")
have = {b["Name"] for b in s3.list_buckets().get("Buckets", [])}
for b in ("artifacts", "snapshots", "skills"):
    b in have or s3.create_bucket(Bucket=b)' "http://127.0.0.1:$MINIO_PORT"

# 3. Environment for the backend processes (never the person's ~/.your-app/config).
export APP_CONFIG_FILE=/nonexistent/your-app-config APP_ENV=dev APP_WORKER_INSTANCE="$NAME"
export APP_WORKER_DATABASE_URL="postgresql://your-app:your-app@127.0.0.1:$PG_PORT/$DB"
export APP_API_DATABASE_URL="postgresql+asyncpg://your-app:your-app@127.0.0.1:$PG_PORT/$DB"
export APP_WORKER_S3_ENDPOINT="http://127.0.0.1:$MINIO_PORT" APP_S3_PUBLIC_ENDPOINT="http://127.0.0.1:$MINIO_PORT"
export APP_API_PUBLIC_BASE_URL="$API_URL" APP_API_WEB_BASE_URL="$WEB_URL"
export APP_API_CORS_ORIGINS="$WEB_URL,http://127.0.0.1:$WEB_PORT"
export APP_WORKER_FRAME_DRIVER=computerd APP_MACHINES_ENABLED=true APP_MACHINES_PAPER=true
# One person drives a verify stack: the API pool sized for a 50-user load test (32 + 32) held ~40 of the shared
# Postgres's 100 connections per stack, and two stacks starved the gates (2026-12-21). 4 + 4 is plenty here.
export APP_API_DB_POOL_SIZE=4 APP_API_DB_MAX_OVERFLOW=4
set -a; . "$HOME/.your-app/config"; set +a   # the model key only; never printed
cd "$VP_ROOT/backend"
# 3b. Real agent turns are OFF by default (owner, 2026-12-21: probes fake the chat and the artifacts; no computerd or
#     device unless the spec asks). VP_REAL_TURNS=1 turns them on, and then the computer must boot or launch stops.
if [ "${VP_REAL_TURNS:-0}" = 1 ]; then
  .venv/bin/python -I "$VP_SCRIPTS/computer-check.py" 2>&1 | tee "$LOGS/computer-check.log"; [ "${PIPESTATUS[0]}" = 0 ] || fail "computerd cannot start a computer (see computer-check.log)"
else echo "real turns off: probes start from seedTask (no model turn, no computer)"; fi
.venv/bin/alembic upgrade head >"$LOGS/migrate.log" 2>&1
.venv/bin/your-app models seed >>"$LOGS/migrate.log" 2>&1
.venv/bin/your-app skills seed >>"$LOGS/migrate.log" 2>&1

# 4. Worker first (it creates the DBOS system database the API needs), then the API.
.venv/bin/your-app run worker >"$LOGS/worker.log" 2>&1 & echo "WORKER_PID=$!" >>"$STATE"
vp_wait 180 grep -q "worker ready" "$LOGS/worker.log"
.venv/bin/your-app run api --port "$API_PORT" >"$LOGS/api.log" 2>&1 & echo "API_PID=$!" >>"$STATE"
vp_wait 60 curl -fsS "$API_URL/healthz"

# 5. The web app, built for THIS API and served as a static SPA from the run dir (scaffolding:
#    web/build and web/.react-router are gitignored build output; cleanup.sh leaves them, they are ignored).
cd "$VP_ROOT/web"
VITE_APP_API_URL="$API_URL" node_modules/.bin/react-router build >"$LOGS/web-build.log" 2>&1
rm -rf "$RUN/webroot"; cp -R build/client "$RUN/webroot"
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port "$WEB_PORT" --strictPort --outDir "$RUN/webroot" >"$LOGS/web.log" 2>&1 & echo "WEB_PID=$!" >>"$STATE"
vp_wait 30 curl -fsS "$WEB_URL/login"
node_modules/.bin/playwright install --only-shell chromium >"$LOGS/playwright.log" 2>&1 || true
trap - ERR
echo "launched run $ID: api $API_URL  web $WEB_URL  evidence $EVID"
echo "next: scripts/doctor.sh $ID"
