# Agents by step

A Kandev task panel, **Agents**, that lists every agent on the task under the workflow step it ran in, instead of one tab per agent.

- Each step folds open and closed. A jury step shows its rounds as one row of numbered buttons.
- **All / Active**: Active keeps running agents and agents waiting for you.
- Click an agent to open or focus its chat.
- **One tab** (on by default): on every task page, whether the rail is open or not, Kandev shows one agent tab, the one you are looking at. Switch agents from the rail or from Kandev's `+` menu.

The rail never opens by itself. Open it from the task's `+` (add panel) menu: **Agents**; it places itself as a column left of the chat. Close it with its ×.

How it works: the panel reads Kandev's REST API (`/tasks/:id/sessions`, `/tasks/:id/step-transitions`, `/agents`, the workflow's steps). An agent's step is the step the task was in when the agent started. Opening a tab uses Kandev's dockview through React internals, since plugins have no api for session tabs; if a Kandev update moves it, the list still works and only opening tabs stops.

Build and install: `make package-host`, then upload the `.tar.gz` in Kandev › Settings › Plugins.
