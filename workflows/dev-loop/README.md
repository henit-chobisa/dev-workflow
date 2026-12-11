# Dev Loop

Brief, spec (one blind review), build and prove, outside review, walk through and merge. Agents move the card; the owner answers batched questions and merges.

Import file: [`../dev-loop.yml`](../dev-loop.yml).

[00-shared-rules.md](00-shared-rules.md) holds the rules every step gets.

| # | Step | Model | Events | Prompt |
|---|---|---|---|---|
| 0 | Backlog | - | - | - |
| 1 | Brief | opus | on_enter: auto_start_agent, on_turn_complete: move_to_next | [02-brief.md](02-brief.md) |
| 2 | Spec | opus | on_enter: auto_start_agent, on_turn_complete: move_to_next | [03-spec.md](03-spec.md) |
| 3 | Build | opus | on_enter: auto_start_agent, on_turn_complete: move_to_next | [04-build.md](04-build.md) |
| 4 | Review | opus | on_enter: auto_start_agent, on_turn_complete: move_to_next | [05-review.md](05-review.md) |
| 5 | Waiting for Merge | opus | on_pr_merged: move_to_step | [06-waiting-for-merge.md](06-waiting-for-merge.md) |
| 6 | Done | - | - | - |
