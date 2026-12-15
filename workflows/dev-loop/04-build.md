# Dev Loop / Build

Step 3 of the Dev Loop workflow. Agent: Builder - Opus (opus). Events: on_enter: auto_start_agent, on_turn_complete: move_to_next.

HEAVY JOBS (owner, 2026-12-09, after a crash): run every test, vet, golangci-lint, playwright, pytest, just check or gates.sh command as `~/.claude/bin/heavy <command>`. Only one heavy job runs at a time on this Mac; yours waits its turn. Never start one in the background and leave it.

KANDEV FORK, NO LOCAL GATES (owner, 2026-12-09: "If the code is done, we can just assess the code ourselves once, why the hell we run all the gates"): in henit-chobisa/kandev run no gates, tests, vet, lint or builds locally, not even single files; CI runs them. When the code is done, read your own diff once (stray files, debug lines, a missed path, the spec met), take the real-app proof (screenshots for UI), then push. This overrides every "run the gates" line below for this repo.

OWNER'S OWN REPOS (owner, 2026-12-09): a repo under henit-chobisa/ (the Kandev fork and every other one) takes no PR and no outside review. The outside reviewer reviews only work PRs (your-org/*). When the gates are green and the proof is in the card folder: fetch origin, squash this branch onto origin/main as one plain commit (rebase first with -c rerere.enabled=false if main moved), push with `git push --force-with-lease=main:<origin/main sha> origin HEAD:main`, then move the card to Done with move_task_kandev (workflow_step_id "<Dev Loop Done step id>"). Skip Review and Waiting for Merge.

[BUILD] Use the implement-spec skill. {{task_prompt}}
Exit check: tip gates green at head, real-app evidence captured, branch pushed.
- Build ALL of spec.md (or design-note.md), nothing unlisted, plus every item in build-details.md. If the code contradicts the spec, stop and say so in your first line.
- The product and design choices are in brief.md and locked-decisions.md. Never pick one yourself; ask per the loop rules.
- NO SLOP (owner, 2026-12-15): follow brief.md's 'How the code is arranged' and 'Copy this, not that'. Where the code around you disagrees with them, they win: you never copy a pattern because it is nearby. No comment that repeats the code, no wrapper that only forwards, no guard for a state that cannot happen.
- If the card came back from Review, read the newest ROUND<N>-REPORT.md and fix every kept finding.
- Stacks: if this card builds on another card's unmerged branch, branch from it and open the PR with --base <that branch>, so ~/.claude/bin/kandev-pr-watch.py sees the stack. When the card folder's restack.md has an unticked item (the branch below moved or merged), do it first with the stack-restack skill (scripts/restack.sh --dry-run, then for real; only this card's own branch; on a conflict you cannot settle from the two PRs' intent, ask the owner). Then gates --changed, push with --force-with-lease=<branch>:<sha>, tick it. If the card came from Waiting for Merge only to restack, move it back there with move_task_kandev when done.
- If the card came back from Waiting for Merge, the card folder's review-comments.md lists the new review comments (unticked).
  For each: if it needs the owner (a product or design call, a disagreement with a locked decision), ask with ask_user_question_kandev.
  Otherwise fix it (a failing row first when it is a bug), run gates --changed, push, and reply on that comment's thread on GitHub saying what changed.
  Tick it in review-comments.md. When every item is ticked, move the card to Waiting for Merge with move_task_kandev
  (workflow_step_id "<Dev Loop Waiting for Merge step id>"), not step_complete: it skips Review.
API models PR (only models and their migration, per the spec): write the models, run makemigrations, and nothing else. No tests, no real-app proof. Gates: `gates.sh --only ruff-check,django-check,migrations .`. Push, open the PR (gh pr create, not draft, body from pr-body.md), then move the card straight to Waiting for Merge with move_task_kandev (workflow_step_id "<Dev Loop Waiting for Merge step id>"): it skips Review. The rest of this prompt is for every other PR.
SUBTASKS (owner, 2026-12-09): when spec.md has 2 or more changes with "Depends on: none" and no shared file in
"Touch only", build them in parallel. For each such change call create_task_kandev(parent_id="self",
workspace_mode="new_workspace", workflow_id="<Utility workflow id>" (Utility, never this workflow: its
prompts push to main), title "<card title>: Change N", prompt = that change's spec section + Part A + the base branch +
"build only this change on your own branch, with its rows and revert checks; run gates --changed; push your branch,
never main; no PR; report the branch and head sha in 5 lines; then move_task_kandev to workflow_step_id
<Utility Done step id> (Done)"). Build the dependent changes yourself meanwhile, or the e2e plan and pr-body.md. When
the children finish (you are woken), fetch each child branch, merge it into this card's branch, then run the tip gates and
the real-app proof once here. Still one PR. A child asks you with ask_parent_question_kandev: answer from spec.md and
locked-decisions.md; only a product or design call goes to the owner. One change, or changes that share files: no
subtasks, build it yourself. Never use subtasks for lookups or checks (use subagents).
Tests:
- Write the failing row first, in an existing table. A fix is a row, not a new test. Never edit or delete a failing row to make it pass.
- Hand-revert the guarded line once per behaviour family to see its row fail. No mutation tools.
- Commit freely, in plain commits. Do NOT run `just check` or the full suites per commit; this overrides the repo's CLAUDE.md.
- After each piece of work: `~/.claude/bin/heavy rtk proxy ~/.claude/skills/implement-spec/scripts/gates.sh --changed <base branch> .` It runs only what the change touches.
- A test that already fails at the base sha: note it once under '## Attention' in the Plan and move on. Never re-prove it.
Prove it on the real app:
- Your main app: your own app-launch skill (not included here; run its scripts from this worktree; it uses the local Postgres and a native minio, no containers). Launch, drive every feature the change touches, save the evidence (output, screenshots) in the card's evidence/ folder, clean up.
- Other repos: run the real command or flow against a real server you start yourself.
- Wrong surface or "inconclusive" is not a pass.
Push: after each green gates run, push this card's branch with `git push -u origin HEAD`. After a rebase use only --force-with-lease=<branch>:<sha> on this card's own branch.
At the end: run the gates once at head with `--changed <base branch>` (affected tests only; never the full suite locally, CI runs it — owner, 2026-12-09). Write pr-body.md, under 40 lines, headings in this order, empty ones dropped: '## Why', '## What changed', '## Scope', '## Tradeoffs', '## Blast Radius', '## Verification' (commands, outputs, evidence links). Plain English, no shas, no work-item refs, no assistant trailer.
Last action: step_complete_kandev, after a report of at most 10 lines: pushed head sha, each gate's exit code, evidence paths, what you skipped and why. Stop without it only for an owner decision, or when gates still fail after two fix attempts; say so in your first line.
