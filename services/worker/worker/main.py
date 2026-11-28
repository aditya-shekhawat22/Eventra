"""Run supported durable jobs. Unsupported job types remain queued for their handlers."""
import logging
import signal
import threading

from app import jobs
from app import models as m
from app.db import SessionLocal
from app.services.domain import recompute_conflicts

log = logging.getLogger("eventra.worker")


def run_once() -> bool:
    with SessionLocal() as db:
        job = jobs.claim(db, kinds=["recompute_conflicts"])
        if not job:
            return False
        try:
            if job.cancel_requested:
                jobs.cancel(db, job)
                job.status, job.finished_at, job.lease_until = "cancelled", jobs.now(), None
                db.commit()
                return True
            ws = db.get(m.Workspace, job.workspace_id)
            if not ws:
                raise jobs.NonRetryable("Workspace no longer exists")
            result = recompute_conflicts(db, ws)
            jobs.succeed(db, job, result)
        except Exception as exc:
            db.rollback()
            jobs.fail(db, job, str(exc), retryable=not isinstance(exc, jobs.NonRetryable))
            log.warning("Job %s failed (%s)", job.id, type(exc).__name__)
        return True


def main():
    logging.basicConfig(level=logging.INFO)
    stop = threading.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, lambda *_: stop.set())
    log.info("Worker ready; supported jobs: recompute_conflicts")
    while not stop.is_set():
        try:
            if not run_once():
                stop.wait(2)
        except Exception:
            log.exception("Worker polling failed")
            stop.wait(5)


if __name__ == "__main__":
    main()
