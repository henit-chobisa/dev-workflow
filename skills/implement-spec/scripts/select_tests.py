#!/usr/bin/env python3
"""select_tests.py --repo PATH --base REF [--json OUT] [--testmon-datafile F] [--no-testmon] [--no-vitest]
       select_tests.py --resolve backend|web|blocks --candidates C.json [--selection S.json]

Picks the your app tests a diff can break. Deterministic, no model inside. Every test gets a tier: `must`
(testmon, direct import, a changed test, an asset read by path, a migration's model, a sentinel, a config edge)
or `may` (two import hops, an unknown migration table). The agent may drop only `may` tests, each with a reason.
A changed file that no rule claims and no ignore glob covers is listed in `unmapped`; gates then runs that side
in full. Run it from the repo's backend env (`cd backend && uv run python select_tests.py ...`): stdlib + grimp.
--resolve prints the ids one side runs, or FULL, for gates.sh.
"""

from __future__ import annotations

import argparse
import ast
import hashlib
import json
import os
import re
import subprocess
import sys
import tomllib
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
PACKAGES = ("app", "tests", "evals", "tools")
GENERIC_NAMES = {"README.md", "CLAUDE.md", "AGENTS.md", "__init__.py", "conftest.py", "index.ts", "package.json"}
MIGRATIONS = "backend/app/db/migrations/versions/"
# op.<verb>(...) -> which positional argument names the table
TABLE_ARG = {"create_table": 0, "drop_table": 0, "add_column": 0, "drop_column": 0, "alter_column": 0,
             "rename_table": 0, "bulk_insert": 0, "create_index": 1, "drop_index": 1, "create_unique_constraint": 1,
             "create_check_constraint": 1, "drop_constraint": 1, "create_foreign_key": 1, "create_primary_key": 1}
SQL_TABLE = re.compile(r'\b(?:table|on|into|update)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?"?([a-z_][a-z0-9_]*)', re.I)


def glob_re(pattern: str) -> re.Pattern[str]:
    out, i = "", 0
    while i < len(pattern):
        if pattern.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif pattern.startswith("**", i):
            out, i = out + ".*", i + 2
        else:
            c = pattern[i]
            out += "[^/]*" if c == "*" else "[^/]" if c == "?" else re.escape(c)
            i += 1
    return re.compile(out + r"\Z")


def matches(path: str, globs: list[str]) -> bool:
    return any(glob_re(g).match(path) for g in globs)


def git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], capture_output=True, text=True, check=True).stdout


def changed_files(repo: Path, base: str) -> list[str]:
    files = set(git(repo, "diff", "--name-only", f"{base}...HEAD").split())
    files |= set(git(repo, "diff", "--name-only", "HEAD").split())
    files |= set(git(repo, "ls-files", "--others", "--exclude-standard").split())
    return sorted(files)


class Selection:
    def __init__(self) -> None:
        self.tests: dict[tuple[str, str], dict] = {}

    def add(self, runner: str, tid: str, tier: str, source: str, reason: str) -> None:
        t = self.tests.setdefault((runner, tid), {"runner": runner, "id": tid, "tier": tier, "sources": [], "reasons": []})
        if tier == "must":
            t["tier"] = "must"
        if source not in t["sources"]:
            t["sources"].append(source)
        if reason not in t["reasons"] and len(t["reasons"]) < 6:
            t["reasons"].append(reason)

    def out(self) -> list[dict]:
        return sorted(self.tests.values(), key=lambda t: (t["runner"], t["tier"] != "must", t["id"]))


class Backend:
    """The Python side: module files, the grimp graph, the path-literal readers and the table -> model map."""

    def __init__(self, repo: Path) -> None:
        self.repo, self.root = repo, repo / "backend"
        self.mod_of: dict[str, str] = {}  # repo-relative file -> module
        self.file_of: dict[str, str] = {}
        for pkg in PACKAGES:
            for f in sorted((self.root / pkg).rglob("*.py")):
                rel = f.relative_to(self.root).with_suffix("")
                parts = rel.parts[:-1] if rel.name == "__init__" else rel.parts
                mod, path = ".".join(parts), str(f.relative_to(repo))
                self.mod_of[path], self.file_of[mod] = mod, path
        self.test_files = sorted(p for p in self.mod_of if p.startswith("backend/tests/") and is_test_file(p))
        self.test_files_set = set(self.test_files)
        sys.path.insert(0, str(self.root))
        import grimp  # noqa: PLC0415 - only the backend env has it

        pkgs = [p for p in PACKAGES if (self.root / p).is_dir()]
        self.graph = grimp.build_graph(*pkgs, cache_dir=None)
        self.modules = set(self.graph.modules)
        self.readers: list[tuple[Path, str]] = []  # (path literal, module that reads it)
        self.strings: dict[str, set[str]] = {}  # module -> its string constants
        self.tables: dict[str, str] = {}  # __tablename__ -> model file
        self._scan()

    def importers(self, mod: str) -> set[str]:
        return set(self.graph.find_modules_that_directly_import(mod)) if mod in self.modules else set()

    def test_id(self, mod: str) -> str | None:
        f = self.file_of.get(mod)
        return f.removeprefix("backend/") if f and f in self.test_files_set else None

    def tests_of(self, mod: str, sel: Selection, source: str, why: str, depth2: bool = True) -> int:
        """Test modules importing `mod` directly (must) or through one module (may)."""
        n, direct = 0, self.importers(mod)
        for imp in sorted(direct):
            if tid := self.test_id(imp):
                sel.add("pytest", tid, "must", source, f"imports {why}")
                n += 1
        if depth2:
            for imp in sorted(direct):
                for imp2 in sorted(self.importers(imp)):
                    if (tid := self.test_id(imp2)) and imp2 not in direct:
                        sel.add("pytest", tid, "may", "import-2hop", f"imports {imp} which imports {why}")
                        n += 1
        return n

    def _scan(self) -> None:
        trees = {}
        for path, mod in self.mod_of.items():
            try:
                trees[mod] = (ast.parse((self.repo / path).read_text()), (self.repo / path).resolve())
            except (SyntaxError, UnicodeDecodeError):
                continue
        envs: dict[str, dict[str, Path]] = {}
        for _ in range(2):  # the second pass sees names other modules export (tests.support.paths.BACKEND)
            for mod, (tree, file) in trees.items():
                envs[mod] = path_env(tree, file, envs, mod, self.readers, record=False)
        for mod, (tree, file) in trees.items():
            path_env(tree, file, envs, mod, self.readers, record=True)
            self.strings[mod] = {n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str)}
            for node in ast.walk(tree):
                if isinstance(node, ast.ClassDef):
                    for st in node.body:
                        if (isinstance(st, ast.Assign) and any(getattr(t, "id", "") == "__tablename__" for t in st.targets)
                                and isinstance(st.value, ast.Constant)):
                            self.tables[st.value.value] = self.file_of[mod]

    def readers_of(self, path: str) -> list[str]:
        """Modules that read `path`: a path literal that is the file or a folder above it, or its file name."""
        a, name = (self.repo / path).resolve(), Path(path).name
        mods = {m for p, m in self.readers if p == a or p in a.parents}
        if name not in GENERIC_NAMES and len(name) > 5:
            mods |= {m for m, s in self.strings.items() if any(name == v or v.endswith("/" + name) for v in s)}
        return sorted(mods)


def is_test_file(path: str) -> bool:
    n = Path(path).name
    return n.endswith(".py") and (n.startswith("test_") or n.endswith("_test.py"))


def path_env(tree: ast.AST, file: Path, envs: dict, mod: str, readers: list, record: bool) -> dict[str, Path]:
    """Evaluate `Path(__file__)...` expressions; names assigned a path go in the env, maximal joins are recorded."""
    env: dict[str, Path] = {}
    aliases: dict[str, str] = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and node.module and node.level == 0:
            for a in node.names:
                if (v := envs.get(node.module, {}).get(a.name)) is not None:
                    env[a.asname or a.name] = v
                aliases[a.asname or a.name] = f"{node.module}.{a.name}"
        elif isinstance(node, ast.Import):
            for a in node.names:
                aliases[a.asname or a.name] = a.name

    def ev(n: ast.AST) -> Path | None:
        if isinstance(n, ast.Name):
            return file if n.id == "__file__" else env.get(n.id)
        if isinstance(n, ast.Attribute):
            if isinstance(n.value, ast.Name) and n.value.id in aliases and n.value.id not in env:
                return envs.get(aliases[n.value.id], {}).get(n.attr)
            p = ev(n.value)
            return p.parent if p is not None and n.attr == "parent" else None
        if isinstance(n, ast.Subscript) and isinstance(n.value, ast.Attribute) and n.value.attr == "parents":
            p, i = ev(n.value.value), n.slice
            if p is not None and isinstance(i, ast.Constant) and isinstance(i.value, int) and i.value < len(p.parents):
                return p.parents[i.value]
            return None
        if isinstance(n, ast.BinOp) and isinstance(n.op, ast.Div) and isinstance(n.right, ast.Constant):
            p = ev(n.left)
            return p / n.right.value if p is not None and isinstance(n.right.value, str) else None
        if isinstance(n, ast.Call):
            f = n.func
            if isinstance(f, ast.Name) and f.id == "Path" or isinstance(f, ast.Attribute) and f.attr == "Path":
                return ev(n.args[0]) if len(n.args) == 1 else None
            if isinstance(f, ast.Attribute) and f.attr in ("resolve", "absolute"):
                return ev(f.value)
            if isinstance(f, ast.Attribute) and f.attr in ("with_name", "joinpath") and n.args:
                p, lits = ev(f.value), [a.value for a in n.args if isinstance(a, ast.Constant)]
                if p is None or len(lits) != len(n.args):
                    return None
                return p.with_name(lits[0]) if f.attr == "with_name" else p.joinpath(*lits)
        return None

    assigns = sorted((n for n in ast.walk(tree) if isinstance(n, (ast.Assign, ast.AnnAssign)) and n.value is not None),
                     key=lambda n: n.lineno)
    for a in assigns:
        targets = a.targets if isinstance(a, ast.Assign) else [a.target]
        if (v := ev(a.value)) is not None:
            for t in targets:
                if isinstance(t, ast.Name):
                    env[t.id] = v
    if record:
        parents = {c: p for p in ast.walk(tree) for c in ast.iter_child_nodes(p)}
        for n in ast.walk(tree):
            joins = isinstance(n, ast.BinOp) and isinstance(n.op, ast.Div) or (
                isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute) and n.func.attr in ("with_name", "joinpath"))
            if not joins or (p := ev(n)) is None or p == file:
                continue
            up = parents.get(n)
            outer = isinstance(up, ast.BinOp) and isinstance(up.op, ast.Div) and ev(up) is not None
            if not outer:
                readers.append((p.resolve(), mod))
    return env


def migration_tables(path: Path) -> set[str]:
    tables: set[str] = set()
    for n in ast.walk(ast.parse(path.read_text())):
        if not (isinstance(n, ast.Call) and isinstance(n.func, ast.Attribute)
                and isinstance(n.func.value, ast.Name) and n.func.value.id in ("op", "batch_op")):
            continue
        verb = n.func.attr
        for kw in n.keywords:
            if kw.arg in ("table_name", "source_table", "referent_table") and isinstance(kw.value, ast.Constant):
                tables.add(kw.value.value)
        i = TABLE_ARG.get(verb)
        if i is not None and len(n.args) > i and isinstance(n.args[i], ast.Constant) and isinstance(n.args[i].value, str):
            tables.add(n.args[i].value)
        if verb == "execute":
            for c in ast.walk(n):
                if isinstance(c, ast.Constant) and isinstance(c.value, str):
                    tables |= {t.lower() for t in SQL_TABLE.findall(c.value)}
    return tables


def run_testmon(repo: Path, datafile: Path) -> tuple[str, list[str], str]:
    if not datafile.is_file():
        return "unavailable", [], f"no testmon data at {datafile}"
    env = {**os.environ, "TESTMON_DATAFILE": str(datafile)}
    env.pop("APP_TEST_FRESH_DB", None)  # collection must not build a database
    cmd = ["uv", "run", "--with", "pytest-testmon", "pytest", "-p", "testmon", "--testmon", "--testmon-forceselect", "--collect-only", "-q",
           "-p", "no:cacheprovider"]
    try:
        r = subprocess.run(cmd, cwd=repo / "backend", env=env, capture_output=True, text=True, timeout=600)
    except (subprocess.TimeoutExpired, OSError) as e:
        return "unavailable", [], f"testmon collect failed: {type(e).__name__}"
    if r.returncode not in (0, 5):
        tail = (r.stdout + r.stderr).strip().splitlines()[-3:]
        return "unavailable", [], f"testmon collect exit {r.returncode}: {' | '.join(tail)[:300]}"
    picks = {m.group(1) for line in r.stdout.splitlines() if (m := re.match(r"(tests/\S+?\.py)(?:::|: \d+)", line))}
    return "ok", sorted(picks), f"{len(picks)} test files picked"


def run_vitest(repo: Path, base: str) -> tuple[bool, list[str], str]:
    if not (repo / "web/node_modules").is_dir():
        return False, [], "web/node_modules missing"
    cmd = ["pnpm", "exec", "vitest", "list", "--changed", base, "--filesOnly"]
    try:
        r = subprocess.run(cmd, cwd=repo / "web", capture_output=True, text=True, timeout=600)
    except (subprocess.TimeoutExpired, OSError) as e:
        return False, [], f"vitest list failed: {type(e).__name__}"
    if r.returncode != 0:
        return False, [], f"vitest list exit {r.returncode}"
    files = set()
    for line in r.stdout.splitlines():
        s = line.strip()
        if re.search(r"\.test\.tsx?$", s):
            p = Path(s) if Path(s).is_absolute() else repo / "web" / s
            files.add(str(p.resolve().relative_to(repo.resolve())))
    return True, sorted(files), f"{len(files)} files"


def expand(repo: Path, globs: list[str], backend_tests: list[str]) -> list[tuple[str, str]]:
    """Test globs -> (runner, id). Backend ids are relative to backend/; web ids stay repo-relative."""
    out = []
    web_tests = [str(p.relative_to(repo)) for d in ("web/app", "packages/blocks/src")
                 for p in (repo / d).rglob("*.test.ts*") if "node_modules" not in p.parts]
    for g in globs:
        for f in backend_tests:
            if glob_re(g).match(f):
                out.append(("pytest", f.removeprefix("backend/")))
        for f in web_tests:
            if glob_re(g).match(f):
                out.append(("vitest", f))
    return out


def select(repo: Path, base: str, cfg: dict, datafile: Path, use_testmon: bool, use_vitest: bool) -> dict:
    sel, unmapped, full = Selection(), [], {"backend": False, "web": False}
    changed = changed_files(repo, base)
    be = Backend(repo)
    py_changed = any(f.startswith("backend/") and f.endswith(".py") for f in changed)
    tm_status, tm_picks, tm_note = ("not-needed", [], "no backend .py changed") if not py_changed else (
        run_testmon(repo, datafile) if use_testmon else ("unavailable", [], "--no-testmon"))
    if len(tm_picks) >= 0.9 * len(be.test_files):
        tm_note += f" of {len(be.test_files)}: cold data (another tree or env), so nearly the full suite"
    for tid in tm_picks:
        sel.add("pytest", tid, "must", "testmon", "testmon: its recorded code changed")
    web_changed = any(f.startswith(("web/", "packages/")) for f in changed)
    vt_ok, vt_files, vt_note = run_vitest(repo, base) if web_changed and use_vitest else (False, [], "not run")
    for f in vt_files:
        sel.add("vitest", f, "must", "vitest-changed", "vitest --changed: imports a changed file")
    if any(f.startswith("backend/") for f in changed):
        for f in be.test_files:
            if f.startswith("backend/tests/laws/"):
                sel.add("pytest", f.removeprefix("backend/"), "must", "sentinel", "law: runs on any backend change")
    blocks_tests = [str(p.relative_to(repo)) for p in (repo / "packages/blocks/src").rglob("*.test.ts*")]
    for f in changed:
        claimed = False
        for side in ("backend", "web"):
            if matches(f, cfg.get("full", {}).get(side, [])):
                full[side], claimed = True, True
        for edge in cfg.get("edge", []):
            if glob_re(edge["glob"]).match(f):
                claimed = True
                for runner, tid in expand(repo, edge["tests"], be.test_files):
                    sel.add(runner, tid, edge.get("tier", "must"), "config", f"{edge['reason']} ({f})")
        exists = (repo / f).is_file()
        if f.startswith("backend/") and f.endswith(".py"):
            mod = be.mod_of.get(f)
            if f in be.test_files_set:
                sel.add("pytest", f.removeprefix("backend/"), "must", "changed", "the test itself changed")
                claimed = True
            if Path(f).name == "conftest.py":
                d = str(Path(f).parent) + "/"
                for t in be.test_files:
                    if t.startswith(d):
                        sel.add("pytest", t.removeprefix("backend/"), "must", "conftest", f"under changed {f}")
                claimed = True
            if f.startswith(MIGRATIONS) and exists:
                claimed = True
                for table in sorted(migration_tables(repo / f)):
                    model = be.tables.get(table)
                    if model is None:
                        for t in be.test_files:
                            if t.startswith("backend/tests/integration/"):
                                sel.add("pytest", t.removeprefix("backend/"), "may", "migration",
                                        f"{Path(f).name} touches table {table}, no model found")
                    else:
                        be.tests_of(be.mod_of[model], sel, "migration",
                                    f"{model.removeprefix('backend/')} (table {table} in {Path(f).name})")
            if mod and be.tests_of(mod, sel, "direct-import", f.removeprefix("backend/")):
                claimed = True
            if tm_status == "ok":
                claimed = True  # testmon tracks every .py it ever traced
        elif exists and not f.endswith(".py") and f.startswith("backend/"):
            for reader in be.readers_of(f):
                claimed = True
                if tid := be.test_id(reader):
                    sel.add("pytest", tid, "must", "asset", f"reads {f.removeprefix('backend/')}")
                else:
                    be.tests_of(reader, sel, "asset", f"{be.file_of[reader].removeprefix('backend/')}, "
                                f"which reads {f.removeprefix('backend/')}")
        if f.startswith("packages/blocks/"):
            claimed = True
            for t in blocks_tests:
                sel.add("vitest", t, "must", "blocks", f"packages/blocks changed ({f})")
        if f.startswith("web/app/") and re.search(r"\.(ts|tsx|css)$", f) and vt_ok:
            claimed = True
        if f.startswith("web/app/") and f.endswith((".test.ts", ".test.tsx")) and exists:
            sel.add("vitest", f, "must", "changed", "the test itself changed")
            claimed = True
        if not claimed and not matches(f, cfg.get("ignore", {}).get("globs", [])):
            unmapped.append(f)
    return {"base": base, "head": git(repo, "rev-parse", "HEAD").strip(), "changed": len(changed),
            "fullSuite": full, "unmapped": unmapped, "testmon": tm_status, "testmonNote": tm_note,
            "vitest": vt_note, "pytestRoot": "backend", "tests": sel.out()}


def resolve(side: str, cand: dict, selection: dict | None) -> list[str] | None:
    """The ids one side runs after the agent's drops, or None for the full suite."""
    sides = {"backend": ("backend/",), "web": ("web/", "packages/"), "blocks": ("web/", "packages/")}
    fs = cand["fullSuite"]["backend" if side == "backend" else "web"]
    if fs or any(u.startswith(sides[side]) or not u.startswith(("backend/", "web/", "packages/")) for u in cand["unmapped"]):
        return None
    drops = {d["id"] for d in (selection or {}).get("drop", []) if d.get("why", "").strip()}
    keep = [t for t in cand["tests"] if t["tier"] == "must" or t["id"] not in drops]
    if side == "backend":
        return [t["id"] for t in keep if t["runner"] == "pytest"]
    pre = "web/" if side == "web" else "packages/blocks/"
    return [t["id"].removeprefix(pre) for t in keep if t["runner"] == "vitest" and t["id"].startswith(pre)]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--repo", type=Path)
    ap.add_argument("--base")
    ap.add_argument("--json", type=Path)
    ap.add_argument("--config", type=Path, default=HERE / "select_tests.toml")
    ap.add_argument("--testmon-datafile", type=Path)
    ap.add_argument("--no-testmon", action="store_true")
    ap.add_argument("--no-vitest", action="store_true")
    ap.add_argument("--resolve", choices=["backend", "web", "blocks"])
    ap.add_argument("--candidates", type=Path)
    ap.add_argument("--selection", type=Path)
    a = ap.parse_args()
    if a.resolve:
        sel = json.loads(a.selection.read_text()) if a.selection and a.selection.is_file() else None
        ids = resolve(a.resolve, json.loads(a.candidates.read_text()), sel)
        if ids is None or ids:
            print("FULL" if ids is None else "\n".join(ids))
        return 0
    if not a.repo or not a.base:
        ap.error("--repo and --base are required")
    repo = Path(os.path.realpath(a.repo))
    tm = a.testmon_datafile or Path.home() / ".cache/gates-testmon" / (hashlib.sha1(str(repo).encode()).hexdigest()[:12] + ".db")
    out = select(repo, a.base, tomllib.loads(a.config.read_text()), tm, not a.no_testmon, not a.no_vitest)
    text = json.dumps(out, indent=1)
    if a.json:
        a.json.write_text(text + "\n")
        tiers = defaultdict(int)
        for t in out["tests"]:
            tiers[f"{t['runner']}:{t['tier']}"] += 1
        print(f"select_tests: {dict(tiers)} unmapped={len(out['unmapped'])} fullSuite={out['fullSuite']} "
              f"testmon={out['testmon']} -> {a.json}", file=sys.stderr)
    else:
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
