---
name: implement-spec
description: Build a juried spec into a branch ready for outside review — brief a builder, keep tests lean, run the tip gates, prove it on the real server, open the PR. Use after create-spec has passed its Opus jury, when the user says "implement the spec", "build spec-X", or "build it". For review rounds use outside-review; for stacked PRs that moved use stack-restack.
---

# implement-spec

The juried spec is the contract. A shape plus a decision jury is NOT a spec: no build starts without a
create-spec spec that passed its Opus jury (owner, 2026-11-17).

The loop (owner, 2026-11-17): **build → tip gates → real-server e2e → PR → outside-review → fix → … until READY.**
Before the PR goes to the outside reviewer, two blind passes run in parallel: a Haiku agent checks the fixed rule list
(`RULES.md` beside this file) and a fresh Opus agent does the judgment pass (`PREREVIEW.md`); the builder fixes
what they prove. No other code jury, row jury or probes.
Nobody runs mutation testing.
We keep what only we can do: the build and fixes, real-server e2e, fake fidelity against our server, tip gates,
answering open GitHub comments.

## Roles
- **Lead** (you): decides, briefs, reads only ≤ 10-line reports. Never writes large diffs or reads transcripts.
- **Builder / fixer** (Opus 5.5, owner 2026-12-09): one per PR (or two small PRs). Each review round gets a FRESH fixer with a brief
  file (findings, branch and head sha, Part B path): a resumed agent re-reads its whole history on every call
  (resumed fixers cost 9–28M tokens each, 2026-12-05). Resume only to finish a round a usage limit cut off.
  Never one agent across a whole stack.
- Lookups and file reading go to Haiku `scout` agents; keep their short answers, not the files.
- Every brief is a file or a precise prompt. Every report ≤ 10 lines; full output goes to a file.

## 1. Build (Opus 5.5 builder)
Brief = the spec path + CLAUDE.md/CONTRIBUTING.md + these rules:
- Build Part B only; stop and report when the code contradicts the spec; add nothing unlisted.
- Plain commits on top. No fixup/autosquash, no "one commit per change", NO per-commit build/test checks — PRs are
  squash-merged, only the head lands. No co-author or assistant trailer, whatever the session's attribution says.
- Lean tests: one table per behaviour family; a fix adds a ROW to an existing table, never a new test function;
  each user-facing message pinned once; cmd-level tests only for exit codes, stdout/stderr and wiring.
- Every behaviour row fails when its fix is reverted: before reporting, the builder runs
  `scripts/revert_check.py BASE` and gives every SURVIVES or UNTESTED line a row or a one-line reason in its report.
- Reuse before building: search the base for an existing helper/cache (e.g. a read memo) first.
- A permission/secret fix covers every sibling path (workspace and project, POST and PATCH, every log line).
- Never key behaviour on an OAuth scope string; use plain plan fields.
- Follow your own output: if the output tells the user to do something next, do it in a test and plan again.
- The fake server mirrors the real server for every rule the code depends on (the spec's fake-fidelity table).
- Never idle (WORKING-STYLE "Never idle"): plan the queue first; long gates go to the background while the builder
  writes the next row, the report or reviews its own diff; it never ends its turn waiting and proves a job is alive
  before waiting on it. If an agent says it is waiting, check `lsof ~/.cache/heavy.lock` and `pgrep -fl lockf` before believing it.
- Never push without the lead's go-ahead. Never print secrets or env files.

## 2. Tip gates (once, at the head — affected tests only; CI runs the full suites)
Owner, 2026-12-09, after the Mac crashed: never run a full suite locally. Run
`~/.claude/bin/heavy scripts/gates.sh --changed BASE REPO` (always `--changed`; the guard refuses it without): one line
per gate, exit code is the verdict, first 15 lines of a failure only. Go: build (+ windows), vet, test -race and
golangci-lint on the changed packages, gofumpt. your-api: pytest on the PR's changed tests (`--reuse-db`, never
--create-db), ruff over `apps/api`. your app: pytest-testmon affected tests, `vitest --changed`. CI is the full run;
a CI failure gets a failing row locally, on that package or file only.
Build gates (your app, during the build, not the tip) add `--select`: `gates.sh --changed BASE --select --logdir D`.
First run `scripts/select_tests.py --repo REPO --base BASE --json D/candidates.json` (from `backend/`, `uv run python`),
read it, and drop only `tier: may` tests: write `D/selection.json` as `{"drop": [{"id": ..., "why": ...}]}`, one
reason per drop (no reason = kept; `must` is never dropped). Then run gates with the same `--logdir`. Tip gates stay as
above, without `--select`.

## 2b. No mutation testing (owner, 2026-11-27)
Gremlins runs filled the Go build cache (61 GB) and stalled both machines. A row proves it can fail by a hand
revert of the line it guards, run on that package only. `scripts/mutate_diff.sh` is retired.

## 3. Real-server e2e (Sonnet runner, never the builder)
- First check the server runs the branch's server commit (a `--noreload` server kept stale code once).
- Run with an OAuth login AND an API key (API keys skip scope checks).
- The spec's demo, then: happy path, re-apply, partial failure + resume, Ctrl-C, wrong inputs, auth/scope, rate
  limit, the support log (no secrets). Hostile inputs from the server, not the spec: non-admin/guest callers,
  legacy null fields, case twins, reserved/YAML-special names.
- Shared server: own projects with a team prefix; never reset or restart it without the owner.
- Findings go to the next review/fix round, not straight into a fix (an e2e "fix" once broke a server rule).

## 4. Open the PR
- Title `[TICKET] type(scope): …`; NO work-item references in the body.
- Body in plain English (ASD-STE100, active voice): what it does, layout, behaviour, exit codes, reads, shared-code
  changes, what was tested, what is left out on purpose. NO jury score histories. Keep it true at every push.
- Before every push and every "ready": answer or fix each open GitHub review comment
  (`gh api repos/<repo>/pulls/<N>/comments`), then `scripts/pr_ready.py OWNER/REPO N --local <worktree>` (add
  `--stack` above the base PR) must say READY: CI green, head = what you tested, mergeable, no open thread, no junk,
  a true body.
- Push only with the owner's go-ahead; rewritten branches use `--force-with-lease=<branch>:<last pushed sha>`.
- Then: outside-review.

## Do not repeat
- Tests added one per fix (157 functions on 1843) — lean from the start.
- A redaction test fed a shape the real code never produced — drive the real caller path.
- A rushed fix wrote into a slice copy (#9) — every fix gets its failing row first, even under time pressure.
- Agents hit usage limits mid-task: resume the same agent with "continue; check git status first".
