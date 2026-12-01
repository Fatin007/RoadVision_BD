"""Apply database migrations in webapp/db/migrations/ that haven't run yet.

    python webapp/scripts/migrate.py            # apply pending migrations
    python webapp/scripts/migrate.py --status   # list applied and pending ones

Each .sql file runs in its own transaction and is recorded in public.schema_migrations,
so running the script again only applies new files.
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app.settings import REPO_ROOT, connect  # noqa: E402

MIGRATIONS = REPO_ROOT / "webapp" / "db" / "migrations"

BOOKKEEPING = """
create table if not exists public.schema_migrations (
  version    text primary key,
  applied_at timestamptz not null default now()
);
alter table public.schema_migrations enable row level security;
"""


def main():
    parser = argparse.ArgumentParser(description="Apply pending database migrations.")
    parser.add_argument("--status", action="store_true", help="only show what is applied / pending")
    args = parser.parse_args()

    files = sorted(MIGRATIONS.glob("*.sql"))
    with connect() as conn:
        conn.execute(BOOKKEEPING)
        conn.commit()
        applied = {row[0] for row in conn.execute("select version from public.schema_migrations")}
        pending = [f for f in files if f.stem not in applied]

        for f in files:
            print(f"  {'applied' if f.stem in applied else 'pending'}  {f.name}")
        if args.status:
            return
        if not pending:
            print("Database is up to date.")
            return

        for f in pending:
            print(f"Applying {f.name} ...", flush=True)
            try:
                with conn.transaction():
                    conn.execute(f.read_text(encoding="utf-8"))
                    conn.execute("insert into public.schema_migrations (version) values (%s)", (f.stem,))
            except Exception as exc:
                print(f"FAILED: {f.name} was rolled back.\n{exc}", file=sys.stderr)
                sys.exit(1)
        print(f"Applied {len(pending)} migration(s).")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:  # e.g. DATABASE_URL missing
        sys.exit(str(exc))
