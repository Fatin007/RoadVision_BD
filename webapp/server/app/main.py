"""RoadVision BD processing API.

POST /reports        upload a photo; returns 202 at once and processes in the background
GET  /reports/{id}   status and results of a report
GET  /health         model, database and storage status
POST /jobs/digest    send the daily email digest to authorities (needs X-Digest-Secret)

Uploads are processed one at a time on a single worker thread, which keeps memory
use predictable on a small machine.
"""

import hmac
import logging
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware

from detection.model import MODEL_PATH, load_model

from . import db, notify, settings
from .auth import User, current_user, optional_user
from .location import BANGLADESH_TZ, read_photo_meta
from .media import NotAnImage, decode_image, encode_jpeg
from .pipeline import STAGE_ORDER, run as run_pipeline
from .storage import CloudinaryStorage, MemoryStorage, Storage

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("roadvision.api")


class State:
    model = None
    model_status = "loading"          # loading | ready | error
    model_error: str | None = None
    model_ready = threading.Event()
    storage: Storage | None = None
    storage_status = "not configured"
    database_status = "not configured"
    executor: ThreadPoolExecutor | None = None


state = State()


# --- Startup ---------------------------------------------------------------------------

def _load_model():
    try:
        state.model = load_model()
        state.model_status = "ready"
    except Exception as exc:  # reported through /health
        state.model_status = "error"
        state.model_error = str(exc)
        log.exception("model failed to load")
    finally:
        state.model_ready.set()


def _setup_storage():
    if settings.env("STORAGE").lower() == "memory":
        state.storage, state.storage_status = MemoryStorage(), "memory (images are lost on restart)"
        return
    if not settings.env("CLOUDINARY_URL"):
        return
    try:
        state.storage = CloudinaryStorage(settings.cloudinary_url(), settings.cloudinary_folder())
        state.storage_status = "cloudinary"
    except Exception as exc:
        state.storage_status = f"error: {exc}"
        log.error("Cloudinary setup failed: %s", exc)


def _setup_database():
    if not settings.env("DATABASE_URL"):
        return
    try:
        db.open_pool()
        n = db.fail_interrupted_reports()
        if n:
            log.warning("marked %d interrupted report(s) as failed", n)
        state.database_status = "ready"
    except Exception as exc:
        state.database_status = f"error: {type(exc).__name__}"
        log.error("database unavailable: %s", type(exc).__name__)


@asynccontextmanager
async def lifespan(_app):
    threading.Thread(target=_load_model, daemon=True).start()
    _setup_storage()
    _setup_database()
    state.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pipeline")
    yield
    state.executor.shutdown(wait=False, cancel_futures=True)
    db.close_pool()


app = FastAPI(title="RoadVision BD API", version="0.2.0", lifespan=lifespan)

origins = [o.strip() for o in settings.env("WEB_ORIGIN", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


# --- Background processing ----------------------------------------------------------------

def process_report(report_id: str, image) -> None:
    """Run the pipeline, upload the six stages and attach the report to a pothole."""
    try:
        state.model_ready.wait(timeout=300)
        if state.model is None:
            raise RuntimeError(f"model not available ({state.model_status})")

        result = run_pipeline(state.model, image, settings.MAX_IMAGE_SIDE)
        if result.pothole_count == 0:
            db.mark_no_pothole(report_id, result, MODEL_PATH.name)  # nothing stored in Cloudinary
            log.info("report %s: no pothole (%d ms)", report_id, result.elapsed_ms)
            return

        uploaded: dict[str, str] = {}
        try:
            for stage in STAGE_ORDER:
                uploaded[stage] = state.storage.upload(report_id, stage, encode_jpeg(result.stages[stage]))
            pothole_id = db.finish_report(report_id, result, MODEL_PATH.name, uploaded)
        except Exception:
            if uploaded:
                state.storage.delete_report(report_id)
            raise
        log.info("report %s: %d pothole(s), pothole #%s (%d ms)",
                 report_id, result.pothole_count, pothole_id, result.elapsed_ms)
    except Exception:
        log.exception("report %s failed", report_id)
        try:
            db.mark_failed(report_id, "Processing failed. Please try uploading again.")
        except Exception:
            log.exception("could not mark report %s as failed", report_id)


# --- Routes ------------------------------------------------------------------------------

@app.get("/health")
def health():
    model = state.model
    return {
        "status": "ok",
        "model": state.model_status,
        "weights": MODEL_PATH.name,
        "task": getattr(model, "task", None),
        "error": state.model_error,
        "database": state.database_status,
        "storage": state.storage_status,
    }


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(422, "captured_at must be an ISO 8601 date and time.")
    return dt if dt.tzinfo else dt.replace(tzinfo=BANGLADESH_TZ)


@app.post("/reports", status_code=status.HTTP_202_ACCEPTED)
def create_report(
    file: UploadFile = File(..., description="Photo of the pothole (JPEG, PNG, WebP, ...)"),
    lat: float | None = Form(None),
    lng: float | None = Form(None),
    location_source: str = Form("device", description="'exif' (GPS read from the photo by the browser), "
                                                   "'device' (phone GPS) or 'manual' (pin on map)"),
    accuracy_m: float | None = Form(None, ge=0),
    captured_at: str | None = Form(None, description="ISO 8601, when the photo was taken"),
    user: User = Depends(current_user),
):
    if state.database_status != "ready" or state.storage is None:
        raise HTTPException(503, "The server isn't fully configured yet (database or image storage). "
                                 "Check GET /health.")

    content_type = (file.content_type or "").lower()
    if content_type.startswith("video/"):
        raise HTTPException(415, "Video uploads aren't supported yet. Please upload a photo.")

    data = file.file.read(settings.MAX_IMAGE_BYTES + 1)
    if len(data) > settings.MAX_IMAGE_BYTES:
        raise HTTPException(413, f"The photo is larger than {settings.MAX_IMAGE_BYTES // (1024 * 1024)} MB.")
    try:
        image = decode_image(data)
    except NotAnImage:
        raise HTTPException(415, "That file isn't a photo the server can read. Try a JPEG or PNG.")

    # Location: GPS in the photo wins; otherwise what the browser sent.
    meta = read_photo_meta(data)
    if meta.has_location:
        lat, lng, source, accuracy = meta.lat, meta.lng, "exif", None
    elif lat is not None and lng is not None:
        # The website reads EXIF itself before shrinking the photo (which drops EXIF).
        if location_source not in ("exif", "device", "manual"):
            raise HTTPException(422, "location_source must be 'exif', 'device' or 'manual'.")
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise HTTPException(422, "lat/lng are out of range.")
        source, accuracy = location_source, accuracy_m
    else:
        raise HTTPException(422, "This photo has no location. Allow location access or drop a pin on the map.")

    if not db.in_bangladesh(lat, lng):
        raise HTTPException(422, "This location is outside Bangladesh.")
    authority = db.authority_for_point(lat, lng)

    report_id = db.create_report(
        user_id=user.id, lat=lat, lng=lng, location_source=source, accuracy_m=accuracy,
        captured_at=meta.captured_at or _parse_time(captured_at),
    )
    state.executor.submit(process_report, report_id, image)

    return {
        "id": report_id,
        "status": "processing",
        "location": {"lat": lat, "lng": lng, "source": source, "accuracy_m": accuracy},
        "authority": authority and {k: authority[k] for k in ("id", "name", "name_bn", "kind")},
    }


@app.get("/reports/{report_id}")
def get_report(report_id: str, user: User | None = Depends(optional_user)):
    try:
        uuid.UUID(report_id)
    except ValueError:
        raise HTTPException(404, "Report not found.")
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")

    report = db.get_report(report_id)
    is_mine = bool(user and report and report["user_id"] == user.id)
    if report is None or (report["status"] != "done" and not is_mine):
        raise HTTPException(404, "Report not found.")

    report.pop("user_id")
    report["is_mine"] = is_mine
    url = getattr(state.storage, "url", None)
    for stage in report["stages"].values():
        stage["url"] = url(stage["public_id"]) if url else None
    return report


@app.post("/jobs/digest")
def send_digest(dry_run: bool = False, x_digest_secret: str | None = Header(default=None)):
    """Build and send today's authority digests. For a scheduler; protected by DIGEST_SECRET."""
    secret = settings.env("DIGEST_SECRET")
    if not secret:
        raise HTTPException(503, "DIGEST_SECRET is not set on the server.")
    if not x_digest_secret or not hmac.compare_digest(x_digest_secret, secret):
        raise HTTPException(401, "Wrong or missing X-Digest-Secret header.")
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")
    try:
        return notify.run_digest(dry_run=dry_run)
    except RuntimeError as exc:  # e.g. missing RESEND_API_KEY / NOTIFY_TEST_INBOX
        raise HTTPException(503, str(exc))
