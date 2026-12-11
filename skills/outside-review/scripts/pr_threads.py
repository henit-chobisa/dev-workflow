#!/usr/bin/env python3
"""Unresolved review threads of a PR, and replies mapped onto them.

  pr_threads.py list OWNER/REPO PR [--all]      (--all also lists resolved threads)
      JSON array: {id, path, originalLine, line, outdated, comment (first 120 chars), author, url}
  pr_threads.py post OWNER/REPO PR REPLIES --head SHA [--yes] [--all]
      REPLIES has one reply per line: `path:line — reply` (also ` -- ` or ` - `). A reply maps to the unresolved
      thread with that path and originalLine. Any 7-12 char hex sha (with a digit) in a reply becomes SHA[:9].
      Without --yes it only prints the plan, one line per reply; it never posts. Unmatched lines are errors (exit 1).
Needs `gh` logged in. Replies go out through addPullRequestReviewThreadReply.
"""
import json, re, subprocess, sys

Q = """query($o:String!,$r:String!,$n:Int!,$after:String){repository(owner:$o,name:$r){pullRequest(number:$n){
reviewThreads(first:100,after:$after){pageInfo{hasNextPage endCursor}nodes{id isResolved isOutdated path line originalLine
comments(first:1){nodes{body url author{login}}}}}}}}"""


def gh(args, inp=None):
    r = subprocess.run(["gh"] + args, capture_output=True, text=True, input=inp)
    if r.returncode:
        sys.exit("gh failed: " + r.stderr.strip()[:300])
    return r.stdout


def threads(repo, pr, include_resolved=False):
    o, r = repo.split("/")
    out, after = [], None
    while True:
        a = ["api", "graphql", "-f", f"query={Q}", "-f", f"o={o}", "-f", f"r={r}", "-F", f"n={pr}"]
        if after:
            a += ["-f", f"after={after}"]
        d = json.loads(gh(a))["data"]["repository"]["pullRequest"]["reviewThreads"]
        for t in d["nodes"]:
            if t["isResolved"] and not include_resolved:
                continue
            c = (t["comments"]["nodes"] or [{}])[0]
            body = " ".join((c.get("body") or "").split())
            out.append({"id": t["id"], "path": t["path"], "originalLine": t["originalLine"], "line": t["line"],
                        "outdated": t["isOutdated"], "comment": body[:120],
                        "author": (c.get("author") or {}).get("login"), "url": c.get("url")})
        if not d["pageInfo"]["hasNextPage"]:
            return out
        after = d["pageInfo"]["endCursor"]


def main():
    a = sys.argv[1:]
    if len(a) < 3 or a[0] not in ("list", "post"):
        sys.exit(__doc__)
    mode, repo, pr = a[0], a[1], a[2]
    ts = threads(repo, pr, "--all" in a[3:])
    if mode == "list":
        print(json.dumps(ts, indent=1))
        print(f"pr_threads: {len(ts)} unresolved", file=sys.stderr)
        return
    rest = a[3:]
    head = rest[rest.index("--head") + 1] if "--head" in rest else None
    yes = "--yes" in rest
    if not rest or rest[0].startswith("--") or not head:
        sys.exit("post needs REPLIES and --head SHA")
    bad = planned = 0
    for n, line in enumerate(open(rest[0], encoding="utf-8"), 1):
        line = line.rstrip("\n")
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        m = re.match(r"^(\S+?):(\d+)\s+(?:—|--|-)\s+(.*)$", line)
        if not m:
            print(f"{rest[0]}:{n}: not `path:line — reply`")
            bad += 1
            continue
        path, ln, reply = m.group(1), int(m.group(2)), m.group(3)
        reply = re.sub(r"\b(?=[0-9a-f]*\d)[0-9a-f]{7,12}\b", head[:9], reply)
        hit = [t for t in ts if t["path"] == path and t["originalLine"] == ln]
        if len(hit) != 1:
            print(f"{rest[0]}:{n}: {len(hit)} unresolved threads match {path}:{ln}")
            bad += 1
            continue
        planned += 1
        print(f"{'POST' if yes else 'PLAN'} {path}:{ln} -> {hit[0]['id']}: {reply[:100]}")
        if yes:
            gh(["api", "graphql", "-f", "query=mutation($t:ID!,$b:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$t,body:$b}){comment{id}}}",
                "-f", f"t={hit[0]['id']}", "-f", f"b={reply}"])
    print(f"pr_threads: {planned} replies {'posted' if yes else 'planned (not posted; add --yes)'}, {bad} problems, {len(ts)} unresolved threads")
    sys.exit(1 if bad else 0)


main()
