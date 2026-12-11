#!/usr/bin/env python3
"""revert_check.py BASE [--repo DIR] [--only GLOB] [--limit N] [--timeout S] [--list] [--cmd TEMPLATE]

Reverts each code hunk of `git diff BASE...HEAD` on its own, runs the tests that should guard it, and restores it.
A hunk whose tests stay GREEN is not pinned by any test: it needs a row, or a one-line reason in the report.
This is not mutation testing: one revert per hunk, the PR's own tests only, nothing cached.

Tests run per hunk:
  Go repo (go.mod):     go test -count=1 ./<the hunk's package dir>/
  your-api API (.py):   cd apps/api && uv run pytest -q -x --reuse-db -p no:cacheprovider <test files the PR changed>
  your-api web (.ts/x): pnpm --dir apps/web exec vitest run <test files the PR changed under apps/web>
  --cmd overrides all: a shell template with {file} (repo-relative) and {dir} (its directory).

Needs a clean tracked tree (it edits files in place and restores each with `git checkout HEAD -- FILE`).
Go: a hunk that does not build when reverted is judged by coverage instead: UNTESTED (a statement no test runs),
covered (ran, so probably exercised, not proven), decl (no statements: types, fields, comments).
NO-BUILD: the code does not compile with that hunk reverted (new code others call); a hand check is needed.
Exit 0: every hunk is pinned. Exit 1: some survive. Exit 2: usage or a dirty tree.
"""
import argparse, fnmatch, os, re, subprocess, sys

SKIP = re.compile(r'(^|/)(docs?|migrations|locales?|testdata|__snapshots__)/|\.(md|json|ya?ml|lock|txt|svg|css)$'
                  r'|(^|/)(test_[^/]*\.py|[^/]*_test\.go|[^/]*\.(test|spec)\.tsx?)$|(^|/)tests?/')
TRIVIAL = re.compile(r'^\s*($|#|//|/\*|\*|import\b|from\s+\S+\s+import\b|package\b|"""|\'\'\')')
BUILD_BREAK = re.compile(r'\[build failed\]|\[setup failed\]|Failed to (load|transform)|SyntaxError|Cannot find module')
TEST_FILE = re.compile(r'(^|/)(test_[^/]*\.py|[^/]*_test\.go|[^/]*\.(test|spec)\.tsx?)$')


def git(repo, *args, check=True):
    return subprocess.run(['git', '-C', repo, *args], capture_output=True, text=True, check=check).stdout


def hunks(repo, base):
    """Yield (file, header_lines, hunk_lines, new_start) for each code hunk, from a zero-context diff."""
    diff = git(repo, 'diff', '-U0', '--no-color', '--no-renames', f'{base}...HEAD')
    file = header = None
    cur = None
    for line in diff.splitlines(keepends=True):
        if line.startswith('diff --git'):
            if cur: yield cur
            cur = None; header = [line]; file = None
        elif line.startswith('@@'):
            if cur: yield cur
            start = int(re.match(r'@@ -\d+(?:,\d+)? \+(\d+)', line).group(1))
            cur = (file, list(header), [line], start) if file else None
        elif cur is None and header is not None:
            header.append(line)
            if line.startswith('+++ '):
                path = line[4:].strip()
                file = None if path == '/dev/null' else path[2:]
        elif cur:
            cur[2].append(line)
    if cur: yield cur


def trivial(body):
    changed = [l[1:] for l in body[1:] if l[:1] in '+-']
    return all(TRIVIAL.match(l) for l in changed)


_RDEPS = {}


def go_rdeps(repo, d):
    """The hunk's package plus every package in the module that imports it (their tests may pin it)."""
    if not _RDEPS:
        mod = open(os.path.join(repo, 'go.mod')).read().split()[1]
        out = subprocess.run(['go', 'list', '-test', '-f', '{{.ImportPath}} {{join .Deps " "}} {{join .Imports " "}}',
                              './...'], cwd=repo, capture_output=True, text=True).stdout
        for line in out.splitlines():
            parts = line.split()
            if not parts: continue
            me = re.sub(r' \[.*', '', parts[0]).removesuffix('.test').removesuffix('_test')
            for dep in parts[1:]:
                if dep.startswith(mod):
                    _RDEPS.setdefault(dep[len(mod):].lstrip('/') or '.', set()).add(me[len(mod):].lstrip('/') or '.')
    return sorted({d} | _RDEPS.get(d, set()))


def command(repo, file, pr_tests, override, wide=True):
    d = os.path.dirname(file) or '.'
    if override:
        return override.format(file=file, dir=d)
    if os.path.exists(os.path.join(repo, 'go.mod')) and file.endswith('.go'):
        pk = go_rdeps(repo, d) if wide else [d]
        return 'go test -count=1 ' + ' '.join(f'./{x}/' for x in pk)
    if file.startswith('apps/api/') and file.endswith('.py'):
        t = [p[len('apps/api/'):] for p in pr_tests if p.startswith('apps/api/') and p.endswith('.py')]
        return t and 'cd apps/api && uv run pytest -q -x --reuse-db -p no:cacheprovider ' + ' '.join(t)
    if file.startswith('apps/web/') and re.search(r'\.tsx?$', file):
        t = [p[len('apps/web/'):] for p in pr_tests if p.startswith('apps/web/')]
        return t and 'pnpm --dir apps/web exec vitest run ' + ' '.join(t)
    return None


def go_coverage(repo, pkgs, timeout):
    """Run each package's tests once at HEAD with a cover profile; return {file: [(start, end, count)]}."""
    mod = open(os.path.join(repo, 'go.mod')).read().split()[1]
    blocks = {}
    out = os.path.join(repo, '.revert_check.cov')
    pk = ','.join(f'./{d}' for d in sorted(pkgs))
    subprocess.run(f'go test -count=1 -coverpkg={pk} -coverprofile={out} ./...', shell=True, cwd=repo,
                   capture_output=True, timeout=max(timeout, 900))
    if not os.path.exists(out): return blocks
    best = {}
    for line in open(out).read().splitlines()[1:]:
        m = re.match(r'(.+):(\d+)\.\d+,(\d+)\.\d+ \d+ (\d+)$', line)
        if m:
            key = (m.group(1).replace(mod + '/', '', 1), int(m.group(2)), int(m.group(3)))
            best[key] = max(best.get(key, 0), int(m.group(4)))
    os.remove(out)
    for (f, a, b), c in best.items():
        blocks.setdefault(f, []).append((a, b, c))
    return blocks


def covered(blocks, file, start, n):
    """'untested' if a statement block in [start, start+n) never ran, 'covered' if all ran, '' if none there."""
    hit = [c for (a, b, c) in blocks.get(file, []) if a < start + max(n, 1) and b >= start]
    if not hit: return ''
    return 'untested' if 0 in hit else 'covered'


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument('base'); ap.add_argument('--repo', default='.'); ap.add_argument('--only', default='*')
    ap.add_argument('--limit', type=int, default=0); ap.add_argument('--timeout', type=int, default=600)
    ap.add_argument('--list', action='store_true'); ap.add_argument('--cmd')
    ap.add_argument('--fast', action='store_true', help="Go: test only the hunk's own package (may over-report)")
    a = ap.parse_args()
    repo = os.path.realpath(a.repo)
    if not a.list and git(repo, 'status', '--porcelain', '--untracked-files=no').strip():
        print('revert_check: tracked files are modified; commit or stash first', file=sys.stderr); return 2
    pr_tests = [p for p in git(repo, 'diff', '--name-only', f'{a.base}...HEAD').split() if TEST_FILE.search(p)]
    todo = [h for h in hunks(repo, a.base) if not SKIP.search(h[0]) and fnmatch.fnmatch(h[0], a.only)
            and not trivial(h[2])]
    if a.limit: todo = todo[:a.limit]
    survivors = no_cmd = no_build = 0
    print(f'{len(todo)} code hunks; PR test files: {len(pr_tests)}')
    is_go = os.path.exists(os.path.join(repo, 'go.mod'))
    blocks = go_coverage(repo, {os.path.dirname(h[0]) or '.' for h in todo if h[0].endswith('.go')}, a.timeout) \
        if is_go and not a.list and not a.cmd else {}
    untested = 0
    for file, header, body, start in todo:
        cmd = command(repo, file, pr_tests, a.cmd, wide=not a.fast)
        first = next((l[1:].strip() for l in body[1:] if l[:1] == '+'), body[1][1:].strip() if len(body) > 1 else '')
        where = f'{file}:{start}'
        if not cmd:
            no_cmd += 1; print(f'NO-TEST   {where}  {first[:70]}'); continue
        if a.list:
            print(f'WOULD-RUN {where}  {cmd}'); continue
        patch = ''.join(header + body)
        r = subprocess.run(['git', '-C', repo, 'apply', '-R', '--unidiff-zero', '-'], input=patch, text=True,
                           capture_output=True)
        if r.returncode:
            print(f'SKIP      {where}  (could not revert alone: {r.stderr.strip()[:60]})'); continue
        try:
            t = subprocess.run(cmd, shell=True, cwd=repo, capture_output=True, text=True, timeout=a.timeout)
            out = t.stdout + t.stderr
            if t.returncode == 0: verdict = 'SURVIVES'
            elif BUILD_BREAK.search(out) or (cmd.startswith('cd apps/api') and t.returncode in (2, 3, 4)):
                verdict = 'NO-BUILD'
            else: verdict = 'pinned  '
        except subprocess.TimeoutExpired:
            verdict = 'TIMEOUT '
        finally:
            git(repo, 'checkout', 'HEAD', '--', file)
        if verdict == 'SURVIVES': survivors += 1
        if verdict == 'NO-BUILD':
            n = sum(1 for l in body[1:] if l[:1] == '+')
            cov = covered(blocks, file, start, n) if blocks else ''
            if cov == 'untested': verdict, untested = 'UNTESTED', untested + 1
            elif cov == 'covered': verdict = 'covered '
            elif blocks: verdict = 'decl    '
            else: no_build += 1
        print(f'{verdict}  {where}  {first[:70]}', flush=True)
    if git(repo, 'status', '--porcelain', '--untracked-files=no').strip():
        print('revert_check: WARNING tree not clean after run; inspect `git status`', file=sys.stderr); return 2
    print(f'\n{survivors} surviving hunks, {no_cmd} with no test to run: each needs a row or a one-line reason.')
    if blocks:
        print(f'{untested} new-code hunks have statements no test runs (UNTESTED): each needs a row or a reason.')
    print(f'{no_build} hunks do not build when reverted alone and have no coverage data: check those by hand.')
    return 1 if survivors or no_cmd or untested else 0


if __name__ == '__main__':
    sys.exit(main())
