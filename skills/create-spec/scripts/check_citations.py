#!/usr/bin/env python3
"""Check every `path:line` citation in a spec against a pinned commit, before any jury.

Usage: check_citations.py SPEC REPO [REF] [--server REPO2 REF2 --server-prefix apps/api/app/]

For each `path:N`, `path:N-M` and `path:N,M` it checks the file exists at REF and the lines exist.
A bare `:N` after a cited path in the same sentence reuses that path. When the citation sits next to a
backticked identifier (`name`), it warns if no cited line (±3) contains that identifier.
Exit 1 if any citation is broken. Prints one line per problem.
"""
import re
import subprocess
import sys

CITE = re.compile(r"`?([A-Za-z0-9_./-]+\.(?:go|py|md|ts|tsx|yml|yaml|json|toml|sql|sh))`?:(\d+(?:[-,]\d+)*)")
BARE = re.compile(r"\(`:(\d+(?:[-,]\d+)*)`\)|`:(\d+(?:[-,]\d+)*)`")
IDENT = re.compile(r"`([A-Za-z_][A-Za-z0-9_.]*)`")


def show(repo, ref, path, cache={}):
    key = (repo, ref, path)
    if key not in cache:
        r = subprocess.run(["git", "-C", repo, "show", f"{ref}:{path}"], capture_output=True, text=True)
        cache[key] = r.stdout.splitlines() if r.returncode == 0 else None
    return cache[key]


def lines_of(spec):
    out = []
    for part in spec.split(","):
        if "-" in part:
            a, b = part.split("-", 1)
            out += [int(a), int(b)]
        else:
            out.append(int(part))
    return out


def main():
    args = sys.argv[1:]
    servers = []
    while "--server" in args:
        i = args.index("--server")
        servers.append((args[i + 1], args[i + 2]))
        del args[i : i + 3]
    prefix = ""
    if "--server-prefix" in args:
        i = args.index("--server-prefix")
        prefix = args[i + 1]
        del args[i : i + 2]
    spec, repo = args[0], args[1]
    ref = args[2] if len(args) > 2 else "HEAD"
    bad = warn = n = 0
    for no, text in enumerate(open(spec, encoding="utf-8"), 1):
        last = None
        idents = IDENT.findall(text)
        for m in CITE.finditer(text):
            path, spans = m.group(1), m.group(2)
            last = path
            n += 1
            src = show(repo, ref, path)
            where = f"{repo}@{ref}"
            if src is None:
                for srepo, sref in servers:
                    for cand in (path, prefix + path):
                        src = show(srepo, sref, cand)
                        if src is not None:
                            where = f"{srepo}@{sref}"
                            break
                    if src is not None:
                        break
            if src is None:
                print(f"{spec}:{no}: {path} not found at {ref} (or the server refs)")
                bad += 1
                continue
            nums = lines_of(spans)
            if max(nums) > len(src):
                print(f"{spec}:{no}: {path}:{spans} is past the end ({len(src)} lines) at {where}")
                bad += 1
                continue
            lo, hi = max(1, min(nums) - 3), min(len(src), max(nums) + 3)
            window = "\n".join(src[lo - 1 : hi])
            near = [i for i in idents if len(i) > 3 and i.split(".")[-1] in text[max(0, m.start() - 80) : m.end() + 80]]
            if near and not any(i.split(".")[-1] in window for i in near):
                print(f"{spec}:{no}: warn {path}:{spans} has none of {near[:3]} within ±3 lines")
                warn += 1
        if last:
            for m in BARE.finditer(text):
                spans = m.group(1) or m.group(2)
                src = show(repo, ref, last)
                if src is not None and max(lines_of(spans)) > len(src):
                    print(f"{spec}:{no}: {last}:{spans} (bare) is past the end")
                    bad += 1
    print(f"checked {n} citations: {bad} broken, {warn} warnings")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
