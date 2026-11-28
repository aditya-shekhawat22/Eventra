import base64
import json
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import func, select

from .errors import invalid


def jsonable(v):
    if isinstance(v, (uuid.UUID,)):
        return str(v)
    if isinstance(v, (datetime, date)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, dict):
        return {k: jsonable(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [jsonable(x) for x in v]
    return v


def row(obj, *fields, **extra) -> dict:
    d = {f: jsonable(getattr(obj, f)) for f in ("id",) + fields}
    d.update({k: jsonable(v) for k, v in extra.items()})
    return d


def encode_cursor(offset: int) -> str:
    return base64.urlsafe_b64encode(json.dumps({"o": offset}).encode()).decode().rstrip("=")


def decode_cursor(c: str | None) -> int:
    if not c:
        return 0
    try:
        pad = "=" * (-len(c) % 4)
        o = int(json.loads(base64.urlsafe_b64decode(c + pad))["o"])
        if o < 0:
            raise ValueError
        return o
    except Exception:
        raise invalid("Invalid cursor", {"cursor": "malformed"})


def paginate(db, stmt, cursor: str | None, limit: int = 25):
    """Opaque cursor pagination over a deterministic ORDER BY. Returns (items, meta)."""
    limit = max(1, min(int(limit or 25), 100))
    off = decode_cursor(cursor)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    items = list(db.scalars(stmt.offset(off).limit(limit + 1)))
    nxt = encode_cursor(off + limit) if len(items) > limit else None
    return items[:limit], {"next_cursor": nxt, "total": total, "limit": limit}


def paginate_rows(db, stmt, cursor: str | None, limit: int = 25):
    limit = max(1, min(int(limit or 25), 100))
    off = decode_cursor(cursor)
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    items = list(db.execute(stmt.offset(off).limit(limit + 1)).all())
    nxt = encode_cursor(off + limit) if len(items) > limit else None
    return items[:limit], {"next_cursor": nxt, "total": total, "limit": limit}
