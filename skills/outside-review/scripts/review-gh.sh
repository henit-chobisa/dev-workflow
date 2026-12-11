#!/usr/bin/env bash
# Outside review over GitHub (owner, 2026-12-10): headless, works with the Mac's lid closed.
# The reviewer bot ($REVIEW_BOT, a GitHub account) reviews a PR when it is asked for a review, and answers with a
# GitHub review (~15 min).
# Custom review instructions cannot be sent this way: it reviews against the repo's own REVIEW.md.
#   review-gh.sh ask  <owner/repo> <pr>          request (or re-request) a review from $REVIEW_BOT
#   review-gh.sh wait <owner/repo> <pr> [since]  block until $REVIEW_BOT posts a review newer than
#                                                  <since> (ISO time; default: the last ask), print it
set -euo pipefail
cmd=${1:?ask|wait}; repo=${2:?owner/repo}; pr=${3:?pr number}
bot=${REVIEW_BOT:?set REVIEW_BOT to the reviewer bot GitHub login}
state_dir="${TMPDIR:-/tmp}/review-gh"; mkdir -p "$state_dir"
stamp="$state_dir/${repo//\//_}-$pr.asked"
case "$cmd" in
  ask)
    gh api -X POST "repos/$repo/pulls/$pr/requested_reviewers" -f "reviewers[]=$bot" >/dev/null
    date -u +%Y-%m-%dT%H:%M:%SZ > "$stamp"
    echo "asked $bot to review $repo#$pr at $(cat "$stamp") (head $(gh pr view "$pr" -R "$repo" --json headRefOid --jq .headRefOid | cut -c1-8))"
    ;;
  wait)
    since=${4:-$(cat "$stamp" 2>/dev/null || echo 1970-01-01T00:00:00Z)}
    deadline=$(( $(date +%s) + ${REVIEW_WAIT_SECONDS:-5400} ))
    while :; do
      out=$(gh api "repos/$repo/pulls/$pr/reviews?per_page=100" --paginate \
        --jq ".[] | select(.user.login==\"$bot\" and .submitted_at > \"$since\") | \"=== \(.state) \(.submitted_at) at \(.commit_id[0:8])\n\(.body)\"" | tail -n +1)
      if [ -n "$out" ]; then
        echo "$out"
        echo "=== inline comments since $since:"
        gh api "repos/$repo/pulls/$pr/comments?per_page=100" --paginate \
          --jq ".[] | select(.user.login==\"$bot\" and .created_at > \"$since\") | \"- \(.path):\(.line // .original_line): \(.body)\""
        exit 0
      fi
      [ "$(date +%s)" -ge "$deadline" ] && { echo "no review from $bot on $repo#$pr since $since after waiting"; exit 2; }
      sleep 60
    done
    ;;
  *) echo "usage: $0 ask|wait <owner/repo> <pr> [since]" >&2; exit 64 ;;
esac
