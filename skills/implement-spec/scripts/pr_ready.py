#!/usr/bin/env python3
"""pr_ready.py OWNER/REPO PR [--local DIR] [--stack]

Run before every review ask, "ready" claim or push report. Reads GitHub only (never writes). One line per check,
`PASS` / `FAIL` / `WAIT` with the reason; exit 0 only when every check passes (WAIT = CI still running = exit 3).

Checks:
  ci        every check at the head is green (failing = FAIL, pending = WAIT)
  head      with --local DIR: the PR head equals DIR's HEAD (what you tested is what is up)
  merge     GitHub says it can merge (no conflict); a draft fails
  threads   no unresolved review thread
  junk      no junk file in the diff (.DS_Store, logs, .orig/.rej, .env, dot-scripts, notes marked
            "delete before merge", REVIEW-NOTES / BUILD-NOTES, local paths like /Users/ or /private/tmp in added lines)
  body      the PR body names no sha, no diff size, no work-item ref, no assistant trailer, no "TODO"
  title     work repos: `[TICKET-123] type(scope): ...`
  stack     with --stack (a PR based on another PR's branch): no migrations or migrations_lockfile in it
"""
import json, re, subprocess, sys

def gh(*a):
    r = subprocess.run(["gh", *a], capture_output=True, text=True)
    if r.returncode: sys.exit(f"pr_ready: gh {' '.join(a[:3])} failed: {r.stderr.strip()[:200]}")
    return r.stdout

JUNK = re.compile(r"(^|/)(\.DS_Store|[^/]*\.(log|orig|rej|swp)|\.env(\.[^/]*)?|\.[^/]+\.(mjs|sh|py)|"
                  r"(REVIEW|BUILD|WEB-BUILD)-NOTES\.md|scratch[^/]*|tmp[^/]*)$", re.I)
LOCAL = re.compile(r"^\+.*(/Users/[a-z]|/private/tmp/|/home/[a-z]+/)", re.M)
DELETE_ME = re.compile(r"delete (this file )?before merg", re.I)
BODY = [(re.compile(r"\b(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b"), "names a sha (goes stale at the next push)"),
        (re.compile(r"\+\d[\d,]*\s*/\s*-\d|\b\d+ files? changed|\b\d[\d,]* (lines|insertions|deletions)\b", re.I),
         "names a diff size"),
        (re.compile(r"\b[A-Z]{2,10}-\d{2,6}\b"), "names a work item (no work-item refs in the body)"),
        (re.compile(r"co-authored-by|generated with \[?claude", re.I), "carries an assistant trailer"),
        (re.compile(r"\bTODO\b|\bTBD\b"), "has a TODO")]
TITLE = re.compile(r"^\[[A-Z]+-\d+\] [a-z]+(\([\w/.-]+\))?!?: \S")

def main():
    a = sys.argv[1:]
    if len(a) < 2: print(__doc__); return 2
    repo, n = a[0], a[1]
    local = a[a.index("--local") + 1] if "--local" in a else None
    pr = json.loads(gh("pr", "view", n, "--repo", repo, "--json",
                       "state,headRefOid,baseRefName,isDraft,mergeable,mergeStateStatus,statusCheckRollup,body,title,files"))
    head = pr["headRefOid"]; out = []
    def res(name, state, why=""): out.append((name, state, why))

    checks = pr.get("statusCheckRollup") or []
    bad = [c for c in checks if (c.get("conclusion") or c.get("state") or "").upper() in
           ("FAILURE", "ERROR", "CANCELLED", "TIMED_OUT", "ACTION_REQUIRED", "STARTUP_FAILURE")]
    pend = [c for c in checks if (c.get("status") or "").upper() in ("QUEUED", "IN_PROGRESS", "PENDING", "WAITING")
            or (c.get("state") or "").upper() == "PENDING"]
    name = lambda c: c.get("name") or c.get("context") or "?"
    if bad: res("ci", "FAIL", "red: " + ", ".join(sorted({name(c) for c in bad}))[:150])
    elif pend: res("ci", "WAIT", "running: " + ", ".join(sorted({name(c) for c in pend}))[:150])
    elif not checks: res("ci", "WAIT", "no checks reported at the head yet")
    else: res("ci", "PASS", f"{len(checks)} checks green at {head[:9]}")

    if local:
        lh = subprocess.run(["git", "-C", local, "rev-parse", "HEAD"], capture_output=True, text=True).stdout.strip()
        res("head", "PASS" if lh == head else "FAIL", f"PR {head[:9]} vs local {lh[:9]}")

    if pr["state"] != "OPEN": res("merge", "FAIL", f"the PR is {pr['state'].lower()}")
    elif pr["isDraft"]: res("merge", "FAIL", "the PR is a draft")
    elif pr["mergeable"] == "CONFLICTING": res("merge", "FAIL", "conflicts with " + pr["baseRefName"])
    elif pr["mergeable"] == "UNKNOWN": res("merge", "WAIT", "GitHub is still computing mergeability")
    else: res("merge", "PASS", pr["mergeStateStatus"].lower())

    o, r = repo.split("/")
    q = ("query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){"
         "reviewThreads(first:100){nodes{isResolved path comments(first:1){nodes{author{login}}}}}}}}")
    th = json.loads(gh("api", "graphql", "-f", f"query={q}", "-f", f"o={o}", "-f", f"r={r}", "-F", f"n={n}"))
    open_t = [t for t in th["data"]["repository"]["pullRequest"]["reviewThreads"]["nodes"] if not t["isResolved"]]
    res("threads", "FAIL" if open_t else "PASS",
        f"{len(open_t)} unresolved: " + ", ".join(sorted({t['path'] for t in open_t}))[:120] if open_t else "none open")

    files = [f["path"] for f in pr.get("files") or []]
    junk = [f for f in files if JUNK.search(f)]
    diff = gh("pr", "diff", n, "--repo", repo)
    junk += [m.group(0)[:60].strip() for m in LOCAL.finditer(diff)][:3]
    marked = sorted({blk.split(" b/")[-1].split("\n")[0] for blk in diff.split("diff --git a/")[1:] if DELETE_ME.search(blk)})
    junk = [j for j in junk if j not in marked] + [f"{m} (marked delete before merge)" for m in marked]
    res("junk", "FAIL" if junk else "PASS", "; ".join(junk)[:200] if junk else f"{len(files)} files")

    body = pr.get("body") or ""
    hits = [why for rx, why in BODY if rx.search(body)]
    res("body", "FAIL" if hits else "PASS", "; ".join(hits) if hits else "clean")
    if o == "your-org":
        res("title", "PASS" if TITLE.match(pr["title"]) else "FAIL", pr["title"][:80])
    if "--stack" in a:
        mig = [f for f in files if re.search(r"/migrations/[^/]+\.py$|migrations_lockfile\.txt$", f)]
        res("stack", "FAIL" if mig else "PASS", ("migrations belong in the base PR: " + ", ".join(mig))[:200] if mig else "no migrations")

    for nm, st, why in out: print(f"{nm:8s} {st:4s}  {why}")
    states = {s for _, s, _ in out}
    ok = states == {"PASS"}
    print(f"pr_ready: {repo}#{n} at {head[:9]}: " + ("READY" if ok else "NOT READY"))
    return 0 if ok else (1 if "FAIL" in states else 3)

if __name__ == "__main__":
    sys.exit(main())
