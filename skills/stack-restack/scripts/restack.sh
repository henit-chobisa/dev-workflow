#!/usr/bin/env bash
# restack.sh [--dry-run] NEWBASE WORKTREE:OLD_PARENT [WORKTREE:OLD_PARENT ...]   (bottom of the stack first)
# Rebases each worktree's branch `--onto <new parent> <old parent>` with rerere off. Entry 1's new parent is
# NEWBASE; entry N's is the new head of entry N-1. A rebase that stops with no unmerged files and a clean tree
# (a known false stop) is continued. A real conflict stops the run and prints the files (exit 3).
# After each: own-commit count unchanged, new parent is an ancestor; then "inherited rules" that vanished between
# the old and new head. --dry-run replays the whole chain in a throwaway --shared clone: the repo is untouched.
# Never pushes. Prints the lease for each branch. Exit 0 ok, 1 check failed, 2 usage, 3 conflict.
set -u
DRY=0; [ "${1:-}" = "--dry-run" ] && { DRY=1; shift; }
[ $# -ge 2 ] || { sed -n 2,10p "$0"; exit 2; }
NEWBASE=$1; shift
RULES=(.golangci.yml .github Makefile NOTICE CLAUDE.md CONTRIBUTING.md)
G() { git -c rerere.enabled=false -c core.editor=true "$@"; }
WT1=${1%%:*}; WT1=$(cd "$WT1" && pwd -P) || exit 2
NB=$(git -C "$WT1" rev-parse --verify -q "$NEWBASE^{commit}") || { echo "restack: unknown base $NEWBASE"; exit 2; }
COMMON=$(git -C "$WT1" rev-parse --path-format=absolute --git-common-dir)
WORK=""; CLEAN=""
if [ $DRY -eq 1 ]; then
  CLEAN=$(mktemp -d "${TMPDIR:-/tmp}/restack-dry.XXXXXX"); trap 'rm -rf "$CLEAN"' EXIT
  git clone -q --shared --no-checkout "$COMMON" "$CLEAN/c" 2>/dev/null || git clone -q --shared --no-checkout "$WT1" "$CLEAN/c" || exit 2
  WORK=$CLEAN/c
fi
PARENT=$NB; RC=0; i=0
for ent in "$@"; do
  i=$((i+1)); wt=${ent%%:*}; op=${ent#*:}
  wt=$(cd "$wt" 2>/dev/null && pwd -P) || { echo "restack: bad worktree ${ent%%:*}"; exit 2; }
  [ "$(git -C "$wt" rev-parse --path-format=absolute --git-common-dir)" = "$COMMON" ] || { echo "restack: $wt is in another repo"; exit 2; }
  name=$(git -C "$wt" branch --show-current); [ -n "$name" ] || name=$(basename "$wt")
  oldhead=$(git -C "$wt" rev-parse HEAD)
  OP=$(git -C "$wt" rev-parse --verify -q "$op^{commit}") || { echo "$name: unknown old parent $op"; exit 2; }
  git -C "$wt" merge-base --is-ancestor "$OP" "$oldhead" || { echo "$name: FAIL old parent $op is not an ancestor of HEAD"; exit 1; }
  if [ $DRY -eq 0 ]; then
    [ -z "$(git -C "$wt" status --porcelain)" ] || { echo "$name: FAIL dirty tree"; exit 1; }
    [ -n "$(git -C "$wt" branch --show-current)" ] || { echo "$name: FAIL detached HEAD"; exit 1; }
    dir=$wt
  else
    dir=$WORK; git -C "$dir" checkout -q --detach "$oldhead" || exit 2
  fi
  n_old=$(git -C "$wt" rev-list --count "$OP..$oldhead")
  out=$(G -C "$dir" rebase --onto "$PARENT" "$OP" 2>&1); rrc=$?
  loops=0
  inprog() { [ -d "$(git -C "$dir" rev-parse --path-format=absolute --git-path rebase-merge)" ] || [ -d "$(git -C "$dir" rev-parse --path-format=absolute --git-path rebase-apply)" ]; }
  while [ $rrc -ne 0 ] && inprog; do
    U=$(git -C "$dir" diff --name-only --diff-filter=U)
    if [ -n "$U" ]; then
      echo "$name: CONFLICT onto ${PARENT:0:9} ($(echo "$U" | wc -l | tr -d ' ') files)"; echo "$U" | sed 's/^/  /'
      [ $DRY -eq 1 ] && echo "  (dry run: nothing changed; real run stops here with the rebase in progress)" || echo "  rebase left in progress in $wt"
      exit 3
    fi
    loops=$((loops+1)); [ $loops -gt 200 ] && { echo "$name: FAIL rebase loop"; exit 1; }
    out=$(G -C "$dir" rebase --continue 2>&1); rrc=$?
    [ $rrc -ne 0 ] && echo "$out" | grep -qi "no changes\|nothing to commit" && { out=$(G -C "$dir" rebase --skip 2>&1); rrc=$?; echo "$name: note: skipped an emptied commit"; }
  done
  if [ $rrc -ne 0 ]; then echo "$name: FAIL rebase: $(echo "$out" | tail -2 | tr '\n' ' ')"; exit 1; fi
  newhead=$(git -C "$dir" rev-parse HEAD)
  n_new=$(git -C "$dir" rev-list --count "$PARENT..$newhead")
  st=ok; msg=""
  [ "$n_old" = "$n_new" ] || { st=FAIL; msg="$msg commits $n_old->$n_new;"; }
  git -C "$dir" merge-base --is-ancestor "$PARENT" "$newhead" || { st=FAIL; msg="$msg parent not ancestor;"; }
  [ $st = ok ] || RC=1
  echo "$name: $st ${oldhead:0:9} -> ${newhead:0:9} own commits $n_old->$n_new$msg   lease: --force-with-lease=$name:${oldhead:0:12}"
  # inherited rules that vanished (old head vs new head)
  gone=$(git -C "$dir" diff --diff-filter=D --name-only "$oldhead" "$newhead" -- "${RULES[@]}" '*_test.go' | head -8)
  [ -n "$gone" ] && echo "$gone" | sed 's/^/  deleted file: /'
  for r in "${RULES[@]}"; do
    cnt=$(git -C "$dir" diff --diff-filter=M "$oldhead" "$newhead" -- "$r" | grep -c '^-[^-]')
    [ "${cnt:-0}" -gt 0 ] && echo "  $r: $cnt line(s) of the old head are gone: $(git -C "$dir" diff --diff-filter=M "$oldhead" "$newhead" -- "$r" | grep '^-[^-]' | head -3 | cut -c2-60 | tr '\n' '|')"
  done
  tf=$(git -C "$dir" diff "$oldhead" "$newhead" -- '*_test.go' | grep -E '^-func Test' | head -8 | cut -c2-70)
  [ -n "$tf" ] && echo "$tf" | sed 's/^/  test func gone: /'
  PARENT=$newhead
done
[ $DRY -eq 1 ] && echo "restack: dry run done, no repo changed" || echo "restack: done; push each with its lease, then check ancestry on origin"
exit $RC
