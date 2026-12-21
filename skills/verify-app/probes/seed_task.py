"""Seed a SETTLED task with one ready artifact, as if an agent had made it (verify stacks only).

No model, no computer: probes that test the UI or that edits reach the next turn start from this.
Writes the task (planning -> running -> delivered), the artifact and its version, the page preview sidecar
for HTML, a plan step, and the artifact.produced + task.delivered events that harvest would journal.
Run by probes/lib.mjs seedTask() from <worktree>/backend with the run's DB and S3 env.
Args: email workspace_id kind(html|markdown) title body_file. Prints the task id and the artifact id.
"""
import asyncio, pathlib, sys, uuid

import orjson
from sqlalchemy import select

from your_app import storage
from your_app.db.base import utcnow
from your_app.db.models.actor import Actor
from your_app.db.models.artifact import Artifact
from your_app.db.models.artifact_version import ArtifactVersion
from your_app.db.models.event import TaskEvent
from your_app.db.models.plan import PlanStep
from your_app.db.models.user import User
from your_app.db.session import session_scope
from your_app.operations.tasks import create as task_create
from your_app.schemas.events import ArtifactProduced, TaskDelivered
from your_app.schemas.ids import ArtifactId, StepId, TaskId
from your_app.schemas.plan import StepState, TaskStatus
from tests.support.artifacts import deliverable


async def main(email: str, ws: str, kind: str, title: str, body: bytes) -> None:
    ext = {"html": "html", "markdown": "md"}[kind]
    slug = "".join(c if c.isalnum() else "-" for c in title.lower()).strip("-")[:40] or "artifact"
    filename = f"{slug}.{ext}"
    async with session_scope(workspace_id=uuid.UUID(ws)) as s:
        user = await s.scalar(select(User).where(User.email == email))
        actor = await s.get(Actor, user.actor_id)
        task = await task_create.create_task(s, actor, goal=f"Make {title}")
        for st in (TaskStatus.PLANNING, TaskStatus.RUNNING, TaskStatus.DELIVERED):
            task.transition(st)
        step = PlanStep(task_id=task.id, ordinal=0, title=f"Make {title}", state=StepState.DONE)
        s.add(step)
        await s.flush()
        await deliverable(s, task.id, body, kind="document", path=f"/artifacts/{filename}", title=title, step_id=step.id)
        shell = await s.scalar(select(Artifact).where(Artifact.task_id == task.id))
        version = await s.get(ArtifactVersion, shell.current_version_id)
        if kind == "html":  # what a real publish stores for a page (the reader renders from it)
            version.content_preview_sha256 = storage.put(orjson.dumps({"kind": "page", "html": body.decode()}))
        await TaskEvent.append(s, ArtifactProduced(
            seq=await task.next_seq(s), task_id=TaskId(task.id), step_id=StepId(step.id), at=utcnow(),
            artifact_id=ArtifactId(shell.id), version_id=ArtifactId(version.id), artifact_type=shell.type,
            title=shell.title, filename=filename, sha256=version.content_raw_sha256,
            bytes=version.content_raw_bytes, role="deliverable"))
        await TaskEvent.append(s, TaskDelivered(
            seq=await task.next_seq(s), task_id=TaskId(task.id), at=utcnow(),
            summary=f"Here is {title}: {filename}.", artifact_ids=[ArtifactId(shell.id)]))
        await s.commit()
        print(orjson.dumps({"task_id": str(task.id), "artifact_id": str(shell.id)}).decode())


asyncio.run(main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], pathlib.Path(sys.argv[5]).read_bytes()))
