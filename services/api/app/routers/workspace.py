from fastapi import APIRouter, Depends, Query
from sqlalchemy import or_, select

from .. import models as m
from ..deps import Ctx, ctx

router = APIRouter(prefix="/api/v1/workspaces/{slug}", tags=["workspace"])


@router.get("")
def workspace(c: Ctx = Depends(ctx)):
    return {"data": {"id": str(c.wid), "name": c.ws.name, "slug": c.ws.slug,
                     "mode": c.ws.mode, "role": c.role}}


@router.get("/search")
def search(q: str = Query(min_length=2, max_length=100), limit: int = Query(8, ge=1, le=25), c: Ctx = Depends(ctx)):
    # Escape SQL wildcards: searching for '%' should not match the entire workspace.
    pattern = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
    editions = c.db.execute(select(m.Edition, m.Event.name).join(m.Event, m.Event.id == m.Edition.event_id)
        .where(m.Edition.workspace_id == c.wid, m.Edition.published.is_(True),
               or_(m.Event.name.ilike(pattern, escape="\\"), m.Edition.city.ilike(pattern, escape="\\")))
        .order_by(m.Event.name, m.Edition.id).limit(limit)).all()
    hits = [{"id": str(ed.id), "type": "event", "title": name, "subtitle": ed.city,
             "href": f"/events/{ed.id}"} for ed, name in editions]
    if len(hits) < limit:
        organisers = c.db.scalars(select(m.Organiser).where(m.Organiser.workspace_id == c.wid,
            m.Organiser.is_competitor.is_(True), m.Organiser.name.ilike(pattern, escape="\\"))
            .order_by(m.Organiser.name, m.Organiser.id).limit(limit - len(hits)))
        hits.extend({"id": str(o.id), "type": "organiser", "title": o.name,
                     "subtitle": o.hq_country, "href": f"/competitors?focus={o.id}"} for o in organisers)
    return {"data": hits}
