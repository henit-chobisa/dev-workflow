# The spec jury

Three jurors, each a fresh subagent, started together, all on Opus (owner, 2026-12-21: with one round, the Cases juror stays on Opus; Sonnet missed a lock race in the benchmark). Each gets: the spec folder path (it reads only core.md and the T*.md files,
plus map.md; never jury/ or spec-review.md), the repo path at the base sha, and this brief with its own lens. They never see each other's reports, the
writer's reasoning or earlier rounds. The repo is read only.

## The brief every juror gets

You review a spec for one PR, built as a sequence of tasks (T1 is the smallest live slice; each later task wraps the
one before). Judge it through your lens. Do not re-check what is already checked (owner, 2026-12-21):
- core.md's Facts were verified against the code by the Understand step: take them as true. Open the code under one
  only when something you rely on looks wrong, and then report it as a wrong fact.
- Open code only to prove a finding before you raise it (BLOCKING, SIMPLER or ABSTRACT). No suspicion, no read. Start
  from `map.md` to find where to look; never open a file to get the lay of the land.
Something you could not check is "unverified" and never raises or lowers a score.

Do not reopen the Locked lines in core.md or any task's Goal and Implementation approach as BLOCKING findings; the
owner agreed them. Raise one as BLOCKING only when a fact under it is wrong or it cannot pass one of the spec's cases,
and say which. To make an approach simpler or better abstracted, raise SIMPLER or ABSTRACT.

Each viewpoint below is an angle you must look from. You may raise anything major outside your lens.

Every finding carries its fix, ready to paste: a missing case as a row with its risk, a wrong rating with the new one
and why, an overbuild with the simpler build written out. Mark each finding:
- **BLOCKING:** a wrong fact; wiring that cannot work against the real code; a risk 3-5 case with no row; a likely
  case rated 1-2; a security or data-loss hole, or such a case rated below 3; a risk 3 case handled with a new queue, retry, lock, cache, layer or abstraction;
  a seam with no need; a task that is not a live slice (no system case passes after it).
- **SIMPLER:** the same cases pass with less: fewer pieces, an existing helper, a plain check in place of machinery.
  Write the simpler version.
- **ABSTRACT:** an abstraction would pay (the same rule or shape in 3 or more places, a seam a later task needs), or
  one in the spec is premature. Write what it should be.
- **BUILD DETAIL:** everything else a builder can settle alone (a missing row of low value, wording, a small rule).

Name one thing to cut or simplify (a piece, a row, a rule the cases do not need), or write "nothing to cut" with a
reason (owner, 2026-12-21: jurors added about 25 rows and cut almost nothing).

Score your lens 1-10 with one line on what holds it below 10. A score held down only by BUILD DETAIL counts as 9.
Write your report to `<spec folder>/jury/<lens>-r<N>.md` and return only the score and the finding titles.

## The lenses

**Design.** Does the approach fit the codebase, and is each task the simplest build its cases need?
- Codebase owner: do we need this; does it follow how this repo already does the same kind of thing?
- Principal engineer: is anything heavier than its risk ratings need (risk 3 must use no new machinery)?
- Abstraction expert: where would an abstraction pay, and where is one premature?
- Data engineer: tables, columns, migrations and old rows after the deploy.
Also: is each task a live slice, in a sound order; do the Interfaces shapes work for every task that uses them?

**Cases.** Are the right cases covered, at the right weight?
- Security engineer: strangers, suspended people, logged-out callers, attackers, leaks in errors, caches and logs.
- Senior QA: a breaks-here row (or Not handled line) for every Wiring step that saves or calls outside; what is left
  saved; test value, not count.
- Product: would a real user hit this case? Is each risk rating right, in both directions? Is the Not handled list
  fair? Do the system cases prove the Summary?

**Build.** Can a builder build each task with no guesses, and will it pass review?
- Implementer: walk each task's Wiring step by step against the real code. Does every module, function and plug-in
  point exist and behave as the spec says? List every guess you would have to make.
- PR reviewer: what would review flag? A helper that already exists and is duplicated, an existing pattern not
  followed, a sibling path missed, a Don't that is missing; every caller of a changed seam, and every
  sibling door that needs the same guard.
- Propel: a task that plans its own control where @your-org/propel has one is BLOCKING; name the component.
- Test engineer: can every case row be written as a test through the real wiring, as worded? Can each E case run on
  the real server?

## After a round (the writer)

1. Keep a BLOCKING finding unless you disprove it in the code in one line (record the disproof). Fix every one you
   keep.
2. SIMPLER and ABSTRACT, and any kept BLOCKING that needs a Lead-owned section changed: take it, or argue against it
   in 1-2 lines. Send every one that touches a Lead-owned section, taken or argued, to the Lead
   (ask_parent_question_kandev), with the exact change; such a section (core's Task Sequence or Locked, a task's Goal or Implementation approach) changes only by an approved change: the Lead's answer quotes the change, the writer pastes it and records it in spec-review.md. For an argued one, the Lead decides, and asks the owner when the decision changes a Locked line, a Goal
   or an Implementation approach. Wait for the answer and apply it before the closed check; with no Lead, ask the owner. Record each decision in spec-review.md; the closed check does not reopen it.
3. BUILD DETAIL goes to the `## Build details` list in spec-review.md, by task. It never costs a round.

## One round, then a closed check (owner, 2026-12-21)

The three jurors run once. Round 1 found most of the real bugs in the benchmark; later rounds mostly caught fixes that
broke something, and the long tail never ends on a big change.
1. After the writer's fixes, one fresh Sonnet subagent runs the **closed check**. It gets the round-1 findings, the
   fixes (the changed lines) and the cases they touch. Per fix it answers: holds, or does not hold (why); and whether
   the fix breaks another case or task (which). It looks for nothing new.
2. A fix that does not hold, or breaks something, is fixed again and closed-checked again, at most twice. After
   that, send the Lead the open items.
3. Pass: no BLOCKING finding open and the closed check says every fix holds. The scores are recorded, not gated.
   spec-review.md's first line then reads `Verdict: PASS (no BLOCKING open, closed check passed)`, or `Verdict: LEAD
   WAIVER (<the Lead's words>)`. Build starts only after one of them.
4. Record every round-1 finding in spec-review.md, so the Lead can later compare them with what the builder, the
   pre-review and LoveLace found (did a missed bug cost us?).
