"""The upload API end to end: real model and database, images kept in memory instead of
Cloudinary, and the signed-in user faked. Every row created is deleted afterwards.
"""

import io
import tempfile
import time
import uuid
from pathlib import Path

import pytest
from PIL import Image

from webapp.server.app import auth, db, main
from webapp.server.app.storage import MemoryStorage

from .test_video import make_video, needs_ffmpeg

SAMPLE = Path(__file__).parent / "data" / "pothole.jpg"
MOTIJHEEL = {"lat": "23.7330", "lng": "90.4172"}   # Dhaka South
GULSHAN = (23.7925, 90.4078)                       # Dhaka North
TEST_USER = auth.User(id=None, email="tests@roadvision.local")  # no auth.users row needed


class FailingStorage(MemoryStorage):
    def upload(self, report_id, stage, jpeg):
        if stage == "detected":
            raise RuntimeError("simulated storage outage")
        return super().upload(report_id, stage, jpeg)


@pytest.fixture(scope="module")
def client(_conn):
    from fastapi.testclient import TestClient

    main.app.dependency_overrides[auth.current_user] = lambda: TEST_USER
    main.app.dependency_overrides[auth.optional_user] = lambda: TEST_USER
    with TestClient(main.app) as c:
        main.state.storage = MemoryStorage()
        assert main.state.model_ready.wait(120) and main.state.model_status == "ready"
        assert main.state.database_status == "ready"
        yield c
    main.app.dependency_overrides.clear()


@pytest.fixture
def created(_conn):
    """Collects report ids; deletes them and any potholes they created afterwards."""
    ids: list[str] = []
    yield ids
    if not ids:
        return
    with db.transaction() as conn:
        potholes = [r["pothole_id"] for r in conn.execute(
            "select pothole_id from reports where id = any(%s::uuid[]) and pothole_id is not null", (ids,))]
        conn.execute("delete from reports where id = any(%s::uuid[])", (ids,))
        conn.execute("""delete from potholes p where p.id = any(%s)
                        and not exists (select 1 from reports r where r.pothole_id = p.id)""", (potholes,))


def jpeg(path=SAMPLE, gps=None) -> bytes:
    img = Image.open(path).convert("RGB")
    exif = Image.Exif()
    if gps:
        lat, lng = gps
        def dms(v):
            d = int(v); m = int((v - d) * 60); s = (v - d - m / 60) * 3600
            return (float(d), float(m), round(s, 4))
        exif[0x8825] = {1: "N", 2: dms(lat), 3: "E", 4: dms(lng)}
    buf = io.BytesIO()
    img.save(buf, "JPEG", exif=exif, quality=92)
    return buf.getvalue()


def upload(client, data: bytes, form=None, content_type="image/jpeg"):
    return client.post("/reports", files={"file": ("photo.jpg", data, content_type)}, data=form or {})


def upload_video(client, data: bytes, form=None, name="clip.mp4"):
    return client.post("/reports", files={"file": (name, data, "video/mp4")}, data=form or {})


def leftover_uploads() -> list[Path]:
    """Temporary video folders the API should always have deleted."""
    return list(Path(tempfile.gettempdir()).glob("rv-upload-*"))


def blank_jpeg() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (320, 240), (128, 128, 128)).save(buf, "JPEG")
    return buf.getvalue()


@pytest.fixture
def real_user(_conn):
    """A throwaway auth.users row (the daily limit and admins need a real user id)."""
    uid = str(uuid.uuid4())
    with db.transaction() as conn:
        conn.execute("insert into auth.users (id, email, aud, role) values (%s, %s, 'authenticated', 'authenticated')",
                     (uid, f"test-{uid[:8]}@roadvision.local"))
    user = auth.User(id=uid, email=None)
    main.app.dependency_overrides[auth.current_user] = lambda: user
    main.app.dependency_overrides[auth.optional_user] = lambda: user
    yield user
    main.app.dependency_overrides[auth.current_user] = lambda: TEST_USER
    main.app.dependency_overrides[auth.optional_user] = lambda: TEST_USER
    with db.transaction() as conn:
        pothole_ids = [r["pothole_id"] for r in conn.execute(
            "select pothole_id from reports where user_id = %s and pothole_id is not null", (uid,))]
        conn.execute("delete from reports where user_id = %s", (uid,))
        conn.execute("""delete from potholes p where p.id = any(%s)
                        and not exists (select 1 from reports r where r.pothole_id = p.id)""", (pothole_ids,))
        conn.execute("delete from auth.users where id = %s", (uid,))   # admins row goes with it (cascade)


def make_admin(user):
    with db.transaction() as conn:
        conn.execute("insert into admins (user_id) values (%s)", (user.id,))


def wait_until_processed(client, report_id, timeout=120):
    deadline = time.time() + timeout
    while time.time() < deadline:
        body = client.get(f"/reports/{report_id}").json()
        if body["status"] != "processing":
            return body
        time.sleep(0.5)
    raise AssertionError("report still processing")


# --- Happy path --------------------------------------------------------------------------

def test_upload_is_processed_end_to_end(client, created):
    resp = upload(client, jpeg(), {**MOTIJHEEL, "location_source": "device", "accuracy_m": "8"})
    assert resp.status_code == 202, resp.text
    body = resp.json()
    created.append(body["id"])
    assert body["status"] == "processing"
    assert body["location"]["source"] == "device" and body["location"]["accuracy_m"] == 8
    assert body["authority"]["name"] == "Dhaka South City Corporation"

    report = wait_until_processed(client, body["id"])
    assert report["status"] == "done", report.get("error")
    assert set(report["stages"]) == {"original", "enhanced", "restored", "morphology", "segmented", "detected"}
    assert report["pothole_count"] >= 1 and report["pothole_id"]
    assert report["authority_name"] == "Dhaka South City Corporation"
    assert report["detections"][0]["conf"] == report["max_confidence"]
    assert report["model"] == "best.pt" and report["processing_ms"] > 0
    assert report["is_mine"] is True

    stored = [k for k in main.state.storage.files if f"/{body['id']}/" in k]
    assert len(stored) == 6


def test_gps_in_photo_wins_over_browser_location(client, created):
    resp = upload(client, jpeg(gps=GULSHAN), {**MOTIJHEEL, "location_source": "device"})
    assert resp.status_code == 202, resp.text
    body = resp.json()
    created.append(body["id"])
    assert body["location"]["source"] == "exif"
    assert body["location"]["lat"] == pytest.approx(GULSHAN[0], abs=1e-4)
    assert body["authority"]["name"] == "Dhaka North City Corporation"
    wait_until_processed(client, body["id"])


def test_photo_without_potholes_is_not_stored(client, created):
    blank = io.BytesIO()
    Image.new("RGB", (640, 480), (128, 128, 128)).save(blank, "JPEG")
    resp = upload(client, blank.getvalue(), MOTIJHEEL)
    assert resp.status_code == 202
    created.append(resp.json()["id"])

    report = wait_until_processed(client, resp.json()["id"])
    assert report["status"] == "no_pothole"
    assert report["stages"] == {} and report["pothole_id"] is None
    assert not [k for k in main.state.storage.files if resp.json()["id"] in k]


def test_storage_failure_marks_report_failed_and_cleans_up(client, created):
    main.state.storage = FailingStorage()
    try:
        resp = upload(client, jpeg(), MOTIJHEEL)
        created.append(resp.json()["id"])
        report = wait_until_processed(client, resp.json()["id"])
    finally:
        failing, main.state.storage = main.state.storage, MemoryStorage()
    assert report["status"] == "failed"
    assert "try uploading again" in report["error"]
    assert report["pothole_id"] is None
    assert not failing.files  # the stages uploaded before the failure were deleted


# --- Rejected uploads ----------------------------------------------------------------------

def test_location_outside_bangladesh_is_rejected(client):
    resp = upload(client, jpeg(), {"lat": "22.5726", "lng": "88.3639"})  # Kolkata
    assert resp.status_code == 422 and "outside Bangladesh" in resp.json()["detail"]


def test_missing_location_is_rejected(client):
    resp = upload(client, jpeg())
    assert resp.status_code == 422 and "no location" in resp.json()["detail"]


def test_bad_location_source_is_rejected(client):
    resp = upload(client, jpeg(), {**MOTIJHEEL, "location_source": "video_meta"})
    assert resp.status_code == 422


def test_non_image_is_rejected(client):
    resp = upload(client, b"%PDF-1.7 not a photo", MOTIJHEEL, content_type="application/pdf")
    assert resp.status_code == 415


def test_unreadable_video_is_rejected(client):
    resp = upload_video(client, b"\x00\x00\x00\x18ftypmp42 not really", MOTIJHEEL)
    assert resp.status_code == 415 and "video" in resp.json()["detail"]
    assert not leftover_uploads()


def test_too_large_upload_is_rejected(client, monkeypatch):
    monkeypatch.setattr(main.settings, "MAX_IMAGE_BYTES", 1000)
    resp = upload(client, jpeg(), MOTIJHEEL)
    assert resp.status_code == 413


# --- Reading reports and auth ---------------------------------------------------------------

def test_unknown_report_is_404(client):
    assert client.get("/reports/00000000-0000-0000-0000-000000000000").status_code == 404
    assert client.get("/reports/not-a-uuid").status_code == 404


def test_upload_requires_sign_in(client):
    main.app.dependency_overrides.pop(auth.current_user)
    try:
        assert upload(client, jpeg(), MOTIJHEEL).status_code == 401
        resp = client.post("/reports", files={"file": ("p.jpg", jpeg(), "image/jpeg")}, data=MOTIJHEEL,
                           headers={"Authorization": "Bearer not.a.real.token"})
        assert resp.status_code == 401
    finally:
        main.app.dependency_overrides[auth.current_user] = lambda: TEST_USER


def test_health_reports_all_parts(client):
    body = client.get("/health").json()
    assert body["model"] == "ready" and body["database"] == "ready" and body["storage"]


# --- Digest endpoint -------------------------------------------------------------------------

def test_digest_endpoint_needs_the_secret(client, monkeypatch):
    monkeypatch.setenv("DIGEST_SECRET", "s3cret-for-tests")
    assert client.post("/jobs/digest?dry_run=true").status_code == 401
    assert client.post("/jobs/digest?dry_run=true", headers={"X-Digest-Secret": "wrong"}).status_code == 401
    resp = client.post("/jobs/digest?dry_run=true", headers={"X-Digest-Secret": "s3cret-for-tests"})
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["dry_run"] is True and body["mode"] in ("test", "live")


def test_digest_endpoint_is_off_without_a_secret(client, monkeypatch):
    monkeypatch.setenv("DIGEST_SECRET", "")
    assert client.post("/jobs/digest", headers={"X-Digest-Secret": "anything"}).status_code == 503


# --- Video -------------------------------------------------------------------------------------

@needs_ffmpeg
def test_video_is_processed_using_its_own_gps(client, created, tmp_path):
    clip = make_video(tmp_path / "v.mp4", seconds=4, location="+23.7330+090.4172/").read_bytes()
    resp = upload_video(client, clip, {"lat": "23.7925", "lng": "90.4078"})  # GPS in the video wins
    assert resp.status_code == 202, resp.text
    body = resp.json()
    created.append(body["id"])
    assert body["media_type"] == "video" and body["location"]["source"] == "video_meta"
    assert body["authority"]["name"] == "Dhaka South City Corporation"

    report = wait_until_processed(client, body["id"])
    assert report["status"] == "done", report.get("error")
    assert report["media_type"] == "video"
    assert report["video_duration_s"] == pytest.approx(4, abs=0.3)
    assert 0 <= report["video_frame_s"] <= 4
    assert len(report["stages"]) == 6
    assert not leftover_uploads()        # the video itself is never kept


@needs_ffmpeg
def test_video_without_gps_uses_the_browser_location(client, created, tmp_path):
    clip = make_video(tmp_path / "v.mp4", seconds=2).read_bytes()
    resp = upload_video(client, clip, {**MOTIJHEEL, "location_source": "device", "accuracy_m": "12"})
    assert resp.status_code == 202, resp.text
    created.append(resp.json()["id"])
    assert resp.json()["location"]["source"] == "device"
    wait_until_processed(client, resp.json()["id"])

    resp = upload_video(client, clip)
    assert resp.status_code == 422 and "no location" in resp.json()["detail"]
    assert not leftover_uploads()


@needs_ffmpeg
def test_too_long_video_is_rejected(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main.settings, "MAX_VIDEO_SECONDS", 2)
    clip = make_video(tmp_path / "v.mp4", seconds=4, source="grey").read_bytes()
    resp = upload_video(client, clip, MOTIJHEEL)
    assert resp.status_code == 422 and "at most 2 seconds" in resp.json()["detail"]
    assert not leftover_uploads()


@needs_ffmpeg
def test_too_large_video_is_rejected(client, tmp_path, monkeypatch):
    monkeypatch.setattr(main.settings, "MAX_VIDEO_BYTES", 2000)
    clip = make_video(tmp_path / "v.mp4", seconds=2).read_bytes()
    resp = upload_video(client, clip, MOTIJHEEL)
    assert resp.status_code == 413
    assert not leftover_uploads()


# --- Daily limit -------------------------------------------------------------------------------

def test_daily_limit(client, real_user, monkeypatch):
    monkeypatch.setattr(main.settings, "DAILY_REPORT_LIMIT", 2)
    quota = client.get("/me/quota").json()
    assert quota == {**quota, "limit": 2, "used": 0, "remaining": 2, "is_admin": False}

    for _ in range(2):
        resp = upload(client, blank_jpeg(), MOTIJHEEL)
        assert resp.status_code == 202, resp.text
        wait_until_processed(client, resp.json()["id"])

    resp = upload(client, blank_jpeg(), MOTIJHEEL)
    assert resp.status_code == 429
    assert "2 reports today" in resp.json()["detail"] and "midnight" in resp.json()["detail"]
    assert client.get("/me/quota").json()["remaining"] == 0


def test_failed_reports_dont_count_against_the_limit(client, real_user, monkeypatch):
    monkeypatch.setattr(main.settings, "DAILY_REPORT_LIMIT", 1)
    with db.transaction() as conn:
        conn.execute("""insert into reports (user_id, location, location_source, media_type, status)
                        values (%s, ST_SetSRID(ST_MakePoint(90.4172, 23.733), 4326)::geography,
                                'device', 'image', 'failed')""", (real_user.id,))
    assert client.get("/me/quota").json()["used"] == 0


# --- Rejecting reports -------------------------------------------------------------------------

def test_only_admins_can_reject(client, real_user, created):
    resp = upload(client, jpeg(), MOTIJHEEL)
    created.append(resp.json()["id"])
    wait_until_processed(client, resp.json()["id"])
    assert client.post(f"/reports/{resp.json()['id']}/reject", json={}).status_code == 403


def test_admin_rejects_a_report(client, real_user):
    make_admin(real_user)
    assert client.get("/me/quota").json()["is_admin"] is True

    resp = upload(client, jpeg(), {"lat": "23.7101", "lng": "90.4321"})   # a spot no other test uses
    rid = resp.json()["id"]
    report = wait_until_processed(client, rid)
    assert report["status"] == "done"
    pothole_id = report["pothole_id"]
    assert [k for k in main.state.storage.files if rid in k]

    resp = client.post(f"/reports/{rid}/reject", json={"reason": "Test photo"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["pothole_id"] == pothole_id

    assert not [k for k in main.state.storage.files if rid in k]        # images deleted
    with db.transaction() as conn:
        row = conn.execute("select status::text, reject_reason, rejected_by::text from reports where id = %s",
                           (rid,)).fetchone()
        assert row == {"status": "rejected", "reject_reason": "Test photo", "rejected_by": real_user.id}
        assert conn.execute("select count(*) as n from report_stages where report_id = %s", (rid,)).fetchone()["n"] == 0
        # its pothole had no other report, so it disappears from the map
        assert conn.execute("select report_count from potholes where id = %s", (pothole_id,)).fetchone()["report_count"] == 0

    # rejecting again is harmless; unknown ids are 404
    assert client.post(f"/reports/{rid}/reject", json={}).status_code == 200
    assert client.post("/reports/00000000-0000-0000-0000-000000000000/reject", json={}).status_code == 404


def test_rejecting_one_of_two_reports_keeps_the_pothole(client, real_user):
    make_admin(real_user)
    spot = {"lat": "23.7111", "lng": "90.4333"}
    ids = []
    for _ in range(2):
        resp = upload(client, jpeg(), spot)
        ids.append(resp.json()["id"])
        wait_until_processed(client, ids[-1])
    pothole_id = client.get(f"/reports/{ids[0]}").json()["pothole_id"]
    assert client.post(f"/reports/{ids[0]}/reject", json={}).status_code == 200
    with db.transaction() as conn:
        assert conn.execute("select report_count from potholes where id = %s",
                            (pothole_id,)).fetchone()["report_count"] == 1


def test_report_rejected_while_processing_is_not_finished(client, real_user, monkeypatch):
    """If an admin rejects a report before the worker finishes, the worker must not revive it."""
    make_admin(real_user)
    gate = main.threading.Event()
    real_run = main.run_pipeline
    monkeypatch.setattr(main, "run_pipeline", lambda *a, **k: (gate.wait(30), real_run(*a, **k))[1])

    rid = upload(client, jpeg(), {"lat": "23.7121", "lng": "90.4343"}).json()["id"]
    assert client.post(f"/reports/{rid}/reject", json={}).status_code == 200
    gate.set()
    main.state.executor.submit(lambda: None).result(60)   # single worker: this runs after the report
    with db.transaction() as conn:
        assert conn.execute("select status::text from reports where id = %s", (rid,)).fetchone()["status"] == "rejected"
    assert not [k for k in main.state.storage.files if rid in k]


# --- People deleting their own data ------------------------------------------------------------

def test_owner_deletes_own_report(client, real_user):
    resp = upload(client, jpeg(), {"lat": "23.7131", "lng": "90.4353"})
    rid = resp.json()["id"]
    pothole_id = wait_until_processed(client, rid)["pothole_id"]

    resp = client.delete(f"/reports/{rid}")
    assert resp.status_code == 200, resp.text
    assert not [k for k in main.state.storage.files if rid in k]
    with db.transaction() as conn:
        assert conn.execute("select count(*) as n from reports where id = %s", (rid,)).fetchone()["n"] == 0
        assert conn.execute("select report_count from potholes where id = %s",
                            (pothole_id,)).fetchone()["report_count"] == 0
    assert client.delete(f"/reports/{rid}").status_code == 404           # already gone


def test_cannot_delete_someone_elses_report(client, real_user, created):
    main.app.dependency_overrides[auth.current_user] = lambda: TEST_USER   # upload as another user
    resp = upload(client, blank_jpeg(), MOTIJHEEL)
    created.append(resp.json()["id"])
    main.app.dependency_overrides[auth.current_user] = lambda: real_user
    assert client.delete(f"/reports/{resp.json()['id']}").status_code == 404
    assert client.delete("/reports/not-a-uuid").status_code == 404


def test_delete_account_removes_reports_and_user(client, real_user, monkeypatch):
    removed = []
    monkeypatch.setattr(main, "delete_auth_user", removed.append)
    ids = []
    for _ in range(2):
        resp = upload(client, jpeg(), {"lat": "23.7141", "lng": "90.4363"})
        ids.append(resp.json()["id"])
        wait_until_processed(client, ids[-1])

    resp = client.delete("/me")
    assert resp.status_code == 200 and resp.json()["reports_deleted"] == 2
    assert removed == [real_user.id]
    assert not [k for k in main.state.storage.files if any(i in k for i in ids)]
    with db.transaction() as conn:
        assert conn.execute("select count(*) as n from reports where user_id = %s",
                            (real_user.id,)).fetchone()["n"] == 0


def test_delete_account_reports_supabase_failure(client, real_user, monkeypatch):
    def fail(_):
        raise RuntimeError("Supabase down")
    monkeypatch.setattr(main, "delete_auth_user", fail)
    resp = client.delete("/me")
    assert resp.status_code == 502 and "try again" in resp.json()["detail"]


# --- Feedback ------------------------------------------------------------------------------------

@pytest.fixture
def feedback_ids(_conn):
    ids: list[int] = []
    yield ids
    with db.transaction() as conn:
        conn.execute("delete from feedback where id = any(%s)", (ids,))


def test_feedback_without_signing_in(client, feedback_ids):
    main.app.dependency_overrides[auth.optional_user] = lambda: None
    try:
        resp = client.post("/feedback", json={"message": "  The code email never came  ", "page": "/signin",
                                              "lang": "bn"}, headers={"User-Agent": "TestPhone/1.0"})
    finally:
        main.app.dependency_overrides[auth.optional_user] = lambda: TEST_USER
    assert resp.status_code == 201, resp.text
    feedback_ids.append(resp.json()["id"])
    with db.transaction() as conn:
        row = conn.execute("select user_id, message, page, lang, user_agent from feedback where id = %s",
                           (feedback_ids[0],)).fetchone()
    assert row == {"user_id": None, "message": "The code email never came", "page": "/signin",
                   "lang": "bn", "user_agent": "TestPhone/1.0"}


def test_feedback_is_validated(client):
    assert client.post("/feedback", json={"message": "   "}).status_code == 422
    assert client.post("/feedback", json={"message": "x" * 2001}).status_code == 422
    assert client.post("/feedback", json={}).status_code == 422


def test_feedback_daily_cap(client, real_user, feedback_ids, monkeypatch):
    monkeypatch.setattr(main, "FEEDBACK_PER_USER_PER_DAY", 1)
    resp = client.post("/feedback", json={"message": "first"})
    feedback_ids.append(resp.json()["id"])
    assert client.post("/feedback", json={"message": "second"}).status_code == 429
