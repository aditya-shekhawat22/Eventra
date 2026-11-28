from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select

from .. import models as m
from ..deps import Ctx, ctx
from ..util import row

router = APIRouter(prefix="/api/v1/workspaces/{slug}/organisers", tags=["organisers"])


@router.get("")
def organisers(limit: int = Query(100, ge=1, le=100), c: Ctx = Depends(ctx)):
    counts = (select(m.Event.organiser_id, func.count(m.Edition.id).label("editions"))
              .join(m.Edition, m.Edition.event_id == m.Event.id)
              .where(m.Event.workspace_id == c.wid, m.Edition.workspace_id == c.wid, m.Edition.published.is_(True))
              .group_by(m.Event.organiser_id).subquery())
    data = c.db.execute(select(m.Organiser, counts.c.editions).outerjoin(counts, counts.c.organiser_id == m.Organiser.id)
        .where(m.Organiser.workspace_id == c.wid, m.Organiser.is_competitor.is_(True))
        .order_by(m.Organiser.name, m.Organiser.id).limit(limit)).all()
    return {"data": [row(o, "name", "hq_country", "description", "status", "synthetic", editions=n or 0) for o, n in data]}
