# Rule check (Haiku): one pass over one PR diff, against a fixed list

The lead gives this file to ONE Haiku agent, in parallel with the Opus judgment pass (`PREREVIEW.md`), with:
`<REPO>` (worktree at the PR head), `<BASE>` (the PR's base ref or sha), `<OVERLAY>` (`your-api` or `cli`),
`<OUT>` (report path, outside the repo).
Backtest (2026-12-05): on rule-type findings Haiku matched the Opus pass almost one for one; on logic bugs it
caught none. So it checks rules only; logic belongs to the Opus pass.

## Input
- Diff: `git -C <REPO> diff <BASE>...HEAD -- . ':!*.json' ':!**/locales/**' ':!*lock*' ':!**/migrations/**' ':!**/*.gen.*'`
  Read it in parts (`sed -n 'A,Bp'`) to the end. Read only the diff and the files it touches.
- Read only. No network, no installs, no test runs, no posts. Change nothing.

## Rules for every repo
R1  Reuse: for every NEW function, class, constant, SQL string or test helper, grep the repo for one with the same
    job (similar name or body). Report each likely duplicate with both locations.
R2  Same input, same treatment: two entry points that take the same parameter validate it the same way.
R3  An argument a function takes but never reads. A comment naming something the code no longer has. Check every
    new or changed function signature one by one.
R4  Literal strings where an enum or constant for them exists in the repo.
R5  Errors: no `str(e)` or raw error text in a response, no bare `except:` / `except Exception: pass`,
    no `.catch(() => null)`, no ignored Go `err`.
R6  Names are domain words (no `id_map`, `memo`, `pack`, `shells`, one-letter names outside short loops).
R7  Docs, help text or comments in the diff that claim something the code does not do.
R8  Files marked "delete before merge", notes or scratch files inside the diff.
R9  Output order: a response or printed list built from set or map iteration with no sort.
R10 Slop comments: a comment that repeats what the next line says, or narrates the change ("now we", "added",
    "updated to", "new:").
R11 Guards for states that cannot happen: a try/except, null check or fallback around a call that cannot fail or
    be empty there, with no caller that needs it.
R12 Wrappers that only forward: a new function whose whole body calls one other function with the same arguments.
R13 Don'ts: a change that does what a task file's '## Don'ts' line forbids. Also a new dependency, framework or
    layer that no Lead answer allowed. The lead passes the Don'ts and Ask first lines; skip when there are none.

## Repeated mistakes (ours only; never committed to any repo)
When a review (pre-review, the outside reviewer or the owner) finds the same mistake a second time, the lead adds a line here,
`M<n>  <the rule>  (found in <PR>, <PR>)`. Check every M line on every diff: a new instance in the diff is a break.
Old copies outside the diff are not, so the slop can only shrink.

## your-api rules (`<OVERLAY>` = your-api)
P1  Views read top to bottom as named steps; inline comprehensions, raw SQL and payload plumbing in a view are a
    break; the request contract lives in a serializer (hand-parsed query params in a view are a break).
P2  Every new endpoint or action has the same permission guard as its siblings (`@can`), and querysets filter by
    workspace (and project when there is one).
P3  Lists use select_related / prefetch_related; no query inside a loop.
P4  Writes that skip audit fields (updated_by, deleted_by) where sibling writes set them.
P5  Web: no `any`; `T`-prefixed type aliases, `I`-prefixed interfaces; no mock of the component or hook the PR
    changed; user-facing text through i18n, with the key in every locale.
P6  Models and migrations only in the base PR of a stack.

## cli rules (`<OVERLAY>` = cli)
C1  Only `internal/apiclient` makes HTTP calls; only `internal/config` reads the environment; only `main` exits.
C2  Output through `iostreams`: data to stdout, everything else to stderr.
C3  Command shape `<verb>Options`, `<verb>Deps`, `<verb>Run`; a command imports only its children from
    `internal/cmd`.
C4  Help: every command has Short, Long and Example; "work item", never "issue"; lines of 80 columns or fewer.
C5  Comment blocks of three lines or fewer.
C6  Exit codes only from the contract (0, 1, 2, 3, 4, 130).
C7  Everything uses `/api/v2/`.

## Output
Write `<OUT>`: one line per break, most important first:
`<rule> · file:line · what breaks it (one sentence) · smallest fix`
Then one line per rule with no break: `<rule> · clean`.
Reply with one line: the path and the count of breaks.
R15 Propel first (MUST): a new web component, or raw HTML control (<button>, <input type=radio>, <select>, a
    hand-made dialog, menu, popover or toggle), where the design system (@your-org/propel) has one in dist/components.
    Name the component to use. Always a break, never a nit.
