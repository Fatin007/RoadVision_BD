"""Settings from environment variables, with webapp/server/.env loaded for local runs."""

import os
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv

SERVER_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SERVER_DIR.parent.parent

# Real environment variables win over the file.
load_dotenv(SERVER_DIR / ".env", override=False)


# Query options that some tools add to Supabase connection strings but libpq rejects.
_NON_LIBPQ_OPTIONS = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}


def database_url() -> str:
    url = os.getenv("DATABASE_URL", "").strip().strip('"').strip("'")
    if not url:
        raise RuntimeError(
            "DATABASE_URL is not set. Add the Supabase Session pooler connection string to "
            "webapp/server/.env (see webapp/docs/SETUP.md, section 6)."
        )
    parts = urlsplit(url)
    if parts.query:
        kept = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                if k not in _NON_LIBPQ_OPTIONS]
        url = urlunsplit(parts._replace(query=urlencode(kept)))
    return url


def connect(**kwargs):
    """Open a psycopg connection to the database.

    prepare_threshold=None turns off server-side prepared statements, which keeps the
    connection compatible with Supabase's pooler in both session and transaction mode.
    """
    import psycopg

    kwargs.setdefault("prepare_threshold", None)
    kwargs.setdefault("connect_timeout", 15)
    return psycopg.connect(database_url(), **kwargs)
