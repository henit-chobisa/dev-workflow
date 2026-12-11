# How we work (a server repo, a web app and a CLI)

The owner's standing rules for every session. They override defaults. The skills named here live in
`~/.claude/skills/`; read the one that fits before starting that step.

## The loop for every feature
1. **Shape.** Read the real code and curl the real API first; cite `file:line`. Write a design record: options and
   the reason for each decision.
2. **Show before juries.** Put the concrete result in front of the owner and get a yes: commands they type, screens
   or sample output, the API calls, and files created. Juries check correctness, not whether the shape is what the
   owner pictured.
3. **Spec** (`create-spec`). Part A how to work / Part B changes / Appendix R reviewer context. A shape plus a
   decision jury is NOT a spec. Spec juries always run on **Opus**; every score ≥ 9, overengineering < 3. Never skip.
   Only a BLOCKING must-fix (design, data, security, a requirement, a contract, a locked decision) fails a round; a
   BUILD DETAIL (a test row, wording, a one-line rule) goes to `build-details.md` for the builder and never costs a round.
   Tier it first: Tier 1 (contracts, data, auth, migrations, hard to undo) gets the full spec; Tier 2 (additive work
   on an existing pattern) gets a design note plus a design-only jury. Machines check facts before any jury
   (test-first rows, citation checker, guard sweep); juries judge. Every jury and every review round is fresh and
   blind to earlier rounds, with a locked-decisions list.
4. **Build** (`implement-spec`). An Opus 5.5 builder per PR, resumed for later rounds; the lead decides, briefs, and
   reads only short reports. Then tip gates, then real-server e2e (we own the local servers).
5. **Review** (`outside-review`). The outside reviewer (a separate review agent, Opus) reviews the whole PR each round until READY. We never
   review our own fixes, the outside reviewer never fixes. Small fixes (a row, a message) the lead does directly.
6. **Stacks** (`stack-restack`). Fix the lowest PR first, restack bottom-up, push with
   `--force-with-lease=<branch>:<sha>`, check ancestry. Rebase with `-c rerere.enabled=false`.

## Shape of the work
- **Tickets are shells:** each PR is a vertical slice demoable end to end against a real server. No "client only" PRs.
- **Models PR** (owner, 2026-12-09): model changes ship as their own PR with only the models and their
  migration. No tests, no e2e, no outside review round; gates ruff-check, django-check, migrations; Build moves it straight to
  Merge. The next PR tests the models. The one exception to "vertical slice".
- Work spanning web + API + CLI splits into one slice-PR per repo, ordered by the spec.
- No N+1: reads are a fixed number of list calls; add a server list route instead of per-object calls.
- v2 writable fields: only fields the web app takes from user input; cite the app line. `sort_order` never.

## Never skipped (lean never means skipping these)
- The shape, the owner's yes on the artifacts, the spec, and its Opus jury to ≥ 9. Never build from a shape or a
  decision jury. Never call a step done because it "seems fine" or to save time.
- Tip gates, real-server e2e, and outside review to READY on every PR, every round (except a Models PR, above).
- A failing row before every fix; every fix revert-checked.
- Done means seen. Before "done", "fixed" or "works": UI is screenshotted at the owner's widths and states and each
  image is read; a command handed to the owner was run first; an install is checked with `command -v X && X --version`.
  Otherwise the reply says "not checked".
- If a step is skipped by mistake, stop and do it before going on, and tell the owner.

## Lean (cut waste, never quality)
- Lean means no duplicate work: a check done once by the right party is not repeated by another.
- Plain commits; PRs are squash-merged, so gates run at the tip only. No per-commit builds, no fixup/autosquash.
- Lean tests: one table per behaviour family; a fix adds a row, not a test; each message pinned once; every row
  fails when its fix is reverted.
- Before every outside-review ask, a blind pre-review: Haiku checks the fixed rule list, Opus does the judgment pass
  (implement-spec `RULES.md`, `PREREVIEW.md`); the builder fixes what they prove. Later rounds belong to the outside reviewer. No mutation testing (Gremlins) anywhere: it
  fills the build cache; a hand revert of the guarded line proves a row can fail. No score histories in PR
  bodies.
- Models (owner, 2026-12-09): Opus 5.5 for builders and fixers; Sonnet for e2e; Haiku for scouts and rule checks; Opus
  for spec juries, the judgment pre-review and foundational calls. No forks.
- Context is the cost: every call re-reads it all. The lead sends reading and lookups to Haiku scouts and keeps
  their answers. Each review round gets a fresh fixer, not a resumed one. At each phase boundary the lead updates
  `~/.claude/now/<repo>.md` (decisions, open asks, PR → head → next step; under 40 lines); it is re-read after
  every compaction and resume.
- Spend the outside reviewer's capacity, not ours. Bother the manager only with a complete, self-contained hand-off.

## Never idle (owner, 2026-12-09: "think like a CPU scheduler")
Every agent, every step (shape, spec, build, review, e2e, lead):
- **Plan first.** Before the first tool call, list the work as a short queue: what blocks what, what is long (gates,
  builds, e2e, servers, juries, the outside reviewer), what is short. Start the longest blocking item first.
- **Long job → background, then keep working.** A job over ~30 s runs with `run_in_background` (heavy ones still
  through `~/.claude/bin/heavy`). While it runs, take the next independent item: read code for the next change, write
  the next test row, draft the report or PR body, prepare screenshots or e2e data. Independent tool calls go in one
  message. Agents with no dependency between them are spawned together.
- **Nothing left? Self-check.** Read your own `git diff`: stray files, debug lines, dead code, a missed sibling path,
  a rule from the spec not met, a message not pinned. Fix what you find while the job runs.
- **Never end a turn waiting.** When the queue is truly empty, block on the job in the foreground (an `until` loop on
  its exit or output, with a timeout). Before saying "waiting", prove the job is alive: `lsof ~/.cache/heavy.lock`
  shows the holder, `pgrep -fl lockf` shows the queue; a job queued on the lock is alive, so wait, never rerun it.
  Only a job that is neither running nor queued is rerun. `heavy` kills a job after HEAVY_TIMEOUT (default 1200 s).
- **Leads too.** While builders run, the lead prepares the next step: the review ask, the e2e plan, the next brief,
  NOW.md. It never sits on a notification with nothing in hand.
- Limits stay: one heavy job at a time, affected tests only, no extra agents just to look busy.

## Gates and servers
- **Affected tests only, never the full suite locally** (owner, 2026-12-09, after a crash). Tip gates are
  `gates.sh --changed <base>`: Go vet/test/lint on changed packages, pytest on changed or testmon-affected tests,
  `vitest --changed`. Full suites run in CI only. Every heavy job goes through `~/.claude/bin/heavy` (one at a time).
- CLI gates: go build (+ GOOS=windows), go vet, go test -race on changed packages (path without "workspaces"),
  gofumpt v0.8.0, golangci-lint v2.13.2 on changed packages.
- your-api: pytest on the PR's tests with `--reuse-db`, never `--create-db`; ruff over `apps/api` (cheap, keep).
- Never reset or restart the shared :8765 server without the owner. Never forge license grants or fake the flag
  server. Never print env files, keys or tokens.

## Talking to the owner
- Read `~/.claude/taste.md` once per session before any UI or design work or the first reply; any UI starts as a
  clickable artifact the owner says yes to. A UI edit made without reading it is refused by the done-check hook.
- Line 1 names the target in the owner's words: the element, the surface, the form and count of what is delivered.
  For UI, also what it copies. Build only what was named; "remove" deletes, "change X to Y" edits the literal.
  Extras go in one closing line, "Not built: …".
- The owner's imperative (run, push, launch, raise the PR) is the go-ahead: the next tool call does it.
- Before "can't", "doesn't exist", "the cause is" or a number, run one check and name it; otherwise say "unverified".
- Line 1 answers the literal question; every question mark gets a line; a PR is number, title and link.
- Short and direct; tables over prose. Number the decisions, each with a pick and its cost, so one reply approves
  all. Ask one question at a time, only when the answer changes what you do.
- Push only with the owner's go-ahead. PR titles `[TICKET-123] type(scope): …`; no work-item refs in the body; plain
  English bodies kept true at every push.
- Read the outside reviewer's verdicts yourself; post to chat only when asked.
- After each run, fold general lessons into the skills and memory.
