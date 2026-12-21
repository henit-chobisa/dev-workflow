"""Boot one computerd computer with the run's template and class, run `echo ok`, delete it.

Run by launch.sh after the config is loaded (never prints the key). Exit 0 = a computer booted and
answered; exit 1 = it did not, with one line saying where it stopped. Two tries, 90 s each.
Usage: .venv/bin/python -I computer-check.py
"""
import asyncio, os, sys, time, uuid

from computerd import Computerd  # the SDK the worker itself uses (ai/frames/computerd_driver.py)

URL = os.environ.get("PRISMOID_WORKER_COMPUTERD_URL", "")
KEY = os.environ.get("PRISMOID_WORKER_COMPUTERD_API_KEY", "")
TEMPLATE = os.environ.get("PRISMOID_WORKER_COMPUTERD_TEMPLATE", "your-app")
CLASS = os.environ.get("PRISMOID_WORKER_COMPUTERD_CLASS", "c2.4g")


async def once(n: int) -> str | None:
    cd, made, t0 = Computerd(URL, KEY), None, time.time()
    try:
        made = await cd.computers.create(TEMPLATE, class_=CLASS, metadata={"verify": "computer-check"},
                                         idempotency_key=f"verify-check-{uuid.uuid4().hex}", timeout_s=90.0)
        if made.status != "ready":
            return f"create gave status {made.status} ({getattr(made, 'reason', '')}) after {time.time()-t0:.0f}s"
        done = await cd.computer(made.id).exec(["/bin/bash", "-c", "echo ok"], timeout_s=30.0)
        out = (getattr(done, "stdout", b"") or b"")
        out = out.decode() if isinstance(out, bytes) else str(out)
        if "ok" not in out:
            return f"booted but exec did not answer ok (exit {getattr(done, 'exit_code', '?')})"
        print(f"computer-check: {TEMPLATE}/{CLASS} booted and answered in {time.time()-t0:.0f}s (try {n})")
        return None
    except Exception as err:  # the check reports, never raises
        return f"{type(err).__name__}: {str(err)[:200]} after {time.time()-t0:.0f}s"
    finally:
        if made is not None:
            try:
                await cd.computers.delete(made.id, missing_ok=True)
            except Exception:
                pass


async def main() -> int:
    if not URL or not KEY:
        print("computer-check: PRISMOID_WORKER_COMPUTERD_URL or _API_KEY is not set", file=sys.stderr)
        return 1
    for n in (1, 2):
        why = await once(n)
        if why is None:
            return 0
        print(f"computer-check try {n}: template {TEMPLATE}, class {CLASS}: {why}", file=sys.stderr)
    print("computer-check: computerd cannot start a computer; HTML/page tasks will hang. Stop here and tell the "
          "Lead; do not run cases. See GOTCHAS.md.", file=sys.stderr)
    return 1


sys.exit(asyncio.run(main()))
