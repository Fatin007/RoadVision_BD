"""Settings from environment variables, with webapp/server/.env loaded for local runs."""

import os
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from dotenv import load_dotenv

SERVER_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SERVER_DIR.parent.parent

# Real environment variables win over the file.
load_dotenv(SERVER_DIR / ".env", override=False)

# Upload and processing limits
MAX_IMAGE_BYTES = int(os.getenv("MAX_IMAGE_MB", "10")) * 1024 * 1024
MAX_IMAGE_SIDE = int(os.getenv("MAX_IMAGE_SIDE", "1280"))   # longest side processed and stored
MAX_VIDEO_BYTES = int(os.getenv("MAX_VIDEO_MB", "50")) * 1024 * 1024
MAX_VIDEO_SECONDS = float(os.getenv("MAX_VIDEO_SECONDS", "60"))
VIDEO_MAX_FRAMES = 30                                        # frames checked per video (1 per second)
DAILY_REPORT_LIMIT = int(os.getenv("DAILY_REPORT_LIMIT", "20"))  # per user, resets at midnight in Dhaka
CLUSTER_RADIUS_M = 6.1                                       # 20 ft


def env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip().strip('"').strip("'")


def require(name: str, hint: str) -> str:
    value = env(name)
    if not value:
        raise RuntimeError(f"{name} is not set in webapp/server/.env ({hint}).")
    return value


# Query options that some tools add to Supabase connection strings but libpq rejects.
_NON_LIBPQ_OPTIONS = {"pgbouncer", "connection_limit", "pool_timeout", "schema"}


def database_url() -> str:
    url = require("DATABASE_URL", "Supabase Session pooler connection string, see webapp/docs/SETUP.md section 6")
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


def supabase_url() -> str:
    return require("SUPABASE_URL", "Project URL from the Supabase dashboard").rstrip("/")


def supabase_secret_key() -> str:
    return require("SUPABASE_SECRET_KEY", "sb_secret_... key from the Supabase dashboard")


def jwks_url() -> str:
    return env("SUPABASE_JWKS_URL") or f"{supabase_url()}/auth/v1/.well-known/jwks.json"


def cloudinary_url() -> str:
    return require("CLOUDINARY_URL", "cloudinary://<api_key>:<api_secret>@<cloud_name>, see SETUP.md section 7")


def cloudinary_folder() -> str:
    return env("CLOUDINARY_FOLDER", "roadvision") or "roadvision"


def ffmpeg_bin(tool: str) -> str:
    """Path to ffmpeg / ffprobe: FFMPEG_DIR if set, else whatever is on PATH."""
    folder = env("FFMPEG_DIR")
    return str(Path(folder) / tool) if folder else tool


def notify_live() -> bool:
    """True only when NOTIFY_LIVE is explicitly on: emails then go to real authorities."""
    return env("NOTIFY_LIVE").lower() in ("1", "true", "yes", "on")
