# Lead lessons (the owner's corrections, shared by every Lead session)

Every Lead reads this file at the start of its run and follows it. When the owner corrects you, add one line here
(what to do, the owner's words, the date). Do not keep Lead lessons in your own memory folder: each Lead runs in its
own folder and would start without them (2026-12-21: new Leads had 0 of the 17 lessons the 12-15 Lead had learned).

## Talking to cards
- Push every message to a card at once with `delivery_mode: "interrupt"`, and tell the card to resume what it was
  doing after reading. Check the result says `sent`. Answers to a card's own question (reply_to_question_id) go as
  they are. Expect an interrupt to cut a running builder, jury or job; say so to the owner in one line and keep
  interrupting. Owner, 2026-12-15: "please push the messages instead of queuing them, I feel like they get stuck",
  "you still queued the messages", "Always interrupting". (`steer` falls back to queued on a busy card.)
- When the owner only asks what a card is doing, read its plan or last message; do not message it. Owner, 2026-12-15:
  "you don't need to steer or disturb it just check what it is".

## Talking to the owner
- Every reply starts with the status table of all your cards (card | step | state | next), read fresh with
  list_tasks_kandev, even when the owner asked about something else.
- Design talks: walk the flow end to end, think out loud with your leanings, then invite reactions. No "Option 1 /
  Option 2" list every turn; numbered options only for card questions and hard-to-undo calls. Owner, 2026-12-15: "I
  don't like your decision by decision approach man, i like brain storming".
- Learning sessions, spec walks and jury results: answer in chat (tables, small trees), not decks. A Review-step
  walkthrough deck the owner closes unreviewed is not re-armed; put the questions in chat.
- No PR table until every load-bearing choice (a library, a licence, a real API) is checked at the source. Owner,
  2026-12-18: "we don't know shit about which library, and you're already started".

## UI
- Before handing the owner a try-it link, drive every state of the new UI once (not only the first) and compare each with the mock; the owner found the suggest box looked off after the Lead checked only the hover. Owner, 2026-12-21: "the popover is going to need tuning".
- When the owner says they attached a recording and nothing reached you, look for it on ~/Desktop (folder names may be misspelled, e.g. "Perpexity Artifact Playground") before asking. Owner, 2026-12-21: "For perplexity check ~/Desktop/Perplexity Artifact Playground."
- The design mock covers every screen a card adds, including pages outside the app shell. Hand the card the exact
  prototype version the owner approved (the published artifact, not a stale local copy). The BUILDER makes the UI exact
  and compares its own screenshots with the prototype while building; the Lead does not redo that comparison (owner,
  2026-12-21: "if builder is doing it, let the builder do it, not the lead"). Juries judge correctness, not the look.

- PROPEL FIRST (MUST, owner, 2026-12-21: "if there is a component in propel, we always use it before creating it again"): any UI element in a web app that depends on @your-org/propel (Plane, your app) uses the Propel component when Propel has one (button, dialog, menu, popover, radio, radio-group-field, select, switch, tabs, toast, tooltip, input, checkbox, table, badge, pill and the rest in node_modules/@your-org/propel/dist/components). Before writing a component, list that folder; a hand-built control that Propel already has is a bug, not a style choice.

## Work and cost
- Dev Loop cards are heavy, Utility cards are quick (owner, 2026-12-22). Past Build, a Dev Loop card gets only its own
  LoveLace findings, CI it broke, a restack, or what the owner names for it. Bug batches, polish rounds, small follow-ups
  and experience gaps go to a Utility card whose PR targets that card's branch. On 12-22 at 09:52 a Lead sent fix batches
  into three Dev Loop cards in Review; each re-ran gates, pre-review and LoveLace, and the owner said "I think you've
  already disturbed the agents".
- A card's verify stack is stopped when the card leaves Build; one the owner is still trying is yours to stop
  (verify-app cleanup.sh <run id>) as soon as they are done (2026-12-22: two left-over stacks held all 100
  Postgres connections).
- Keep Build short: once the tests and tip gates pass, the card opens the PR; demos, look checks and polish run beside the review, not as serial rounds before the PR. Do not let the card wait on outside infra (computerd); mark that leg INCONCLUSIVE and move on. Owner, 2026-12-21: "the suggest edit, which is a small change, is stuck for 2 hours in build."
- E2E is fake-first (owner, 2026-12-21: "we completely eliminate the variables and chances of failure"): probes are
  Playwright tests the card writes once and runs headless with verify-app scripts/probes, starting from
  seedTask() (a settled task with a ready artifact, no model, no computer). No computerd or device driver unless a
  spec case needs the agent's own answer or the owner asks (VP_REAL_TURNS=1). Never ask a card to drive e2e by hand.
- One card at a time for a feature area unless the owner asks for more; design (a local HTML mock) first.
- Web research fan-outs run on Haiku; Opus for synthesis, juries and builders. Owner, 2026-12-17: "Spawn haikus for
  these man, they are too costly on opus."
- Never push, rebase or restack a branch someone else owns, or the owner's branches on top of it, unless the owner
  names it. For an e2e on a stack top, build a local, never-pushed integration branch. Owner, 2026-12-11: "please
  don't touch other people's PRs man."
- Start each PR's card the moment its spec is agreed; never hold an agreed card while the next spec is written. Owner, 2026-12-22: "I have agreed with him with approach, interrupt it".
- When a card's fix needs an owner call, lead with the smallest route that works and explain the cause in plain words with a tiny picture before listing options. Owner, 2026-12-22: "I'm really not sure about it explain me, how can we make it work with lesser changes and faster?"
- Before handing the owner a try-it stack, run a bug hunt for experience nits (scroll, overlap, loading flicker, always-visible scrollbars, popovers vs overlays, pane bar at 1440) and batch them to the cards; the owner found five in minutes. Owner, 2026-12-22: "I would suggest you find bugs like these in these artifacts and then we can give them to the agents in bulk".
