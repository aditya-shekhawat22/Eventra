"""HTTP access regressions; no external database or object store is required."""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app import models as m
from app.db import get_db
from app.main import create_app
from app.security import CSRF_COOKIE, SESSION_COOKIE, hash_password, limiter


@pytest.fixture
def http():
    app = create_app()
    db = MagicMock()
    app.dependency_overrides[get_db] = lambda: db
    limiter.reset()
    with TestClient(app) as client:
        yield client, db


def authenticated(db, *, csrf="csrf-test"):
    user = m.User(id=uuid.uuid4(), email="test@example.test", display_name="Tester", active=True)
    session = m.SessionToken(id=uuid.uuid4(), user_id=user.id, csrf_token=csrf,
                             expires_at=datetime.now(timezone.utc) + timedelta(hours=1))
    # Defaults execute on INSERT, so assign fields read by auth explicitly.
    session.revoked_at = None
    db.scalar.return_value = session
    db.get.return_value = user
    return user, session


def test_public_config_and_liveness_need_no_database(http):
    client, db = http
    assert client.get("/health/live").json() == {"status": "ok"}
    assert isinstance(client.get("/api/v1/public/config").json()["data"]["demo_mode"], bool)
    db.scalar.assert_not_called()


@pytest.mark.parametrize("path", ["dashboard", "events", "organisers", "alerts", "search?q=expo"])
def test_workspace_reads_require_session(http, path):
    client, db = http
    response = client.get(f"/api/v1/workspaces/northwind/{path}")
    assert response.status_code == 401
    db.scalar.assert_not_called()


def test_invalid_login_never_sets_session_cookie(http):
    client, db = http
    db.scalar.return_value = None
    response = client.post("/api/v1/auth/login", json={"email": "missing@example.test", "password": "incorrect"})
    assert response.status_code == 401
    assert SESSION_COOKIE not in response.cookies
    db.commit.assert_not_called()


def test_login_sets_http_only_session_and_csrf_cookie(http):
    client, db = http
    user = m.User(id=uuid.uuid4(), email="test@example.test", display_name="Tester", active=True,
                  password_hash=hash_password("test-password"))
    db.scalar.return_value = user
    db.scalars.return_value = []
    db.execute.return_value.all.return_value = []
    response = client.post("/api/v1/auth/login", json={"email": "TEST@example.test", "password": "test-password"})
    assert response.status_code == 200
    assert response.cookies.get(SESSION_COOKIE)
    assert response.cookies.get(CSRF_COOKIE)
    cookies = response.headers.get_list("set-cookie")
    assert "HttpOnly" in next(cookie for cookie in cookies if cookie.startswith(SESSION_COOKIE + "="))
    assert "HttpOnly" not in next(cookie for cookie in cookies if cookie.startswith(CSRF_COOKIE + "="))


def test_workspace_membership_is_required(http):
    client, db = http
    user, session = authenticated(db)
    workspace = m.Workspace(id=uuid.uuid4(), slug="private", name="Private")
    db.scalar.side_effect = [session, workspace, None]
    client.cookies.set(SESSION_COOKIE, "token")
    response = client.get("/api/v1/workspaces/private/dashboard")
    assert response.status_code == 404
    assert "Private" not in response.text


@pytest.mark.parametrize("csrf_header", [None, "wrong"])
def test_mutations_require_matching_csrf(http, csrf_header):
    client, db = http
    authenticated(db)
    client.cookies.set(SESSION_COOKIE, "token")
    client.cookies.set(CSRF_COOKIE, "csrf-test")
    response = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf_header} if csrf_header else {})
    assert response.status_code == 403
    assert response.json()["error"]["code"] == "csrf_failed"
    db.commit.assert_not_called()


def test_logout_revokes_session(http):
    client, db = http
    _, session = authenticated(db)
    client.cookies.set(SESSION_COOKIE, "token")
    client.cookies.set(CSRF_COOKIE, "csrf-test")
    response = client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": "csrf-test"})
    assert response.status_code == 200
    assert session.revoked_at is not None
    db.commit.assert_called_once()


def test_other_users_alert_cannot_be_marked_read(http):
    client, db = http
    _, session = authenticated(db)
    workspace = m.Workspace(id=uuid.uuid4(), slug="northwind", name="Northwind")
    db.scalar.side_effect = [session, workspace, SimpleNamespace(role="viewer"), None]
    client.cookies.set(SESSION_COOKIE, "token")
    client.cookies.set(CSRF_COOKIE, "csrf-test")
    response = client.post(f"/api/v1/workspaces/northwind/alerts/{uuid.uuid4()}/read", headers={"X-CSRF-Token": "csrf-test"})
    assert response.status_code == 404
    # The database query binds both the workspace and the current user's ID.
    params = db.scalar.call_args.args[0].compile().params.values()
    assert workspace.id in params
    assert db.get.return_value.id in params
    db.commit.assert_not_called()
