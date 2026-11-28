"""Compile the frozen initial schema without connecting to PostgreSQL."""
import importlib.util
from pathlib import Path

from sqlalchemy import create_mock_engine

from app.db import Base


def test_initial_migration_compiles_all_application_tables():
    path = Path(__file__).parents[1] / "alembic" / "versions" / "0001_initial_schema.py"
    spec = importlib.util.spec_from_file_location("initial_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    statements = []
    engine = create_mock_engine("postgresql+psycopg://", lambda sql, *a, **kw: statements.append(str(sql.compile(dialect=engine.dialect))))
    metadata = migration.schema()
    metadata.create_all(engine, checkfirst=False)
    assert set(metadata.tables) == set(Base.metadata.tables)
    for name in metadata.tables:
        assert any(f"CREATE TABLE {name} " in sql for sql in statements)
    assert any("geometry(POINT,4326)" in sql for sql in statements)
    assert any("VECTOR(384)" in sql for sql in statements)
