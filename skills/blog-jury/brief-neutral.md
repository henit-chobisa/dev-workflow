# Reader panel for a blog post (read only)

The post: {POST} (MDX or markdown: ignore import lines and component tags). It is a software engineer's personal blog post. {CONTEXT} Do NOT read any other file.

Read it as the readers you are assigned, each one independently and honestly. Be specific and blunt.

For EACH reader persona, answer:
1. impression: two sentences — your honest read of this engineer after reading the post.
2. skill_level: how skilled does the author seem as an engineer? "weak" | "average" | "solid" | "strong" | "exceptional",
   with the exact lines that most shaped that.
3. skill_doubt: does anything in the post make you doubt their own engineering ability? "no" | "a little" | "yes"; if
   not "no", quote the lines and say what would remove the doubt.
4. good_read: 1-10, one line why.
5. finish: would you read to the end? If not, the sentence where you'd stop.
6. hire_signal: "strong no" | "no" | "neutral" | "yes" | "strong yes" for an engineering role, one line why.
7. ai_feel: 1-10 (10 = obviously AI-written), quoting up to 3 lines that feel generated.
8. helps / hurts: up to 3 exact quotes each.
9. one_change: the single change that would raise your opinion most.

Write the full answer as JSON to {OUT}/<your-id>.json, and reply with
≤ 10 lines: per persona "persona: skill_level / skill_doubt / good_read / hire_signal / ai_feel", then your top 3 changes.
