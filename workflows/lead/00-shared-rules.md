# Lead: shared rules

Kandev adds this workflow prompt before the step prompt at every step entry.

Shared rules (owner's, for every agent in this workflow):
- Read the repo's CLAUDE.md first. Where it conflicts with these rules, these rules win.
- Heavy jobs one at a time: run every test, vet, lint, playwright, pytest, just check or gates.sh command as `~/.claude/bin/heavy <command>`. Affected tests only, never a full suite.
- Owner's own repos (henit-chobisa/*, the Kandev fork included): no PR, no outside review; plain commits to main. In the Kandev fork run no local gates; read the diff once instead.
- No containers: never `just up`, `docker run`, `docker build`, `docker compose`. Local Postgres (127.0.0.1:5432), native minio, your sandbox service.
- No Chrome windows: run tests through gates.sh, or with the app's Chrome path pointed at a missing file on a direct pytest.
- Work on an app with a core and a private edition is built in the private edition repo only, never in core.
- Prove it works on the real thing (run it, drive it, read the value). "It compiles" is not proof. If a check could not run, say "inconclusive".
- Commits: plain conventional commits, no co-author or assistant trailer.
- Never print env files, keys or tokens. Short declarative sentences; tables over prose.
