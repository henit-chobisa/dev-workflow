#!/usr/bin/env python3
"""Move Dev Loop cards from "Waiting for Merge" back to Build when their PR gets a new review comment.

No model runs here. Every run (launchd, every 3 min): for each card in the Waiting for Merge step with an open PR,
read the PR's reviews, inline comments and conversation comments with gh. The first time a PR is seen, its comments
are only recorded. A later comment from someone other than us (and not a bot) is new: it is written to the card's
review-comments.md and the card moves to Build, where the Build prompt handles it.
Merged PRs need nothing here: the step's on_pr_merged event moves the card to Done.

Stacks: a card's PR whose base branch is another card's PR head is stacked on it. When the lower branch gets new
commits, or the lower PR is merged, the upper card is told to restack (restack.md in its card folder): a card in
Waiting for Merge moves to Build; a card in any other step gets the instruction as a message to its agent.
Once per lower tip, so a restack is asked for once.
"""
import json, os, uuid, sqlite3, subprocess, sys, time, urllib.request

DB = os.path.expanduser("~/.kandev/data/kandev.db")
API = "http://127.0.0.1:38430/api/v1"
# Your imported Dev Loop ids (Kandev gives new ids on import): set them in the environment.
WORKFLOW = os.environ["DEVLOOP_WORKFLOW_ID"]
WAITING = os.environ["DEVLOOP_WAITING_STEP_ID"]
BUILD = os.environ["DEVLOOP_BUILD_STEP_ID"]
FACTORY = os.path.expanduser("~/Documents/projects/factory")
STATE = os.path.expanduser("~/.local/state/kandev-pr-watch/seen.json")


def log(msg):
    print(time.strftime("%Y-%m-%dT%H:%M:%S"), msg, flush=True)


def gh(path):
    items, page = [], 1
    while True:
        out = subprocess.run(["gh", "api", f"{path}?per_page=100&page={page}"], capture_output=True, text=True, timeout=60)
        if out.returncode != 0:
            raise RuntimeError(f"gh api {path}: {out.stderr.strip()[:200]}")
        batch = json.loads(out.stdout or "[]")
        items += batch
        if len(batch) < 100:
            return items
        page += 1


def comments(owner, repo, num):
    items = []
    for r in gh(f"repos/{owner}/{repo}/pulls/{num}/reviews"):
        if r.get("body") or r.get("state") == "CHANGES_REQUESTED":
            items.append(("review", r["id"], r["user"]["login"], r.get("state"), r.get("body") or "", r.get("html_url")))
    for c in gh(f"repos/{owner}/{repo}/pulls/{num}/comments"):
        items.append(("inline", c["id"], c["user"]["login"], f'{c.get("path")}:{c.get("line") or c.get("original_line")}',
                      c.get("body") or "", c.get("html_url")))
    for c in gh(f"repos/{owner}/{repo}/issues/{num}/comments"):
        items.append(("conversation", c["id"], c["user"]["login"], "", c.get("body") or "", c.get("html_url")))
    return items


def move_to_build(task_id):
    req = urllib.request.Request(f"{API}/tasks/{task_id}/move", method="POST",
                                 data=json.dumps({"workflow_id": WORKFLOW, "workflow_step_id": BUILD, "position": 0}).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status


def tell_agent(con, task_id, text):
    row = con.execute("select id, state, queue_incarnation_id from task_sessions where task_id = ? "
                      "order by updated_at desc limit 1", (task_id,)).fetchone()
    if not row:
        return "no session"
    sid, state, inc = row
    payload = {"task_id": task_id, "session_id": sid, "client_message_id": str(uuid.uuid4()), "content": text}
    action = "message.add"
    if state == "RUNNING":
        action, payload["session_incarnation_id"] = "message.queue.add", inc
    f = os.path.join(os.path.dirname(STATE), "msg.json")
    json.dump(payload, open(f, "w"))
    out = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "kandev-ws.mjs"), action, f],
                         capture_output=True, text=True, timeout=30)
    return f"{action}: {out.stdout.strip()[:120]}"


def restacks(con, seen):
    """Ask stacked cards to restack when the PR below them moved or merged."""
    rows = con.execute(
        "select t.id, t.workflow_step_id, p.owner, p.repo, p.pr_number, p.base_branch, p.head_branch, lower(p.state) "
        "from tasks t join github_task_prs p on p.task_id = t.id where p.detached_at is null").fetchall()
    by_head = {(r[2], r[3], r[6]): r for r in rows}
    pairs, asked = seen.setdefault("_stacks", {}), seen.setdefault("_restacked", {})
    for up in rows:
        task_id, step, owner, repo, num, base, head, state = up
        key = f"{owner}/{repo}#{num}"
        if state != "open":
            continue
        low = by_head.get((owner, repo, base))
        if low and low[0] != task_id:
            pairs[key] = [low[4], low[5], low[6]]  # lower number, its base, its head
        if key not in pairs:
            continue
        low_num, low_base, low_head = pairs[key]
        low_row = next((r for r in rows if r[2] == owner and r[3] == repo and r[4] == low_num), None)
        if low_row and low_row[7] == "merged":
            sig = f"merged:{low_num}"
            what = (f"The PR below this one (#{low_num}, branch {low_head}) was merged into {low_base}. "
                    f"Rebase this branch onto origin/{low_base} with --onto, dropping #{low_num}'s commits, and set "
                    f"this PR's base to {low_base} (gh pr edit {num} --base {low_base}).")
        else:
            try:
                cmp = json.loads(subprocess.run(["gh", "api", f"repos/{owner}/{repo}/compare/{low_head}...{head}"],
                                                capture_output=True, text=True, timeout=60).stdout or "{}")
            except Exception as e:
                log(f"{key}: compare failed: {e}")
                continue
            if not cmp.get("behind_by"):
                continue
            tip = cmp["base_commit"]["sha"]
            sig = f"moved:{tip}"
            what = (f"The PR below this one (#{low_num}, branch {low_head}) got new commits (tip {tip[:10]}); "
                    f"this branch is {cmp['behind_by']} commits behind it. Rebase this branch onto origin/{low_head}.")
        if asked.get(key) == sig:
            continue
        asked[key] = sig
        folder = os.path.join(FACTORY, task_id)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "restack.md"), "a") as f:
            f.write(f"\n## Restack {key} ({time.strftime('%Y-%m-%d %H:%M')})\n- [ ] {what}\n")
        if step == WAITING:
            log(f"{key}: restack asked ({sig[:20]}), card moved to Build ({move_to_build(task_id)})")
        else:
            msg = ("Restack needed: " + what + " Use the stack-restack skill (scripts/restack.sh --dry-run first; "
                   "rebase only this card's own branch). Then gates --changed, push with "
                   "--force-with-lease=<branch>:<sha>, tick restack.md in the card folder, and carry on with this step.")
            log(f"{key}: restack asked ({sig[:20]}), {tell_agent(con, task_id, msg)}")


def main():
    me = subprocess.run(["gh", "api", "user", "--jq", ".login"], capture_output=True, text=True).stdout.strip()
    if not me:
        log("gh is not logged in; nothing done")
        return 1
    seen = json.load(open(STATE)) if os.path.exists(STATE) else {}
    con = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    rows = con.execute(
        "select t.id, p.owner, p.repo, p.pr_number from tasks t join github_task_prs p on p.task_id = t.id "
        "where t.workflow_step_id = ? and lower(p.state) = 'open' and p.detached_at is null", (WAITING,)).fetchall()
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    for task_id, owner, repo, num in rows:
        key = f"{owner}/{repo}#{num}"
        try:
            items = comments(owner, repo, num)
        except Exception as e:  # one bad PR must not stop the others
            log(f"{key}: {e}")
            continue
        ids = {f"{k}:{i}" for k, i, *_ in items}
        if key not in seen:
            seen[key] = sorted(ids)
            log(f"{key}: first look, {len(ids)} comments recorded")
            continue
        new = [it for it in items if f"{it[0]}:{it[1]}" not in set(seen[key])
               and it[2] != me and not it[2].endswith("[bot]")]
        seen[key] = sorted(ids | set(seen[key]))
        if not new:
            continue
        folder = os.path.join(FACTORY, task_id)
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "review-comments.md"), "a") as f:
            f.write(f"\n## New review comments on {key} ({time.strftime('%Y-%m-%d %H:%M')})\n")
            for kind, i, who, where, body, url in new:
                f.write(f"- [ ] {kind} by {who} {where} {url}\n  > " + body.strip().replace("\n", "\n  > ") + "\n")
        status = move_to_build(task_id)
        log(f"{key}: {len(new)} new comments, card {task_id[:8]} moved to Build ({status})")
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    restacks(con, seen)
    json.dump(seen, open(STATE, "w"), indent=1)
    return 0


if __name__ == "__main__":
    sys.exit(main())
