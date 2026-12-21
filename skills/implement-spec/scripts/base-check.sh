#!/usr/bin/env bash
# base-check.sh <worktree> <base-ref> <pytest-id>...   (your app; owner, 2026-12-21)
# Call it ONLY when a tip gates run has pytest failures. It re-runs just those tests on the merge-base commit
# (a detached worktree, kept for reuse) through gates.sh itself, unchanged, and prints one line per test:
#   BASE-RED <id>   fails on the base too: not this PR's; do not investigate it, name it in the PR body
#   OURS <id>       passes on the base: this PR broke it; fix it
# Known base-red ids are cached per base commit in ~/.cache/gates/base-red/<repo>/<sha>.txt, so the next card
# on the same base pays nothing. A test that hangs on the base is base-red too (it fails at the 120 s limit).
set -uo pipefail
WT=$(cd "${1:?worktree}" && pwd -P); BASEREF=${2:?base ref}; shift 2
[ $# -gt 0 ] || { echo "usage: base-check.sh <worktree> <base-ref> <pytest-id>..."; exit 2; }
SHA=$(git -C "$WT" merge-base HEAD "$BASEREF") || exit 2
NAME=$(basename "$(git -C "$WT" rev-parse --path-format=absolute --git-common-dir)" .git); [ "$NAME" = ".git" ] || [ -z "$NAME" ] && NAME=$(basename "$(dirname "$(git -C "$WT" rev-parse --path-format=absolute --git-common-dir)")")
C="$HOME/.cache/gates/base-red/$NAME"; mkdir -p "$C"; CACHE="$C/$SHA.txt"; touch "$CACHE"
TODO=()
for id in "$@"; do if grep -qxF -- "$id" "$CACHE"; then echo "BASE-RED $id (cached for ${SHA:0:9})"; else TODO+=("$id"); fi; done
[ ${#TODO[@]} -eq 0 ] && exit 0
BW="${TMPDIR:-/tmp}/base-check-$NAME-${SHA:0:12}"
if [ ! -d "$BW" ]; then git -C "$WT" worktree add -q --detach "$BW" "$SHA" || exit 2; fi
LOG=$(mktemp -d "${TMPDIR:-/tmp}/base-check-log.XXXXXX")
echo "base-check: ${#TODO[@]} test(s) on ${SHA:0:9} (log $LOG)"
# --changed ROOT: gates picks what to run from the diff to --changed, which is empty on the base itself; the repo's
# first commit makes the backend count as changed, and --only pytest --tests runs just these ids.
ROOT=$(git -C "$BW" rev-list --max-parents=0 HEAD | tail -1)
GATES_MAXFAIL=1000 "$(dirname "$0")/gates.sh" --changed "$ROOT" --only pytest --tests "${TODO[*]}" --logdir "$LOG" "$BW" >"$LOG/gates.out" 2>&1
OUT=$(cat "$LOG/pytest.log" 2>/dev/null)
# Trust only pytest's own summary line ("=== 3 failed, 2 passed in 41.2s ===").
SUMMARY=$(printf '%s\n' "$OUT" | grep -E "[0-9]+ (passed|failed|errors?).* in [0-9.]+s" | tail -1)
if printf '%s\n' "$OUT" | grep -q "TooManyConnections"; then
  echo "UNKNOWN: Postgres ran out of connections during the base run; nothing cached. Free connections, rerun."; exit 1
fi
for id in "${TODO[@]}"; do
  if printf '%s\n' "$OUT" | grep -E "^(FAILED|ERROR) " | grep -qF -- "$id"; then echo "$id" >>"$CACHE"; echo "BASE-RED $id"
  elif [ -n "$SUMMARY" ]; then echo "OURS $id"
  else echo "UNKNOWN $id (the base run did not report it: read $LOG)"; fi
done
