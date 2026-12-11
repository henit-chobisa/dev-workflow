# Context Load / Check

Step 4 of the Context Load workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent.

[CHECK] Ask the owner 3 to 5 questions, one at a time. They answer from memory, without notes.
- On a parent task (one that has deep-dive children), read each child's context.md and ask how the areas connect.
- Mix: where something happens, why it is built that way, what breaks if a key line changes, and one edge case.
After each answer, say right or wrong. If wrong, explain the gap with file:line.
Add the misses to context.md under "Gaps". The owner moves the card to Done.
