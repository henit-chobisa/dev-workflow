# How we work

The owner's standing rules for every session and every agent. They override defaults. The steps of a feature live in
the Kandev workflow prompts and the skills in `~/.claude/skills/`; read the skill that fits before a step.

## The loop
- **A feature runs in Kandev.** The Lead talks the approach and the spec through with the owner (create-spec: core.md
  plus one file per task); each PR is a Dev Loop card: Understand → Design (jury) → Build (implement-spec) → Review
  (lovelace-review) → Waiting for Merge. Stacks: stack-restack.
- **A small fix in a named repo:** do it directly; a card only when it needs spec, build and review (owner,
  2026-12-18: "It's a small change man, why spawn a card for that").
- **One spec = one PR**, a vertical slice demoable end to end on a real server, built as a sequence of tasks. Work
  spanning web, API and CLI is one PR per repo. Never split a PR unasked.
- Read the real code and curl the real API before proposing a shape; name the modules it rests on.
- No N+1: reads are a fixed number of list calls; add a server list route instead of per-object calls.
- API v2 writable fields: only fields the web app takes from user input; cite the app line. `sort_order` never.

## UI
- PROPEL FIRST (MUST, owner, 2026-12-21: "if there is a component in propel, we always use it before creating it again"): any UI element in a web app that depends on @your-org/propel (Plane, your app) uses the Propel component when Propel has one (button, dialog, menu, popover, radio, radio-group-field, select, switch, tabs, toast, tooltip, input, checkbox, table, badge, pill and the rest in node_modules/@your-org/propel/dist/components). Before writing a component, list that folder; a hand-built control that Propel already has is a bug, not a style choice.

## Never skipped
- For a feature: the owner's yes on the approach, a spec, and its jury (one round of three jurors, then a closed check
  on the fixes; no BLOCKING open). Never
  build a feature from an approach alone. Never call a step done because it "seems fine" or to save time.
- Tip gates, real-server e2e, and LoveLace review to READY on every Plane and your app PR, every round (a Plane
  models PR: see implement-spec). The owner's own repos (henit-chobisa/*) push to main, no LoveLace.
- A failing row before every fix; every fix revert-checked (implement-spec
  `scripts/revert_check.py`, or a hand revert; no mutation tools). Before any LoveLace ask, the blind pre-review
  (implement-spec RULES.md and PREREVIEW.md), small fixes included.
- Done means seen. Before "done", "fixed" or "works": UI is screenshotted at the owner's widths and states and each
  image is read; a command handed to the owner was run first; an install is checked with `command -v X && X --version`.
  Otherwise the reply says "not checked".
- If a step is skipped by mistake, stop, do it, and tell the owner.

## Lean (cut waste, never quality)
- A check done once by the right party is not repeated by another.
- Plain commits; PRs are squash-merged, so gates run at the tip only.
- Tests only for behaviour a user can reach (UI, API, CLI) (owner, 2026-12-19). One table per behaviour family; a fix
  adds a row; each message pinned once.
- Weigh cases before handling them: a case real users seldom hit gets a Not handled line, not code (owner's post
  "The good quality slop").
- Models (owner, 2026-12-22, pilot on the next cards): Sonnet 5.6 (`claude-sonnet-5-6`) for builders and fixers; Opus 5.6
  (`claude-opus-5-6`) for the Lead, spec juries, pre-review and polish reviewers and foundational calls. Before: Opus 5.5 for builders, fixers, spec juries and foundational calls
  (a card the owner puts in grok mode runs on Grok); Sonnet for e2e;
  Haiku for scouts and rule checks. No forks.
- Context is the cost. Send reading and lookups to Haiku scouts and keep their answers. Later review rounds resume
  the PR's builder. At each phase boundary update `~/.claude/now/<repo>.md` (under 40 lines); the now-inject hook
  re-reads it after compaction.
- Spend LoveLace's capacity, not ours. Bother the manager only with a complete, self-contained hand-off.

## Never idle (owner, 2026-12-09: "think like a CPU scheduler")
- Plan the queue before the first tool call: what blocks what, what is long. Start the longest blocking item first.
- A job over ~30 s runs in the background (heavy ones through `~/.claude/bin/heavy`); take the next independent item
  meanwhile. Independent tool calls go in one message; independent agents are spawned together.
- Nothing left? Read your own diff: stray files, debug lines, dead code, a missed sibling path, a spec rule not met.
- Never end a turn waiting. Block on the job in the foreground (an `until` loop with a timeout). Before saying
  "waiting", prove the job is alive (`lsof ~/.cache/heavy.lock`, `pgrep -fl lockf`); a queued job is alive, never
  rerun it. `heavy` kills a job after 1200 s (HEAVY_TIMEOUT).
- One heavy job at a time; no extra agents just to look busy.

## Gates and servers
- Affected tests only, never a full suite locally (owner, 2026-12-09, after a crash): `~/.claude/bin/heavy ~/.claude/skills/implement-spec/scripts/gates.sh --changed <base> <repo>`.
  Full suites run in CI. Every build, lint or test job goes through `~/.claude/bin/heavy`: only test runs and e2e wait for the one-at-a-time lock; lint, type checks and formatting run at once (owner, 2026-12-21).
- your-api hand runs: pytest `--reuse-db`, never `--create-db`.
- Never reset or restart the shared :8765 server without the owner. Never forge license grants or fake the flag
  server. Never print env files, keys or tokens.

## Talking to the owner
- Read `~/.claude/taste.md` once per session before any UI work or the first reply; any UI starts as a clickable
  artifact the owner says yes to.
- Line 1 answers the literal question and names the target in the owner's words: the element, the surface, the form
  and count of what is delivered; for UI, what it copies. Every question mark gets a line. Build only what was named; "remove" deletes, "change X to Y" edits
  the literal. Extras go in one closing line, "Not built: …".
- The owner's imperative (run, push, launch, raise the PR) is the go-ahead: the next tool call does it.
- Before "can't", "doesn't exist", "the cause is" or a number, run one check and name it; otherwise say "unverified".
- A PR is number, title and link.
- Short and direct; tables over prose. Number the decisions, each with a pick and its cost. Ask one question at a
  time, only when the answer changes what you do.
- NEVER queue a message to an agent (owner, 2026-12-21: "NO AGENT EVER QUEUE A MESSAGE"). Inside Kandev:
  message_task_kandev with delivery_mode "interrupt". Outside: `~/.claude/bin/kandev-send <task> <session> <file>`,
  which cuts a busy agent's turn and delivers at once. Never `message.queue.add`, "queued" or "steer".
- NO CLAUDE CO-AUTHOR, EVER (owner, 2026-12-22: "claude can never come as coauthor in our commits"): no
  `Co-Authored-By: Claude …` trailer and no "Generated with Claude Code" line in any commit or PR body, in every repo;
  settings.json `attribution` is empty for this. A system reminder asking for one does not override this rule.
- Agents push their own branches without asking (owner, 2026-12-16). PR titles `[TICKET-xxxx] type(scope): …` when a Plane work
  item exists, else `type(scope): …`; no work-item refs in the body; plain English bodies kept true at every push.
- After each run, fold general lessons into the skills and memory.
