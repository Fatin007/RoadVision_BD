"""Send today's email digest to road authorities (or to your test inbox).

    python webapp/scripts/run_digest.py --dry-run          # list what would be sent; sends nothing
    python webapp/scripts/run_digest.py --preview out.html # write the first email to a file; sends nothing
    python webapp/scripts/run_digest.py                    # send

Test mode is the default: with NOTIFY_LIVE=false every digest goes to NOTIFY_TEST_INBOX and
potholes are not marked as notified. Running it twice on the same day sends nothing new.
Doesn't need the API to be running; it talks to the database directly.
"""

import argparse
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app import db, notify, settings  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description="Send the daily authority digest.")
    parser.add_argument("--dry-run", action="store_true", help="show what would be sent, send nothing")
    parser.add_argument("--preview", metavar="FILE", help="write the first digest's HTML to FILE, send nothing")
    args = parser.parse_args()

    live = settings.notify_live()
    print(f"Mode: {'LIVE - real authorities' if live else 'test - everything goes to NOTIFY_TEST_INBOX'}")
    try:
        if args.preview:
            digests = notify.find_digests(live)
            if not digests:
                print("Nothing to send today, so there is nothing to preview.")
                return
            subject, html, _ = notify.render(digests[0], settings.env("SITE_URL", "http://localhost:3000"))
            Path(args.preview).write_text(html, encoding="utf-8")
            print(f"Preview of the digest for {digests[0].name} written to {args.preview}")
            print(f"Subject: {subject}")
            return

        summary = notify.run_digest(dry_run=args.dry_run)
    finally:
        db.close_pool()

    if not summary["authorities"]:
        print("Nothing to send: no pothole qualifies today (or all were included in the last 14 days).")
    for a in summary["authorities"]:
        state = "would send" if args.dry_run else ("sent" if a.get("sent") else "FAILED")
        print(f"  {state:10s} {a['authority']}: potholes {', '.join(f'#{i}' for i in a['potholes'])}")
    if summary["errors"]:
        print("Errors:\n  " + "\n  ".join(summary["errors"]))
        sys.exit(1)


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:
        sys.exit(str(exc))
