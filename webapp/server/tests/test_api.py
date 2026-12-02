"""The upload API end to end: real model and database, images kept in memory instead of
Cloudinary, and the signed-in user faked. Every row created is deleted afterwards.
"""

import io
import time
from pathlib import Path

import pytest
from PIL import Image

from webapp.server.app import auth, db, main
from webapp.server.app.storage import MemoryStorage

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


def test_video_is_rejected_for_now(client):
    resp = upload(client, b"\x00\x00\x00\x18ftypmp42", MOTIJHEEL, content_type="video/mp4")
    assert resp.status_code == 415 and "Video" in resp.json()["detail"]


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
