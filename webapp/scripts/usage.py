"""How much of the free plans RoadVision is using: Cloudinary, the Supabase database and
Resend emails, plus report counts.

    python webapp/scripts/usage.py

Compare with the dashboards now and then (Cloudinary: Dashboard → Usage; Supabase:
Project → Reports / Database). Prints no keys or email addresses.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app import settings  # noqa: E402

SUPABASE_FREE_DB_BYTES = 500 * 1024 * 1024
RESEND_FREE_PER_DAY, RESEND_FREE_PER_MONTH = 100, 3000


def mb(n) -> str:
    return f"{(n or 0) / (1024 * 1024):,.1f} MB"


def bar(used, limit) -> str:
    if not limit:
        return ""
    pct = 100 * (used or 0) / limit
    warn = "  << over 80%" if pct >= 80 else ""
    return f"{pct:5.1f}%{warn}"


def cloudinary_usage():
    print("Cloudinary")
    if not settings.env("CLOUDINARY_URL"):
        print("  not configured (CLOUDINARY_URL)\n")
        return
    try:
        import cloudinary.api

        from webapp.server.app.storage import CloudinaryStorage

        CloudinaryStorage(settings.cloudinary_url(), settings.cloudinary_folder())   # configures the SDK
        u = cloudinary.api.usage()
    except Exception as exc:
        print(f"  could not read usage: {type(exc).__name__}\n")
        return
    credits = u.get("credits") or {}
    print(f"  plan            {u.get('plan', '?')}")
    if credits:
        print(f"  credits         {credits.get('usage', 0):.2f} of {credits.get('limit', '?')}"
              f"  {bar(credits.get('usage'), credits.get('limit'))}")
    print(f"  storage         {mb((u.get('storage') or {}).get('usage'))}")
    print(f"  bandwidth       {mb((u.get('bandwidth') or {}).get('usage'))} (last 30 days)")
    print(f"  transformations {(u.get('transformations') or {}).get('usage', 0):,}")
    print(f"  images stored   {u.get('resources', 0):,}\n")


def database_usage():
    print("Supabase database")
    with settings.connect() as conn:
        size = conn.execute("select pg_database_size(current_database())").fetchone()[0]
        print(f"  size            {mb(size)} of {mb(SUPABASE_FREE_DB_BYTES)}  {bar(size, SUPABASE_FREE_DB_BYTES)}")
        print("  largest tables")
        for name, total in conn.execute("""
                select c.relname, pg_total_relation_size(c.oid)
                from pg_class c join pg_namespace n on n.oid = c.relnamespace
                where n.nspname = 'public' and c.relkind = 'r'
                order by 2 desc limit 5"""):
            print(f"    {name:<22}{mb(total):>12}")

        print("\nReports")
        rows = conn.execute("""
            select status::text,
                   count(*) filter (where created_at > now() - interval '1 day'),
                   count(*) filter (where created_at > now() - interval '7 days'),
                   count(*)
            from reports group by 1 order by 4 desc""").fetchall()
        print(f"  {'status':<12}{'24 h':>8}{'7 days':>8}{'total':>8}")
        for status, day, week, total in rows:
            print(f"  {status:<12}{day:>8}{week:>8}{total:>8}")
        videos = conn.execute("select count(*) from reports where media_type = 'video'").fetchone()[0]
        potholes = conn.execute("select count(*) from potholes where report_count > 0").fetchone()[0]
        print(f"  videos: {videos}   potholes on the map: {potholes}")

        print("\nResend emails (from the notifications table)")
        today, month = conn.execute("""
            select count(*) filter (where sent_at >= date_trunc('day', now())),
                   count(*) filter (where sent_at >= date_trunc('month', now()))
            from notifications where status in ('sent', 'test')""").fetchone()
        print(f"  today           {today} of {RESEND_FREE_PER_DAY}  {bar(today, RESEND_FREE_PER_DAY)}")
        print(f"  this month      {month} of {RESEND_FREE_PER_MONTH}  {bar(month, RESEND_FREE_PER_MONTH)}")


if __name__ == "__main__":
    cloudinary_usage()
    database_usage()
