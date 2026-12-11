---
name: outside-review
description: Run the outside-review loop with your outside reviewer (a separate review agent, Opus) on a PR until READY — write the per-PR prompt and round asks with exact shas, save each verdict, verify findings, brief the fixer, track READY. Use when a PR is ready for review, when the user pastes a reviewer verdict, or says "ask the reviewer" / "round N".
---

# outside-review

The outside reviewer is a separate review agent. We never review our own fixes, and the reviewer never fixes
(independence). Reviews use **Opus** (owner, 2026-11-17). Another model family is only an option if the owner asks
for a second opinion.

## GitHub first (owner, 2026-12-10)
The reviewer is a GitHub account (set `REVIEW_BOT` to its login) with access to the repo. It reviews a PR when asked
for a review and answers with a GitHub review in ~15 min, against the repo's REVIEW.md. Headless: works with the
Mac's lid closed. Custom per-round instructions cannot be sent this way; that is accepted.
- Ask: `scripts/review-gh.sh ask <owner/repo> <pr>` (request or re-request a review).
- Wait: `scripts/review-gh.sh wait <owner/repo> <pr>` (prints the new review + inline comments; exit 2 on timeout).
- A chat channel with the reviewer is the fallback only (it needs a live screen). Post there only on the owner's say.

## Rules file
- One file, `REVIEW_JURY.md`, on the `review/jury-rules` branch of the repo (no PR changes). It holds: how to work
  (read only, head only, no per-commit builds, no GitHub posts), the jurors, NFRs, efficiency, repetition,
  overengineering, test quality/junk, the human-reviewer reuse/simplicity section, the repo rules, the section-5
  output format and READY bar (zero Must/Should, every score ≥ 9, overengineering < 3, junk ≤ 2), and the locked
  decisions (section 6).
- When the owner locks a new decision, add it to section 6 and push the branch, so the reviewer stops re-raising it.
- Delete the branch only when the owner says.

## The reviewer is shared (owner, 2026-11-27)
Many people depend on the reviewer. Ask only on the owner's say, and keep each ask light: no mutation testing, no
five-slice whole-PR fan-out by default, our gates and e2e done first so it never re-runs them, one ask per batched
round. Say in the ask what it should and should not run.

## Independent reviews (owner, 2026-11-26)
- Every review round and every parallel review is a **new thread** with no history: the ask never quotes or
  links an earlier verdict, and parallel threads don't know about each other. Give: repo, PR, base and head sha, the
  rules file, the lens, and the locked decisions (section 6).
- Large PRs: parallel threads by lens (e.g. correctness/convergence · server fidelity · tests ·
  safety/UX/docs), each reviewing the WHOLE PR through its lens. READY = every lens READY on the same head.
- We still verify each finding ourselves and keep our own tracking table; only the reviewer is blind.

## Prompts (one thread per PR, when asking in chat)
- Round 1: "Review <repo> PR #N as a very strict jury. First read the rules … Review only this PR's diff against
  its own base branch, but read the shared code it reaches. Read CLAUDE.md and CONTRIBUTING.md on the head. Don't
  post on GitHub. Reply in the section 5 format."
- Round 2+: a fresh thread with the round-1 prompt at the new head sha (fixes can break other parts). Do not list
  the earlier findings or fixes. A FALSE or skipped finding that is a decision goes into section 6 as a locked
  decision with its reason instead. Never hand out an ask until the head is final (no restack pending above or below)
  and `~/.claude/skills/implement-spec/scripts/pr_ready.py OWNER/REPO N` says READY.
- A confirm: when only rows/nits changed, ask for a short READY confirm at the new sha.

## Each verdict
1. Save it to `review-rules/ROUNDn-PR<N>.md` (condensed: findings with file:line, smallest fix, scores).
2. Out of scope, ignore: per-commit build failures (head only); decisions in section 6.
3. If a finding is a design choice, ask the owner (one question, with a recommendation); record the answer in
   section 6.
4. Brief a fresh fixer for this round (a new Opus agent with a brief file: the findings, the branch and head sha,
   the spec's Part B path; resume an old one only to finish a round a usage limit cut off): reproduce each Must/Should with a failing row first; FALSE needs
   evidence; skips need a one-line reason; every listed edge gets a row in the same pass;
   repetition the reviewer says is simpler shared gets shared now; follow the fix's own output.
5. Small fixes (a row, a message, a nit): do them yourself instead of spawning an agent — revert-check, tip gates,
   push with a lease.
6. Update the PR description when a finding is about it (`gh pr edit --body-file`).
7. Reply to GitHub review comments that the fix closes: `scripts/pr_threads.py list OWNER/REPO N` (unresolved threads
   as JSON), write `path:line — reply` lines, `pr_threads.py post OWNER/REPO N FILE --head <sha>` prints the plan;
   add `--yes` only with the owner's go-ahead.
8. Before asking on a client PR whose server branch moved: check for breaking API changes (OpenAPI diff) on the
   routes the client uses; a hit is a finding to fix or to tell the server owner.

## Tracking
- Keep a status table: PR → head → last verdict → next step. Report it in a few lines on request.
- A round that only finds what the last fix introduced means the fixer missed the pattern — tighten the fixer
  brief (sibling paths, follow your own output) before the next round.
- Read the reviewer's verdicts yourself. Read only; post only when asked.
- Stuck round: 60 quiet minutes after the ask, nudge once; 30 more quiet minutes, stop and tell the owner.
