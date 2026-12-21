#!/usr/bin/env bash
# base-ci.sh <worktree> <base-ref> [failed-test-file...]   (owner, 2026-12-21: "Can't it check the CI?")
# Call it when the tip gates show test failures. It asks GitHub how CI did on the merge-base commit (seconds, no
# test lock, no local re-run) and sorts each failed test file:
#   OURS <file>        the PR changed this file or its CI job failed on the base too: read it
#   LOCAL-ONLY <file>  the base's CI ran green and the PR did not touch the file: a local-machine failure; do not
#                      investigate; the PR's own CI decides. Name it in the report, one line.
# If the base has no finished CI, it says so and the failures are treated as OURS.
set -uo pipefail
WT=$(cd "${1:?worktree}" && pwd -P); BASEREF=${2:?base ref}; shift 2
SHA=$(git -C "$WT" merge-base HEAD "$BASEREF") || exit 2
SLUG=$(git -C "$WT" remote get-url origin | sed -E 's#(git@github.com:|https://github.com/)##; s#\.git$##')
RUNS=$(gh api "repos/$SLUG/commits/$SHA/check-runs?per_page=100" --jq '.check_runs[] | "\(.name)\t\(.status)\t\(.conclusion)"' 2>/dev/null)
[ -n "$RUNS" ] || { echo "base ${SHA:0:9}: no CI found; treat every failure as OURS"; for f in "$@"; do echo "OURS $f"; done; exit 0; }
echo "base ${SHA:0:9} CI:"; printf '%s\n' "$RUNS" | sed 's/^/  /'
# The jobs that run the Python and web tests (your-app: integration runs tests/unit, laws, integration,
# conformance; check runs the web tests). A job still running counts as unknown.
TESTJOBS=$(printf '%s\n' "$RUNS" | grep -E "^(integration|check)	")
GREEN=0; printf '%s\n' "$TESTJOBS" | grep -q "	completed	success" && ! printf '%s\n' "$TESTJOBS" | grep -qvE "	completed	success" && GREEN=1
CHANGED=$(git -C "$WT" diff --name-only "$SHA"...HEAD)
for t in "$@"; do f="${t%%::*}"
  if printf '%s\n' "$CHANGED" | grep -qE "(^|/)${f#backend/}$"; then echo "OURS $t (the PR changed this test)"
  elif [ $GREEN = 1 ]; then echo "LOCAL-ONLY $t"
  else echo "OURS $t (base CI not green or not finished)"; fi
done
