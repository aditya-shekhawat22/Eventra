"""Candidate review pipeline: candidate -> review -> publish transaction -> change detection -> alerts."""
from __future__ import annotations

import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from .. import audit
from .. import models as m
from ..errors import conflict, invalid
from .domain import STATUSES, apply_edition_changes, find_existing_edition, utcnow
from .normalize import canonical_url, display_text, fingerprint, norm_text

ISO2 = None


def iso_countries() -> set[str]:
    global ISO2
    if ISO2 is None:
        from .geo import COUNTRIES

        ISO2 = set(COUNTRIES)
    return ISO2


def validate_candidate(p: dict) -> tuple[dict, dict]:
    """Normalise + validate a candidate payload. Returns (clean, field_errors)."""
    errs: dict[str, str] = {}
    c: dict = {}
    for k in ("organiser", "event", "edition"):
        v = display_text(str(p.get(k) or ""))
        if not v:
            errs[k] = "required"
        elif len(v) > 300:
            errs[k] = "too long"
        c[k] = v
    for k in ("start_date", "end_date"):
        v = p.get(k)
        if v in (None, ""):
            c[k] = None
            continue
        try:
            c[k] = date.fromisoformat(str(v)).isoformat()
        except ValueError:
            errs[k] = "must be ISO date YYYY-MM-DD"
    if c.get("start_date") and c.get("end_date") and c["end_date"] < c["start_date"]:
        errs["end_date"] = "must be on or after start_date"
    country = str(p.get("country") or "").strip().upper()
    if country and country not in iso_countries():
        errs["country"] = "must be ISO 3166-1 alpha-2"
    c["country"] = country or None
    c["city"] = display_text(str(p.get("city") or "")) or None
    c["venue"] = display_text(str(p.get("venue") or "")) or None
    c["sector"] = display_text(str(p.get("sector") or "")) or None
    status = str(p.get("status") or "SCHEDULED").strip().upper()
    if status not in STATUSES:
        errs["status"] = f"must be one of {', '.join(STATUSES)}"
    c["status"] = status
    url = str(p.get("source_url") or "").strip()
    if url and not url.startswith(("http://", "https://")):
        errs["source_url"] = "must be http(s) URL"
    c["source_url"] = url or None
    c["external_id"] = (str(p.get("external_id") or "").strip() or None)
    c["timezone"] = str(p.get("timezone") or "UTC")[:64]
    for k in ("exhibitor_count", "attendee_count"):
        v = p.get(k)
        if v in (None, ""):
            c[k] = None
            continue
        try:
            f = float(v)
            if f < 0:
                raise ValueError
            c[k] = f
        except (TypeError, ValueError):
            errs[k] = "must be a non-negative number"
    c["metric_definition"] = (str(p.get("metric_definition") or "").strip()[:300] or None)
    c["observed_at"] = str(p.get("observed_at") or "")[:30] or None
    c["synthetic"] = bool(p.get("synthetic", False))
    for k in ("lat", "lon"):
        if p.get(k) not in (None, ""):
            try:
                c[k] = float(p[k])
            except (TypeError, ValueError):
                errs[k] = "must be a number"
    if "lat" in c and not -90 <= c["lat"] <= 90:
        errs["lat"] = "out of range"
    if "lon" in c and not -180 <= c["lon"] <= 180:
        errs["lon"] = "out of range"
    return c, errs


def _org(db: Session, wid, name: str, synthetic: bool) -> m.Organiser:
    cn = norm_text(name)
    o = db.scalar(select(m.Organiser).where(m.Organiser.workspace_id == wid, m.Organiser.canonical_name == cn))
    if not o:
        o = db.scalar(select(m.Organiser).where(m.Organiser.workspace_id == wid, m.Organiser.aliases.any(name)))
    if not o:
        o = m.Organiser(workspace_id=wid, name=name, canonical_name=cn, aliases=[], synthetic=synthetic)
        db.add(o)
        db.flush()
    return o


def _sector(db: Session, wid, name: str | None) -> m.Sector | None:
    if not name:
        return None
    s = db.scalar(select(m.Sector).where(m.Sector.workspace_id == wid, m.Sector.name.ilike(name)))
    if not s:
        s = m.Sector(workspace_id=wid, name=name)
        db.add(s)
        db.flush()
    return s


def _venue(db: Session, wid, c: dict) -> m.Venue | None:
    if not c.get("venue") and not c.get("city"):
        return None
    name = c.get("venue") or f"{c.get('city')} (venue unknown)"
    v = db.scalar(select(m.Venue).where(m.Venue.workspace_id == wid, m.Venue.name == name, m.Venue.city == c.get("city")))
    if not v:
        v = m.Venue(workspace_id=wid, name=name, city=c.get("city"), country=c.get("country"))
        if "lat" in c and "lon" in c:
            # Coordinates only when supplied by the source; never invented.
            v.geometry = f"SRID=4326;POINT({c['lon']} {c['lat']})"
            v.geocode_provenance = "supplied by candidate source"
        db.add(v)
        db.flush()
    return v


def propose(db: Session, ws: m.Workspace, raw: dict, *, source_id=None, evidence_id=None, import_id=None,
            observation_key: str = "") -> tuple[m.ReviewItem | None, str]:
    """Create a review candidate. Returns (item, outcome) where outcome in created|duplicate|unchanged|invalid."""
    c, errs = validate_candidate(raw)
    if errs:
        return None, "invalid"
    org = db.scalar(select(m.Organiser).where(m.Organiser.workspace_id == ws.id, m.Organiser.canonical_name == norm_text(c["organiser"])))
    existing, match = find_existing_edition(db, ws.id, external_id=c["external_id"], canonical_url=canonical_url(c["source_url"]),
                                            event_name=c["event"], edition_label=c["edition"], organiser_id=org.id if org else None)
    kind, entity_id, duplicate_of = "new_edition", None, None
    payload = {"candidate": c}
    if existing and match == "exact":
        diff = _diff(db, existing, c)
        if not diff:
            existing.last_checked_at = utcnow()
            return None, "unchanged"
        kind, entity_id = "edition_change", existing.id
        payload["changes"] = diff
        payload["current"] = {k: _cur(db, existing, k) for k in diff}
    elif existing:
        duplicate_of = existing.id
        diff = _diff(db, existing, c)
        payload["changes"] = diff
        payload["current"] = {k: _cur(db, existing, k) for k in diff}
    fp = fingerprint(ws.id, kind, str(entity_id), c, observation_key)
    stmt = (pg_insert(m.ReviewItem).values(id=uuid.uuid4(), workspace_id=ws.id, kind=kind, entity_type="edition",
                                           entity_id=entity_id, payload=payload, status="pending", source_id=source_id,
                                           evidence_id=evidence_id, import_id=import_id, duplicate_of=duplicate_of,
                                           fingerprint=fp, created_at=utcnow(), updated_at=utcnow())
            .on_conflict_do_nothing(index_elements=["workspace_id", "fingerprint"]).returning(m.ReviewItem.id))
    rid = db.scalar(stmt)
    if not rid:
        return None, "duplicate"
    return db.get(m.ReviewItem, rid), "created"


def _cur(db: Session, ed: m.Edition, k: str):
    if k == "organiser_id":
        return str(db.get(m.Event, ed.event_id).organiser_id)
    v = getattr(ed, k)
    return v.isoformat() if hasattr(v, "isoformat") else v


def _diff(db: Session, ed: m.Edition, c: dict) -> dict:
    out = {}
    for k in ("start_date", "end_date", "country", "city", "status"):
        cur = _cur(db, ed, k)
        if c.get(k) is not None and c.get(k) != cur:
            out[k] = c[k]
    return out


def decide(db: Session, ws: m.Workspace, item: m.ReviewItem, decision: str, reason: str, actor_id, edits: dict | None = None,
           merge_target_id=None) -> dict:
    if item.status != "pending":
        raise conflict(f"Review item already {item.status}")
    decision = decision.lower()
    if decision not in ("approved", "rejected", "merged"):
        raise invalid("decision must be approved, rejected or merged", {"decision": "invalid"})
    if not reason or not reason.strip():
        raise invalid("A reason is required", {"reason": "required"})
    result: dict = {}
    obs_key = str(item.evidence_id or item.id)
    if decision == "approved" and item.kind == "claim":
        cl = db.get(m.Claim, item.entity_id)
        if cl and cl.workspace_id == ws.id:
            cl.review_status = "approved"
            result["claim_id"] = str(cl.id)
    elif decision == "approved":
        cand = {**item.payload["candidate"], **(edits or {})}
        c, errs = validate_candidate(cand)
        if errs:
            raise invalid("Edited candidate is invalid", errs)
        if item.kind == "edition_change":
            ed = db.get(m.Edition, item.entity_id)
            changes = {k: c[k] for k in (item.payload.get("changes") or {}) if k in c}
            if edits:
                changes.update({k: c[k] for k in edits if k in ("start_date", "end_date", "country", "city", "status")})
            created = apply_edition_changes(db, ws, ed, changes, item.evidence_id, obs_key, actor_id)
            result = {"edition_id": str(ed.id), "changes": len(created)}
        else:
            ed = publish_new(db, ws, c, item.evidence_id)
            result = {"edition_id": str(ed.id)}
    elif decision == "merged":
        if not merge_target_id:
            raise invalid("merge_target_id required", {"merge_target_id": "required"})
        ed = db.get(m.Edition, uuid.UUID(str(merge_target_id)))
        if not ed or ed.workspace_id != ws.id:
            raise invalid("merge target not found", {"merge_target_id": "not found"})
        c = {**item.payload["candidate"], **(edits or {})}
        changes = {k: c[k] for k in ("start_date", "end_date", "country", "city", "status") if c.get(k) is not None and c.get(k) != _cur(db, ed, k)}
        created = apply_edition_changes(db, ws, ed, changes, item.evidence_id, obs_key, actor_id)
        result = {"edition_id": str(ed.id), "changes": len(created)}
    elif item.kind == "claim":
        cl = db.get(m.Claim, item.entity_id)
        if cl and cl.workspace_id == ws.id:
            cl.review_status = "rejected"
    item.status, item.reason, item.reviewer_id, item.reviewed_at = decision, reason.strip()[:2000], actor_id, utcnow()
    if item.evidence_id and decision in ("approved", "merged"):
        e = db.get(m.Evidence, item.evidence_id)
        if e and not e.synthetic:
            e.verification_status = "verified"
    audit.log(db, ws.id, actor_id, f"review.{decision}", "review_item", item.id, {"reason": reason, **result})
    return result


def publish_new(db: Session, ws: m.Workspace, c: dict, evidence_id=None) -> m.Edition:
    org = _org(db, ws.id, c["organiser"], c["synthetic"])
    sec = _sector(db, ws.id, c.get("sector"))
    cn = norm_text(c["event"])
    ev = db.scalar(select(m.Event).where(m.Event.workspace_id == ws.id, m.Event.canonical_name == cn, m.Event.organiser_id == org.id))
    if not ev:
        ev = m.Event(workspace_id=ws.id, organiser_id=org.id, name=c["event"], canonical_name=cn, sector_id=sec.id if sec else None,
                     canonical_url=canonical_url(c.get("source_url")), external_id=c.get("external_id"), synthetic=c["synthetic"])
        db.add(ev)
        db.flush()
    if db.scalar(select(m.Edition).where(m.Edition.event_id == ev.id, m.Edition.edition_label == c["edition"])):
        raise conflict("This edition already exists; use merge instead")
    ven = _venue(db, ws.id, c)
    now = utcnow()
    ed = m.Edition(workspace_id=ws.id, event_id=ev.id, edition_label=c["edition"],
                   start_date=date.fromisoformat(c["start_date"]) if c.get("start_date") else None,
                   end_date=date.fromisoformat(c["end_date"]) if c.get("end_date") else None,
                   timezone=c.get("timezone") or "UTC", venue_id=ven.id if ven else None, country=c.get("country"),
                   city=c.get("city"), status=c["status"], verification_status="VERIFIED", published=True,
                   last_checked_at=now, last_verified_at=now, source_url=c.get("source_url"), synthetic=c["synthetic"])
    db.add(ed)
    db.flush()
    for key, unit in (("exhibitor_count", "exhibitors"), ("attendee_count", "attendees")):
        if c.get(key) is not None:
            db.add(m.Metric(workspace_id=ws.id, edition_id=ed.id, metric_key=key.replace("_count", "s"), value=c[key], unit=unit,
                            definition=c.get("metric_definition") or "as reported by source", period="edition", evidence_id=evidence_id))
    db.flush()
    from .domain import recompute_conflicts

    recompute_conflicts(db, ws, edition_ids=[ed.id])
    return ed
