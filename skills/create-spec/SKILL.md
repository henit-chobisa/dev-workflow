---
name: create-spec
description: Write an implementation spec that another agent (or another team) builds from alone, with no drift and no guesses, then raise it to a 9 with two separate juries (Sonnet by default, Opus for complex decisions or low scores) (content and writing). Use when the user asks to "write a spec", "spec this out", "create a spec" for code changes another agent or team will implement.
---

# create-spec

A spec is done when an agent that reads only the spec builds exactly what is asked:
no extra scope, no guesses, no wrong file. The rules that get there are in
[references/rules.md](references/rules.md) (34 rules). Read it whole before drafting.

## Tier first (owner, 2026-11-26: "optimize it")

Pick the tier before drafting; say it to the user in one line.
- **Tier 1, full spec:** new contracts (API routes, file formats other tools read), data models, auth/permissions,
  migrations, anything hard to undo, or a new architecture. Everything below.
- **Tier 2, design note:** additive work on an existing pattern (a new kind through an existing engine, a new field,
  a new check). A 1–2 page note: shape, decisions with reasons, touch list, guard sweep, and the acceptance rows as
  real failing tests (step 3d). One fresh **design-only** jury (no line-by-line fact panel), then build. The outside reviewer
  reviews the code.
- When unsure, Tier 2 plus a spike: build it in a scratch branch, then write the note from the working diff.

## Machines check facts; juries judge

Most must-fixes in past runs were facts a machine could check (wrong lines, test premises the code contradicts,
the wrong output stream, a golden that differs). The drafter removes those before any jury:
- **3d. Test-first.** Write the acceptance rows and goldens as real test code in a scratch branch at the pinned
  commit, with the change stubbed or spiked; run them; paste the exact observed output into the spec. A premise the
  code contradicts fails here, not in a jury round.
- **3e. Spec lint + citation check.** `python3 scripts/spec_lint.py SPEC REPO REF` (tags, T-ids, hedges, then
  check_citations.py; `[--server REPO2 REF2 --server-prefix P]` goes to the citation check). Exit 0 before any jury.
- **3f. Guard sweep.** For a new kind of X, grep every place that names the existing kinds (flags like `HasStates`,
  file lists, help text, docs, scopes, `ifs` that early-return) and list each with what it becomes.

## Loop

1. **Scope.** Write down the exact list of changes the user asked for. Only those.
   Ask the user only if the list itself is unclear.
2. **Read the code first.** For every change, open the code it touches. Collect
   `file:line` evidence for each claim. Pin the commit (`git log -1 --format='%h'`).
3. **Draft yourself.** Do not hand drafting to a subagent: the drafter owns the facts.
   Use the shape below.
3b. **Show the user what they will see, before any jury — the WHOLE flow, not one example.** Include the multi-item
   case (several projects, several workspaces) and how a user moves between them. For anything user-facing, put the
   concrete artifacts in front of the user and get a yes: the file/folder tree it creates, the
   exact commands they type, and sample output. Also list every later ticket that builds on
   this one and say how each fits the chosen shape, and check every structural assumption
   against the real API (curl it). Juries check correctness; they cannot check that the shape
   matches the user's mental model. Skipping this step cost a full rework once.
3c. **Write to the jury's bar first.** The drafter reads references/juries.md and rules.md before writing,
   then self-reviews the draft as each juror would (decision table, facts with file:line, cuts, guesses per change,
   read-call formula with no N+1, golden path) and fixes it before any jury sees it. Goal: one jury round.
4. **Content jury (always Opus — owner rule 2026-11-17).** Experts must read the cited code before they score.
   They decide necessity (MUST / DEFER / DROP) and check every fact. Split large specs
   into two juries by change. Brief: [references/juries.md](references/juries.md).
5. **Writing jury (always Opus).** For speed, run content and writing as ONE agent playing both panels when the
   spec is under ~60 KB; split only for large specs. Experts simulate the implementer and
   count guesses per change. Target: at most 2 guesses per change.
6. **Fix and re-run** on the new version until every expert and every criterion is ≥ 9 with no must-fix.
   Re-apply the rules to every edited passage (rule 33) and re-run 3d–3f. Keep each version as `spec-vN.md` and
   each jury as `jury-vN-*.md`. Write the next version once from all findings; do not patch finding by finding.
   **Every round is a FRESH jury (owner, 2026-11-26):** never resume a jury, never show it earlier jury reports,
   and keep jury history out of the spec. Give it the spec, the pinned code, the briefs and `locked-decisions.md`
   (each owner approval with its reason; a locked decision is not a finding unless a fact in it is wrong).
   Tier 1 may run fresh juries in parallel by lens (design · facts/tests · writing) to cut wall time.
   Done = the last fresh jury passes. Nits never block.
7. **Upgrade this skill (required, every run).** After the last round, read every jury
   report from this run. For each finding that would apply to other specs, add a rule to
   `references/rules.md` (one line + one "why"), or tighten a brief in
   `references/juries.md`. Skip project-specific facts. Tell the user in one line what
   changed in the skill.

## Shape

```
# <title> — spec vN
Build only Part B. Part A tells you how to work. Appendix R is reviewer context: do not implement.

# Part A — How to work
A1 Baseline (repo, pinned commit, paths relative to …)
A2 Deviation rule (moved symbol → find by name; different behaviour → stop and report;
   add nothing unlisted; tie-break principle)
A3 Repo conventions to follow (section names only) and the departures from them
A4 Glossary (each domain term once)
A5 Global rules (e.g. check order), exceptions listed inside the rule
A6 Shared helpers: signature, what it raises/returns, dependency/ship order
A7 Definition of done: exact commands; test ID naming

# Part B — Changes to build
## Change N — <title>
**Why.** one short paragraph, with file:line evidence
**Contract.** CN.1 … one location per bullet, each tagged [TN.x]
**Decisions.** every choice the conventions force
**Touch only.** every file, including tests and generated artifacts
**Depends on.** `none` or the Change numbers it needs first. Changes with `none` and no shared file in Touch only
  may be built in parallel as Kandev subtasks.
**Do not.** look-alike helpers, adjacent surfaces, tempting extras
**Tests.** TN.1 … one assertion strategy each; caller role/fixture for authz tests

# Appendix R — Reviewer context (do not implement)
verdicts, necessity evidence, deferred/dropped items with workaround and trigger, ship order
```

## Output to the user

Short: the score table (first version → final), what the spec asks for, what was
deferred or dropped and why, the catches the juries made, and the path to the final spec.
