from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import audit
from .. import models as m
from ..config import get_settings
from ..db import get_db
from ..deps import Auth, current_auth
from ..errors import ApiError
from ..security import CSRF_COOKIE, SESSION_COOKIE, limiter, new_token, token_hash, verify_password

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class LoginIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=1, max_length=256)


def _client_ip(req: Request) -> str:
    return req.client.host if req.client else "unknown"


def me_payload(db: Session, a: Auth) -> dict:
    rows = db.execute(select(m.Workspace, m.Membership.role).join(m.Membership, m.Membership.workspace_id == m.Workspace.id)
                      .where(m.Membership.user_id == a.user.id).order_by(m.Workspace.name)).all()
    return {"data": {
        "user": {"id": str(a.user.id), "email": a.user.email, "display_name": a.user.display_name},
        "workspaces": [{"id": str(w.id), "slug": w.slug, "name": w.name, "mode": w.mode, "role": r} for w, r in rows],
        "csrf_token": a.session.csrf_token,
        "demo_mode": get_settings().demo_mode,
    }}


@router.post("/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = body.email.strip().casefold()
    ip = _client_ip(request)
    if not limiter.allow(f"login:ip:{ip}", 20, 60) or not limiter.allow(f"login:em:{email}", 8, 60):
        raise ApiError(429, "rate_limited", "Too many login attempts. Try again in a minute.")
    u = db.scalar(select(m.User).where(m.User.email == email))
    if not verify_password(body.password, u.password_hash if u else None) or not u or not u.active:
        raise ApiError(401, "invalid_credentials", "Invalid email or password")
    s = get_settings()
    tok, csrf = new_token(), new_token()
    sess = m.SessionToken(user_id=u.id, token_hash=token_hash(tok), csrf_token=csrf,
                          expires_at=datetime.now(timezone.utc) + timedelta(hours=s.session_hours))
    db.add(sess)
    for mem in db.scalars(select(m.Membership).where(m.Membership.user_id == u.id)):
        audit.log(db, mem.workspace_id, u.id, "auth.login", "user", u.id, {"ip": ip})
    db.commit()
    max_age = s.session_hours * 3600
    response.set_cookie(SESSION_COOKIE, tok, httponly=True, secure=s.cookie_secure, samesite="lax", max_age=max_age, path="/")
    response.set_cookie(CSRF_COOKIE, csrf, httponly=False, secure=s.cookie_secure, samesite="lax", max_age=max_age, path="/")
    return me_payload(db, Auth(u, sess))


@router.post("/logout")
def logout(response: Response, a: Auth = Depends(current_auth), db: Session = Depends(get_db)):
    a.session.revoked_at = datetime.now(timezone.utc)
    db.commit()
    response.delete_cookie(SESSION_COOKIE, path="/")
    response.delete_cookie(CSRF_COOKIE, path="/")
    return {"data": {"ok": True}}


@router.get("/me")
def me(a: Auth = Depends(current_auth), db: Session = Depends(get_db)):
    return me_payload(db, a)
