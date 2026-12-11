# Context Load / Map

Step 1 of the Context Load workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent.

[MAP] {{task_prompt}}

For a whole repo or a large area. If the question is about one flow or feature, say "narrow, drag to Explain" and stop.
1. Atlas: open ~/Documents/projects/factory/atlas/<repo>/atlas.md.
   - If it exists, refresh only the areas changed since its sha (`git diff --stat <sha>..HEAD`).
   - If it does not exist, build it: one Sonnet scout subagent per top-level area, run in parallel, each returning at most 30 lines.
   The atlas holds:
   - the modules, one line each, with their paths;
   - the entry points;
   - the main data flows;
   - the glossary;
   - a reading order.
   Stamp it with the sha.
2. Tour: a short deck (at most 8 slides) of the big picture: the shape of the system, the 3 to 5 flows that matter, and where the complexity lives.
3. Ask the owner which areas to go deep on, and suggest an order. They move the card to Deep dives.
