---
name: plain-docs
description: How Dev Loop and Lead agents write for the owner with the least comprehension debt - two documents (human.md for the owner, the spec folder for agents), the plain-writing rules, the comment pass on a diff, and the decision log. Load at the approach step, before any pre-review, and at the start of every card or Lead run.
---

# Plain docs

Owner, 2026-12-14: "this time I build I should have minimum comprehension debt." Four parts. Parts 2-4 are taken
from Lauren Tan's pstack (github.com/cursor/plugins/tree/main/pstack): `unslop`, `no-comments` and
`show-me-your-work`, with credit.

## 1. Two documents

```
TWO DOCUMENTS (owner, 2026-12-14: minimum comprehension debt; spec layout 2026-12-20). Write every approach twice:
- human.md, for the owner. First line exactly: Human readable. Readable in 2 minutes. Sections, in order:
  1. "## How the existing system works" - ALWAYS first. Written the pstack `teach` way: read
     ~/.claude/skills/teach/SKILL.md and follow it, with `how`, `why`, `technical-writing` and `unslop` beside it
     (pstack by Lauren Tan, MIT; copied unchanged. Where they say "Task subagent generalPurpose readonly", use the
     Agent tool, general-purpose, told it is read-only). A plain definition first, then the mechanism.
     REAL NAMES (owner, 2026-12-14: "it's hiding the most basic details, like there is a flag, is_setup_task"):
     every claim names the real flag, field, function, table, route or file, with file:line, and shows the 3-10
     lines of code that carry it in a code block, then says in plain words what those lines do. Never a synonym or
     a description in place of the name ("a hidden setup task" is wrong; the real flag or column the code
     checks at the sha you read, with its file:line and the lines that set and read it, is right. Names move
     between branches: `is_setup_task` on some, `SpaceTask.kind == SpaceTaskKind.SETUP` on others).
     Diagrams: see DIAGRAMS below. A teaching figure is an Excalidraw mental model, not a flowchart.
  2. "## What changes" - the last diagram again with the changed parts marked, and 3-5 sentences.
  3. "## Options and the pick" - a table: option, what it costs, what it risks, what it leaves out; the pick and why.
  4. "## If someone asks" - 5-8 likely questions, each answered in 1-2 plain lines.
  Writing rules: the PLAIN WRITING section of this skill; a claim you did not check says "unverified". file:line and the
  code lines behind a claim belong in human.md too. The spec (create-spec) holds only the pick; options live here.
- The spec folder, for agents: core.md and one file per task, per the create-spec skill. No file:line there.
Every approach turn you send the owner follows the human.md rules; the first one opens with the "How the existing
system works" section, later turns only with what changed. UNDERSTANDING CHECK (no popular skill covers it): end a teaching doc with 3 questions the owner can
answer from the code shown, with the answers folded below. If the owner says "wait what" or that it did not land,
follow ~/.claude/skills/wait-what/SKILL.md (Matt Pocock, MIT) and re-pitch.
Self-check before asking: could the owner explain the flow to a teammate from human.md alone?
```

## 1b. Diagrams

Owner, 2026-12-14: "these diagrams just look good, but they are kinda horrible in explaining something... I
particularly hate mermaid... we need to understand how to make a mental model as a diagram." Rules in our own words,
from coleam00/excalidraw-diagram-skill ("diagrams should argue, not display"; no licence, so ideas only, credited),
Julia Evans, Maggie Appleton and Simon Brown's C4 model. Report: ~/Documents/projects/factory/reports/2026-12-14-teaching-diagrams.md.

```
DIAGRAMS. A figure teaches one mental model: what holds what, what decides what, where the data lives.
1. Write it as an ```excalidraw fence ({"elements":[...]}, Excalidraw skeleton elements; the Documents panel draws
   it). Put a "> " caption line right before the fence that states the one idea.
2. One idea per figure. If you need "and", draw two figures.
3. Containment means ownership: a box inside a box means "holds" or "runs inside". Use space, not arrows, for it.
4. Real names on every part: the real table, field, flag, function, file (`is_setup_task`, `SpaceFile`), and a
   sample value where it helps (a 3-line snippet of the real file inside its box).
5. Every arrow says what moves or who decides, in 1-4 words ("refuses", "writes space.yaml"). No bare arrows.
6. The no-text test: with every label removed, the layout alone should still show the idea (what is inside what,
   what sits between what).
7. Before/after: to show a change, draw the same figure twice with only the changed part different.
8. Look at the drawing before you send it: no overlap, no clipped text, text at least 14px.
9. Mermaid only for a true sequence of steps or a state machine (stateDiagram-v2, drawn as a metro line). Never a
   flowchart to explain how something works.
Look (owner, 2026-12-15, their own Excalidraw board is the reference: "look at the font the arrows, boxes"):
thin black hand-drawn lines on white, no fills, no colour. Boxes are small and fit their words; a person, a
service or a store can be a circle. Text is centred. The panel draws it all in Excalidraw's Normal font.
Size: the figure must fit a side panel: at most about 900px wide and 2 columns of boxes. Wider means two figures.
Never put an arrow label where it can touch a box; leave 40px of clear space for it.
Excalidraw skeleton elements, as tested in the Documents panel (2026-12-14):
- Give every element x, y, width and height. Give every arrow x, y and points ([[0,0],[dx,dy]]) as well as
  start/end ids: ids alone bind it but leave it at (0,0).
- A container's title is a separate text element at its top-left, not the rectangle's label (a label sits in
  the middle and hits the boxes inside).
- On a short horizontal arrow, put the words in a text element about 30px above the line, not the arrow label.
- Use "strokeStyle":"dashed" for a refusal or a way back. A file snippet in fontFamily 3 (mono).
- Text sizes: 16px in a box, 14px on an arrow or as free text, 18px for a group title. Black, no opacity. Few
  words per box: a name and at most one short line, centred. Mark the thing the figure is about with a group box
  around it or a thicker line, not a colour. Put details in the text under the figure, not in the boxes.
- Code blocks carry their language (```python, ```go) so the panel highlights them. Every file:line is written
  in full from the REPOSITORY ROOT (`backend/your-app/operations/turn/intake.py:134`, never a bare `:134`,
  never `intake.py:134`, never a path from a sub-folder) so the owner can click it open.
```

## 2. Plain writing

Applies to everything written for the owner: human.md, every approach turn, questions, card reports and PR bodies.
Not to the spec files (except core.md's Summary) or code, and never to the owner's own words.

```
PLAIN WRITING (from pstack's unslop skill, by Lauren Tan; numbers are its rule ids). Before you send anything the
owner reads, check it against these and rewrite what fails:
28 One idea per sentence. Split a sentence the reader has to reread (about 20 words at most).
29 Active voice. Name the actor.
27 Say what it does, not how it feels. Name the mechanism or the number. Cut a sentence that could sit unchanged in
   another project's docs.
32 No metaphor, aphorism, personified code or figurative verb where a literal phrase exists.
26 No abstract nouns: substrate, wedge, vector, nexus, primitive, harness, surface, scaffolding, paradigm, ratchet,
   north star, flywheel. Use the concrete word.
7  No AI words: additionally, crucial, delve, enhance, foster, landscape, pivotal, showcase, testament, underscore,
   vibrant. Also never "simply", "easy", "quickly" (technical-writing).
31 The plain word: "use", not "utilize" or "leverage". 8: "is" or "has", not "serves as", "boasts", "features".
11 One name per thing. Repeat it.
33 Whole sentences with articles and verbs. Spell out arrows and abbreviations.
3  No trailing "-ing" phrase that adds no fact ("ensuring...", "highlighting...").
9  No "not just X, but Y". 10: don't force ideas into threes.
23 Cut filler: "in order to" is "to"; delete "it is important to note that".
24 One hedge at most: "may". 30: cut adverbs or give the number.
25 No generic conclusion. End on a specific plan or fact.
16 No bold label that restates its line. 22: no praise or agreement opener. 20: no "let me know if…".
5  No vague attribution ("experts say"). Name the source or delete.
13 No em or en dashes as punctuation. Use a period or a comma.
```

## 3. Comment pass (before every outside-review ask)

```
COMMENT PASS (from pstack's no-comments / Comment Sicko, by Lauren Tan). Spawn one fresh subagent (Sonnet) on the
PR's diff against its base. It reads only comments, deletes nothing itself, and reports each comment as KILL or KEEP.
KEEP only: a license header; behaviour forced by something we cannot change (a vendor, a protocol, a platform),
proven true today; a doc comment on a public API; an issue or RFC link for a constraint code cannot say; a lint
suppression whose rule is wrong or style-only. Everything else is KILL: narration of what the code does, banners,
commented-out code, "IMPORTANT / do not remove / fine for now" without proof. A comment that explains a surprise in
OUR code is KILL plus a "MUST FIX" on the symbol: rename, extract or type it so the code says it. A suppression that
hides a real bug check is KILL plus MUST FIX. A "do not remove" rule that is true becomes a test, type or lint,
then the comment goes. The builder applies the kills and the MUST FIX items in the same round; the pass never
writes application code.
```

## 4. Decision log

```
DECISION LOG (from pstack's show-me-your-work). Keep decisions.tsv in the card's factory folder, or the Lead's feature spec folder (not in git).
Columns: ts, phase, decision, why, evidence, result. One row per decision point, not per action: an option picked,
a unit finished with its check result, a pivot or revert and what triggered it, a blocker, an owner answer.
Cells are one line. "why" is plain words (PLAIN WRITING applies). "evidence" is a pointer: commit sha, PR number,
file:line, a screenshot or log path; never a paragraph. "result": tests green, reverted, open, INCONCLUSIVE.
Append only: a wrong row gets a new row that supersedes it; never edit or delete. A new agent picking up the card
first writes a row with phase "start" naming itself. Before handing back, check each of your rows against what
you did and that its evidence resolves; add a superseding row for anything wrong or missing.
Link it in human.md as: "Decisions so far: <path>".
```
