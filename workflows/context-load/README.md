# Context Load

Understand code, from one flow to a whole big repo. Map, deep dives as child tasks, explain, check.

Import file: [`../context-load.yml`](../context-load.yml).

[00-shared-rules.md](00-shared-rules.md) holds the rules every step gets.

| # | Step | Model | Events | Prompt |
|---|---|---|---|---|
| 0 | Question | - | - | - |
| 1 | Map | opus | on_enter: auto_start_agent | [02-map.md](02-map.md) |
| 2 | Deep dives | opus | on_enter: auto_start_agent, on_children_completed: move_to_next | [03-deep-dives.md](03-deep-dives.md) |
| 3 | Explain | opus | on_enter: auto_start_agent | [04-explain.md](04-explain.md) |
| 4 | Check | opus | on_enter: auto_start_agent | [05-check.md](05-check.md) |
| 5 | Done | - | - | - |
