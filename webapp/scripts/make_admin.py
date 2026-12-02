"""Give a user the admin role (they can reject reports on the website), or take it away.

    python webapp/scripts/make_admin.py you@example.com            # make admin
    python webapp/scripts/make_admin.py you@example.com --remove   # no longer admin
    python webapp/scripts/make_admin.py --list                     # who is admin

The person must have signed in to the website at least once (that creates their account).
Admins see a "Reject report" button on report pages after reloading them.
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app.settings import connect  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description="Manage RoadVision admins.")
    parser.add_argument("email", nargs="?")
    parser.add_argument("--remove", action="store_true")
    parser.add_argument("--list", action="store_true")
    args = parser.parse_args()
    if not args.list and not args.email:
        parser.error("give an email address, or --list")

    with connect() as conn:
        if args.list:
            rows = conn.execute("""select u.email, a.added_at from admins a join auth.users u on u.id = a.user_id
                                   order by a.added_at""").fetchall()
            for email, added in rows:
                print(f"  {email}  (since {added:%Y-%m-%d})")
            print(f"{len(rows)} admin(s).")
            return

        row = conn.execute("select id from auth.users where lower(email) = lower(%s)", (args.email.strip(),)).fetchone()
        if row is None:
            sys.exit(f"No account for {args.email}. Ask them to sign in to the website once first.")
        if args.remove:
            n = conn.execute("delete from admins where user_id = %s", (row[0],)).rowcount
            print(f"{args.email} is no longer an admin." if n else f"{args.email} was not an admin.")
        else:
            conn.execute("insert into admins (user_id) values (%s) on conflict do nothing", (row[0],))
            print(f"{args.email} is now an admin. Reload the website to see the Reject buttons.")
        conn.commit()


if __name__ == "__main__":
    main()
