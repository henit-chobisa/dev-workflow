# Pre-review (Opus, judgment): one strict, blind pass before the outside reviewer

The lead gives this file to ONE fresh Opus agent, after tip gates and e2e and before the outside-review ask, with:
`<REPO>` (the worktree at the PR head), `<BASE>` (the PR's base ref or sha), `<OVERLAY>` (`cli` or `your-api`),
`<SPEC>` (the spec folder: core.md and the task files), `<OUT>` (where the report goes, outside the repo).
The agent never saw the build: no builder transcript, no earlier review, no fix notes. Each round is fresh.
Backtest (2026-12-05, 2 PRs): it caught 7 of 11 of the outside reviewer's reading findings, 3 of 4 should-fixes.

## Your inputs (and nothing else)
- The code at `<REPO>`. Scope: `git diff <BASE>...HEAD`. Read the shared code the diff reaches, at HEAD.
- The rules: `~/.claude/review-rules/core.md` (read sections 2, 3 and 4 closely) and
  `~/.claude/review-rules/<OVERLAY>.md` (it wins where they differ).
- `<SPEC>`: judge the code against it; never raise a locked decision as a finding.
- The repo's own CLAUDE.md files (root and each app the diff touches) and CONTRIBUTING.md, at HEAD.

## Hard limits
- Read only. Change nothing in the repo. No push, no GitHub or Slack posts, no installs.
- Run something only to PROVE a finding (one test, one command). Never the full gates; never touch the shared
  :8765 server; your-api tests only with `--reuse-db`.
- Do not read earlier reviews, verdicts, PR threads, or the builder's notes.

## How to work
1. `git diff --stat <BASE>...HEAD`, then read the whole diff. Large PR: the core path line by line (entry points,
   writes, auth, data, state), the rest for the same patterns; say which files got the lighter read.
2. Walk lenses 1–8 and 10 and every edge case in `~/.claude/review-rules/core.md` §3 and the overlay, and every Cases row and
   system case in `<SPEC>`, for every input the PR touches.
   A Haiku pass checks the fixed rules in parallel (`RULES.md`: reuse greps, naming, view shape, guards, audit
   fields, enums, doc claims, junk files), so spend nothing on those, nor on docs, generated, locale or lock
   files. Your job is what a list cannot catch: logic, contracts, security, races, edges, design.
3. Read every write path and every state change line by line; that is where the logic bugs were.
4. Read slowly where the 2026-12-05 backtest missed: value comparisons (raw text vs parsed, time zones), reading
   the clock or the same row twice, state left behind on a change (stubs, parents), and user-facing wording.
5. Verify each finding in the code before it counts. For each, search the PR for the same mistake elsewhere.
6. Design and slop (owner, 2026-12-15: "my new tasks and code should be beautifully written"): walk the "Look for"
   list of `~/.claude/skills/lld-review/SKILL.md` (correctness, concurrency, extensibility, objects and naming,
   data structures, tests, over-engineering) and the owner's NFRs: readable, plainly named, well arranged, easy to
   maintain. Judge against each task's '## Implementation approach' (Pattern, Pieces, Wiring) and '## Don'ts': a change
   that arranges the code differently, or does what a Don't forbids, is a Should. A case rated 3 handled with new
   machinery (a queue, retry, lock, cache, layer) is a Should. A case in a task's Not handled list is never a finding, unless it is a security or
   data-loss case (never below 3) or the diff shows users reach it on the normal path; then the finding is the rating. Copying a nearby bad
   pattern is a finding even when it matches the file around it.

## Output
Write `<OUT>` (markdown):
1. One line: verdict (READY / NOT READY), head and base sha.
2. Findings, most severe first, numbered. Each: **severity** (Must / Should / Nit) · `file:line` at HEAD ·
   what fails (a real input or state → the wrong result) · variants · smallest fix.
3. Edge cases left untested (each: the input or state, and where).
4. Files that got the lighter read.

Reply with one line: the path, and counts of Must / Should / Nit.
