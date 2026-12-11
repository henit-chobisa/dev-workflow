#!/usr/bin/env python3
"""Lint a spec's structure. Usage: spec_lint.py SPEC [REPO [REF]] [-- extra check_citations args]

Errors (exit 1): a contract bullet `C<n>.<m>` with neither a `[T..]` tag nor "(...; no test)"; a T-id used but not
defined in a Tests section, or defined but never used; hedges ("if any", "if it exists", "etc.", "as X does" /
"mirror" with no `:line` in the same bullet). Warn only: " or " inside a Tests bullet. With REPO, also runs
check_citations.py (REF default HEAD). One line per problem, a summary line last.
"""
import os, re, subprocess, sys

args = sys.argv[1:]
if not args:
    sys.exit("usage: spec_lint.py SPEC [REPO [REF]]")
spec = args[0]
text = open(spec, encoding="utf-8").read()
text = re.split(r"^# Appendix R\b", text, maxsplit=1, flags=re.M)[0]  # reviewer context is not contract
lines = text.split("\n")

# split into blocks: a bullet line plus its continuation lines
blocks, cur = [], None
for i, l in enumerate(lines, 1):
    if re.match(r"^\s*([-*]|\d+\.)\s|^\*\*", l) and not (cur and l.startswith("  ") and not re.match(r"^\s*[-*]\s", l)):
        cur = [i, l]
        blocks.append(cur)
    elif l.strip() == "":
        cur = None
    elif cur:
        cur[1] += "\n" + l
    else:
        cur = [i, l]
        blocks.append(cur)

errs, warns = [], []
TID = r"T\d+\.\d+"
used, defined = {}, {}
in_tests = False
for no, b in blocks:
    head = b.lstrip()
    first = b.split("\n")[0]
    if re.match(r"\*\*Tests?\b", head):
        in_tests = True
    elif re.match(r"\*\*[A-Z]", head) or re.match(r"#", head):
        in_tests = False
    m = re.match(r"^\s*-\s+(C\d+\.\d+)\b", first)
    if m:
        tags = re.findall(r"\[(T[^\]]*)\]", b)
        if tags:
            for t in re.findall(TID, " ".join(tags)):
                used.setdefault(t, no)
        elif not re.search(r"\([^)]*no test\)|; no test|no test\)", b):
            errs.append(f"{spec}:{no}: {m.group(1)} has no [T..] tag and no '(...; no test)'")
    for t in re.findall(rf"\[({TID}(?:[, ]+{TID})*)\]", b):
        for x in re.findall(TID, t):
            used.setdefault(x, no)
    if in_tests or re.match(r"\*\*Tests?\b", head):
        for dm in re.finditer(rf"(?:^|\n)\s*-\s+({TID})\b|\*\*Tests?\.\*\*\s+({TID})\b", b):
            t = dm.group(1) or dm.group(2)
            defined.setdefault(t, no)
        if re.match(rf"\s*-\s+{TID}\b", first) and re.search(r"\bor\b", re.sub(r"`[^`]*`|\"[^\"]*\"", "", b)):
            warns.append(f"{spec}:{no}: ' or ' in a test assertion (pick one)")
for t, no in used.items():
    if t not in defined:
        errs.append(f"{spec}:{no}: {t} is tagged but not defined in a Tests section")
for t, no in defined.items():
    if t not in used:
        errs.append(f"{spec}:{no}: {t} is defined but no contract bullet carries [{t}]")

HEDGES = [r"\bif any\b", r"\bif it exists\b", r"\betc\b\.?", r"\bor so\b"]
for no, b in blocks:
    flat = re.sub(r"`[^`]*`", "``", b)
    for h in HEDGES:
        mm = re.search(h, flat, re.I)
        if mm:
            errs.append(f"{spec}:{no}: hedge '{mm.group(0)}'")
    for mm in re.finditer(r"\bas (?:the |a )?[^.,;]{1,40}? does\b|\bmirror(?:s|ing)?\b", flat, re.I):
        if not re.search(r":\d+", b):
            errs.append(f"{spec}:{no}: '{mm.group(0)}' without a file:line in the same bullet")
            break

rc = 0
for e in errs + warns:
    print(e)
cit = ""
if len(args) > 1 and not args[1].startswith("--"):
    here = os.path.dirname(os.path.abspath(__file__))
    cmd = [sys.executable, os.path.join(here, "check_citations.py"), spec, args[1]] + args[2:]
    r = subprocess.run(cmd, capture_output=True, text=True)
    out = (r.stdout + r.stderr).strip().split("\n")
    out = [o for o in out if o]
    for o in out[:-1] if len(out) > 1 else []:
        print(o)
    cit = f"; citations: {out[-1] if out else 'ok'}"
    if r.returncode:
        rc = 1
if errs:
    rc = 1
print(f"spec_lint: {len(errs)} errors, {len(warns)} warnings, {len(used)} T-ids used, {len(defined)} defined{cit}")
sys.exit(rc)
