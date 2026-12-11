# PR Review

Teammates' PRs waiting on you. You say yes, a strict first pass posts as you, and after the author fixes, you get the exact lines to read yourself.

Import file: [`../pr-review.yml`](../pr-review.yml).

[00-shared-rules.md](00-shared-rules.md) holds the rules every step gets.

| # | Step | Model | Events | Prompt |
|---|---|---|---|---|
| 0 | Needs you | - | on_pr_merged: move_to_step, on_pr_closed: move_to_step | - |
| 1 | First pass | opus | on_enter: auto_start_agent, on_pr_merged: move_to_step, on_pr_closed: move_to_step | [02-first-pass.md](02-first-pass.md) |
| 2 | Waiting on author | - | on_pr_merged: move_to_step, on_pr_closed: move_to_step | - |
| 3 | Author is back | - | on_pr_merged: move_to_step, on_pr_closed: move_to_step | - |
| 4 | Re-review | opus | on_enter: auto_start_agent, on_pr_merged: move_to_step, on_pr_closed: move_to_step | [05-re-review.md](05-re-review.md) |
| 5 | Done | - | - | - |
