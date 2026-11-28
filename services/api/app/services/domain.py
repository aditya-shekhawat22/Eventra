"""Event domain services: edition filters/serialisation, review application, change detection,
conflict recomputation and watchlist -> alert fan-out."""
from __future__ import annotations

import uuid
from datetime import date, datetime, timezone

from sqlalchemy import and_, func, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from .. import models as m
from ..util import jsonable
from .conflict_logic import EdLite, evaluate
from .normalize import fingerprint

MATERIAL_FIELDS = ("start_date", "end_date", "venue_id", "city", "country", "status", "organiser_id")
STATUSES = ("SCHEDULED", "POSTPONED", "CANCELLED", "COMPLETED", "UNKNOWN")


def utcnow():
    return datetime.now(timezone.utc)


def stale_days(ws: m.Workspace) -> int:
    return int((ws.settings or {}).get("stale_threshold_days", 90))


def freshness(ed: m.Edition, ws: m.Workspace) -> str:
    if ed.synthetic:
        return "synthetic"
    if not ed.last_verified_at:
        return "unverified"
    if (utcnow() - ed.last_verified_at).days > stale_days(ws):
        return "stale"
    return "fresh"


def _as_list(v):
    if v is None or v == "":
        return []
    if isinstance(v, (list, tuple)):
        return [x for x in v if x not in (None, "")]
    return [x for x in str(v).split(",") if x]


def edition_query(wid: uuid.UUID, f: dict | None = None, published_only: bool = True):
    """Shared filter builder used by events, dashboard, analytics, map and exports so their
    numbers reconcile."""
    f = f or {}
    stmt = (select(m.Edition)
            .join(m.Event, m.Event.id == m.Edition.event_id)
            .where(m.Edition.workspace_id == wid))
    if published_only:
        stmt = stmt.where(m.Edition.published.is_(True))
    if q := (f.get("q") or "").strip():
        like = f"%{q[:100]}%"
        stmt = stmt.where(or_(m.Event.name.ilike(like), m.Edition.city.ilike(like), m.Edition.edition_label.ilike(like)))
    if v := _as_list(f.get("sector_id")):
        stmt = stmt.where(m.Event.sector_id.in_([uuid.UUID(str(x)) for x in v]))
    if v := _as_list(f.get("country")):
        stmt = stmt.where(m.Edition.country.in_([str(x).upper()[:2] for x in v]))
    if v := _as_list(f.get("organiser_id")):
        stmt = stmt.where(m.Event.organiser_id.in_([uuid.UUID(str(x)) for x in v]))
    if v := _as_list(f.get("status")):
        stmt = stmt.where(m.Edition.status.in_([s.upper() for s in v]))
    if v := _as_list(f.get("verification")):
        stmt = stmt.where(m.Edition.verification_status.in_([s.upper() for s in v]))
    if v := f.get("city"):
        stmt = stmt.where(func.lower(m.Edition.city) == str(v).lower())
    if v := f.get("date_from"):
        stmt = stmt.where(m.Edition.end_date >= _d(v))
    if v := f.get("date_to"):
        stmt = stmt.where(m.Edition.start_date <= _d(v))
    if v := f.get("year"):
        stmt = stmt.where(func.extract("year", m.Edition.start_date) == int(v))
    return stmt


def _d(v) -> date:
    return v if isinstance(v, date) else date.fromisoformat(str(v)[:10])


def edition_view(db: Session, ed: m.Edition, ws: m.Workspace, detail: bool = False) -> dict:
    ev = db.get(m.Event, ed.event_id)
    org = db.get(m.Organiser, ev.organiser_id) if ev and ev.organiser_id else None
    sec = db.get(m.Sector, ev.sector_id) if ev and ev.sector_id else None
    ven = db.get(m.Venue, ed.venue_id) if ed.venue_id else None
    d = {
        "id": str(ed.id), "event_id": str(ed.event_id), "event_name": ev.name if ev else None,
        "edition_label": ed.edition_label,
        "start_date": jsonable(ed.start_date), "end_date": jsonable(ed.end_date), "timezone": ed.timezone,
        "country": ed.country, "city": ed.city, "status": ed.status, "verification_status": ed.verification_status,
        "published": ed.published, "synthetic": ed.synthetic, "freshness": freshness(ed, ws),
        "last_checked_at": jsonable(ed.last_checked_at), "last_verified_at": jsonable(ed.last_verified_at),
        "organiser": {"id": str(org.id), "name": org.name} if org else None,
        "sector": {"id": str(sec.id), "name": sec.name} if sec else None,
        "venue": {"id": str(ven.id), "name": ven.name, "city": ven.city, "country": ven.country} if ven else None,
        "source_url": ed.source_url, "version": ed.version,
    }
    if detail:
        metrics = db.scalars(select(m.Metric).where(m.Metric.edition_id == ed.id).order_by(m.Metric.metric_key)).all()
        d["metrics"] = [{"id": str(x.id), "metric_key": x.metric_key, "value": jsonable(x.value), "unit": x.unit,
                         "definition": x.definition, "period": x.period,
                         "evidence_id": str(x.evidence_id) if x.evidence_id else None} for x in metrics]
        parts = db.scalars(select(m.EditionParticipant).where(m.EditionParticipant.edition_id == ed.id).order_by(m.EditionParticipant.name)).all()
        d["participants"] = [{"name": p.name, "role": p.role} for p in parts]
        hist = db.scalars(select(m.Change).where(m.Change.entity_type == "edition", m.Change.entity_id == ed.id)
                          .order_by(m.Change.created_at.desc())).all()
        d["history"] = [change_view(c) for c in hist]
        ev_ids = {x.evidence_id for x in metrics if x.evidence_id} | {c.evidence_id for c in hist if c.evidence_id}
        evs = db.scalars(select(m.Evidence).where(m.Evidence.id.in_(ev_ids))).all() if ev_ids else []
        d["evidence"] = [evidence_view(e) for e in evs]
        d["description"] = ev.description if ev else None
        d["canonical_url"] = ev.canonical_url if ev else None
        others = db.scalars(select(m.Edition).where(m.Edition.event_id == ed.event_id, m.Edition.id != ed.id)
                            .order_by(m.Edition.start_date)).all()
        d["other_editions"] = [{"id": str(o.id), "edition_label": o.edition_label, "start_date": jsonable(o.start_date),
                                "status": o.status} for o in others]
    return d


def evidence_view(e: m.Evidence) -> dict:
    return {"id": str(e.id), "url": e.url, "title": e.title, "observed_at": jsonable(e.observed_at),
            "excerpt": e.excerpt, "verification_status": e.verification_status, "synthetic": e.synthetic,
            "source_id": str(e.source_id) if e.source_id else None}


def change_view(c: m.Change) -> dict:
    return {"id": str(c.id), "entity_type": c.entity_type, "entity_id": str(c.entity_id), "field_name": c.field_name,
            "before": (c.before_json or {}).get("v"), "after": (c.after_json or {}).get("v"),
            "evidence_id": str(c.evidence_id) if c.evidence_id else None, "material": c.material,
            "detected_at": jsonable(c.created_at)}


# ------------------------------------------------------------------ changes
def record_change(db: Session, ws_id, edition: m.Edition, field: str, old, new, evidence_id, observation_key: str) -> m.Change | None:
    """Persist a change unless this exact observation was already recorded (replay-safe)."""
    fp = fingerprint("edition", str(edition.id), field, jsonable(old), jsonable(new), observation_key)
    stmt = (pg_insert(m.Change).values(id=uuid.uuid4(), workspace_id=ws_id, entity_type="edition", entity_id=edition.id,
                                       field_name=field, before_json={"v": jsonable(old)}, after_json={"v": jsonable(new)},
                                       evidence_id=evidence_id, material=field in MATERIAL_FIELDS, fingerprint=fp,
                                       created_at=utcnow(), updated_at=utcnow())
            .on_conflict_do_nothing(index_elements=["workspace_id", "fingerprint"]).returning(m.Change.id))
    cid = db.scalar(stmt)
    return db.get(m.Change, cid) if cid else None


def apply_edition_changes(db: Session, ws: m.Workspace, ed: m.Edition, changes: dict, evidence_id, observation_key: str,
                          actor_id=None) -> list[m.Change]:
    created = []
    for field, new in changes.items():
        if field == "organiser_id":
            ev = db.get(m.Event, ed.event_id)
            old = ev.organiser_id
            new_v = uuid.UUID(str(new)) if new else None
            if old == new_v:
                continue
            ev.organiser_id = new_v
        else:
            if field not in ("start_date", "end_date", "venue_id", "city", "country", "status", "timezone", "edition_label", "source_url"):
                continue
            old = getattr(ed, field)
            new_v = _d(new) if field in ("start_date", "end_date") and new else new
            if field == "venue_id" and new_v:
                new_v = uuid.UUID(str(new_v))
            if old == new_v:
                continue
            setattr(ed, field, new_v)
        c = record_change(db, ws.id, ed, field, old, new_v, evidence_id, observation_key)
        if c:
            created.append(c)
    if created:
        ed.version += 1
        ed.last_verified_at = utcnow()
        ed.verification_status = "VERIFIED"
    db.flush()
    for c in created:
        if c.material:
            fan_out_change_alert(db, ws, ed, c)
    recompute_conflicts(db, ws, edition_ids=[ed.id])
    return created


# ------------------------------------------------------------------ watchlists & alerts
def watchlist_matches(wl: m.Watchlist, *, organiser_id=None, sector_id=None, country=None, event_id=None, edition_id=None) -> bool:
    """AND between criteria categories, OR within a category; empty category = unrestricted."""
    f = wl.filters_json or {}
    checks = [("organiser_ids", organiser_id), ("sector_ids", sector_id), ("countries", country), ("event_ids", event_id)]
    any_criteria = False
    for key, val in checks:
        allowed = [str(x).upper() if key == "countries" else str(x) for x in (f.get(key) or [])]
        if not allowed:
            continue
        any_criteria = True
        v = (str(val).upper() if key == "countries" else str(val)) if val is not None else None
        if v not in allowed:
            return False
    return True if any_criteria or f.get("match_all") else False


def _recipients(db: Session, ws_id, wl: m.Watchlist) -> list[uuid.UUID]:
    if not wl.shared:
        return [wl.owner_id]
    return list(db.scalars(select(m.Membership.user_id).where(m.Membership.workspace_id == ws_id)))


def _insert_alert(db: Session, ws_id, user_id, wl, **vals) -> bool:
    stmt = (pg_insert(m.Alert).values(id=uuid.uuid4(), workspace_id=ws_id, user_id=user_id, watchlist_id=wl.id,
                                      created_at=utcnow(), updated_at=utcnow(), **vals)
            .on_conflict_do_nothing(index_elements=["workspace_id", "user_id", "dedup_key"]).returning(m.Alert.id))
    return db.scalar(stmt) is not None


def _ed_attrs(db: Session, ed: m.Edition) -> dict:
    ev = db.get(m.Event, ed.event_id)
    return {"organiser_id": ev.organiser_id, "sector_id": ev.sector_id, "country": ed.country, "event_id": ev.id}


def fan_out_change_alert(db: Session, ws: m.Workspace, ed: m.Edition, c: m.Change) -> int:
    attrs = _ed_attrs(db, ed)
    ev = db.get(m.Event, ed.event_id)
    n = 0
    sev = "high" if c.field_name in ("start_date", "end_date", "status") else "medium"
    for wl in db.scalars(select(m.Watchlist).where(m.Watchlist.workspace_id == ws.id)):
        if not watchlist_matches(wl, **attrs):
            continue
        for uid in _recipients(db, ws.id, wl):
            n += _insert_alert(db, ws.id, uid, wl, change_id=c.id, type="change", severity=sev,
                               title=f"{ev.name} {ed.edition_label}: {c.field_name.replace('_', ' ')} changed",
                               body=f"{(c.before_json or {}).get('v')} → {(c.after_json or {}).get('v')}",
                               dedup_key=f"{ws.id}:{wl.id}:chg:{c.fingerprint[:48]}")
    return n


def fan_out_conflict_alert(db: Session, ws: m.Workspace, cf: m.Conflict) -> int:
    a, b = db.get(m.Edition, cf.edition_a), db.get(m.Edition, cf.edition_b)
    ea, eb = db.get(m.Event, a.event_id), db.get(m.Event, b.event_id)
    n = 0
    for wl in db.scalars(select(m.Watchlist).where(m.Watchlist.workspace_id == ws.id)):
        if not (watchlist_matches(wl, **_ed_attrs(db, a)) or watchlist_matches(wl, **_ed_attrs(db, b))):
            continue
        for uid in _recipients(db, ws.id, wl):
            n += _insert_alert(db, ws.id, uid, wl, conflict_id=cf.id, type="conflict", severity=cf.severity,
                               title=f"Scheduling overlap: {ea.name} ↔ {eb.name}",
                               body=f"{cf.overlap_days} overlapping day(s). {cf.rationale.get('note', '')}",
                               dedup_key=f"{ws.id}:{wl.id}:cf:{cf.id}:v{cf.version}")
    return n


# ------------------------------------------------------------------ conflicts
def _lite(db: Session, ed: m.Edition) -> EdLite:
    ev = db.get(m.Event, ed.event_id)
    return EdLite(ed.id, ed.start_date, ed.end_date, ed.status, ed.verification_status, ev.sector_id, ed.country, ed.city, ev.organiser_id)


def shared_exhibitors(db: Session, a_id, b_id) -> int:
    pa = {n.casefold() for n in db.scalars(select(m.EditionParticipant.name).where(m.EditionParticipant.edition_id == a_id))}
    if not pa:
        return 0
    pb = {n.casefold() for n in db.scalars(select(m.EditionParticipant.name).where(m.EditionParticipant.edition_id == b_id))}
    return len(pa & pb)


def recompute_conflicts(db: Session, ws: m.Workspace, edition_ids: list | None = None, alert: bool = True) -> dict:
    rules = (ws.settings or {}).get("conflict_rules") or {}
    base = (select(m.Edition).where(m.Edition.workspace_id == ws.id, m.Edition.published.is_(True),
                                    m.Edition.start_date.is_not(None), m.Edition.end_date.is_not(None)))
    all_eds = list(db.scalars(base))
    lites = {e.id: _lite(db, e) for e in all_eds}
    targets = [e for e in all_eds if edition_ids is None or e.id in set(edition_ids)]
    created = updated = resolved = 0
    seen_pairs = set()
    for t in targets:
        for o in all_eds:
            if o.id == t.id:
                continue
            a_id, b_id = sorted([t.id, o.id], key=str)
            if (a_id, b_id) in seen_pairs:
                continue
            seen_pairs.add((a_id, b_id))
            res = evaluate(lites[a_id], lites[b_id], rules, shared_exhibitors(db, a_id, b_id))
            existing = db.scalar(select(m.Conflict).where(m.Conflict.workspace_id == ws.id, m.Conflict.edition_a == a_id,
                                                          m.Conflict.edition_b == b_id))
            if res:
                if existing:
                    if existing.overlap_days != res["overlap_days"] or existing.severity != res["severity"] or existing.status == "resolved":
                        existing.overlap_days, existing.severity = res["overlap_days"], res["severity"]
                        existing.rationale, existing.audience_overlap = res["rationale"], res["audience_overlap"]
                        if existing.status == "resolved":
                            existing.status = "open"
                        existing.version += 1
                        updated += 1
                        db.flush()
                        if alert:
                            fan_out_conflict_alert(db, ws, existing)
                else:
                    cf = m.Conflict(workspace_id=ws.id, edition_a=a_id, edition_b=b_id, **res)
                    db.add(cf)
                    db.flush()
                    created += 1
                    if alert:
                        fan_out_conflict_alert(db, ws, cf)
            elif existing and existing.status != "resolved":
                existing.status = "resolved"
                existing.overlap_days = 0
                existing.version += 1
                resolved += 1
    db.flush()
    return {"created": created, "updated": updated, "resolved": resolved}


def conflict_view(db: Session, cf: m.Conflict, ws: m.Workspace) -> dict:
    a, b = db.get(m.Edition, cf.edition_a), db.get(m.Edition, cf.edition_b)
    return {"id": str(cf.id), "overlap_days": cf.overlap_days, "severity": cf.severity, "status": cf.status,
            "audience_overlap": cf.audience_overlap, "rationale": cf.rationale, "note": cf.note, "version": cf.version,
            "edition_a": edition_view(db, a, ws), "edition_b": edition_view(db, b, ws)}


# ------------------------------------------------------------------ dedup of candidates
def find_existing_edition(db: Session, wid, *, external_id=None, canonical_url=None, event_name=None,
                          edition_label=None, organiser_id=None) -> tuple[m.Edition | None, str]:
    """Exact external ID or canonical URL + edition => automatic match. Fuzzy name only suggests."""
    if (external_id or canonical_url) and edition_label:
        conds = []
        if external_id:
            conds.append(m.Event.external_id == external_id)
        if canonical_url:
            conds.append(m.Event.canonical_url == canonical_url)
        ed = db.scalar(select(m.Edition).join(m.Event, m.Event.id == m.Edition.event_id)
                       .where(m.Edition.workspace_id == wid, or_(*conds), m.Edition.edition_label == edition_label))
        if ed:
            return ed, "exact"
    if event_name and edition_label:
        from .normalize import norm_text

        conds = [m.Event.workspace_id == wid, m.Event.canonical_name == norm_text(event_name)]
        if organiser_id:
            conds.append(m.Event.organiser_id == organiser_id)
        ed = db.scalar(select(m.Edition).join(m.Event, m.Event.id == m.Edition.event_id)
                       .where(and_(*conds), m.Edition.edition_label == edition_label))
        if ed:
            return ed, "suggested"
    return None, "none"
