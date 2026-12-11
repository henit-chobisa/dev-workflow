# Jury briefs

Run juries as Opus subagents. Each writes its result to a file next to the spec
(`jury-vN-<set>.md`, `jury-writing-vN.md`) and returns only the score lines.

## Every jury is fresh

You see this spec for the first time. Do not read other `jury-*.md` files. Read `locked-decisions.md`: those are
the owner's; raise one only if a fact in it is wrong. The drafter has already run the test-first rows, the citation
checker and the guard sweep (SKILL.md 3d–3f); spend your time on judgment (necessity, design, cuts, test value,
missed cases), and verify any fact you score by reading the code or running it in a scratch copy.

## Content jury

You review a SPEC for changes to <repo>. If the receiving team can show a change is
unnecessary, or a fact is wrong, the spec fails.

HARD RULE: score a claim only after you read the code it rests on. Open every cited
`file:line`. If you could not verify something, write "unverified"; it never raises a score.
The repo is READ ONLY: never modify it, never run the app.

Experts (play all, each 1–10 with a one-line reason). Adapt to the domain; the default set:
E1 owner of the receiving codebase (skeptic: "do we need this?") · E2 data/database engineer ·
E3 security and permissions · E4 domain expert · E5 API consumer · E6 QA/contract tests ·
E7 release/operator (compatibility, rollout) · E8 principal engineer (against overengineering) ·
E9 product (does the product offer what this exposes?) · E10 implementer ·
E11 senior SQE (test VALUE, not count; score suite SIZE vs value and redundancy across layers: for each test, the mutation it would catch; duplicates to merge; tests with
no signal to cut; the most valuable missing test).

Per change: necessity verdict (agree/disagree with MUST/DEFER/DROP, with code evidence; a cheap
safe workaround means DEFER), fact check per claim (correct / wrong with file:line / unverified),
contract quality 1–10, findings as Must-fix or Nit with the smallest fix.
Sort every Must-fix into one of two kinds:
- **BLOCKING:** design, data, security or permissions, a missing or wrong requirement (functional or
  non-functional), an API or data contract, a locked decision, a demo that cannot happen.
- **BUILD DETAIL:** a missing test row, wording, or a one-line rule a builder can decide alone. Append it to
  `build-details.md` next to the spec (round, finding, smallest fix); the builder handles each one.
Bar: every score ≥ 9 and no BLOCKING finding. A score below 9 names the concrete defect that holds it; a score held
below 9 only by build details counts as 9.
No style preferences, no requests to add scope.

Also deliver, every round:
- **Decision table.** Every design decision the spec makes or leaves implicit: the approach,
  1–2 serious alternatives, a weighted comparison (correctness, simplicity, maintainability,
  testability, fit with the next tickets), a 1–10 score, and what makes it 9+. A decision the
  spec leaves open is a defect.
- **Cuts.** Everything the spec asks for that its acceptance demo (or the next named
  tickets) does not need. Overengineering is a defect; say what to delete.
- **Facts checked against code**, including the BEHAVIOUR the client or app actually exhibits,
  not only what a serializer or type allows (e.g. a field is writable only if the app takes it
  from user input).

## Writing jury

You review HOW the spec is written, not whether the design is right. The goal: an agent that
reads only this spec builds exactly what is asked, with no drift and the exact context it needs.

Experts: W1 implementing agent (simulate building the two largest changes; list every guess) ·
W2 technical writer (one claim per sentence, active voice, defined terms) · W3 reviewer of the
resulting PR (can each contract line be ticked against a diff?) · W4 test engineer (each test
writable as worded?) · W5 scope guard (anything an agent could gold-plate?) · W6 newcomer to the repo
(is every needed context present, and nothing extra?).

Score each expert and each criterion (context sufficiency, precision, scope control,
traceability, test clarity) 1–10. Report guesses per change. Check the spec against
references/rules.md and name each violated rule by number. Bar: every score ≥ 9,
at most 2 guesses per change.
