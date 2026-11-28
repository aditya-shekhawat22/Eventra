import uuid

from fastapi import APIRouter, Depends, Query

from .. import models as m
from ..deps import Ctx, ctx, get_scoped
from ..errors import not_found
from ..services.domain import edition_query, edition_view
from ..util import paginate

router = APIRouter(prefix="/api/v1/workspaces/{slug}/events", tags=["events"])


@router.get("")
def events(q: str = Query("", max_length=100), country: str | None = Query(None, max_length=2),
           cursor: str | None = None, limit: int = Query(25, ge=1, le=100), c: Ctx = Depends(ctx)):
    stmt = edition_query(c.wid, {"q": q, "country": country}).order_by(m.Edition.start_date.nulls_last(), m.Edition.id)
    items, meta = paginate(c.db, stmt, cursor, limit)
    return {"data": [edition_view(c.db, ed, c.ws) for ed in items], "meta": meta}


@router.get("/{edition_id}")
def event(edition_id: uuid.UUID, c: Ctx = Depends(ctx)):
    ed = get_scoped(c, m.Edition, edition_id)
    if not ed.published:
        raise not_found("Event")
    return {"data": edition_view(c.db, ed, c.ws, detail=True)}
