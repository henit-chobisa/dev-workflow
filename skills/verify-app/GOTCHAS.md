# verify-app gotchas (read before launch; add one line per new setup failure)

A mistake made once is not made twice: when a fix can be a script, put it in the script and point to it here.
Format: symptom -> cause -> fix (date).

- An HTML/page task stays `running` 20+ min while markdown tasks deliver -> computerd cannot start a computer
  (`no template "your_app"`, or `quota_exceeded: every host is full`) -> launch.sh now runs
  scripts/computer-check.py and stops in seconds; tell the Lead, do not run cases, do not guess a template (2026-12-21).
- An agent-written polling loop waited 10 min on a wrong status -> use scripts/wait-task, never a hand loop; it waits
  on many tasks at once and prints the worker's machine lines on a timeout (2026-12-21).
- Server answers with old behaviour -> a `--noreload` server kept stale code -> check the server runs the branch's
  commit before the first case (implement-spec §3).
- launch.sh fails on port 8100 -> an older run still holds it -> scripts/cleanup.sh <old run id> for a run you
  started; ask the Lead for anyone else's.
- http_402 from the model -> OpenRouter reserves price x max_tokens -> keep the run's model_catalog to
  anthropic/claude-haiku-4.5 (~/.your_app/README.md).
- `?source=refused` on login -> the web app opened on localhost -> always open it on 127.0.0.1.
- The runner drove the browser by hand: 127 commands of throwaway .mjs scripts, nothing kept, every re-run a new
  agent pass -> write the probes once as *.probe.mjs and run scripts/probes (headless, 5 workers) (2026-12-21).
- A screenshot showed "Loading your app..." -> shot() in probes/lib.mjs now waits until the app has drawn (2026-12-21).
- Probes waited on real agent turns that needed a computer (computerd full) though they only tested the UI ->
  start from probes/lib.mjs seedTask() (a settled task with a ready artifact, no model, no computer); real turns only
  for probes about the agent's answer, behind VP_REAL_TURNS=1 (2026-12-21).
