"""Initial Eventra schema, frozen independently from the application's future models.

Revision ID: 0001
Revises:
"""
import importlib.util
import sys
from pathlib import Path

from alembic import op
from sqlalchemy import text

revision = "0001"
down_revision = None
branch_labels = None
depends_on = None


def schema():
    # A versioned metadata snapshot preserves this migration when app.models evolves.
    name = "_eventra_initial_schema"
    if name not in sys.modules:
        spec = importlib.util.spec_from_file_location(name, Path(__file__).parents[1] / "snapshots" / "v1.py")
        module = importlib.util.module_from_spec(spec)
        sys.modules[name] = module
        spec.loader.exec_module(module)
    return sys.modules[name].Base.metadata


def upgrade():
    for extension in ("vector", "postgis", "pg_trgm"):
        op.execute(text(f"CREATE EXTENSION IF NOT EXISTS {extension}"))
    schema().create_all(bind=op.get_bind(), checkfirst=False)


def downgrade():
    # Cross-references between source runs and jobs create cycles; CASCADE removes
    # referencing constraints while every application table is explicitly dropped.
    for name in reversed(list(schema().tables)):
        op.execute(text(f'DROP TABLE IF EXISTS "{name}" CASCADE'))
