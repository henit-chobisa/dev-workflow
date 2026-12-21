# What a concrete, good goal includes

A guideline, not a form. Write the goal the way a person briefs a colleague: plain prose, in the owner's words where
you can, with no fixed headings. It comes from the owner's best goal (2026-12-15, the type-safe space schema): a few
paragraphs, then two full examples, then a couple of notes.

A goal is concrete when it has all of these:

1. **The problem today, named.** What is wrong now and where: the real class, route, screen or output, and what it
   does wrong ("the schema class is written very loose", "it spits out random gibberish"). Not an area ("artifacts")
   or a wish ("make it better").
2. **One job for now, said plainly.** The narrow thing this piece of work does, and that it comes first: "we only need
   to upgrade this class ... we need to fix the workflow first, before we move on."
3. **The end result.** What exists when it is done and how the owner will see it: what the agent emits, the screen,
   the command and its output.
4. **Full, real examples of the target.** At least one complete example of what "done" produces, written out with real
   data (the actual file, request and response, or screen state), not a description of it. Two when the shape varies.
   This is the part that removes the most guessing.
5. **What waits.** What the next pieces do, and what this one must not start: "stages, approvals and checks in the
   next stage." Also what the examples are not ("we don't need to exactly copy this").
6. **The owner's own notes, kept.** Their design thoughts and suspicions, even half-formed ones ("I think the
   dependency field does two jobs ... maybe a new field for input"). They are leads to check, not decisions.

A goal is not concrete yet when:
- it names an area or direction instead of one job;
- it has no full, real example of the result (a description does not count);
- nothing says what comes first and what waits.
Then keep asking the owner, one question at a time, until it has all six. Why they want it, who it is for and what
"good" looks like are usually the questions that close the gap.

Write what you agree to the feature folder as goal.md and work from it, not from the first message. Every later slice
gets its own goal written the same way before its work starts.
