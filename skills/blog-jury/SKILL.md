---
name: blog-jury
description: The owner's reader jury for a blog post (henit.blog or any long-form post). Four blind Opus jurors, two reader personas each (hiring panel, skeptics, practitioners, recruiter + CTO), score skill-issue read, good read, finish, hire signal, AI feel and credibility; the writer fixes the weakest metric each round until the targets hold. Load before handing the owner any blog draft, or when they say "jury the blog".
---

# Blog jury

Built from the owner's pushback on 2026-11-30 (post: "All tests pass" is not a code review, rounds r1-r7). The
owner's ask: "this should really not bring me down as skill issue". A draft is not shown to the owner until it passes this jury, unless they ask to see it earlier.

Files: `pushbacks.md` (the owner's pushbacks, verbatim with times: read it before writing), `brief-round1.md` and
`brief-neutral.md` (the exact juror briefs from 2026-11-30, with placeholders).

## Before the jury: the pushback checklist (the writer checks this first)

| # | Rule | Owner's words |
|---|---|---|
| 1 | Never reads as a skill issue. A mistake is told with the signal that caught it and the decision it led to, never as "why didn't you catch it yourself". | "should be thought that I'm a really good candidate" |
| 2 | No real internal numbers from private or employer work (lines, PR counts, comment counts, customer facts). Scale them, or drop them and say the code is proprietary. Personal numbers (my laptop, my hours) are fine. | "We can't give real figures… say that the code is proprietary" |
| 3 | No internals an outsider can't follow; the employer's product is not the author's identity. | "an outsider doesn't understand much on what we've done" |
| 4 | 1,000-1,500 words. No slop. | "cut it short, around 1000-1500 words max" |
| 5 | No reader-address opening ("For a moment, I want you, the reader…"). Open in the owner's language. | "start with my language but a different style" |
| 6 | Headings must not look AI-made and must not copy the owner's earlier posts. | "else people will see it's ai generated" |
| 7 | Don't make the opening worse while fixing other things: keep the stronger earlier version if a rewrite loses it. | "the starting of the last edit was stronger" |
| 8 | Title hooks a recruiter with a problem readers relate to. Generic "How I review X" titles are rejected. | "imagine a recruiter sees it" |
| 9 | Name tools and people that helped, exactly (credit). Unreleased employer products are never named. | — |

## The jury

Four jurors, each a fresh `general-purpose` agent on **Opus**, spawned together, blind to each other and to earlier
rounds. Each plays two personas, independently:

| Id | Persona 1 | Persona 2 |
|---|---|---|
| A | Engineering hiring manager at an AI-first startup screening senior backend candidates, who reads blogs before the first call | Staff engineer at a large tech company, openly skeptical of agent-written code, sits on hiring loops |
| B | Sharp, cynical Hacker News commenter who has seen a hundred "my AI workflow" posts and hunts for hype and hand-waving | Engineer at a frontier AI lab who interviews for agentic-engineering roles and knows good and bad agent workflows |
| C | Senior IC engineer who uses Claude Code daily on a production codebase and wants ideas to steal | Junior developer two years into their career, worried AI is making their skills irrelevant |
| D | Technical recruiter who skims a candidate's blog in two minutes before passing them on | CTO of a developer-tools company hiring a founding engineer, who cares about judgment, taste and ownership |

Optional E, when the post rides a live X conversation (for example the 2026-12 "software factory" talk): (1) a San
Francisco builder on X tired of that conversation's repeated claims; (2) a founder of a company in that space.
Give E the repeated claims as context so they can say whether the post adds anything new.

Briefs (fill `{POST}`, `{OUT}`, `{CONTEXT}`: one line on the author's earlier posts, nothing else):
- Round 1: `brief-round1.md` names the fear ("skill issue") so jurors hunt for it.
- Round 2 and later: `brief-neutral.md` does NOT name the fear (naming it primes jurors to find it). Same metrics,
  `skill_doubt` in place of `skill_issue`.

Append to every juror's prompt, when titles are open: "10. title: rank these titles for your two personas, best
first, one line why: <3-4 candidate titles>". Put the post at a temp path the juror can read, never the owner's repo.

## Targets (every persona)

| Metric | Pass |
|---|---|
| skill_issue / skill_doubt | "no" |
| good_read | ≥ 8 |
| hire_signal | "yes" or better (the skeptic personas: at least "neutral", with no skill doubt) |
| ai_feel | ≤ 4 (owner's target 3-4) |
| credibility | ≥ 8 |
| finish | reads to the end |

## The loop ("gradient descent", the owner's words)

1. Read all JSON. Make one table: persona × metric. Find the weakest metric across personas.
2. Fix that metric first, using the jurors' quoted `hurts` and `one_change`. A line two or more jurors flag is cut
   or rewritten; a line two or more praise stays untouched. Re-check the pushback checklist after every rewrite.
3. Next round: fresh jurors, neutral brief. Stop when every target holds, or after 5 rounds; then show the owner
   the score table of the first and last round, the final draft, and what still misses.
4. Never invent a number or story to raise a score. A gap stays `[owner: …]`.

Cost: four Opus jurors per round, about 5-8 minutes. Run rounds only on a draft that already passes the checklist.
