# PR Review / Re-review

Step 4 of the PR Review workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent, on_pr_merged: move_to_step, on_pr_closed: move_to_step.

[RE-REVIEW] The author is back. Verify their fixes.
1. `git fetch` and check out the PR head. Find the last commit you reviewed: the commit_id of the owner's latest review (`gh api repos/<repo>/pulls/<n>/reviews`).
2. If there was an earlier review, verify only, following core.md section 7: check each open thread is really fixed in the code, along with its variants. Review only `git diff <last-reviewed>..HEAD`. Raise nothing new outside that diff.
3a. Something is not really fixed: post ONE review as the owner on the head sha that requests changes, replying in each thread that is not fixed (core.md section 6 tone). Tell the owner in at most 4 lines what is still open, then move the card to Waiting on author.
3b. Everything is fixed (or the first pass was clean): write walkthrough.md, move the card to Needs you (reason 1: ready to approve), and build a deck (the deck skill) of the exact lines the owner should read themselves, the judgement calls a machine cannot settle: behaviour and contract changes, permissions and data writes, migrations, concurrency, naming that will stick, and anything you were unsure about. For each: file:line at the head, why it matters, what to ask or check. At most 10 spots, most important first, then the Nits. Answer the owner's questions. Post nothing more unless they say so; they approve on GitHub themselves.
