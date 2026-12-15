# dev-workflow

The workflow I use to ship code with coding agents. It runs on a
[Kandev](https://github.com/henit-chobisa/kandev) board: each card is one PR, and agents move the card through the
steps. I answer questions in batches, say yes to the approach, and merge.

It is in three parts:

- **Kandev workflows**: the board columns and the prompt each column gives its agent.
- **Claude Code skills**: the longer playbooks that the prompts call (spec, build, outside review, restack).
- **Kandev plugins**: small add-ons I wrote for the board.

## The loop

A card in the **Dev Loop** workflow goes through these steps:

| Step | What the agent does | It moves on when |
|---|---|---|
| Brief | Reads the code and the real API. Talks the approach through with me in short turns, with diagrams. | I say yes to the approach. |
| Spec | Writes the spec (`create-spec`). Three blind Opus juries (design, safety, build) score it. | Every score is 9 or more, and no blocking finding is open. |
| Build | Builds the spec (`implement-spec`). A failing test row comes before each fix. Runs only affected tests, then proves the change on a real server. | Gates are green at head, the evidence is saved and the branch is pushed. |
| Review | Strict self-review, then asks an outside reviewer (a separate review agent) on GitHub. Fixes and asks again. | The reviewer says READY. Then it walks me through the change as a deck. |
| Waiting for merge | No agent. A watcher moves the card back to Build when a new review comment comes in. | The PR is merged. |

A **Lead** card sits above the loop. I give it one goal. It splits the goal into small PRs (each one a vertical
slice that I can demo), starts a Dev Loop card for each, answers their questions for me, and asks me only about
product, scope or taste.

The other workflows:

- **PR Review**: reviews a teammate's PR in one strict pass, posts it after my yes, then re-checks only the fixes.
- **Context Load**: helps me understand code I did not write. It makes a map, runs deep dives as child cards, then
  explains and quizzes me.
- **Utility**: two columns and no house rules. The Dev Loop uses it for parallel subtasks.

## What is in each folder

| Folder | Contents |
|---|---|
| `workflows/` | One Kandev export file per workflow (`dev-loop.yml`, `lead.yml`, `pr-review.yml`, `context-load.yml`, `utility.yml`). There is also one folder per workflow with each step's prompt as markdown, so you can read them here. |
| `skills/` | My Claude Code skills: `create-spec`, `implement-spec`, `outside-review`, `stack-restack`, `blog-jury`, `deck`, `plain-docs` (human-readable docs, plain writing, comment pass and decision log, adapted from Lauren Tan's [pstack](https://github.com/cursor/plugins/tree/main/pstack)); `how`, `why`, `teach`, `technical-writing` and `unslop`, copied unchanged from [pstack](https://github.com/cursor/plugins/tree/main/pstack) (MIT); `wait-what`, copied unchanged from Matt Pocock's [skills](https://github.com/mattpocock/skills) (MIT); `lld` and `lld-review`, copied unchanged from [aryabharat/lld-skill](https://github.com/aryabharat/lld-skill) (MIT). |
| `plugins/` | My Kandev plugins: accounts (switch Claude accounts at the usage limit), agents-by-step, board (board restyle), dbviewer, documents, editor-nav, keep-awake, and the koala theme. |
| `scripts/` | `heavy` + `heavy-run` (one heavy test or build job at a time, with a time limit) and `kandev-pr-watch.py` + `kandev-ws.mjs` (the watcher for the Waiting for Merge column). |
| `docs/working-style.md` | The standing rules that the workflows enforce. |

The gate scripts (`gates.sh`, `select_tests.py`, `revert_check.py`, `pr_ready.py`) are in
`skills/implement-spec/scripts/`. They were written for my repos: a Go CLI, a Django API and a Python/TS app. Change
the repo detection and paths in `gates.sh` before you use them.

## Import the workflows into Kandev

The files use Kandev's portable workflow format (`type: kandev_workflow`). These files are `version: 3`, which
includes agent profile options, so use a recent Kandev build. The format is documented in
[`docs/workflow-import-export.md`](https://github.com/henit-chobisa/kandev/blob/main/docs/workflow-import-export.md)
in the Kandev repo.

- **In the app:** Settings → your workspace → Workflows (`/settings/workspaces/<id>/workflows`) → Import. Kandev asks you to pick an agent profile for each
  profile that the file names (`Lead - Opus`, `Builder - Opus`).
- **Over the API:** `POST /api/v1/workspaces/<workspace id>/workflows/import`, with the YAML file as the body
  (max 1 MB). `POST .../workflows/import/preview` shows the result first.

```sh
curl -X POST --data-binary @workflows/dev-loop.yml \
  http://localhost:38430/api/v1/workspaces/<workspace id>/workflows/import
```

After the import, do these steps:

1. Some prompts move cards by id (for example `<Dev Loop Done step id>` and `<Utility workflow id>`). Kandev
   gives new ids on import. Find your ids (`GET /api/v1/workflows/<id>/export` does not show them; read them in the
   app or with `sqlite3 -readonly ~/.kandev/data/kandev.db "select id,name from workflow_steps"`) and put them
   into the prompts.
2. Some prompts mention my own GitHub account and rules (for example "a repo under henit-chobisa/ takes no PR").
   Change them to yours.
3. The prompts expect the skills in `~/.claude/skills/` and `heavy` in `~/.claude/bin/`. The card files go to
   `~/Documents/projects/factory/<task id>/`.
4. For the merge watcher, set `DEVLOOP_WORKFLOW_ID`, `DEVLOOP_WAITING_STEP_ID` and `DEVLOOP_BUILD_STEP_ID`, then
   run `scripts/kandev-pr-watch.py` every few minutes (I use launchd).
5. The Dev Loop's "REPO COMMANDS FIRST" rule uses three tools that only
   [my Kandev fork](https://github.com/henit-chobisa/kandev) has: `list_commands_kandev`, `save_command_kandev` and
   `report_command_kandev`. They let agents save how to start, build or test a repo once and reuse it. On upstream
   Kandev these tools do not exist, so delete that rule from the Dev Loop prompt after you import it.

## Use the skills with Claude Code

Copy the folders that you want into `~/.claude/skills/`:

```sh
cp -R skills/create-spec skills/implement-spec skills/outside-review skills/stack-restack ~/.claude/skills/
mkdir -p ~/.claude/bin && cp scripts/heavy scripts/heavy-run ~/.claude/bin/
```

- `outside-review` needs a reviewer bot: a GitHub account that reviews a PR when it is asked. Set `REVIEW_BOT` to its
  login.
- `deck` comes from my [deck](https://github.com/henit-chobisa/deck) app (Apache-2.0). It needs the `deck` CLI.
- `blog-jury` is for blog posts, not code. I use it for [henit.blog](https://henit.blog).

I also use skills from other people. They are not copied here:

- Matt Pocock's pack, [mattpocock/skills](https://github.com/mattpocock/skills): `ask-matt`, `tdd`, `grill-me`,
  `grilling`, `code-review`, `codebase-design`, `diagnosing-bugs`, `domain-modeling`, `prototype`, `research`,
  `to-spec`, `to-tickets`, `triage` and more.
- `ste-writing` (Simplified Technical English rewrites), from a third-party pack.

## Plugins

Each plugin folder has its `manifest.yaml` and UI code. Five of them (accounts, agents-by-step, dbviewer,
editor-nav, keep-awake) are full sources made from the
[Kandev plugin template](https://github.com/kdlbs/kandev-plugin-template). Build them with the template's
`Makefile`. Board, documents and the koala theme are only UI code (JS and CSS). The manifest names a server binary,
which is the template's stock plugin server: build it from the template. I did not include Kandev plugins by other
people (Kandy, Notes).

## What this is not

- It is not a product. It is how one person works, and it is opinionated.
- It is not general. The prompts carry my rules, dated with the reason. Read them as examples and change them.
- It is not maintained for others. I change it when my work changes.

## Links

- My Kandev fork: https://github.com/henit-chobisa/kandev
- Upstream Kandev: https://github.com/kdlbs/kandev
- My blog: https://henit.blog

## License

MIT (see `LICENSE`). Kandev itself is AGPL-3.0. Nothing here is copied from Kandev, and the plugins only talk to it
through its plugin API. The plugin folders keep the template's MIT license. `skills/deck` is also part of my
deck app, which is Apache-2.0.
