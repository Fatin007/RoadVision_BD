"""The authority email digest: who qualifies, test vs live mode, no repeats, failures.

Runs inside a rolled-back transaction (the `db` fixture), with a fake email sender, so
nothing is sent and nothing is left behind. Real potholes already in the database may
also appear in digests; assertions only look at the potholes each test creates.
"""

from datetime import date

import pytest

from webapp.server.app import notify
from webapp.server.tests.test_geo_db import free_spot


class FakeSender:
    def __init__(self, fail=False):
        self.sent, self.fail = [], fail

    def send(self, *, to, subject, html, text, idempotency_key):
        if self.fail:
            raise RuntimeError("simulated outage")
        self.sent.append({"to": to, "subject": subject, "html": html, "text": text, "key": idempotency_key})
        return f"fake-{len(self.sent)}"


@pytest.fixture
def test_inbox(monkeypatch):
    monkeypatch.setenv("NOTIFY_TEST_INBOX", "inbox@example.test")
    monkeypatch.setenv("SITE_URL", "https://roadvision.example")
    return "inbox@example.test"


def make_pothole(db, confidence=0.8, users=(None,)):
    """A pothole at a free spot in Dhaka South with one done report per user."""
    lat, lng = free_spot(db)
    pid = None
    for i, user in enumerate(users):
        rid = db.execute(
            """insert into reports (user_id, location, location_source, media_type, status, max_confidence)
               values (%s, ST_Project(ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s, 0),
                       'device', 'image', 'done', %s) returning id""",
            (user, lng, lat, i * 1.0, confidence)).fetchone()[0]
        pid = db.execute("select cluster_report(%s)", (rid,)).fetchone()[0]
    return pid


def potholes_in(summary):
    return {p for a in summary["authorities"] for p in a["potholes"]}


def two_users(db):
    users = [r[0] for r in db.execute("select id from auth.users order by created_at limit 2")]
    if len(users) < 2:
        pytest.skip("needs two Supabase users")
    return users


# --- Who qualifies --------------------------------------------------------------------------

def test_confident_single_report_qualifies_weak_one_does_not(db, test_inbox):
    strong = make_pothole(db, confidence=0.75)
    weak = make_pothole(db, confidence=0.4)
    found = {p.id for d in notify.find_digests(live=False, conn=db) for p in d.potholes}
    assert strong in found and weak not in found


def test_two_different_reporters_qualify_even_with_low_confidence(db, test_inbox):
    a, b = two_users(db)
    pid = make_pothole(db, confidence=0.3, users=(a, b))
    same_user_twice = make_pothole(db, confidence=0.3, users=(a, a))
    found = {p.id for d in notify.find_digests(live=False, conn=db) for p in d.potholes}
    assert pid in found and same_user_twice not in found


def test_fixed_potholes_are_skipped(db, test_inbox):
    pid = make_pothole(db)
    db.execute("update potholes set status = 'fixed' where id = %s", (pid,))
    assert pid not in {p.id for d in notify.find_digests(live=False, conn=db) for p in d.potholes}


# --- Test mode ------------------------------------------------------------------------------

def test_test_mode_sends_to_inbox_and_does_not_mark_potholes(db, test_inbox):
    pid = make_pothole(db)
    sender = FakeSender()
    summary = notify.run_digest(sender=sender, live=False, conn=db)

    assert pid in potholes_in(summary) and not summary["errors"]
    assert sender.sent and all(m["to"] == test_inbox for m in sender.sent)
    status, notified_at = db.execute("select status, notified_at from potholes where id = %s", (pid,)).fetchone()
    assert status == "open" and notified_at is None
    assert db.execute("select count(*) from notifications where status = 'test' and %s = any(pothole_ids)",
                      (pid,)).fetchone()[0] == 1


def test_running_again_the_same_day_sends_nothing_new(db, test_inbox):
    pid = make_pothole(db)
    notify.run_digest(sender=FakeSender(), live=False, conn=db)
    again = FakeSender()
    summary = notify.run_digest(sender=again, live=False, conn=db)
    assert pid not in potholes_in(summary)


# --- Live mode ------------------------------------------------------------------------------

def test_live_mode_only_reaches_enabled_authorities_and_marks_potholes(db, test_inbox):
    pid = make_pothole(db)
    dscc = db.execute("select id from authorities where code = 'cc:dhaka-south'").fetchone()[0]

    db.execute("update authorities set notify_enabled = false, email = 'dscc@example.test' where id = %s", (dscc,))
    assert pid not in potholes_in(notify.run_digest(sender=FakeSender(), live=True, conn=db))

    db.execute("update authorities set notify_enabled = true where id = %s", (dscc,))
    sender = FakeSender()
    summary = notify.run_digest(sender=sender, live=True, conn=db)
    assert pid in potholes_in(summary)
    assert any(m["to"] == "dscc@example.test" for m in sender.sent)
    assert all(m["to"] != test_inbox for m in sender.sent)
    status, notified_at = db.execute("select status, notified_at from potholes where id = %s", (pid,)).fetchone()
    assert status == "notified" and notified_at is not None
    assert pid not in potholes_in(notify.run_digest(sender=FakeSender(), live=True, conn=db))


def test_test_digests_do_not_block_live_ones(db, test_inbox):
    pid = make_pothole(db)
    db.execute("update authorities set notify_enabled = true, email = 'dscc@example.test' where code = 'cc:dhaka-south'")
    notify.run_digest(sender=FakeSender(), live=False, conn=db)
    assert pid in potholes_in(notify.run_digest(sender=FakeSender(), live=True, conn=db))


# --- Failures and safety -------------------------------------------------------------------

def test_failed_send_is_reported_and_not_recorded(db, test_inbox):
    pid = make_pothole(db)
    summary = notify.run_digest(sender=FakeSender(fail=True), live=False, conn=db)
    assert summary["errors"] and pid in potholes_in(summary)
    assert db.execute("select count(*) from notifications where %s = any(pothole_ids)", (pid,)).fetchone()[0] == 0
    # ...so it is tried again next time
    assert pid in potholes_in(notify.run_digest(sender=FakeSender(), live=False, conn=db))


def test_test_mode_requires_an_inbox(db, monkeypatch):
    monkeypatch.setenv("NOTIFY_TEST_INBOX", "")
    with pytest.raises(RuntimeError, match="NOTIFY_TEST_INBOX"):
        notify.run_digest(sender=FakeSender(), live=False, conn=db)


def test_dry_run_sends_and_records_nothing(db, test_inbox):
    pid = make_pothole(db)
    sender = FakeSender()
    summary = notify.run_digest(sender=sender, live=False, dry_run=True, conn=db)
    assert pid in potholes_in(summary) and not sender.sent
    assert db.execute("select count(*) from notifications where %s = any(pothole_ids)", (pid,)).fetchone()[0] == 0


def test_email_content_links_and_escapes(db, test_inbox):
    pid = make_pothole(db)
    digest = next(d for d in notify.find_digests(live=False, conn=db) if pid in {p.id for p in d.potholes})
    digest.name = 'Test <script>alert(1)</script> & Co'
    subject, html, text = notify.render(digest, "https://roadvision.example", date(2026, 12, 2))

    assert "02 Dec 2026" in subject
    assert f"https://roadvision.example/pothole/{pid}" in html and f"https://roadvision.example/pothole/{pid}" in text
    assert f"https://roadvision.example/authority/{digest.authority_id}" in html
    assert "<script>" not in html and "&lt;script&gt;" in html
    assert "google.com/maps?q=" in html
