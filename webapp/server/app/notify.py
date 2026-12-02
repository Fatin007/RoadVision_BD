"""Daily email digest to road authorities.

Which potholes go in a digest (plan.md, section 5):
  * reported by at least 2 different people, or once with confidence >= 0.6;
  * not already included in a digest of the same mode in the last 14 days;
  * status 'open' or 'notified' (acknowledged / fixed ones are left alone).
One email per authority, listing its potholes.

Two modes, chosen by NOTIFY_LIVE in webapp/server/.env:
  * test (default): every digest goes to NOTIFY_TEST_INBOX, whatever the authority;
    recorded as status 'test'; potholes are NOT marked as notified.
  * live: only authorities with notify_enabled = true and an email; recorded as
    'sent'; potholes become 'notified'.
"""

import html
import logging
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Protocol
from urllib.parse import urlsplit

import httpx
from psycopg.rows import dict_row

from . import db, settings
from .location import BANGLADESH_TZ

log = logging.getLogger("roadvision.notify")

COOLDOWN_DAYS = 14
MIN_CONFIDENCE = 0.6
MIN_REPORTERS = 2
MAX_LISTED = 50  # potholes shown in one email; the rest are linked

KIND_LABEL = {
    "city_corporation": "City Corporation",
    "cantonment_board": "Cantonment Board",
    "pourashava": "Pourashava",
    "upazila_lged": "LGED Upazila Engineer",
    "rhd": "Roads and Highways Department",
}


@dataclass
class PotholeItem:
    id: int
    lat: float
    lng: float
    status: str
    report_count: int
    reporters: int
    max_confidence: float | None
    first_reported_at: datetime
    last_reported_at: datetime
    detected_public_id: str | None


@dataclass
class Digest:
    authority_id: int
    name: str
    name_bn: str | None
    kind: str
    email: str | None
    potholes: list[PotholeItem] = field(default_factory=list)


@contextmanager
def _tx(conn=None):
    """Use the given connection (tests pass one inside a rolled-back transaction), else a new one."""
    if conn is None:
        with db.transaction() as c:
            yield c
    else:
        with conn.transaction():
            yield conn


# --- Choosing what to send ---------------------------------------------------------------

def find_digests(live: bool, conn=None) -> list[Digest]:
    record_status = "sent" if live else "test"
    with _tx(conn) as conn:
        rows = conn.cursor(row_factory=dict_row).execute(
            """
            with candidates as (
              select p.*, ST_Y(p.location::geometry) as lat, ST_X(p.location::geometry) as lng,
                     (select count(distinct r.user_id) from reports r
                       where r.pothole_id = p.id and r.status = 'done') as reporters,
                     (select s.public_id from reports r
                        join report_stages s on s.report_id = r.id and s.stage = 'detected'
                       where r.pothole_id = p.id and r.status = 'done'
                       order by r.created_at desc limit 1) as detected_public_id
              from potholes p
              where p.report_count > 0
                and p.status in ('open', 'notified')
                and p.authority_id is not null
                and not exists (
                  select 1 from notifications n
                  where n.status = %(record_status)s
                    and p.id = any (n.pothole_ids)
                    and n.sent_at > now() - make_interval(days => %(cooldown)s))
            )
            select c.id, c.lat, c.lng, c.status::text, c.report_count, c.reporters, c.max_confidence,
                   c.first_reported_at, c.last_reported_at, c.detected_public_id,
                   a.id as authority_id, a.name, a.name_bn, a.kind::text as kind, a.email
            from candidates c
            join authorities a on a.id = c.authority_id
            where (c.reporters >= %(min_reporters)s or c.max_confidence >= %(min_conf)s)
              and (not %(live)s or (a.notify_enabled and a.email is not null and a.email <> ''))
            order by a.name, c.last_reported_at desc
            """,
            {"record_status": record_status, "cooldown": COOLDOWN_DAYS, "min_reporters": MIN_REPORTERS,
             "min_conf": MIN_CONFIDENCE, "live": live},
        ).fetchall()

    digests: dict[int, Digest] = {}
    for r in rows:
        d = digests.setdefault(r["authority_id"], Digest(r["authority_id"], r["name"], r["name_bn"], r["kind"], r["email"]))
        d.potholes.append(PotholeItem(
            id=r["id"], lat=r["lat"], lng=r["lng"], status=r["status"], report_count=r["report_count"],
            reporters=r["reporters"], max_confidence=r["max_confidence"],
            first_reported_at=r["first_reported_at"], last_reported_at=r["last_reported_at"],
            detected_public_id=r["detected_public_id"],
        ))
    return list(digests.values())


# --- The email ---------------------------------------------------------------------------

def _cloud_name() -> str | None:
    url = settings.env("CLOUDINARY_URL")
    return urlsplit(url).hostname if url else None


def render(d: Digest, site_url: str, today: date | None = None) -> tuple[str, str, str]:
    """Subject, HTML and plain-text body for one authority's digest."""
    today = today or date.today()
    site = site_url.rstrip("/")
    cloud = _cloud_name()
    n = len(d.potholes)
    subject = f"{n} pothole{'s' if n != 1 else ''} reported in your area · RoadVision BD · {today:%d %b %Y}"
    e = html.escape
    authority_url = f"{site}/authority/{d.authority_id}"

    rows_html, rows_text = [], []
    for p in d.potholes[:MAX_LISTED]:
        first, last = p.first_reported_at.astimezone(BANGLADESH_TZ), p.last_reported_at.astimezone(BANGLADESH_TZ)
        page = f"{site}/pothole/{p.id}"
        maps = f"https://www.google.com/maps?q={p.lat:.6f},{p.lng:.6f}"
        conf = f"{round(p.max_confidence * 100)}%" if p.max_confidence is not None else "–"
        people = f"{p.reporters} reporter{'s' if p.reporters != 1 else ''}" if p.reporters else "1 report"
        thumb = (f'<img src="https://res.cloudinary.com/{cloud}/image/upload/w_240,h_180,c_fill,g_auto,f_jpg,q_auto/'
                 f'{e(p.detected_public_id)}" width="120" height="90" alt="" style="display:block;border-radius:6px">'
                 if cloud and p.detected_public_id else "")
        rows_html.append(f"""
          <tr>
            <td style="padding:10px 12px 10px 0;vertical-align:top">{thumb}</td>
            <td style="padding:10px 0;vertical-align:top;font-size:14px;line-height:1.5">
              <a href="{e(page)}" style="color:#1d4ed8;font-weight:600">Pothole #{p.id}</a><br>
              {p.report_count} report{'s' if p.report_count != 1 else ''} · {people} · confidence {conf}<br>
              First reported {first:%d %b %Y}, latest {last:%d %b %Y}<br>
              <a href="{e(maps)}" style="color:#1d4ed8">{p.lat:.5f}, {p.lng:.5f} on Google Maps</a>
            </td>
          </tr>""")
        rows_text.append(f"- Pothole #{p.id}: {p.report_count} report(s), confidence {conf}, "
                         f"{p.lat:.5f},{p.lng:.5f}\n  {page}\n  {maps}")
    more = n - min(n, MAX_LISTED)
    more_html = f'<p style="font-size:14px">…and {more} more on <a href="{e(authority_url)}">your area page</a>.</p>' if more else ""

    bn = f'<div style="color:#555">{e(d.name_bn)}</div>' if d.name_bn else ""
    body = f"""<!doctype html>
<html><body style="margin:0;padding:0;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#111">
  <div style="max-width:640px;margin:0 auto;padding:24px">
    <div style="background:#fff;border-radius:10px;padding:24px">
      <div style="font-size:13px;color:#666">RoadVision BD · {today:%d %B %Y}</div>
      <h1 style="font-size:20px;margin:8px 0 4px">{n} pothole{'s' if n != 1 else ''} reported in your area</h1>
      <div style="font-size:15px;font-weight:600">{e(d.name)}</div>{bn}
      <p style="font-size:14px;line-height:1.6;margin-top:16px">
        Residents photographed the potholes below. Each photo was checked by an image-processing pipeline and a
        pothole-detection model, and its location falls within your {e(KIND_LABEL.get(d.kind, 'area'))} area.
        Each link shows the photos and their exact position.
      </p>
      <p style="font-size:14px;line-height:1.6">
        নাগরিকরা নিচের গর্তগুলোর ছবি তুলেছেন। প্রতিটি লিংকে ছবি ও সঠিক অবস্থান দেখা যাবে।
      </p>
      <table cellpadding="0" cellspacing="0" style="width:100%;border-top:1px solid #e5e7eb">{''.join(rows_html)}
      </table>
      {more_html}
      <p style="font-size:14px;margin-top:20px">
        <a href="{e(authority_url)}" style="background:#2563eb;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-weight:600">
          See all potholes in your area</a>
      </p>
    </div>
    <p style="font-size:12px;color:#777;line-height:1.5;margin-top:16px">
      You receive this summary at most once a day, only when new potholes are reported; a pothole is repeated after
      {COOLDOWN_DAYS} days if it is still open. Locations come from phone GPS or a pin set by the reporter and can be
      off by several metres. Reply to this email if this area is not yours or to stop these summaries.
    </p>
  </div>
</body></html>"""

    text = (f"RoadVision BD · {today:%d %B %Y}\n{n} pothole(s) reported in your area: {d.name}\n\n"
            + "\n".join(rows_text)
            + (f"\n...and {more} more." if more else "")
            + f"\n\nAll potholes in your area: {authority_url}\n\n"
            f"You receive this at most once a day. Reply if this area is not yours or to stop these summaries.\n")
    return subject, body, text


# --- Sending -----------------------------------------------------------------------------

class Sender(Protocol):
    def send(self, *, to: str, subject: str, html: str, text: str, idempotency_key: str) -> str: ...


class ResendSender:
    """Sends through Resend's HTTP API. https://resend.com/docs/api-reference/emails/send-email"""

    def __init__(self, api_key: str, sender: str, reply_to: str | None = None):
        self.api_key, self.sender, self.reply_to = api_key, sender, reply_to

    def send(self, *, to: str, subject: str, html: str, text: str, idempotency_key: str) -> str:
        payload = {"from": self.sender, "to": [to], "subject": subject, "html": html, "text": text}
        if self.reply_to:
            payload["reply_to"] = self.reply_to
        resp = httpx.post(
            "https://api.resend.com/emails",
            json=payload,
            headers={"Authorization": f"Bearer {self.api_key}", "Idempotency-Key": idempotency_key},
            timeout=30,
        )
        if resp.status_code >= 300:
            try:
                message = resp.json().get("message", resp.text)
            except ValueError:
                message = resp.text
            raise RuntimeError(f"Resend rejected the email ({resp.status_code}): {message[:300]}")
        return resp.json().get("id", "")


def default_sender() -> ResendSender:
    return ResendSender(
        settings.require("RESEND_API_KEY", "API key from resend.com, see SETUP.md section 8"),
        settings.env("NOTIFY_FROM", "RoadVision BD <onboarding@resend.dev>"),
        settings.env("NOTIFY_REPLY_TO") or None,
    )


def _record(d: Digest, live: bool, provider_id: str, conn=None) -> None:
    ids = [p.id for p in d.potholes]
    with _tx(conn) as conn:
        conn.execute(
            "insert into notifications (authority_id, pothole_ids, provider_id, status) values (%s, %s, %s, %s)",
            (d.authority_id, ids, provider_id, "sent" if live else "test"),
        )
        if live:
            conn.execute(
                """update potholes set notified_at = now(),
                          status = case when status = 'open' then 'notified'::pothole_status else status end
                   where id = any(%s)""",
                (ids,),
            )


def run_digest(*, dry_run: bool = False, sender: Sender | None = None, live: bool | None = None,
               today: date | None = None, conn=None) -> dict:
    """Build and send today's digests. Returns a summary that is safe to show (no email addresses)."""
    live = settings.notify_live() if live is None else live
    today = today or date.today()
    site = settings.env("SITE_URL", "http://localhost:3000")
    test_inbox = settings.env("NOTIFY_TEST_INBOX")
    if not live and not dry_run and not test_inbox:
        raise RuntimeError("NOTIFY_TEST_INBOX is not set in webapp/server/.env (your own email address for test digests).")

    digests = find_digests(live, conn)
    summary = {"mode": "live" if live else "test", "dry_run": dry_run, "authorities": [], "errors": []}
    if digests and not dry_run and sender is None:
        sender = default_sender()

    for d in digests:
        entry = {"authority": d.name, "potholes": [p.id for p in d.potholes]}
        summary["authorities"].append(entry)
        if dry_run:
            continue
        subject, body, text = render(d, site, today)
        to = d.email if live else test_inbox
        key = f"roadvision-{'live' if live else 'test'}-{d.authority_id}-{today.isoformat()}-{len(d.potholes)}"
        try:
            provider_id = sender.send(to=to, subject=subject, html=body, text=text, idempotency_key=key)
            _record(d, live, provider_id, conn)
            entry["sent"] = True
            log.info("digest sent: %s (%d potholes, %s mode)", d.name, len(d.potholes), summary["mode"])
        except Exception as exc:
            entry["sent"] = False
            summary["errors"].append(f"{d.name}: {exc}")
            log.error("digest for %s failed: %s", d.name, exc)
    return summary
