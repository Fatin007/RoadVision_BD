"""RoadVision BD processing API.

POST /reports              upload a photo or video; returns 202 at once and processes in the background
GET  /reports/{id}         status and results of a report
POST /reports/{id}/reject  admins: hide a report and delete its images
DELETE /reports/{id}       delete one of your own reports, with its images
GET  /me/quota             how many reports the signed-in user can still send today
DELETE /me                 delete your account and everything you reported
POST /feedback             a message from a tester (signing in is optional)
GET  /health               model, database, storage and video status
POST /jobs/digest          send the daily email digest to authorities (needs X-Digest-Secret)

Uploads are processed one at a time on a single worker thread, which keeps memory
use predictable on a small machine.
"""

import hmac
import logging
import shutil
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import Body, Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from detection.model import MODEL_PATH, load_model

from . import db, logs, notify, settings, video
from .auth import User, current_user, delete_auth_user, optional_user
from .location import BANGLADESH_TZ, read_photo_meta
from .logs import fields
from .media import NotAnImage, decode_image, encode_jpeg
from .pipeline import STAGE_ORDER, best_frame, run as run_pipeline
from .storage import CloudinaryStorage, MemoryStorage, Storage

logs.setup()
log = logging.getLogger("roadvision.api")
report_log = logging.getLogger("roadvision.report")


class State:
    model = None
    model_status = "loading"          # loading | ready | error
    model_error: str | None = None
    model_ready = threading.Event()
    storage: Storage | None = None
    storage_status = "not configured"
    database_status = "not configured"
    video_status = "unknown"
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
    state.video_status = "ready" if video.available() else "ffmpeg not found (video uploads are off)"
    state.executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="pipeline")
    yield
    state.executor.shutdown(wait=False, cancel_futures=True)
    db.close_pool()


app = FastAPI(title="RoadVision BD API", version="0.3.0", lifespan=lifespan)
app.middleware("http")(logs.request_logger)


@app.exception_handler(Exception)
async def unexpected_error(request, exc):
    """Unexpected errors: logged with the traceback, answered with a readable JSON message."""
    log.error("unhandled error", exc_info=exc, extra=fields(method=request.method, path=request.url.path))
    return JSONResponse({"detail": "Something went wrong on the server. Please try again."}, status_code=500)


origins = [o.strip() for o in settings.env("WEB_ORIGIN", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)


# --- Background processing ----------------------------------------------------------------

def _wait_for_model():
    state.model_ready.wait(timeout=300)
    if state.model is None:
        raise RuntimeError(f"model not available ({state.model_status})")
    return state.model


def _ms(since: float) -> int:
    return round((time.perf_counter() - since) * 1000)


def _store_result(report_id: str, result, media: str, started: float, video_frame_s: float | None = None) -> None:
    """Save a pipeline result: 'no_pothole' (nothing stored), or the six stages plus 'done'."""
    if result.pothole_count == 0:
        db.mark_no_pothole(report_id, result, MODEL_PATH.name, video_frame_s)
        report_log.info("report no pothole", extra=fields(
            report_id=report_id, media=media, pipeline_ms=result.elapsed_ms, total_ms=_ms(started)))
        return

    uploaded: dict[str, str] = {}
    t_upload = time.perf_counter()
    try:
        for stage in STAGE_ORDER:
            uploaded[stage] = state.storage.upload(report_id, stage, encode_jpeg(result.stages[stage]))
        upload_ms = _ms(t_upload)
        pothole_id = db.finish_report(report_id, result, MODEL_PATH.name, uploaded, video_frame_s)
    except Exception:
        if uploaded:
            state.storage.delete_report(report_id)
        raise
    report_log.info("report done", extra=fields(
        report_id=report_id, media=media, potholes=result.pothole_count,
        conf=round(result.max_confidence or 0, 3), pothole_id=pothole_id, frame_s=video_frame_s,
        pipeline_ms=result.elapsed_ms, upload_ms=upload_ms, total_ms=_ms(started)))


def _fail(report_id: str, message: str) -> None:
    try:
        db.mark_failed(report_id, message)
    except Exception:
        report_log.exception("could not mark report failed", extra=fields(report_id=report_id))


def process_report(report_id: str, image) -> None:
    """Run the pipeline, upload the six stages and attach the report to a pothole."""
    started = time.perf_counter()
    try:
        result = run_pipeline(_wait_for_model(), image, settings.MAX_IMAGE_SIDE)
        _store_result(report_id, result, "image", started)
    except db.ReportGone:
        state.storage.delete_report(report_id)
        report_log.info("report removed while processing", extra=fields(report_id=report_id))
    except Exception:
        report_log.exception("report failed", extra=fields(report_id=report_id, media="image"))
        _fail(report_id, "Processing failed. Please try uploading again.")


def process_video(report_id: str, path: Path, info: video.VideoInfo) -> None:
    """Check up to 30 frames for potholes, run the full pipeline on the best one, delete the video."""
    started = time.perf_counter()
    try:
        model = _wait_for_model()
        frames = video.sample_frames(path, info.duration_s, settings.VIDEO_MAX_FRAMES, settings.MAX_IMAGE_SIDE)
        if not frames:
            raise video.NotAVideo("no frames could be read")
        t_scan = time.perf_counter()
        i, conf = best_frame(model, frames)
        report_log.info("video scanned", extra=fields(
            report_id=report_id, frames=len(frames), best_frame_s=frames[i][0], best_conf=round(conf, 3),
            duration_s=round(info.duration_s, 1), extract_ms=round((t_scan - started) * 1000),
            scan_ms=_ms(t_scan)))
        t, frame = frames[i]
        result = run_pipeline(model, frame, settings.MAX_IMAGE_SIDE)
        _store_result(report_id, result, "video", started, video_frame_s=t)
    except db.ReportGone:
        state.storage.delete_report(report_id)
        report_log.info("report removed while processing", extra=fields(report_id=report_id))
    except video.NotAVideo:
        report_log.warning("video unreadable", extra=fields(report_id=report_id), exc_info=True)
        _fail(report_id, "The video couldn't be read. Try recording again with your phone's camera app.")
    except Exception:
        report_log.exception("report failed", extra=fields(report_id=report_id, media="video"))
        _fail(report_id, "Processing failed. Please try uploading again.")
    finally:
        shutil.rmtree(path.parent, ignore_errors=True)   # the video is never kept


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
        "video": state.video_status,
    }


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(422, "captured_at must be an ISO 8601 date and time.")
    return dt if dt.tzinfo else dt.replace(tzinfo=BANGLADESH_TZ)


def _limit_message(used: int) -> str:
    return (f"You've sent {used} reports today, the daily limit. "
            "You can send more after midnight (Bangladesh time).")


def _resolve_location(lat, lng, location_source, accuracy_m, *, missing: str):
    if lat is None or lng is None:
        raise HTTPException(422, missing)
    # The website reads EXIF itself before shrinking the photo (which drops EXIF).
    if location_source not in ("exif", "device", "manual"):
        raise HTTPException(422, "location_source must be 'exif', 'device' or 'manual'.")
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise HTTPException(422, "lat/lng are out of range.")
    return lat, lng, location_source, accuracy_m


def _save_upload(file: UploadFile, limit: int) -> Path:
    """Copy the upload into a new private temporary folder, refusing it past `limit` bytes."""
    suffix = Path(file.filename or "").suffix.lower()
    folder = Path(tempfile.mkdtemp(prefix="rv-upload-"))
    path = folder / f"upload{suffix if suffix in video.VIDEO_EXTENSIONS else '.mp4'}"
    size = 0
    try:
        with open(path, "wb") as out:
            while chunk := file.file.read(1024 * 1024):
                size += len(chunk)
                if size > limit:
                    raise HTTPException(413, f"The video is larger than {limit // (1024 * 1024)} MB. "
                                             "Record a shorter clip (up to a minute).")
                out.write(chunk)
    except BaseException:
        shutil.rmtree(folder, ignore_errors=True)
        raise
    return path


def _minutes(seconds: float) -> str:
    return f"{int(seconds) // 60}:{int(seconds) % 60:02d}"


@app.post("/reports", status_code=status.HTTP_202_ACCEPTED)
def create_report(
    file: UploadFile = File(..., description="Photo (JPEG, PNG, WebP, ...) or video (MP4, MOV, up to 60 s)"),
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
    # Quick check first; create_report repeats it atomically.
    used = db.reports_today(user.id)
    if used >= settings.DAILY_REPORT_LIMIT:
        raise HTTPException(429, _limit_message(used))

    if video.is_video(file.content_type, file.filename):
        return _create_video_report(file, lat, lng, location_source, accuracy_m, captured_at, user)

    data = file.file.read(settings.MAX_IMAGE_BYTES + 1)
    if len(data) > settings.MAX_IMAGE_BYTES:
        raise HTTPException(413, f"The photo is larger than {settings.MAX_IMAGE_BYTES // (1024 * 1024)} MB.")
    try:
        image = decode_image(data)
    except NotAnImage:
        raise HTTPException(415, "That file isn't a photo or video the server can read. "
                                 "Try a JPEG photo or an MP4 video.")

    # Location: GPS in the photo wins; otherwise what the browser sent.
    meta = read_photo_meta(data)
    if meta.has_location:
        lat, lng, source, accuracy = meta.lat, meta.lng, "exif", None
    else:
        lat, lng, source, accuracy = _resolve_location(
            lat, lng, location_source, accuracy_m,
            missing="This photo has no location. Allow location access or drop a pin on the map.")

    report_id, authority = _insert_report(user, lat, lng, source, accuracy,
                                          meta.captured_at or _parse_time(captured_at), "image")
    state.executor.submit(process_report, report_id, image)
    return _accepted(report_id, lat, lng, source, accuracy, authority, "image")


def _create_video_report(file, lat, lng, location_source, accuracy_m, captured_at, user):
    if state.video_status != "ready":
        raise HTTPException(503, "Video uploads are off on this server (ffmpeg isn't installed). "
                                 "Please upload a photo instead.")
    path = _save_upload(file, settings.MAX_VIDEO_BYTES)
    try:
        try:
            info = video.probe(path)
        except video.NotAVideo:
            raise HTTPException(415, "That video can't be read. Try an MP4 or MOV from your phone's camera.")
        if info.duration_s > settings.MAX_VIDEO_SECONDS + 0.5:
            raise HTTPException(422, f"The video is {_minutes(info.duration_s)} long. Videos can be at most "
                                     f"{int(settings.MAX_VIDEO_SECONDS)} seconds: trim it or record a shorter clip.")
        if info.has_location:
            lat, lng, source, accuracy = info.lat, info.lng, "video_meta", None
        else:
            lat, lng, source, accuracy = _resolve_location(
                lat, lng, location_source, accuracy_m,
                missing="This video has no location. Allow location access or drop a pin on the map.")

        report_id, authority = _insert_report(user, lat, lng, source, accuracy,
                                              info.captured_at or _parse_time(captured_at), "video",
                                              video_duration_s=round(info.duration_s, 2))
        state.executor.submit(process_video, report_id, path, info)
    except BaseException:
        shutil.rmtree(path.parent, ignore_errors=True)
        raise
    return _accepted(report_id, lat, lng, source, accuracy, authority, "video")


def _insert_report(user, lat, lng, source, accuracy, taken, media, video_duration_s=None):
    if not db.in_bangladesh(lat, lng):
        raise HTTPException(422, "This location is outside Bangladesh.")
    authority = db.authority_for_point(lat, lng)
    try:
        report_id = db.create_report(
            user_id=user.id, lat=lat, lng=lng, location_source=source, accuracy_m=accuracy,
            captured_at=taken, media_type=media, video_duration_s=video_duration_s,
            daily_limit=settings.DAILY_REPORT_LIMIT,
        )
    except db.DailyLimitReached as exc:
        raise HTTPException(429, _limit_message(exc.args[0]))
    report_log.info("report accepted", extra=fields(
        report_id=report_id, media=media, source=source, authority=authority and authority["code"],
        user=user.id and user.id[:8]))
    return report_id, authority


def _accepted(report_id, lat, lng, source, accuracy, authority, media):
    return {
        "id": report_id,
        "status": "processing",
        "media_type": media,
        "location": {"lat": lat, "lng": lng, "source": source, "accuracy_m": accuracy},
        "authority": authority and {k: authority[k] for k in ("id", "name", "name_bn", "kind")},
    }


@app.get("/me/quota")
def my_quota(user: User = Depends(current_user)):
    """How many reports the user can still send today (resets at midnight, Bangladesh time)."""
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")
    used = db.reports_today(user.id)
    now = datetime.now(BANGLADESH_TZ)
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    limit = settings.DAILY_REPORT_LIMIT
    return {"limit": limit, "used": used, "remaining": max(0, limit - used),
            "resets_at": midnight.isoformat(), "is_admin": db.is_admin(user.id)}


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
    if report is None or (report["status"] != "done" and not is_mine and not db.is_admin(user and user.id)):
        raise HTTPException(404, "Report not found.")

    report.pop("user_id")
    report["is_mine"] = is_mine
    url = getattr(state.storage, "url", None)
    for stage in report["stages"].values():
        stage["url"] = url(stage["public_id"]) if url else None
    return report


@app.post("/reports/{report_id}/reject")
def reject_report(report_id: str, reason: str | None = Body(None, embed=True, max_length=500),
                  user: User = Depends(current_user)):
    """Admins only: hide a report (and its pothole, if it was the only report) and delete its images."""
    try:
        uuid.UUID(report_id)
    except ValueError:
        raise HTTPException(404, "Report not found.")
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")
    if not db.is_admin(user.id):
        raise HTTPException(403, "Only admins can reject reports.")

    outcome = db.reject_report(report_id, user.id, reason)
    if outcome is None:
        raise HTTPException(404, "Report not found.")
    if not outcome["already"] and state.storage is not None:
        state.storage.delete_report(report_id)   # after the commit; failures are logged, not fatal
    log.info("report rejected", extra=fields(report_id=report_id, admin=user.id and user.id[:8],
                                             pothole_id=outcome["pothole_id"], already=outcome["already"]))
    return {"id": report_id, "status": "rejected", "pothole_id": outcome["pothole_id"]}


def _check_report_id(report_id: str) -> None:
    try:
        uuid.UUID(report_id)
    except ValueError:
        raise HTTPException(404, "Report not found.")
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")


def _delete_images(report_id: str) -> None:
    if state.storage is not None:
        state.storage.delete_report(report_id)   # failures are logged, not fatal


@app.delete("/reports/{report_id}")
def delete_my_report(report_id: str, user: User = Depends(current_user)):
    """Delete one of your own reports for good: the row, its images, and its pin if no other report remains."""
    _check_report_id(report_id)
    outcome = db.delete_own_report(report_id, user.id) if user.id else None
    if outcome is None:
        raise HTTPException(404, "Report not found.")
    _delete_images(report_id)
    log.info("report deleted by owner", extra=fields(report_id=report_id, pothole_id=outcome["pothole_id"]))
    return {"id": report_id, "deleted": True, "pothole_id": outcome["pothole_id"]}


@app.delete("/me")
def delete_my_account(user: User = Depends(current_user)):
    """Delete everything the user reported (rows and images), then their account."""
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")
    if not user.id:
        raise HTTPException(400, "No account to delete.")
    deleted = 0
    for report_id in db.own_report_ids(user.id):
        if db.delete_own_report(report_id, user.id) is not None:
            _delete_images(report_id)
            deleted += 1
    try:
        delete_auth_user(user.id)
    except Exception:
        log.exception("account deletion failed", extra=fields(user=user.id[:8], reports_deleted=deleted))
        raise HTTPException(502, f"Your {deleted} report(s) were deleted, but the account itself couldn't be "
                                 "removed. Please try again in a minute.")
    log.info("account deleted", extra=fields(user=user.id[:8], reports_deleted=deleted))
    return {"deleted": True, "reports_deleted": deleted}


FEEDBACK_PER_USER_PER_DAY = 30
FEEDBACK_ALL_PER_DAY = 500


@app.post("/feedback", status_code=status.HTTP_201_CREATED)
def send_feedback(
    request: Request,
    message: str = Body(..., embed=True, min_length=1, max_length=2000),
    page: str | None = Body(None, embed=True, max_length=200),
    lang: str | None = Body(None, embed=True),
    user: User | None = Depends(optional_user),
):
    """Testers' feedback. Signing in is optional, so people who can't sign in can say so."""
    if state.database_status != "ready":
        raise HTTPException(503, "Database isn't available.")
    message = message.strip()
    if not message:
        raise HTTPException(422, "Write a message first.")
    user_id = user.id if user else None
    mine, total = db.feedback_counts(user_id)
    if total >= FEEDBACK_ALL_PER_DAY or (user_id and mine >= FEEDBACK_PER_USER_PER_DAY):
        raise HTTPException(429, "Thanks! We've had a lot of feedback today. Please try again tomorrow.")
    feedback_id = db.add_feedback(
        user_id=user_id, message=message,
        page=(page or "")[:200] or None,
        lang=lang if lang in ("en", "bn") else None,
        user_agent=(request.headers.get("user-agent") or "")[:300] or None,
    )
    log.info("feedback received", extra=fields(feedback_id=feedback_id, signed_in=bool(user_id), page=page))
    return {"id": feedback_id}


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
