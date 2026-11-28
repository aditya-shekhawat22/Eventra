"""Create the fictional demo once; never overwrite existing workspaces or user passwords."""
import uuid
from datetime import date, timedelta

from sqlalchemy import select, text

from . import models as m
from .config import get_settings
from .db import SessionLocal
from .security import hash_password
from .services.normalize import norm_text


def demo_id(key: str) -> uuid.UUID:
    return uuid.uuid5(uuid.NAMESPACE_URL, f"eventra:demo:42:{key}")


def seed_demo() -> bool:
    settings = get_settings()
    if not settings.demo_mode or settings.is_production:
        raise RuntimeError("Demo seeding requires DEMO_MODE=true and a non-production environment")
    with SessionLocal() as db:
        # Serialize concurrent startup/CLI seeds, without locking normal app queries.
        db.execute(text("SELECT pg_advisory_xact_lock(4272026)"))
        if db.scalar(select(m.Workspace.id).where(m.Workspace.slug == "northwind")):
            return False
        ws = m.Workspace(id=demo_id("northwind"), slug="northwind", name="Northwind Exhibitions", mode="demo")
        sandbox = m.Workspace(id=demo_id("sandbox"), slug="sandbox", name="Empty Sandbox", mode="demo")
        db.add_all([ws, sandbox])
        db.flush()
        users = []
        for role in ("admin", "analyst", "manager", "viewer"):
            email = f"{role}@northwind.demo"
            if db.scalar(select(m.User.id).where(m.User.email == email)):
                raise RuntimeError("A demo email already exists; refusing to change its access")
            user = m.User(id=demo_id(email), email=email, display_name=f"Demo {role.title()}",
                          password_hash=hash_password("Demo!2026"))
            db.add(user)
            db.flush()
            users.append(user)
            for workspace in (ws, sandbox):
                db.add(m.Membership(workspace_id=workspace.id, user_id=user.id, role=role))
        sectors = []
        for name in ("Clean energy", "Manufacturing", "Food & agriculture", "Healthcare"):
            sector = m.Sector(id=demo_id(name), workspace_id=ws.id, name=name)
            db.add(sector)
            sectors.append(sector)
        orgs = []
        places = [("IN", "Mumbai"), ("DE", "Berlin"), ("AE", "Dubai"),
                  ("GB", "London"), ("SG", "Singapore"), ("US", "Chicago")]
        for i, name in enumerate(("Aurora Expo Group", "Cedar Exhibition Co.", "Meridian Trade Fairs",
                                  "Bluehaven Events", "Summitline Exhibitions", "Orchard Global")):
            org = m.Organiser(id=demo_id(name), workspace_id=ws.id, name=name, canonical_name=norm_text(name),
                hq_country=places[i][0], synthetic=True, description="Fictional organiser for the Eventra demo.")
            db.add(org)
            orgs.append(org)
        db.flush()
        today = date.today()
        for i in range(24):
            country, city = places[i % len(places)]
            sector = sectors[i % len(sectors)]
            name = f"{('Nova', 'Horizon', 'Atlas', 'Terra')[i % 4]} {sector.name} Expo {city}"
            event = m.Event(id=demo_id(f"event-{i}"), workspace_id=ws.id, organiser_id=orgs[i % len(orgs)].id,
                sector_id=sector.id, name=name, canonical_name=norm_text(name), synthetic=True,
                description="A fictional exhibition created to explore Eventra. No real market figures are represented.")
            db.add(event)
            db.flush()
            start = today + timedelta(days=7 + i * 12)
            edition = m.Edition(id=demo_id(f"edition-{i}"), workspace_id=ws.id, event_id=event.id,
                edition_label=str(start.year), start_date=start, end_date=start + timedelta(days=2),
                country=country, city=city, published=True, synthetic=True)
            db.add(edition)
            db.flush()
            evidence = m.Evidence(id=demo_id(f"evidence-{i}"), workspace_id=ws.id,
                title="Synthetic demo fixture (seed 42)", content_hash=f"{i + 42:064x}", synthetic=True,
                excerpt="Invented demonstration values, not observed facts or verified market intelligence.")
            db.add(evidence)
            db.flush()
            db.add(m.Metric(workspace_id=ws.id, edition_id=edition.id, metric_key="exhibitors",
                            value=150 + i * 17, unit="exhibitors", evidence_id=evidence.id))
        for user in users:
            db.add(m.Alert(workspace_id=ws.id, user_id=user.id, type="change", severity="low",
                title="Your Eventra demo is ready", body="Explore fictional exhibitions, search competitors, and switch to the empty sandbox.",
                dedup_key="demo-welcome-42"))
        db.commit()
    return True


if __name__ == "__main__":
    print("Demo created" if seed_demo() else "Demo already exists; no records changed")
