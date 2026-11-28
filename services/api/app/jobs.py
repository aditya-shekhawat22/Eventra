"""PostgreSQL durable job queue: SKIP LOCKED claiming, leases, heartbeats, retries with
exponential backoff, cancellation and idempotency keys."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import or_, select, update
from sqlalchemy.orm import Session

from . import models as m

LEASE_SECONDS = 120


def now() -> datetime:
    return datetime.now(timezone.utc)


def enqueue(db: Session, workspace_id: uuid.UUID, kind: str, payload: dict, *, created_by=None,
            idempotency_key: str | None = None, max_attempts: int = 3, run_after: datetime | None = None) -> m.Job:
    if idempotency_key:
        existing = db.scalar(select(m.Job).where(m.Job.workspace_id == workspace_id, m.Job.kind == kind,
                                                 m.Job.idempotency_key == idempotency_key))
        if existing:
            return existing
    j = m.Job(workspace_id=workspace_id, kind=kind, payload=payload, created_by=created_by,
              idempotency_key=idempotency_key, max_attempts=max_attempts, run_after=run_after or now())
    db.add(j)
    db.flush()
    return j


def claim(db: Session, kinds: list[str] | None = None) -> m.Job | None:
    """Claim one runnable job. Expired leases (crashed workers) are reclaimed."""
    t = now()
    q = (select(m.Job)
         .where(or_(m.Job.status == "queued", (m.Job.status == "running") & (m.Job.lease_until < t)))
         .where(m.Job.run_after <= t)
         .order_by(m.Job.run_after)
         .limit(1)
         .with_for_update(skip_locked=True))
    if kinds:
        q = q.where(m.Job.kind.in_(kinds))
    j = db.scalar(q)
    if not j:
        return None
    j.status = "running"
    j.attempts += 1
    j.lease_until = t + timedelta(seconds=LEASE_SECONDS)
    j.heartbeat_at = t
    db.commit()
    return j


def heartbeat(db: Session, job_id: uuid.UUID, progress: float | None = None) -> bool:
    """Extend the lease; returns False when cancellation was requested."""
    vals = {"lease_until": now() + timedelta(seconds=LEASE_SECONDS), "heartbeat_at": now()}
    if progress is not None:
        vals["progress"] = max(0.0, min(1.0, progress))
    db.execute(update(m.Job).where(m.Job.id == job_id).values(**vals))
    db.commit()
    return not bool(db.scalar(select(m.Job.cancel_requested).where(m.Job.id == job_id)))


def succeed(db: Session, j: m.Job, result: dict | None = None):
    j.status, j.progress, j.result, j.finished_at, j.lease_until, j.error = "succeeded", 1.0, result or {}, now(), None, None
    db.commit()


def fail(db: Session, j: m.Job, error: str, retryable: bool = True):
    from .security import redact

    j.error = redact(error)[:2000]
    j.lease_until = None
    if retryable and j.attempts < j.max_attempts:
        j.status = "queued"
        j.run_after = now() + timedelta(seconds=min(300, 2 ** j.attempts * 5))
    else:
        j.status = "failed"
        j.finished_at = now()
    db.commit()


def cancel(db: Session, j: m.Job):
    j.cancel_requested = True
    if j.status == "queued":
        j.status, j.finished_at = "cancelled", now()
    db.commit()


class Cancelled(Exception):
    pass


class NonRetryable(Exception):
    pass


def job_view(j: m.Job) -> dict:
    return {"id": str(j.id), "kind": j.kind, "status": j.status, "progress": j.progress, "attempts": j.attempts,
            "max_attempts": j.max_attempts, "error": j.error, "result": j.result,
            "retry_eligible": j.status == "failed", "cancel_requested": j.cancel_requested,
            "created_at": j.created_at.isoformat() if j.created_at else None,
            "finished_at": j.finished_at.isoformat() if j.finished_at else None,
            "run_after": j.run_after.isoformat() if j.run_after else None}
