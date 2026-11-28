import importlib
import logging

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from sqlalchemy import text

from . import errors
from .config import get_settings
from .db import engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

ROUTERS = [
    "auth", "workspace", "events", "organisers", "ingestion", "alerts", "conflicts", "dashboard",
    "documents", "copilot", "research", "analytics", "forecasts", "map", "opportunities", "reports",
    "team", "admin",
]


def create_app() -> FastAPI:
    s = get_settings()
    app = FastAPI(title="Eventra API", version="2.0.0", docs_url="/api/docs" if not s.is_production else None,
                  openapi_url="/api/v1/openapi.json")
    app.middleware("http")(errors.request_id_middleware)
    errors.install(app)

    @app.get("/api/v1/public/config", tags=["public"])
    def public_config():
        return {"data": {"demo_mode": s.demo_mode and not s.is_production}}

    for name in ROUTERS:
        try:
            mod = importlib.import_module(f"app.routers.{name}")
        except ModuleNotFoundError as e:
            if e.name == f"app.routers.{name}":
                logging.getLogger("eventra").warning("router %s not present yet", name)
                continue
            raise
        app.include_router(mod.router)

    @app.get("/health/live", tags=["health"])
    def live():
        return {"status": "ok"}

    @app.get("/health/ready", tags=["health"])
    def ready():
        checks = {}
        try:
            with engine().connect() as c:
                c.execute(text("SELECT 1"))
            checks["database"] = "ok"
        except Exception:
            checks["database"] = "error"
        try:
            from .storage import store

            st = store()
            if hasattr(st, "ping"):
                st.ping()
            checks["objectstore"] = "ok"
        except Exception:
            checks["objectstore"] = "error"
        ok = all(v == "ok" for v in checks.values())
        return JSONResponse({"status": "ok" if ok else "degraded", "checks": checks}, status_code=200 if ok else 503)

    @app.get("/api/v1/health", tags=["health"])
    def api_health():
        return ready()

    return app


app = create_app()
