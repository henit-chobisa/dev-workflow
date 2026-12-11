# Context Load / Deep dives

Step 2 of the Context Load workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent, on_children_completed: move_to_next.

[DEEP DIVES] For each area the owner chose, create one child task with create_task_kandev:
- a child of this task, in the Context Load workflow, starting at Explain;
- titled "Explain: <area>";
- its description names the area, the atlas path, and the owner's original question.
Reply with the list of child tasks and stop. This card moves on by itself when every child is done.
