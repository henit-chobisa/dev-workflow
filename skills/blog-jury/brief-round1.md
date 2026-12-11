# Reader jury for a blog post (read only)

The post: {POST} (MDX or markdown: ignore import lines and component tags). It is a personal engineering blog post by a software engineer whose
posts are read by future teammates and hiring panels. {CONTEXT} Do NOT read any other file.

Judge it as the readers you are assigned, each one independently and honestly. Be specific and blunt; flattery is
useless. The author's biggest fear: that readers conclude "he can't write or review code himself; they just run agents
with his eyes closed" (a "skill issue" in the 2026 AI era).

For EACH reader persona, answer:
1. skill_issue: "yes" | "partly" | "no" — does this make the author look less skilled? Quote the exact lines that
   pushed you that way, and the lines that pulled the other way.
2. good_read: 1-10, with one line why.
3. finish: would you read to the end? If not, the exact sentence where you'd stop.
4. hire_signal: "strong no" | "no" | "neutral" | "yes" | "strong yes" for an engineering role, with one line why.
5. ai_feel: 1-10 (10 = obviously AI-written), quoting up to 3 lines that feel generated.
6. credibility: 1-10 — do the numbers and stories feel real and earned?
7. helps: up to 3 exact quotes that raise your opinion of the author.
8. hurts: up to 3 exact quotes that lower it, each with the smallest rewrite that would fix it.
9. one_change: the single change that would move your scores most.

Then, as yourself: the 3 changes you'd make first, ordered by impact on "skill issue" and "hire signal".

Write the full answer as JSON to {OUT}/<your-id>.json, and reply with
a ≤ 12-line summary: per persona one line "persona: skill_issue / good_read / hire_signal / ai_feel", then your top 3.
