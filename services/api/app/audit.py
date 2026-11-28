import uuid

from sqlalchemy.orm import Session

from . import models as m
from .security import redact

_SENSITIVE = {"password", "password_hash", "token", "api_key", "llm_api_key", "secret", "object_key"}


def safe(meta: dict | None) -> dict:
    out = {}
    for k, v in (meta or {}).items():
        if k in _SENSITIVE:
            out[k] = "***"
        elif isinstance(v, str):
            out[k] = redact(v)[:500]
        elif isinstance(v, dict):
            out[k] = safe(v)
        else:
            out[k] = v
    return out


def log(db: Session, workspace_id: uuid.UUID, actor_id: uuid.UUID | None, action: str,
        resource_type: str | None = None, resource_id: uuid.UUID | None = None, meta: dict | None = None):
    db.add(m.AuditLog(workspace_id=workspace_id, actor_id=actor_id, action=action, resource_type=resource_type,
                      resource_id=resource_id, meta=safe(meta)))
