from datetime import date, timedelta

from fastapi import APIRouter, Depends
from sqlalchemy import func, select

from .. import models as m
from ..deps import Ctx, ctx
from ..services.domain import edition_query, edition_view

router = APIRouter(prefix="/api/v1/workspaces/{slug}/dashboard", tags=["dashboard"])


@router.get("")
def dashboard(c: Ctx = Depends(ctx)):
    today = date.today()
    published = edition_query(c.wid).subquery()
    total = c.db.scalar(select(func.count()).select_from(published)) or 0
    countries = c.db.scalar(select(func.count(func.distinct(published.c.country)))) or 0
    competitors = c.db.scalar(select(func.count()).select_from(m.Organiser).where(
        m.Organiser.workspace_id == c.wid, m.Organiser.is_competitor.is_(True), m.Organiser.status == "active")) or 0
    unread = c.db.scalar(select(func.count()).select_from(m.Alert).where(m.Alert.workspace_id == c.wid,
        m.Alert.user_id == c.user.id, m.Alert.read_at.is_(None), m.Alert.dismissed_at.is_(None))) or 0
    upcoming = c.db.scalars(edition_query(c.wid).where(m.Edition.start_date >= today,
        m.Edition.status == "SCHEDULED").order_by(m.Edition.start_date, m.Edition.id).limit(6)).all()
    quarter = c.db.scalar(select(func.count()).select_from(published).where(
        published.c.start_date >= today, published.c.start_date <= today + timedelta(days=90),
        published.c.status == "SCHEDULED")) or 0
    by_country = c.db.execute(select(published.c.country, func.count()).where(published.c.country.is_not(None))
        .group_by(published.c.country).order_by(func.count().desc(), published.c.country)).all()
    month = func.to_char(published.c.start_date, "YYYY-MM")
    by_month = c.db.execute(select(month, func.count()).where(published.c.start_date.is_not(None))
        .group_by(month).order_by(month)).all()
    return {"data": {"total_editions": total, "countries": countries, "competitors": competitors,
        "unread_alerts": unread, "upcoming_90_days": quarter,
        "upcoming": [edition_view(c.db, ed, c.ws) for ed in upcoming],
        "by_country": [{"country": country, "editions": n} for country, n in by_country],
        "by_month": [{"month": label, "editions": n} for label, n in by_month]}}
