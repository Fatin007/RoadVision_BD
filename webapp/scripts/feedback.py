"""Read what beta testers sent with the website's Feedback button.

    python webapp/scripts/feedback.py              # the last 7 days, newest first
    python webapp/scripts/feedback.py --days 30
    python webapp/scripts/feedback.py --emails     # also show who sent it (to reply)
    python webapp/scripts/feedback.py --csv out.csv

Without --emails, senders are shown as a short anonymous id.
"""

import argparse
import csv
import sys
import textwrap
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app.location import BANGLADESH_TZ  # noqa: E402
from webapp.server.app.settings import connect  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description="List beta tester feedback.")
    parser.add_argument("--days", type=int, default=7)
    parser.add_argument("--emails", action="store_true", help="show the sender's email address")
    parser.add_argument("--csv", metavar="FILE", help="also write the rows to a CSV file")
    args = parser.parse_args()

    with connect() as conn:
        rows = conn.execute(
            """select f.created_at, f.page, f.lang, f.message, f.user_agent,
                      left(f.user_id::text, 8) as who, u.email
               from feedback f left join auth.users u on u.id = f.user_id
               where f.created_at > now() - make_interval(days => %s)
               order by f.created_at desc""",
            (args.days,),
        ).fetchall()

    if not rows:
        print(f"No feedback in the last {args.days} days.")
        return

    for created, page, lang, message, agent, who, email in rows:
        sender = (email if args.emails else who) or "not signed in"
        phone = "phone" if agent and ("Android" in agent or "iPhone" in agent) else "computer" if agent else "?"
        print(f"{created.astimezone(BANGLADESH_TZ):%Y-%m-%d %H:%M}  {sender}  {page or '-'}  [{lang or '-'}, {phone}]")
        print(textwrap.indent(textwrap.fill(message, 90), "    "))
        print()
    print(f"{len(rows)} message(s) in the last {args.days} days.")

    if args.csv:
        with open(args.csv, "w", newline="", encoding="utf-8-sig") as f:   # utf-8-sig: Bangla opens in Excel
            w = csv.writer(f)
            w.writerow(["created_at", "sender", "page", "lang", "message", "user_agent"])
            for created, page, lang, message, agent, who, email in rows:
                w.writerow([created.isoformat(), (email if args.emails else who) or "", page, lang, message, agent])
        print(f"Wrote {args.csv}")


if __name__ == "__main__":
    main()
