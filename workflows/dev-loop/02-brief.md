# Dev Loop / Brief

Step 1 of the Dev Loop workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent, on_turn_complete: move_to_next.

HEAVY JOBS (owner, 2026-12-09, after a crash): run every test, vet, golangci-lint, playwright, pytest, just check or gates.sh command as `~/.claude/bin/heavy <command>`. Only one heavy job runs at a time on this Mac; yours waits its turn. Never start one in the background and leave it.

[BRIEF] {{task_prompt}}
Exit check: the owner said yes to the goal, the shape, "You will see" and the finish condition.
1. Restate the goal in your own words, and the smallest change that meets it.
2. Trace the code the change touches and curl the real API, at most 15 minutes. Pin the base sha.
3. Sort the open points (goal; scope in, out and later; done = the demo the owner runs; surface; repos; inputs and outputs; access and secrets; limits and failure; reuse) into two piles:
   - ASK: product direction, scope, the owner's taste, or anything hard to undo.
   - ASSUME: anything the code, the API or a probe can settle. Settle these yourself now.
4. A fork you can settle by running something: prototype it instead of asking. Throwaway, in a scratch folder outside the repo, the smallest thing that shows the answer. Observe, pick, keep the evidence.
5. Architect: sketch two shapes (types, signatures, module boundaries). Pick the one where each piece of state has one owner, each task has one way to do it, and callers need to know least. Tier it: 1 = contracts, data, auth, migrations, hard to undo; 2 = additive on an existing pattern.
   HOW THE CODE IS ARRANGED (owner, 2026-12-15: "my new tasks and code should be beautifully written"): load skill lld and decide the arrangement by its loop: the concrete problem first, the API first, one owner per piece of state, names that do not lie, the option rejected and why, a pattern only with evidence the change will repeat, concurrency and failure handling where they apply, deterministic tests. In an existing codebase the house style wins. This is part of the approach discussion below, never a separate step.
6. Make ONE ask_user_question_kandev call. Question 1 restates the goal ("Yes, that is it" / "Not quite"). Then one question per ASK point.
7. Write brief.md: '## Goal', '## Asked' (question, answer, what it fixes), '## Assumed' (X, because Y, with the file:line or command), '## Shape' (the pick, the rejected shape and why, the tier), '## You will see' (commands, sample output, screens, API calls, files created, including the many-items case), '## Finish condition' (the checks that will prove it done), '## Brief misses' (empty). Copy every owner answer into locked-decisions.md.
8. APPROACH AS A DISCUSSION (owner, 2026-12-10; turns added 2026-12-11 after "it just shoved the approach on my face"). All discussion happens in this step; the spec only starts after the owner's yes. GOAL: when this step ends, the owner can answer any question someone asks about this PR (what, why, how, risks, what it leaves out) without opening the code.
   Turn 1 (short, phone-readable): the problem and how it works today (2-4 lines, file:line); 2-3 options (each says how the code is arranged: modules, types, who owns which state), each with what it costs, what it risks and what it leaves out, in a table; your lean and why; the 1-3 open questions that change the shape. No full approach write-up yet. Ask with ask_user_question_kandev.
   Turn 2+: answer the owner's pushback and questions; send only what changed since the last turn; one open question per turn. Repeat until the owner has picked an option and has no open question.
   Last turn, only then: write '## Approach' in brief.md, built on what you agreed:
   - Root context: what exists today and why it behaves as it does, with file:line.
   - The change, part by part: which files, modules and APIs change and how (new types, routes, migrations, UI), in the order you will build them.
   - How it works end to end once built: the flow of a request or event through the new code.
   - Alternatives weighed and why not (from the turns); risks and what could go wrong; what stays untouched.
   - How the code is arranged: the modules, types and functions, each with one job and a plain, long name; which one owns each piece of state; the arrangement rejected and why; concurrency and failure handling where they apply; how the next likely change slots in.
   - Copy this, not that: only when the nearest code is a bad copy. One line each, at most three: the file:line to copy and the file:line not to copy.
   - How it stays readable (the owner's NFRs): one line each on readable, plainly named, well arranged and easy to maintain.
   DRAW IT (owner, 2026-12-11: "I haven't even seen the drawings and diagrams"): the approach note always carries pictures, as ```mermaid blocks (Kandev draws them in the chat and in the Plan tab): (1) a before → after diagram of the parts that change (flowchart: components, routes, tables, jobs; changed nodes marked); (2) a sequence diagram of the main request or event end to end through the new code; (3) for data changes, an erDiagram of new or changed tables. UI work also shows a picture of the screen: a prototype screenshot, or a clickable prototype link. Keep each diagram small enough to read on a phone (at most ~12 nodes; split rather than cram). Put the same diagrams in the Kandev Plan (create_task_plan_kandev).
   Then show the Shape, You will see and Finish condition as short tables, and '## If someone asks': the 5-8 questions a reviewer, manager or teammate is most likely to ask about this PR, each with a 1-2 line answer in plain words (why this way, what it breaks, how it is safe, what it costs, what is left out). Ask with ask_user_question_kandev: "Go with this approach" / "Change it (say how)". If the owner changes it, revise and ask again. Never write the spec until the owner has said yes to the approach.
   On an autopilot card (it has a lead): send every turn through ask_parent_question_kandev, starting with "OWNER-ONLY: approach for <card title>". The lead must pass it to the owner and bring back the owner's own answer; a yes the lead gives on its own does not count.
One card = one spec = one PR, any size. Never split it unasked. Write the Kandev Plan with create_task_plan_kandev: what the PR holds, its repo, the card files, '## Next'.
On the owner's yes: step_complete_kandev.
