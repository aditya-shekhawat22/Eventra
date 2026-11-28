"""Request context: authentication, CSRF, workspace membership and role checks."""
from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timezone

from fastapi import Depends, Path, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from . import models as m
from .db import get_db
from .errors import ApiError, forbidden, not_found
from .security import CSRF_COOKIE, CSRF_HEADER, SESSION_COOKIE, constant_eq, token_hash

ROLES = ("admin", "analyst", "manager", "viewer")
# capability -> roles allowed
CAPS: dict[str, set[str]] = {
    "read": {"admin", "analyst", "manager", "viewer"},
    "chat": {"admin", "analyst", "manager", "viewer"},
    "write": {"admin", "analyst", "manager"},  # create/edit records, documents, research, reports
    "import": {"admin", "analyst"},
    "review": {"admin", "analyst", "manager"},
    "approve": {"admin", "manager"},
    "admin": {"admin"},
}


@dataclass
class Auth:
    user: m.User
    session: m.SessionToken


@dataclass
class Ctx:
    db: Session
    user: m.User
    ws: m.Workspace
    role: str

    @property
    def wid(self) -> uuid.UUID:
        return self.ws.id

    def can(self, cap: str) -> bool:
        return self.role in CAPS[cap]

    def require(self, cap: str):
        if not self.can(cap):
            raise forbidden()


def _load_session(request: Request, db: Session) -> Auth | None:
    tok = request.cookies.get(SESSION_COOKIE)
    if not tok:
        return None
    s = db.scalar(select(m.SessionToken).where(m.SessionToken.token_hash == token_hash(tok)))
    if not s or s.revoked_at or s.expires_at < datetime.now(timezone.utc):
        return None
    u = db.get(m.User, s.user_id)
    if not u or not u.active:
        return None
    return Auth(u, s)


def check_csrf(request: Request, s: m.SessionToken):
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    header = request.headers.get(CSRF_HEADER, "")
    cookie = request.cookies.get(CSRF_COOKIE, "")
    if not header or not cookie or not constant_eq(header, cookie) or not constant_eq(header, s.csrf_token):
        raise ApiError(403, "csrf_failed", "CSRF token missing or invalid")


def current_auth(request: Request, db: Session = Depends(get_db)) -> Auth:
    a = _load_session(request, db)
    if not a:
        raise ApiError(401, "unauthenticated", "Authentication required")
    check_csrf(request, a.session)
    return a


def ctx(slug: str = Path(..., max_length=64), auth: Auth = Depends(current_auth), db: Session = Depends(get_db)) -> Ctx:
    ws = db.scalar(select(m.Workspace).where(m.Workspace.slug == slug))
    if not ws:
        raise not_found("Workspace")
    mem = db.scalar(select(m.Membership).where(m.Membership.workspace_id == ws.id, m.Membership.user_id == auth.user.id))
    if not mem:
        # Do not reveal existence of workspaces the user cannot access.
        raise not_found("Workspace")
    return Ctx(db=db, user=auth.user, ws=ws, role=mem.role)


def get_scoped(c: Ctx, model, obj_id, what: str | None = None):
    """Fetch a tenant-owned row by id, 404 if absent or in another workspace (no existence leak)."""
    try:
        oid = obj_id if isinstance(obj_id, uuid.UUID) else uuid.UUID(str(obj_id))
    except (ValueError, TypeError):
        raise not_found(what or model.__name__)
    obj = c.db.get(model, oid)
    if obj is None or obj.workspace_id != c.wid:
        raise not_found(what or model.__name__)
    return obj


def ensure_same_ws(c: Ctx, model, obj_id, what: str | None = None):
    if obj_id is None:
        return None
    return get_scoped(c, model, obj_id, what)


def member_role(db: Session, workspace_id: uuid.UUID, user_id: uuid.UUID) -> str | None:
    mem = db.scalar(select(m.Membership).where(m.Membership.workspace_id == workspace_id, m.Membership.user_id == user_id))
    return mem.role if mem else None
