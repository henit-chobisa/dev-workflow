#!/usr/bin/env python3
"""Build the change's code map: every file that names a symbol the spec names, grouped by symbol.

  map.py <spec folder> <repo> [--ref SHA] [--extra sym1,sym2]   writes <spec folder>/map.md

Symbols come from backticked names in core.md's Facts and Interfaces and each task's Pieces and Wiring.
The map is a starting point for jurors and builders, not the limit: a reader it misses is reported as
"MAP MISS: <file>, <why>" and its symbol goes into --extra next time. Rerun at each task boundary (--ref HEAD).
"""
import argparse
import collections
import pathlib
import re
import subprocess

CODE_EXT = (".py", ".ts", ".tsx", ".go")
SKIP_DIRS = ("node_modules/", "dist/", ".gen.", "migrations/versions/")
MAX_FILES = 25          # a symbol named in more files than this is too generic to help
SECTIONS = ("### Facts", "### Interfaces", "### Pieces", "### Wiring")
DEF = re.compile(r"^\s*(?:async\s+def|def|class|function|export\s+(?:async\s+)?function|export\s+const|const)\s+(\w+)")
NAME = re.compile(r"`([A-Za-z_][\w.]*(?:\([^`]*\))?)`")
COMMON = {"id", "type", "title", "role", "label", "number", "origin", "version", "task_id", "step_id", "created_at",
          "workspace_id", "None", "True", "False", "GET", "POST", "PATCH", "main", "artifact_id", "version_id"}


def spec_text(folder):
    """The sections whose names describe code: Facts, Interfaces, Pieces, Wiring."""
    out = []
    for path in [folder / "core.md", *sorted(folder.glob("T*.md"))]:
        keep = False
        for line in path.read_text().splitlines():
            if line.startswith("#"):
                keep = any(line.startswith(s) for s in SECTIONS)
            elif keep:
                out.append(line)
    return "\n".join(out)


def symbols(text, extra):
    found = set(extra)
    for raw in NAME.findall(text):
        name = raw.split("(")[0].rstrip(".")
        for part in name.split("."):          # module.func → both parts; keep the specific ones
            if len(part) >= 4 and part not in COMMON and not part.isupper() and "/" not in part:
                found.add(part)
    return sorted(found)


def grep(repo, ref, sym):
    cmd = ["git", "-C", str(repo), "grep", "-n", "-w", "-I", "-e", sym, ref, "--"]
    res = subprocess.run(cmd, capture_output=True, text=True)
    hits = collections.defaultdict(list)
    for line in res.stdout.splitlines():
        _, path, num, _ = line.split(":", 3)
        if path.endswith(CODE_EXT) and not any(s in path for s in SKIP_DIRS):
            hits[path].append(int(num))
    return hits


def enclosing(repo, ref, path, lines):
    """The def/class/function each hit sits in, so a reader sees what calls it, not a line number."""
    src = subprocess.run(["git", "-C", str(repo), "show", f"{ref}:{path}"], capture_output=True, text=True).stdout
    names, current = set(), "(module)"
    wanted = set(lines)
    for n, line in enumerate(src.splitlines(), 1):
        m = DEF.match(line)
        if m:
            current = m.group(1)
        if n in wanted:
            names.add(current)
    return sorted(names)


def importers(repo, ref, sym):
    """Files that import a class by name (multi-line imports too): precise where a word grep is too broad."""
    pat = re.compile(rf"(?s)(?:from\s+\S+\s+import\s*\(?[^)]*?\b{sym}\b)|(?:import\s*(?:type\s*)?\{{[^}}]*\b{sym}\b)")
    out = {}
    for path in grep(repo, ref, sym):
        src = subprocess.run(["git", "-C", str(repo), "show", f"{ref}:{path}"], capture_output=True, text=True).stdout
        if pat.search(src):
            out[path] = [n for n, line in enumerate(src.splitlines(), 1) if re.search(rf"\b{sym}\b", line)]
    return out


def grep_file(repo, ref, path, sym):
    src = subprocess.run(["git", "-C", str(repo), "show", f"{ref}:{path}"], capture_output=True, text=True).stdout
    return [n for n, line in enumerate(src.splitlines(), 1) if re.search(rf"\b{sym}\b", line)]


def is_test(path):
    return "/tests/" in path or ".test." in path or "_test." in path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=pathlib.Path)
    ap.add_argument("repo", type=pathlib.Path)
    ap.add_argument("--ref", default="HEAD")
    ap.add_argument("--extra", default="")
    a = ap.parse_args()
    folder, repo = a.folder.expanduser(), a.repo.expanduser()
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "--short", a.ref], capture_output=True, text=True).stdout.strip()
    syms = symbols(spec_text(folder), [s for s in a.extra.split(",") if s])
    by_file = collections.defaultdict(dict)        # path -> {sym: [functions]}
    tests = collections.Counter()
    skipped = []
    for sym in syms:
        hits = grep(repo, a.ref, sym)
        if len(hits) > MAX_FILES:
            if sym[0].isupper():
                hits = importers(repo, a.ref, sym)
            if len(hits) > 4 * MAX_FILES or not sym[0].isupper():
                skipped.append(sym)
                continue
        for path, lines in hits.items():
            if is_test(path):
                tests[path.rsplit("/", 1)[0]] += 1
                continue
            funcs = [f for f in enclosing(repo, a.ref, path, lines) if f != "(module)"]
            by_file[path][sym] = funcs[:4]
    rank = sorted(by_file, key=lambda p: (-len(by_file[p]), p))
    out = [f"# Map @ {sha}", "", "Start here; it is not the limit. A reader it misses: write \"MAP MISS: <file>, <why>\".",
           "One line per file: the spec's symbols it uses, and the functions that use them. Most-connected first.", ""]
    for path in rank:
        parts = [f"{sym}" + (f"({', '.join(fs)})" if fs else "") for sym, fs in sorted(by_file[path].items())]
        out.append(f"- {path}: {'; '.join(parts)}")
    out.append("")
    out.append("Test folders (files): " + ", ".join(f"{d} ({n})" for d, n in tests.most_common(15)))
    if skipped:
        out.append("Too generic to map: " + ", ".join(skipped))
    (folder / "map.md").write_text("\n".join(out) + "\n")
    print(f"map.md: {len(syms)} symbols, {len(by_file)} code files, {len(skipped)} too generic @ {sha}")


if __name__ == "__main__":
    main()
