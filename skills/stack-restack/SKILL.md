---
name: stack-restack
description: Keep a stack of dependent PRs consistent when a lower PR moves — ownership per branch, leases, one bottom-up restack, ancestry check, one agent per PR. Use when a lower stacked PR got new commits, before posting review asks for upper PRs, or when the user says "restack" or asks why upper PRs are stale.
---

# stack-restack

A stack is #A → #B → #C …; each PR's base branch is the one below it. Any change to a lower PR means every PR
above it must be rebased before it is reviewed again.

## Ownership (write it down before parallel work)
- A table `STACK-OWNERSHIP.md`: branch → owner agent → rule. One owner per branch at a time.
- Nobody pushes a branch they don't own. Every push is `--force-with-lease=<branch>:<sha just fetched>`; a
  rejection means STOP and report — never retry by force, never fork.
- One agent per PR (or two small PRs) for fixes; never one agent across the whole stack.

## Order
- Fix and push the LOWEST PR first, so upper PRs rebase once.
- Parallel fixes are fine when each agent works on its own PR head and touches mostly its own files; then ONE
  agent restacks bottom-up at the end.
- Shared concerns (a helper several PRs need, a read done once per workspace): solve once in the lowest PR that has
  them, reuse above.
- Pause review asks for PRs above a moving PR; ask on final shas only.

## Restack, bottom-up
Machine version: `scripts/restack.sh [--dry-run] NEWBASE wt:old_parent ...` (bottom first; rerere off, false stops
continued, count and ancestry checked, vanished rules listed, conflicts print their files). Run `--dry-run` first.
It never pushes. The steps it does:
For each PR above the change, in order:
1. Find the exact old parent commit the PR sits on (`git merge-base`, or the last parent commit in its log).
2. `git rebase --onto <new parent head> <old parent commit>`; resolve conflicts keeping BOTH intents (the lower
   PR's fix and this PR's feature); no feature changes during a restack.
3. Compare the PR's own commit count before and after; a change means the base was wrong — STOP.
4. Tip gates only (`gates.sh --changed`, affected tests; CI runs the full suites). No per-commit builds: PRs are squash-merged.
5. Push with the lease.
At the end check each parent head is an ancestor of its child on origin, and install the top PR's build if the
owner tests locally. Tell the owner which heads changed so review asks use the new shas.

## Cost
- A restack is mostly mechanical; heavy conflicts mean a lower PR reshaped shared code — tell the reviewer to look
  hard at that PR's ported parts in the next round.
- Rebasing after every lower fix round is the main cost of a stack; batch lower fixes before restacking when you can.
