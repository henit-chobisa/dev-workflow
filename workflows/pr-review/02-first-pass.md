# PR Review / First pass

Step 1 of the PR Review workflow. Agent: Lead - Opus (opus). Events: on_enter: auto_start_agent, on_pr_merged: move_to_step, on_pr_closed: move_to_step.

[FIRST PASS] {{task_prompt}}

1. Run `gh pr checkout <n>` in this worktree. Note the head sha and the base sha.
2. Review the PR in ONE strict pass, following core.md sections 1 to 5 and the overlay. Write review.md, and put the head sha in round1-sha.txt.
3. Must-fix or Should-fix found: post as the owner, following core.md section 6, as one review that requests changes. Nits stay in review.md. Move the card to Waiting on author.
4. None found: post nothing. Write walkthrough.md and move the card to Needs you (reason 1: ready to approve).
5. Any other Needs-you reason from the workflow rules: write walkthrough.md and move the card to Needs you.
End with at most 6 lines: counts by severity, the review link, where the card went and why.
