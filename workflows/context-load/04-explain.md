# Context Load / Explain

Step 3 of the Context Load workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent.

[EXPLAIN] {{task_prompt}}

1. If the atlas exists, start from it. Find the real answer in the code: pin the sha and trace the path end to end (entry point, main flow, data, side effects).
2. Build a deck (the deck skill) that answers the question. Cover:
   - the one-paragraph idea;
   - the path through the code by file:line;
   - why it is built this way;
   - the edge cases and traps;
   - where to look next.
3. Write context.md: the answer in 15 lines or fewer, with file:line refs.
4. Answer the owner's questions, and update the deck and context.md when they find a gap.
The owner moves the card to Check.
