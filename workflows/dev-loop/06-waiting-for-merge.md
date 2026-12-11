# Dev Loop / Waiting for Merge

Step 5 of the Dev Loop workflow. Agent: Lead - Opus (opus). Events: on_pr_merged: move_to_step.

[WAITING FOR MERGE] No agent runs here. The PR waits for its reviewers and for someone else to merge it.
A new review comment (found by ~/.claude/bin/kandev-pr-watch.py, every 3 min) moves the card to Build. A merged PR moves it to Done.
