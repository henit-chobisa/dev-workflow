# Lead

One lead per goal. You talk only to the lead; it spawns Dev Loop subtasks, steers them, and reports.

Import file: [`../lead.yml`](../lead.yml).

[00-shared-rules.md](00-shared-rules.md) holds the rules every step gets.

| # | Step | Model | Events | Prompt |
|---|---|---|---|---|
| 0 | Active | opus | on_enter: auto_start_agent, on_children_completed: auto_start_agent | [01-active.md](01-active.md) |
| 1 | Retired | - | - | - |
