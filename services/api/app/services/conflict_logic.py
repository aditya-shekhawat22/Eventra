"""Pure scheduling-conflict logic (M13). A conflict is a scheduling signal, not proof of
commercial competition."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta


def overlap_days(a_start: date | None, a_end: date | None, b_start: date | None, b_end: date | None) -> int:
    """Inclusive overlap: max(0, min(end) - max(start) + 1). Unknown dates => 0."""
    if not (a_start and a_end and b_start and b_end):
        return 0
    return max(0, (min(a_end, b_end) - max(a_start, b_start)).days + 1)


@dataclass
class EdLite:
    id: object
    start: date | None
    end: date | None
    status: str
    verification: str
    sector_id: object
    country: str | None
    city: str | None
    organiser_id: object = None


DEFAULT_RULES = {"scope": "country", "require_same_sector": True, "require_verified": True}


def evaluate(a: EdLite, b: EdLite, rules: dict | None = None, shared_exhibitors: int = 0) -> dict | None:
    r = {**DEFAULT_RULES, **(rules or {})}
    for e in (a, b):
        if e.status in ("CANCELLED",) or not e.start or not e.end:
            return None
        if e.status not in ("SCHEDULED", "POSTPONED", "COMPLETED"):
            return None
        if r["require_verified"] and e.verification != "VERIFIED":
            return None
    if r["require_same_sector"] and (a.sector_id is None or a.sector_id != b.sector_id):
        return None
    same_country = bool(a.country and a.country == b.country)
    same_city = bool(same_country and a.city and b.city and a.city.casefold() == b.city.casefold())
    scope = r["scope"]
    if scope == "city" and not same_city:
        return None
    if scope == "country" and not same_country:
        return None
    days = overlap_days(a.start, a.end, b.start, b.end)
    if days <= 0:
        return None
    severity = "high" if same_city else ("medium" if same_country else "low")
    audience = "confirmed" if shared_exhibitors > 0 else "possible"
    return {
        "overlap_days": days,
        "severity": severity,
        "audience_overlap": audience,
        "rationale": {
            "same_sector": a.sector_id == b.sector_id,
            "same_country": same_country,
            "same_city": same_city,
            "scope": scope,
            "shared_public_exhibitors": shared_exhibitors,
            "note": "Scheduling signal only; not proof of commercial competition."
            + (" Audience overlap confirmed by shared public exhibitor records." if audience == "confirmed"
               else " Audience overlap is possible (same sector/geography), not confirmed."),
        },
    }


def suggest_alternatives(target: EdLite, others: list[EdLite], horizon_days: int = 120, max_suggestions: int = 3) -> list[dict]:
    """Suggest alternative start dates (same duration) that avoid overlap with comparable events."""
    if not target.start or not target.end:
        return []
    dur = (target.end - target.start).days
    out = []
    for shift in list(range(7, horizon_days, 7)) + [-s for s in range(7, horizon_days, 7)]:
        s = target.start + timedelta(days=shift)
        e = s + timedelta(days=dur)
        if all(overlap_days(s, e, o.start, o.end) == 0 for o in others if o.id != target.id):
            out.append({"start_date": s.isoformat(), "end_date": e.isoformat(), "shift_days": shift})
        if len(out) >= max_suggestions:
            break
    out.sort(key=lambda x: abs(x["shift_days"]))
    return out
