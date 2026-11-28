import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from .. import models as m
from ..deps import Ctx, ctx
from ..errors import not_found
from ..util import paginate, row

router = APIRouter(prefix="/api/v1/workspaces/{slug}/alerts", tags=["alerts"])


def scoped(c):
    return select(m.Alert).where(m.Alert.workspace_id == c.wid, m.Alert.user_id == c.user.id,
                                 m.Alert.dismissed_at.is_(None))


@router.get("/summary")
def summary(c: Ctx = Depends(ctx)):
    count = c.db.scalar(select(func.count()).select_from(scoped(c).where(m.Alert.read_at.is_(None)).subquery()))
    return {"data": {"unread": count or 0}}


@router.get("")
def alerts(state: str = Query("all", pattern="^(all|unread)$"), cursor: str | None = None,
           limit: int = Query(25, ge=1, le=100), c: Ctx = Depends(ctx)):
    stmt = scoped(c)
    if state == "unread":
        stmt = stmt.where(m.Alert.read_at.is_(None))
    items, meta = paginate(c.db, stmt.order_by(m.Alert.created_at.desc(), m.Alert.id), cursor, limit)
    return {"data": [row(a, "title", "body", "severity", "type", "read_at", "created_at") for a in items], "meta": meta}


@router.post("/{alert_id}/read")
def mark_read(alert_id: uuid.UUID, c: Ctx = Depends(ctx)):
    alert = c.db.scalar(scoped(c).where(m.Alert.id == alert_id))
    if not alert:
        raise not_found("Alert")
    if not alert.read_at:
        alert.read_at = datetime.now(timezone.utc)
        c.db.commit()
    return {"data": row(alert, "read_at")}
