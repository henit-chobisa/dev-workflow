---
name: implement-spec
description: Build a juried spec into a branch ready for outside review — brief a builder, keep tests lean, run the tip gates, prove it on the real server, open the PR. Use after create-spec has passed its Opus jury, when the user says "implement the spec", "build spec-X", or "build it". For review rounds use lovelace-review; for stacked PRs that moved use stack-restack.
---

# implement-spec

The juried spec is the contract: core.md plus one file per task (create-spec). No build starts without a spec
that passed its three-juror Opus jury (owner, 2026-11-17; layout 2026-12-20).

The loop (owner, 2026-11-17): **build → tip gates → real-server e2e → PR → lovelace-review → fix → … until READY.**
In the REVIEW step, never in Build (owner, 2026-12-21: "Why do we need that in build man?"), before the first LoveLace ask (at most twice, then LoveLace; never after LoveLace's first review), two blind passes run in parallel: a Haiku agent checks the fixed rule list
(`RULES.md` beside this file) and a fresh Opus agent does the judgment pass (`PREREVIEW.md`); the builder fixes
what they prove. No other code jury, row jury or probes.
Nobody runs mutation testing.
We keep what only we can do: the build and fixes, real-server e2e, fake fidelity against our server, tip gates,
answering open GitHub comments.

## Roles
In a Kandev Build card you are the builder; the Lead is the card's parent (ask it with ask_parent_question_kandev).
- **Lead** (you): decides, briefs, reads only ≤ 10-line reports. Never writes large diffs or reads transcripts.
- **Builder / fixer** (Opus 5.5, owner 2026-12-09): one per PR (or two small PRs). Later review rounds RESUME the PR's builder (owner,
  2026-12-16: "prefer resumed builder") with a brief file (findings, branch and head sha, spec folder path).
  Never one agent across a whole stack.
- Lookups and file reading go to Haiku `scout` agents; keep their short answers, not the files.
- Every brief is a file or a precise prompt. Every report ≤ 10 lines; full output goes to a file.

## 1. Build (Opus 5.5 builder)
Brief = the spec path + CLAUDE.md/CONTRIBUTING.md + these rules:
- Build the tasks in order, T1 first; each wraps the one before (owner, 2026-12-20). A task is done when its case
  rows pass, its 'E after' system cases pass on the real server, and its '## Note (after)' is written: done (with the
  commit), decided, assumed, pending. An assumed line that touches a Locked line, an Interface or what a user sees,
  or a pending line that points at no later task or Out of scope, goes to the Lead; wait only if the next task
  rests on it.
- Every todo starts with its spec file, 'Core: …' or 'T2: …' (owner, 2026-12-21): Kandev's Todos tab groups by it.
- Follow each task's Pattern, Pieces, Wiring and Don'ts. A case rated 3 gets the simplest handling (no new queue,
  retry, lock, cache or layer); a case in Not handled gets no code.
- Ask first, always: a new dependency, a new framework, a new layer or service. Plus the task's own Ask first lines.
- Disagree with a SIMPLER or ABSTRACT decision, or a reviewer's simplification? Argue in 1-2 lines to the Lead; the
  Lead decides; record it under 'decided' in the task's Note.
- Stop and report when the code contradicts the spec; add nothing unlisted.
- Plain commits on top. No fixup/autosquash, no "one commit per change", NO per-commit build/test checks — PRs are
  squash-merged, only the head lands. No co-author or assistant trailer, whatever the session's attribution says.
- Locked tests (owner, 2026-12-19): files listed in `$(git rev-parse --git-dir)/locked-tests` were written by
  the Design step after the jury passed, from the juried case rows. Locked tests cover every task and start red: while building T<n>, only the rows of T1…T<n> must pass; a red row of a later task (its name or row id carries the task) is expected and never a gate failure to fix (mid-build gates count as green when their only failures are
  later tasks' locked rows; the tip run must be fully green). A wrong locked test goes to the Lead. Make them pass; never edit, move or delete them. If one is wrong,
  or a new row is needed, say so in the report with the reason; the Lead decides and edits the list. A task is done per the rule above; the build is done when the last task is
  done, the tip gates pass and the final e2e passes. LoveLace READY ends the PR, not the build. New rows are user-reachable only (a user action, an
  API call, a CLI command), never tests of internal helpers.
- Lean tests: one table per behaviour family; a fix adds a ROW to an existing table, never a new test function;
  each user-facing message pinned once; cmd-level tests only for exit codes, stdout/stderr and wiring.
- Every behaviour row fails when its fix is reverted: before reporting, the builder runs
  `scripts/revert_check.py BASE` and gives every SURVIVES or UNTESTED line a row or a one-line reason in its report.
- Reuse before building: search the base for an existing helper/cache (e.g. a read memo) first.
- A permission/secret fix covers every sibling path (workspace and project, POST and PATCH, every log line).
- Never key behaviour on an OAuth scope string; use plain plan fields.
- Follow your own output: if the output tells the user to do something next, do it in a test and plan again.
- The fake server mirrors the real server for every rule the code depends on.
- Never idle (WORKING-STYLE "Never idle"): plan the queue first; long gates go to the background while the builder
  writes the next row, the report or reviews its own diff; it never ends its turn waiting and proves a job is alive
  before waiting on it. If an agent says it is waiting, check `lsof ~/.cache/heavy.lock` and `pgrep -fl lockf` before believing it.
- Push your own branch without asking (owner, 2026-12-16). Never print secrets or env files.

## 2. Tip gates (once, at the head — affected tests only; CI runs the full suites)
Owner, 2026-12-09, after the Mac crashed: never run a full suite locally. Run
`~/.claude/bin/heavy scripts/gates.sh --changed BASE --tip REPO` at the tip; while building a task, `--tests "FILES"` in place of `--tip`
(the task's test files and the tests it changed). Every test has a 120 s limit (GATES_TEST_TIMEOUT); mid-build runs stop
after 10 failures (GATES_MAXFAIL); pytest runs on 8 workers (GATES_WORKERS). Always `--changed`: one line
per gate, exit code is the verdict, first 15 lines of a failure only. Go: build (+ windows), vet, test -race and
golangci-lint on the changed packages, gofumpt. your-api: pytest on the PR's changed tests (`--reuse-db`, never
--create-db), ruff over `apps/api`. your app: pytest-testmon affected tests, `vitest --changed`. CI is the full run;
a CI failure gets a failing row locally, on that package or file only.
Build gates (your app, during the build, not the tip) add `--select`: `gates.sh --changed BASE --select --logdir D`.
First run `scripts/select_tests.py --repo REPO --base BASE --json D/candidates.json` (from `backend/`, `uv run python`),
read it, and drop only `tier: may` tests: write `D/selection.json` as `{"drop": [{"id": ..., "why": ...}]}`, one
reason per drop (no reason = kept; `must` is never dropped). Then run gates with the same `--logdir`. Tip gates stay as
above, without `--select`.

## 2a. Tip failures: ask CI first
LOCAL FAILURES, ASK CI (owner, 2026-12-21: "Can't it check the CI, for the failing tests already?"): when the tip gates show test failures, run `~/.claude/skills/implement-spec/scripts/base-ci.sh <worktree> <base> <failed test ids>` first (seconds, no lock). LOCAL-ONLY = the base commit's CI ran green and the PR did not touch the test: a failure of this Mac, not of the PR; do not investigate or re-run it on the base, name it in one report line, and let the PR's own CI decide. Only OURS failures are worked on.

## 2b. No mutation testing (owner, 2026-11-27: it filled the build cache). A hand revert of the guarded line proves a row.

## 2c. UI is exact, by the builder
UI EXACT, BY THE BUILDER (owner, 2026-12-21: "The builder's job is to make the UI exact"): whoever writes UI code screenshots it while building, never blind. For each state the prototype shows, write a probe (verify-app probes: seedTask, shot) and read your shot side by side with the prototype's shot of the same state (or the published prototype artifact the owner approved) before the task is done; fix every difference in layout, colour, size, spacing and text. A brief to a sub-builder never says screenshots are someone else's job. The Lead does not redo this comparison.

## 3. Real-server e2e
PROBES ONLY, FIVE AT ONCE (owner, 2026-12-21: "Only run the probes and start everything in parallel, like maybe
bucket of 5 cases at once"). The real server runs only the system cases whose `settled by` is `probe`; `code` cases are
proven by their locked tests in the gates, and `Lead`/`owner` cases by the screenshots taken during the probe runs.
Per task, the builder runs that task's 'E after' probe cases as its live check (one stack kept up across tasks). After
the last task, a Sonnet runner (never the builder) runs every probe case AS PLAYWRIGHT TESTS, never by hand (owner,
2026-12-21: "127 commands and the model is manually driving the e2e is bad"): it writes one `test()` per probe case,
named by its id, in `<case-or-feature>.probe.mjs` files in the card's folder (from verify-app
`probes/example.probe.mjs.txt`; `lib.mjs` gives a signed-in `page`, `api`, `settle` and `shot`), each test making its own
task (`seedTask({kind, title})` makes a SETTLED task with a ready HTML or markdown artifact, no model and no computer:
every probe about the UI or about what reaches the next turn starts from it; only a probe about the agent's own answer
waits on a real turn. Real turns, computerd and the device driver are OFF unless the spec's case says it needs the
agent's own answer or the owner asks (owner, 2026-12-21: "we completely eliminate the variables and chances of
failure"); then launch with VP_REAL_TURNS=1), then runs them all headless with `verify-app/scripts/probes --run <id> <folder>` (5 workers). A fix is
followed by a re-run of the same command, not a new manual pass. Not the repo's own e2e suite (owner: not used).
- First check the server runs the branch's server commit (a `--noreload` server kept stale code once).
- Run with an OAuth login AND an API key (API keys skip scope checks).
- Shared server: own projects with a team prefix; never reset or restart it without the owner.
- Findings go to the next review/fix round, not straight into a fix (an e2e "fix" once broke a server rule).

## 4. Open the PR
- Title `[TICKET] type(scope): …`; NO work-item references in the body.
- Body in plain English (ASD-STE100, active voice): what it does, layout, behaviour, exit codes, reads, shared-code
  changes, what was tested, and the Not handled list from the task files (what is left out on purpose, with why). NO jury score histories. Keep it true at every push.
- Before every push and every "ready": answer or fix each open GitHub review comment
  (`gh api repos/<repo>/pulls/<N>/comments`), then `scripts/pr_ready.py OWNER/REPO N --local <worktree>` (add
  `--stack` above the base PR) must say READY: CI green, head = what you tested, mergeable, no open thread, no junk,
  a true body.
- Push without asking (owner, 2026-12-16); rewritten branches use `--force-with-lease=<branch>:<last pushed sha>`.
- Screenshots: when the e2e has them, `scripts/pr_screenshots.sh <repo> <pr> <pngs>` puts them on the repo's never-merged
  `pr-screenshots` branch and prints image lines for '## Screenshots' in the body (owner, 2026-12-21).
- Then: lovelace-review.

## Do not repeat
- Tests added one per fix (157 functions on 1843) — lean from the start.
- A redaction test fed a shape the real code never produced — drive the real caller path.
- A rushed fix wrote into a slice copy (#9) — every fix gets its failing row first, even under time pressure.
- Agents hit usage limits mid-task: resume the same agent with "continue; check git status first".

## Plane models PR (moved from WORKING-STYLE, 2026-12-19)
**Plane models PR** (owner, 2026-12-09): model changes ship as their own PR with only the models and their
  migration. No tests, no e2e, no LoveLace round; gates ruff-check, django-check, migrations; Build moves it straight to
  Merge. The next PR tests the models. The one exception to "vertical slice".
