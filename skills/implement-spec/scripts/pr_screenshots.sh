#!/usr/bin/env bash
# pr_screenshots.sh <repo-dir> <pr-number> <image>... : put a PR's e2e screenshots on the repo's `pr-screenshots`
# branch (never merged; owner, 2026-12-21: option A, the images stay as private as the code) under pr-<number>/, and
# print the markdown to paste under "## Screenshots" in the PR body. Plain push, never a force push.
set -euo pipefail
repo=${1:?repo dir}; pr=${2:?pr number}; shift 2
[ $# -gt 0 ] || { echo "no images given" >&2; exit 64; }
cd "$repo"
slug=$(gh repo view --json nameWithOwner --jq .nameWithOwner)
branch=pr-screenshots
tmp=$(mktemp -d "${TMPDIR:-/tmp}/prshots.XXXXXX")
trap 'git worktree remove --force "$tmp" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
git fetch -q origin "$branch" 2>/dev/null || true
if git rev-parse -q --verify "origin/$branch" >/dev/null; then
  git worktree add -q --detach "$tmp" "origin/$branch"
  git -C "$tmp" checkout -q -B "$branch"
else
  git worktree add -q --detach "$tmp"
  git -C "$tmp" checkout -q --orphan "$branch"
  git -C "$tmp" rm -rq --cached . >/dev/null 2>&1 || true
  find "$tmp" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  printf 'Screenshots for pull requests. Never merged.\n' > "$tmp/README.md"
  git -C "$tmp" add README.md
fi
mkdir -p "$tmp/pr-$pr"
for f in "$@"; do cp "$f" "$tmp/pr-$pr/$(basename "$f")"; done
git -C "$tmp" add "pr-$pr"
git -C "$tmp" commit -qm "screenshots for #$pr" || true
git -C "$tmp" push -q origin "HEAD:refs/heads/$branch"
for f in "$@"; do
  n=$(basename "$f")
  echo "![${n%.*}](https://github.com/$slug/blob/$branch/pr-$pr/$n?raw=true)"
done
