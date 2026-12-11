# Spec-writing rules

A spec must meet these rules so that an implementing agent builds exactly what is asked. They apply to any repo and any change. Each rule has one line, then one line of "why".

## Baseline and deviations
1. **Pin the baseline commit, and treat every `file:line` as relative to it.**
   Why: the agent can tell a moved line from a wrong claim.
2. **Write a deviation rule.** If a symbol moved, find it by name and continue. If behaviour differs from the spec, stop and report it, and do not adapt the contract.
   Why: without this rule the agent silently redesigns.
3. **When a design rests on a claim about existing code, cite the lines that prove it.**
   Why: the premise can be checked before anyone writes code.

## Scope
4. **Give each change a "Touch only" list** naming every file: routes, filters, registries, tests, generated artifacts and new test files.
   Why: an incomplete list makes needed files look like drift, and makes drift look needed.
5. **Give each change a "Do not" list** naming the tempting wrong moves: look-alike helpers, adjacent surfaces, and behaviour changes on other routes.
   Why: agents gold-plate toward whatever is nearby.
6. **Put reviewer context in an appendix marked "Do not implement".** This covers verdicts, deferred items, client workarounds and detection notes.
   Why: the agent builds whatever it reads.
7. **Flag look-alike names in the repo**: resources, helpers and error codes that sound like the new one.
   Why: name collisions cause edits in the wrong file.

## Context and reuse
8. **Link the repo's own conventions file by section name, and list only your departures from it.**
   Why: the spec stays short and has no restated rules to drift from.
9. **Never write "as X does" or "mirror X" without `file:line` and the parts to copy and not to copy.**
   Why: the reference carries status codes, shapes and behaviour you did not intend.
10. **Name the existing helper to reuse for every non-trivial behaviour.**
    Why: otherwise the agent writes a duplicate.
11. **Define each shared helper once.** Give its signature and say what it raises or returns, then state the dependency order once.
    Why: changes built separately must agree on one interface.
12. **Settle in a "Decisions" list every choice the repo's conventions force**: ordering, pagination, filters, side effects and delete semantics.
    Why: each open choice is a guess.
13. **For every guard, name the predicate function and the mechanism** (raise X, or return Y), not only the status and code.
    Why: mechanisms that look alike produce different bodies and a different order.
14. **When subclassing, state whether an override calls `super()`.**
    Why: inherited validation adds checks and messages you did not intend.
15. **Describe each write step once.** Check that a new writable field does not make an explicit save redundant.
    Why: a step written twice forces the agent to choose.
16. **Derive counts and enumerations from source, and enforce them with a test.** Do not write literal numbers.
    Why: literals drift from the code.

## Wording and structure
17. **Use one fixed template per change**: Why · Contract · Decisions · Touch only · Do not · Tests.
    Why: a fixed shape makes omissions visible.
18. **Write one claim per sentence, in active voice, with the actor named.**
    Why: compound sentences hide conditions.
19. **One contract bullet covers one location (one file or class).**
    Why: reviewers tick bullets, and a bullet that spans two files is often half done.
20. **Define each domain term once, before its first use.**
    Why: undefined jargon is read differently in each change.
21. **List a global rule's exceptions inside the rule, after the rule itself.**
    Why: a hidden exception forces a choice, and a qualifier placed first refers to nothing yet.
22. **Keep one short "why" per change, and put the tie-break principle in the part the implementer reads.**
    Why: edge cases then resolve in the spirit of the request.
23. **Remove contradictions across sections before handing off.**
    Why: the agent obeys whichever statement it read last.

## Behaviour and tests
24. **Specify each response completely**, for every branch: status, code, `detail` and body serializer.
    Why: nobody invents observable behaviour.
25. **State the check order once, and give the caller role in every negative test.**
    Why: when several guards apply, the expected status is otherwise ambiguous.
26. **Give each test an ID, and tag each contract line with the IDs of the tests that cover it.** If a line has no test, say why.
    Why: line-by-line review and traceability.
27. **A test states exactly one assertion strategy, never "X or Y".**
    Why: an "or" hands a design choice to the implementer.
28. **For hard tests, name the seam**: concurrency mode, mock target and failing call, test-client error mode, and preconditions.
    Why: otherwise the test is skipped, trivial, or cannot be written as worded.
29. **For authorization tests, name the real role or fixture that produces the caller**, with a `file:line` to the grant.
    Why: building that caller is the most expensive thing for an agent to invent.
30. **State the definition of done as exact commands** (tests, checks, schema or codegen drift) that must pass.
    Why: "done" must be machine-checkable.

## Process
31. **Simulate the implementer on the largest changes, and count guesses.** The target is at most 2 per change.
    Why: counted guesses show where the spec is thin better than reading it does.
32. **Verify every citation against the pinned commit before handing off.**
    Why: one wrong citation teaches the agent to distrust the rest.
33. **Re-apply these rules to every passage edited after a content review.**
    Why: late content fixes are where structure regresses.
34. **Keep content review and writing review separate.**
    Why: a correct spec the agent cannot follow, or a followable spec that is wrong, both fail.

## Learned from later runs (added by step 7)
35. **Open with an end-to-end demo as acceptance #1, with the exact expected output.** Check the demo is actually reachable on today's code and data.
    Why: a demo that cannot happen (e.g. a "reorder" that never appears) sinks every downstream test.
36. **Cut everything the demo and the next named tickets do not need.**
    Why: features with unpredictable failure modes (deletes, CI infra) bloat the first slice and its review.
37. **Write every user-facing message and every output line verbatim, with its order.**
    Why: "a clear message" is the most-guessed part of a spec, and tests cannot pin a paraphrase.
38. **Give golden files for anything the tool writes (generated config, lock files).**
    Why: formatting, quoting and field omission are otherwise decided by the implementer.
39. **Give exact signatures for new functions and types, including partial-update shapes (pointer fields).**
    Why: "add UpdateX" leaves the patch semantics open.
40. **State facts about current behaviour as facts, never as "if X, then add it".** Check the code and write what is true.
    Why: a conditional instruction hands the investigation to the implementer.
41. **A field is writable only if the reference product takes it from user input; cite that line.**
    Why: "the serializer allows it" can expose server-derived fields (e.g. sort order) and corrupt data.
42. **For anything read from a committed file, say what it may NOT control** (hosts, credentials, paths).
    Why: a config value that selects a server can send a credential to another host.
43. **Tag every test with the bug it catches; a test that cannot fail is cut.**
    Why: test count is not test value.
44. **Trace every worked example in a test against the rule it tests, tie-breaks included; pick inputs with one unambiguous outcome.**
    Why: a test premise that contradicts the rule's tie-break makes the implementer choose which one is wrong.
45. **When an algorithm walks neighbours (ordering, placement), define "neighbour" exactly and test two adjacent moved items.**
    Why: "midpoint of its neighbours" read naively reverses consecutive moves and never converges.
46. **Separate write order from display order when they differ, and state both.**
    Why: a golden output in one order and a contract in another is a contradiction an agent resolves at random.
47. **Name the test seam for anything environmental (credentials, caches, clocks, TTY): the exact helper and the env to unset.**
    Why: building that state is the costliest guess in a test.
48. **For generated files, state the encoder settings (library, indent, quoting style, tags), not just the golden.**
    Why: library defaults (e.g. 4-space indent, unquoted `true`) silently break the golden and round-trips.
49. **Order ops so no op hits a predictable conflict with another op in the same plan (free a name before taking it); make cycles a preflight error.**
    Why: create-then-rename against a stale mapping produces a 409 the client could have avoided.
50. **Before any jury, show the user the concrete artifacts (tree, commands, sample output) and get a yes.**
    Why: a layout passed four jury rounds and full implementation, then the user rejected it on first sight; juries verify correctness, not fit with the user's mental model.
51. **Check every foundational decision (layout, identity, file names) against all later tickets on the roadmap, not just the first.**
    Why: a flat per-project folder suited ticket 1 but had no place for the workspace layer tickets 5–6 need.
52. **Verify structural assumptions against the real API before deciding, not after.**
    Why: the layout depends on facts (workspace read exists, identifier lookup ignores case, keys are workspace-scoped) that should shape the design, not confirm it later.
53. **When a rule changes how output looks (a prefix, a path form), re-check every example and demo line in the spec.**
    Why: `<file>` became a relative path, but the demo still printed the bare `states.yaml:` prefix; a test pinned to the demo would fail.
54. **If domain code must produce a different exit code or error class, name the mechanism (type + where it is wrapped).**
    Why: the spec required exit 2 for errors detected in domain code, while the layering rules forbid that code from importing the helper that sets exit 2. Neither the implementer nor the jury could tell how to do it.
55. **Plan tests per behaviour family as tables, one layer each, and pin each message once; a later fix adds a row, not a test.**
    Why: "every fix gets a failing test" across seven passes grew 157 tests and more test code than code; juries scored tests that cannot fail, not redundant ones.
56. **When one spec builds on another's seam, quote the provider's signatures with its version, and re-check the dependent spec after every provider version.**
    Why: 1847 was written against 1844 v1; three later 1844 versions renamed a field and changed helper signatures, and the dependent spec silently stopped building.
57. **When adding a new kind to an engine, list every guard that assumes the old kind (early returns, checks, scopes) and say what each becomes.**
    Why: a `!HasStates` early return made labels-only and members-only folders do nothing, and a label check ran on states-only projects.
58. **Trace every network call a command makes and give its scope or permission; derive write scopes from the plan, not from the files present.**
    Why: a features-only folder still read the member list without asking its scope, and file-based write scopes would have broken every existing login.
59. **Make "pull, then plan is clean" a standing test, and run safety rails only on what the plan changes.**
    Why: rails that fired on existing server state (a project with no admin) made a fresh pull fail its first plan.
60. **Check that every new type, field and method name compiles beside the existing ones.**
    Why: a struct field and a method both named `Changes` is a Go compile error the spec handed to the implementer.
61. **Trace every golden through the real code path, fixture included**: the file checks it must pass (e.g. a required default), the caller's credentials or role, and the labels and counts the code derives.
    Why: three goldens were unreachable (a fixture failed validation, a caller lacked a credential, a label came from a wrong field), so the run printed a problem report instead of the golden.
62. **Make each change build and lint on its own: list every caller of each changed signature, and add a declaration only in the change that uses it.**
    Why: a change that altered a type broke callers listed under a later change, and an unused declaration fails `unused` lint in its own commit.
63. **List every existing test whose expectation changes, with its new expected value.**
    Why: unlisted rows of a table test break silently, and the implementer rewrites them to match the code.
64. **Name the test-harness capabilities a test needs** (fake-server multi-host or fault hooks, race-safe output buffers read mid-run), and put harness changes in "Touch only".
    Why: a fake server could not host the multi-workspace tests, and a plain buffer read during a run fails under `-race`.
65. **When errors move into an aggregated report, state which error classes still escape it** (cancel, exit code) and what each exits with.
    Why: folding a cancelled run into a "Found 1 problem" report turned exit 130 into exit 1.

## Added 2026-11-17 (from the outside reviewer's reviews of #6–#11)
- Server-first edge cases. For every server object the spec touches, list what the CURRENT server (your-api `preview`
  + open server PRs) allows beyond the happy path: each caller role (admin, member, guest, non-member), legacy `null`
  fields, case-only name twins, nested/duplicate names, overlap and uniqueness rules, merges since the spec was
  pinned. Each one gets a decision and a test row in the spec. Why: our juried specs never named non-admin callers,
  `role: null`, `Bug`/`bug` or overlapping contexts, and the code failed on all four.
- Fake fidelity table. A spec that adds a server call names the server rule (file:line) that the fake must mirror.
  Why: tests passed only because `apitest` was looser than the server.
- Every user-facing message tells the user a step they CAN take, checked against the server's permission rules per
  role. Why: the device-login spec told users to "approve" an expired code and implied any member could approve,
  while the server lets no one approve an expired code and members only after an admin's first install.
- A spec's "why" for a change must be checked against the code at the pinned commit before the change stays in.
  Why: device-login C6 claimed doctor's hint was stale; it already followed auth.DefaultScope.

## Added 2026-11-19 (a run: agent sessions backend)
66. **For every new guard in a model's `save()`, check the soft-delete and cascade paths that call `save()` on existing rows.**
    Why: a read-only guard "as the first statement" would have broken every workspace/user delete, which saves each child row.
67. **Never assert a test, file or symbol does not exist from a content grep; check file names too (`ls`/`find`) before writing it into a spec.**
    Why: the drafter claimed `test_schema_generation_clean` was missing (grep searched contents), and the spec dropped a real gate.
68. **For an error class, name the handler's real mechanism (isinstance branch, enum member, file:line), not a "code map".**
    Why: v2 renders any unmapped APIException as `server_error`, so a new code silently disappears.
69. **When new views share a scope root with existing ones, pin their operationIds explicitly.**
    Why: `{scope-leaf}_{action}` collided with the existing `runs_create`/`runs_retrieve`.
70. **For JSON-key filters on Postgres, spell the exact Q including the isnull half.**
    Why: `exclude(json__key__in=…)` drops every row without the key (NULL in NOT IN), silently.

## Added 2026-11-19 (a CLI spec, 8 Opus rounds)
- When a design reads a file another tool writes (transcript, log), verify WHEN each event fires relative to the write,
  with a live log that records the file's length at fire time. Why: Stop and PostCompact both fire before their lines
  are written; the spec only learned it from the jury reading the logs.
- For every lookup that maps an event to a record ("the turn of this prompt"), check it against every event kind,
  including ones with no primary record (a manual `/compact` has no prompt line). Why: one lookup rule silently
  dropped every manual compaction.
- Before writing a mapping table over an external enum, count the values in real data and map each one; unknown →
  send nothing. Why: three rounds each found another `turnOrigin` value (`sdk`, `peer`, `scheduled`).
- State that must survive across processes (a 429 wait, an "already told the user" flag) needs a named file and owner.
  Why: a short-lived sender forgot Retry-After and would hit a rate-limited server on every hook.
- Fixtures copied from real data: sanitize, then keep ONE placeholder of each line type the code must skip. Why: a
  fixture without those lines can't fail if the reader starts reading private content.
- Say for each field the CLI derives whether it comes from the hook payload or the file, and pass every derivation flag
  through every call site. Why: a `Child` flag set at one site and dropped at another gave every subagent zero rows.

## Added 2026-11-23 (sessions UI API spec, 4 Opus rounds)
71. **A visibility filter must also cover prefetched or nested data**, not only the top-level rows.
    Why: the session was readable, but its prefetched links leaked the names of work items the reader couldn't see.
72. **Base idle, staleness and heartbeat rules on server time** (`updated_at`), never on a client-supplied clamped time.
    Why: a laptop clock behind by 15 minutes would have shown every session as idle.
73. **Before claiming "X arrives in real time", trace the write path to the publisher.** Bulk ops and `update()` skip `save()` and its signals.
    Why: the spec relied on an SSE stream that local sessions never publish to.
74. **When a serializer reads `context[...]`, list every call site and the literal it passes.**
    Why: one late edit added `context["now"]`, and three call sites would have raised `KeyError` and answered 500.
75. **Check a test helper's real effect before naming it for a role**, and check fixture scopes before writing "module fixture".
    Why: `_project_user(role=GUEST)` makes a workspace member, and a module fixture can't use function-scoped `workspace`.
76. **Cast raw SQL aggregates to integer types** (`SUM(...)::bigint`).
    Why: Postgres `SUM` over bigint returns numeric, so the raw cursor yields `Decimal` and the JSON prints `5.0`.
77. **Cursor-paginate any feed that grows at the newest end with keyset cursors on its display order**, not offsets or insert time.
    Why: offsets shift when rows arrive, and `created_at` doesn't follow transcript order after resends.

## Added 2026-11-23 (sessions UI web spec, 5 Opus rounds)
78. **Before naming a component to reuse, read its render body, not just its props.** List what it always renders (a composer, a header) and the parts to copy or not copy.
    Why: the "reusable" agent sidecar shell always renders a composer, which would have broken a view-only panel.
79. **For a panel next to a peek or modal, name the outside-click mechanism that keeps the peek open** (an attribute, a portal).
    Why: the peek closes on any click outside it unless the panel carries `data-prevent-outside-click`.
80. **For a virtualized, prepend-paged list, specify the anchor mechanism over virtual items** (a ref refreshed on scroll, applied on a prepend, and the order of the two), never a DOM-walking hook.
    Why: anchor hooks for plain lists walk DOM children, and virtual rows unmount; the order of refresh and apply caused a jump.
81. **When code builds a list in several places (tabs, menus), name every site and route them through one helper.**
    Why: the tabs were built in the navbar, the layout and a mobile header; a new helper first dropped an existing tab.
82. **Name each `vi.mock` specifier exactly as the module imports it, and check the package has a test runner before placing a test there.**
    Why: mocks on a barrel path don't intercept a deep import, and `packages/services` has no vitest.
83. **For i18n, name the namespace file, its registration, the call form (`t("ns_key.x")`) and the real locale count; verify plural syntax support.**
    Why: the spec named a file that doesn't exist, the wrong locale count, and a check script that doesn't exist.
84. **A collapsible section's action and body render only while it's open; state its default open state and its render gate.**
    Why: the new section would never have shown on a work item with no other widgets, and its `+` would have been hidden.
85. **A new long-running client (a service, a socket loop, a process driver) is spiked to green gates before its first jury; the spec is written from that code.**
    Why: a CLI spec written on paper failed five Opus juries with 10–17 new defects each; written from a working spike, it reached one round of small fixes.
86. **Every filter that matches on an id (closes, answers, names) gets a negative row with a different id.**
    Why: "any row with a prompt id closes every prompt" passed every test until a jury asked for the other-id rows.
87. **A count sweep for a registry change greps integration-tagged tests, docs and deploy READMEs, and the done command runs those tags.**
    Why: `go test ./...` skipped about 30 count sites under `-tags integration`.
88. **A state that a person can cancel (stop) must free every row that waits on it, and the spec lists each such row.**
    Why: a stop freed neither the waiting prompt nor its permission request, which then blocked the session for 24 hours.
89. **Cite every `file:line` with its full repo-relative path, and check that the line says what the spec claims (the citation checker checks only that the line exists).**
    Why: 19 short paths broke the checker, and one existing line was cited for a claim it did not make.
90. **For every file the spec grows, read its line cap and its local-import cap in the repo's quality baseline, and state whether the edit is net-zero.**
    Why: two files the spec grew were already at their caps, so the gate would have failed at the tip.
91. **List edition and licence files (ownership lists, edition docs) for every new file and every shared-file hunk.**
    Why: a jury found the new EE files missing from `.copyright-ee` and `EDITION.md`.
92. **Before you define a new agent or tool, read the registry laws (guarded, verifier, catalog, prompt budget, snapshot deps) and list each fixture that must learn the new port.**
    Why: the law-test deps and snapshot deps had no slot for the new port, so the "passes with two rows" claim was false.
93. **An optional dependency (an extra) is imported through one named boundary, and the spec says which modules may import it.**
    Why: a top-level import of an opt-in SDK would break the base install and the import baselines.
94. **When a feature depends on routing in an LLM prompt (the planner decides who answers), quote the prompt lines that pull the other way, and add eval rows for both the first turn and the follow-up.**
    Why: the Lead prompt makes follow-ups into replies, so without its own prompt section the coder would never see the second question.
95. **A step agent's answer reaches the user only through its delivery contract (an output ref or a done tool). Name it, and cite the precedent agent.**
    Why: two lenses found that the coder's final text would have been dropped.
