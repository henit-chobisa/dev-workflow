#!/usr/bin/env python3
"""Start a spec folder: core.md and T1..TN.md from the templates. Never overwrites.

  spec_new.py <folder> --tasks N        create core.md, T1.md..TN.md (and spec-review.md)
  spec_new.py <folder> --add            add the next task file
  spec_new.py <folder> --sizes          print each file's size (a warning past 2.5 KB a task, 10 KB core; no gate)
"""
import argparse
import pathlib
import sys

TEMPLATES = pathlib.Path(__file__).resolve().parent.parent / "templates"
TASK_KB, CORE_KB = 2.5, 10


def task_files(folder):
    return sorted((p for p in folder.glob("T*.md") if p.stem[1:].isdigit()), key=lambda p: int(p.stem[1:]))


def write_task(folder, n):
    path = folder / f"T{n}.md"
    if path.exists():
        sys.exit(f"{path} exists; not overwritten")
    path.write_text((TEMPLATES / "task.md").read_text().replace("T<n>", f"T{n}", 1).replace("T1.1", f"T{n}.1"))
    print(f"created {path}")


def sizes(folder):
    for path in [folder / "core.md", *task_files(folder)]:
        if not path.exists():
            continue
        kb = path.stat().st_size / 1024
        cap = CORE_KB if path.name == "core.md" else TASK_KB
        print(f"{path.name:10} {kb:5.1f} KB{'   over ' + str(cap) + ' KB' if kb > cap else ''}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder", type=pathlib.Path)
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--tasks", type=int)
    mode.add_argument("--add", action="store_true")
    ap.add_argument("--sizes", action="store_true")
    a = ap.parse_args()
    folder = a.folder.expanduser()
    if a.tasks is not None:
        if a.tasks < 1:
            sys.exit("--tasks needs 1 or more")
        folder.mkdir(parents=True, exist_ok=True)
        core = folder / "core.md"
        if core.exists():
            sys.exit(f"{core} exists; not overwritten")
        core.write_text((TEMPLATES / "core.md").read_text())
        print(f"created {core}")
        for n in range(1, a.tasks + 1):
            write_task(folder, n)
        review = folder / "spec-review.md"
        if not review.exists():
            review.write_text("# Spec review\n")
    elif a.add:
        folder.mkdir(parents=True, exist_ok=True)
        numbers = [int(p.stem[1:]) for p in task_files(folder)]
        write_task(folder, max(numbers, default=0) + 1)
    if a.sizes or (a.tasks is None and not a.add):
        sizes(folder)


if __name__ == "__main__":
    main()
