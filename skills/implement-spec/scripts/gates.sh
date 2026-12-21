#!/usr/bin/env bash
# gates.sh [--changed BASE [--select]] [--tests "FILE..."] [--tip] [--only a,b] [--skip a,b] [--logdir DIR] [REPO]
# Speed (owner, 2026-12-21: a hung test, not the suite, ate most of each 28-minute run):
#   every pytest test has a time limit (GATES_TEST_TIMEOUT, default 120 s), so a hang fails as one named row;
#   mid-build runs stop after GATES_MAXFAIL failures (default 10); --tip runs everything to the end;
#   --tests "FILE..." (your-app) runs only those test files: the task's rows and the tests it changed (staged widening);
#   pytest workers scale with the run: ceil(tests / GATES_TESTS_PER_WORKER (300)), 2 at least, GATES_MAX_WORKERS (8) at most.
# Runs a repo's tip gates by exit code. One line per gate: `name PASS|FAIL (log)`; on FAIL, the first 15 relevant
# lines. Exit 1 if any gate failed. Go CLI gates: build build-windows vet test gofumpt lint acceptance.
# your-api (has apps/api/manage.py), the same commands as CI: ruff-check (whole apps/api, latest ruff) django-check
# migrations contract-drift pytest copyright test-names i18n-sync web-checks (ruff-format opt-in via --only).
# --changed BASE: Go limits vet/test/lint to changed packages; your-api runs only the groups the diff touches and
# pytest on the PR's changed test files.
# --select (your app, with --changed): select_tests.py writes $LOG/candidates.json; $LOG/selection.json (the agent's
# dropped `may` tests, each {id, why}) is applied if present; pytest runs the listed ids with --testmon-noselect and
# vitest the listed files. An unmapped file or a fullSuite flag runs that side as without --select.
set -u
BASE=""; ONLY=""; SKIP=""; LOG=""; REPO=""; SELECT=""; ONLYTESTS=""; TIP=""
while [ $# -gt 0 ]; do case "$1" in
  --changed) BASE=$2; shift 2;; --only) ONLY=$2; shift 2;; --skip) SKIP=$2; shift 2;;
  --logdir) LOG=$2; shift 2;; --select) SELECT=1; shift;; --tests) ONLYTESTS=$2; shift 2;; --tip) TIP=1; shift;;
  *) REPO=$1; shift;; esac; done
PYLIM="--timeout=${GATES_TEST_TIMEOUT:-120}"
[ -z "$TIP" ] && PYLIM="$PYLIM --maxfail=${GATES_MAXFAIL:-10}"
# workers N: how many xdist workers a run of N tests gets.
workers() { [ "${1:-0}" -le 0 ] && { echo "${GATES_MAX_WORKERS:-8}"; return; }  # unknown count: all workers
  local n=$(( (${1:-0} + ${GATES_TESTS_PER_WORKER:-300} - 1) / ${GATES_TESTS_PER_WORKER:-300} ))
  [ "$n" -lt 2 ] && n=2; [ "$n" -gt "${GATES_MAX_WORKERS:-8}" ] && n=${GATES_MAX_WORKERS:-8}; echo "$n"; }
# count_tests "PYTEST COMMAND": tests it would run (collection only; 0 when it cannot tell).
# (with -qq pytest prints "path.py: N" per file; with -q, one "path::test" line per test)
count_tests() { sh -c "cd backend && $1 --collect-only -q" 2>/dev/null | awk '/\.py: [0-9]+$/ {s += $NF} /::/ {s++} END {print s+0}'; }
SELPY="$(cd "$(dirname "$0")" && pwd -P)/select_tests.py"
REPO=$(cd "${REPO:-.}" && pwd -P) || exit 2
LOG=${LOG:-$(mktemp -d "${TMPDIR:-/tmp}/gates.XXXXXX")}; mkdir -p "$LOG"
export PATH="$HOME/go/bin:$PATH"
FAILS=0; N=0
want() { [ -n "$ONLY" ] && ! [[ ",$ONLY," == *",$1,"* ]] && return 1; [[ ",$SKIP," == *",$1,"* ]] && return 1; return 0; }
# run NAME FILTER_REGEX CMD... ; PASS = exit 0 and (for NAME in gofumpt) empty output
run() {
  local name=$1 re=$2; shift 2; want "$name" || return 0
  N=$((N+1)); local log="$LOG/$name.log"
  "$@" >"$log" 2>&1; local rc=$?
  if [ "$name" = gofumpt ] && [ $rc -eq 0 ] && [ -s "$log" ]; then rc=1; fi
  if [ $rc -eq 0 ]; then echo "$name PASS ($log)"; else
    FAILS=$((FAILS+1)); echo "$name FAIL ($log)"
    { grep -E -e "$re" "$log" || tail -n 15 "$log"; } | head -15 | sed 's/^/  /'
  fi
}
RE_GO='--- FAIL|^FAIL|^panic|\.go:[0-9]+|DATA RACE|^[A-Za-z_./-]+: '
RE_PY='^FAILED|^ERROR|Error|\.py:[0-9]+|^[A-Z][0-9]+ '

if [ -f "$REPO/go.mod" ]; then
  cd "$REPO" || exit 2
  PK='./...'; LINTARGS=''
  if [ -n "$BASE" ] && ! git diff --name-only "$BASE"...HEAD | grep -qE '^(go\.(mod|sum)|\.golangci\.yml)$'; then
    DIRS=$(git diff --name-only --diff-filter=d "$BASE"...HEAD -- '*.go' | xargs -n1 dirname 2>/dev/null | sort -u | while read -r d; do [ -d "$d" ] && echo "./$d"; done | tr '\n' ' ')
    [ -z "$DIRS" ] && { echo "gates: no changed Go packages vs $BASE"; PK=''; } || PK=$DIRS
  fi
  case "$REPO" in *workspaces*) echo "warn: path contains 'workspaces'; go test -race may misbehave";; esac
  if [ -n "$PK" ]; then
    if [ "$PK" = './...' ]; then FILES=.; else FILES=$(git diff --name-only --diff-filter=d "$BASE"...HEAD -- '*.go' | tr '\n' ' '); fi
    run build "$RE_GO" go build ./...
    run build-windows "$RE_GO" env GOOS=windows GOARCH=amd64 go build ./...
    run vet "$RE_GO" go vet $PK
    run test "$RE_GO" go test -race $PK
    # shellcheck disable=SC2086
    run gofumpt '\.go$' gofumpt -l $FILES
    if [ -n "$BASE" ] && [ "$PK" != './...' ]; then run lint "$RE_GO" golangci-lint run $PK; else run lint "$RE_GO" golangci-lint run ./...; fi
    grep -q '^acceptance:' Makefile 2>/dev/null && run acceptance "$RE_GO" make acceptance
  fi
elif [ -f "$REPO/apps/api/manage.py" ]; then
  # Mirrors your-api CI (checked 2026-12-05 against .github/workflows on preview): pull-request-build-lint-api.yml,
  # api-tests.yml, i18n-sync-check.yml, check-test-file-names.yml, copyright-check.yml, pull-request-build-lint-web-apps.yml.
  cd "$REPO" || exit 2
  V="$REPO/apps/api/.venv/bin"; PY="$V/python"; [ -x "$PY" ] || PY=python3
  [ -x "$V/pytest" ] && PYT="$V/pytest" || PYT=pytest
  CHANGED=$( [ -n "$BASE" ] && git diff --name-only --diff-filter=d "$BASE"...HEAD )
  touched() { [ -z "$BASE" ] || echo "$CHANGED" | grep -qE "$1"; }
  # CI passes DATABASE_URL, REDIS_URL and SECRET_KEY as env; locally they live in apps/api/.env (never printed)
  ENVLOAD='[ -f .env ] && set -a && . ./.env && set +a;'

  if touched '^apps/api/'; then
    # CI: `pip install ruff` (latest) then `ruff check apps/api`, the whole tree
    run ruff-check "$RE_PY" uvx ruff check apps/api
    [[ ",$ONLY," == *",ruff-format,"* ]] && run ruff-format "$RE_PY" uvx ruff format --check apps/api
    run django-check "$RE_PY" sh -c "cd apps/api && $ENVLOAD '$PY' manage.py check"
    if [ -n "$BASE" ] && ! echo "$CHANGED" | grep -qE '^apps/api/(app/.*/migrations/.*\.py|migrations_lockfile\.txt)$'; then
      MIG="--lockfile-warn-only"; else MIG=""; fi
    run migrations "$RE_PY" sh -c "cd apps/api && $ENVLOAD '$PY' manage.py makemigrations --check --dry-run $MIG"
    ls apps/api/app/*/management/commands/export_resource_contract.py >/dev/null 2>&1 && \
      run contract-drift "$RE_PY" sh -c "cd apps/api && $ENVLOAD '$PY' manage.py export_resource_contract --check"
    TESTS=$( [ -n "$BASE" ] && echo "$CHANGED" | grep -E '^apps/api/.*(^|/)test_[^/]*\.py$' | sed 's#^apps/api/##' | tr '\n' ' ' )
    # shellcheck disable=SC2086
    run pytest "$RE_PY" sh -c "cd apps/api && ENABLE_DRF_SPECTACULAR=1 '$PYT' -n auto --reuse-db -q -x --no-header -p no:cacheprovider --timeout=60 $TESTS"
  fi
  if touched '\.(py|ts|tsx)$'; then
    LIC=$(command -v addlicense || echo "go run github.com/google/addlicense@latest")
    FILES=$( if [ -n "$BASE" ]; then echo "$CHANGED"; else git ls-files '*.py' '*.ts' '*.tsx'; fi \
      | grep -E '\.(py|ts|tsx)$' | grep -vE '/migrations/|\.config\.ts$|\.d\.ts$' | tr '\n' ' ' )
    # shellcheck disable=SC2086
    [ -n "$FILES" ] && run copyright 'missing|\.(py|tsx?)' $LIC -check -f COPYRIGHT.txt $FILES
  fi
  if touched '\.(ts|tsx)$'; then
    [ -f .github/scripts/check-test-file-names.mjs ] && run test-names '\.(ts|tsx)' node .github/scripts/check-test-file-names.mjs
  fi
  if touched '^(apps/web/|packages/)'; then
    run i18n-sync 'missing|extra|key|Error' pnpm dlx tsx packages/i18n/scripts/sync-check.ts --ci
    if [ -d node_modules ]; then
      F="--filter=!live --filter=!integrations --filter=!flux --filter=!runner-host"
      # shellcheck disable=SC2086
      run web-checks 'error|Error|✖|failed' env ${BASE:+TURBO_SCM_BASE=$BASE} pnpm turbo run check:format check:lint test --affected $F
    else echo "web-checks SKIP (no node_modules; run pnpm install --frozen-lockfile first)"; fi
  fi
elif [ -f "$REPO/justfile" ] && grep -q '^name = "app' "$REPO/backend/pyproject.toml" 2>/dev/null; then
  # your app (core and private edition): the repo's own just recipes. With --changed BASE (during Build), pytest runs only the
  # tests a change affects (pytest-testmon, via `uv run --with`, data kept outside the repo) and vitest only tests
  # related to changed web files. Without --changed (the tip, before push): the full suites.
  cd "$REPO" || exit 2
  CHANGED=$( [ -n "$BASE" ] && git diff --name-only --diff-filter=d "$BASE"...HEAD )
  touched() { [ -z "$BASE" ] || echo "$CHANGED" | grep -qE "$1"; }
  [ -z "$BASE" ] && SELECT=""
  # pick SIDE: the selector once per run, then SIDE's ids after the agent's drops into $LOG/SIDE-ids.txt
  # (FULL = that side runs as without --select).
  pick() {
    if [ -z "${PICKED:-}" ]; then PICKED=1; rm -f "$LOG/candidates.json"
      if (cd backend && uv run python "$SELPY" --repo "$REPO" --base "$BASE" --json "$LOG/candidates.json" ${TM:+--testmon-datafile "$TM"}) >"$LOG/select.log" 2>&1
      then echo "select DONE ($LOG/candidates.json)"; else echo "select FAILED ($LOG/select.log): tests run as without --select"; fi
    fi
    { [ -f "$LOG/candidates.json" ] && (cd backend && uv run python "$SELPY" --resolve "$1" --candidates "$LOG/candidates.json" --selection "$LOG/selection.json"); } >"$LOG/$1-ids.txt" 2>"$LOG/$1-ids.err" || echo FULL >"$LOG/$1-ids.txt"
    [ -s "$LOG/candidates.json" ] || echo FULL >"$LOG/$1-ids.txt"
  }
  full() { [ "$(head -1 "$LOG/$1-ids.txt")" = FULL ]; }
  if touched '^backend/'; then
    run lint "$RE_PY" just lint
    run types "$RE_PY" just types
    run layers "$RE_PY" just layers
    run audit "$RE_PY" just audit
    run quality "$RE_PY" just quality
    run stack-guard 'running' just no-stack-guard
    SUITES="tests/unit tests/laws tests/integration tests/conformance"
    # No containers (owner, 2026-12-08): tests run on the local Homebrew Postgres, migrated from nothing per run
    # (APP_TEST_FRESH_DB, as CI does), in a database named for this worktree. The `frames` group boots real
    # Docker sandboxes, so it is CI's alone. Never `just up` for the gates.
    GDB="pmgate_$(printf '%s' "$REPO" | shasum | cut -c1-10)"
    export APP_WORKER_DATABASE_URL="postgresql://app:app@127.0.0.1:5432/$GDB"
    export APP_API_DATABASE_URL="postgresql+asyncpg://app:app@127.0.0.1:5432/$GDB"
    export APP_TEST_FRESH_DB=1 APP_CONFIG_FILE=/nonexistent/app-config APP_LOCAL_CHROME_PATH=/nonexistent/chrome
    PGB=/opt/homebrew/opt/postgresql@18/bin
    "$PGB/psql" -h 127.0.0.1 -d postgres -qAt -c "do \$\$ begin if not exists (select from pg_roles where rolname='app') then create role app login createdb password 'app'; end if; end \$\$;" \
      && { "$PGB/psql" -h 127.0.0.1 -d postgres -qAt -c "select 1 from pg_database where datname='$GDB'" | grep -q 1 \
           || "$PGB/psql" -h 127.0.0.1 -d postgres -qAt -c "create database \"$GDB\" owner app"; } \
      || { echo "gates: local Postgres at 127.0.0.1:5432 is not answering (brew services list)"; exit 2; }
    # Object storage for the tests: a native minio of this run's own on a free port, stopped when gates exit.
    command -v minio >/dev/null || { echo "gates: minio missing (brew install minio)"; exit 2; }
    S3P=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
    S3C=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')
    MINIO_ROOT_USER=app MINIO_ROOT_PASSWORD=app1234 MINIO_BROWSER=off \
      minio server "$LOG/minio" --address "127.0.0.1:$S3P" --console-address "127.0.0.1:$S3C" >"$LOG/minio.log" 2>&1 &
    S3PID=$!; trap 'kill $S3PID 2>/dev/null' EXIT
    for _ in $(seq 60); do curl -fsS "http://127.0.0.1:$S3P/minio/health/ready" >/dev/null 2>&1 && break; sleep 1; done
    export APP_WORKER_S3_ENDPOINT="http://127.0.0.1:$S3P" APP_S3_PUBLIC_ENDPOINT="http://127.0.0.1:$S3P"
    (cd backend && AWS_ACCESS_KEY_ID=app AWS_SECRET_ACCESS_KEY=app1234 uv run python -I -c '
import sys, boto3
s3 = boto3.client("s3", endpoint_url=sys.argv[1], region_name="us-east-1")
for b in ("artifacts", "snapshots", "skills"):
    s3.create_bucket(Bucket=b)' "$APP_WORKER_S3_ENDPOINT") \
      || { echo "gates: local minio did not start ($LOG/minio.log)"; exit 2; }
    SUITES="$SUITES -m 'not frames'"
    if [ -n "$BASE" ]; then
      mkdir -p "$HOME/.cache/gates-testmon"
      TM="$HOME/.cache/gates-testmon/$(printf '%s' "$REPO" | shasum | cut -c1-12).db"
      # A new worktree starts from the newest testmon data of a sibling worktree of the same repo:
      # testmon re-checks every file hash, so stale data only adds tests, never drops one.
      if [ ! -f "$TM" ]; then
        SEED=$(git -C "$REPO" worktree list --porcelain | sed -n 's/^worktree //p' | while read -r W; do
          F="$HOME/.cache/gates-testmon/$(cd "$W" 2>/dev/null && pwd -P | tr -d '\n' | shasum | cut -c1-12).db"
          [ -f "$F" ] && echo "$F"; done | xargs ls -t 2>/dev/null | head -1)
        [ -n "$SEED" ] && sqlite3 "$SEED" ".backup '$TM'" && echo "gates: testmon seeded from a sibling worktree"
      fi
      [ -n "$SELECT" ] && pick backend
      if [ -n "$SELECT" ] && ! full backend; then
        if [ -s "$LOG/backend-ids.txt" ]; then
          W=$(workers "$(wc -l < "$LOG/backend-ids.txt")")
          run pytest "$RE_PY" sh -c "cd backend && TESTMON_DATAFILE='$TM' uv run --with pytest-testmon --with pytest-timeout pytest -p testmon --testmon-noselect -n $W --dist loadgroup -q $PYLIM -m 'not frames' \$(cat '$LOG/backend-ids.txt')"
        else echo "pytest SKIP (the selection holds no pytest test)"; fi
      else
      if [ -n "$ONLYTESTS" ]; then
        NT=$(count_tests "uv run --with pytest-timeout pytest -q -m 'not frames' $ONLYTESTS"); W=$(workers "$NT")
        echo "pytest: --tests, $NT tests on $W workers"
        run pytest "$RE_PY" sh -c "cd backend && uv run --with pytest-timeout pytest -n $W --dist loadgroup -q $PYLIM -m 'not frames' $ONLYTESTS"
      else
        NT=$(count_tests "TESTMON_DATAFILE='$TM' uv run --with pytest-testmon pytest -p testmon --testmon --testmon-forceselect $SUITES")
        W=$(workers "$NT"); echo "pytest: $NT affected tests on $W workers"
        run pytest "$RE_PY" sh -c "cd backend && TESTMON_DATAFILE='$TM' uv run --with pytest-testmon --with pytest-timeout pytest -p testmon --testmon --testmon-forceselect -n $W --dist loadgroup -q $PYLIM $SUITES"
      fi
      fi
    else
      run pytest "$RE_PY" sh -c "cd backend && uv run --with pytest-timeout pytest -n ${GATES_MAX_WORKERS:-8} --dist loadgroup -q $PYLIM $SUITES"
    fi
  fi
  if touched '^(web/|packages/)'; then
    if [ -d node_modules ]; then
      if [ -n "$BASE" ]; then
        run web-types 'error|Error' sh -c "cd web && pnpm run typecheck"
        run web-lint 'error|Error|✖' sh -c "cd web && pnpm run lint && pnpm run format:check"
        [ -n "$SELECT" ] && pick web && pick blocks
        if [ -n "$SELECT" ] && ! full web; then
          if [ -s "$LOG/web-ids.txt" ]; then
            run web-test 'FAIL|Error|✖' sh -c "cd web && pnpm exec vitest run \$(cat '$LOG/web-ids.txt')"
          else echo "web-test SKIP (the selection holds no web test)"; fi
          [ -s "$LOG/blocks-ids.txt" ] && run blocks-test 'FAIL|Error|✖' sh -c "cd packages/blocks && pnpm exec vitest run \$(cat '$LOG/blocks-ids.txt')"
        else
        run web-test 'FAIL|Error|✖' sh -c "cd web && pnpm exec vitest run --changed '$BASE'"
        fi
      else
        run web-check 'error|Error|✖|failed' just web-check
      fi
    else echo "web SKIP (no node_modules; run pnpm install --frozen-lockfile first)"; fi
  fi
else
  echo "gates: $REPO is neither a Go module, your-api nor app"; exit 2
fi
echo "gates: $((N-FAILS))/$N passed, logs $LOG"
[ $FAILS -eq 0 ]
