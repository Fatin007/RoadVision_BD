import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))  # repository root

from webapp.server.app import settings  # noqa: E402


@pytest.fixture(scope="session")
def _conn():
    if not os.getenv("DATABASE_URL"):
        pytest.skip("DATABASE_URL not set (webapp/server/.env)")
    conn = settings.connect()
    ready = conn.execute(
        "select to_regclass('public.authorities') is not null "
        "and exists (select 1 from public.admin_areas where level = 'country')"
    ).fetchone()[0]
    conn.rollback()
    if not ready:
        conn.close()
        pytest.skip("Run webapp/scripts/migrate.py and webapp/scripts/import_boundaries.py first")
    yield conn
    conn.close()


@pytest.fixture
def db(_conn):
    """A connection inside a transaction that is rolled back after each test."""
    _conn.execute("set search_path = public, extensions")
    yield _conn
    _conn.rollback()
