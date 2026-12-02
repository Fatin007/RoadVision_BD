"""Database access for the API. All writes to the database happen here."""

import json
from contextlib import contextmanager
from datetime import datetime

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from . import settings

_pool: ConnectionPool | None = None


def open_pool() -> None:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            settings.database_url(),
            min_size=1,
            max_size=4,
            kwargs={"prepare_threshold": None, "row_factory": dict_row},
            open=True,
            timeout=20,
        )


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


@contextmanager
def transaction():
    """A connection inside one transaction (committed on success, rolled back on error)."""
    if _pool is None:
        open_pool()
    with _pool.connection() as conn:
        with conn.transaction():
            conn.execute("set local search_path = public, extensions")
            yield conn


# --- Location checks -----------------------------------------------------------------

def in_bangladesh(lat: float, lng: float) -> bool:
    with transaction() as conn:
        return conn.execute("select in_bangladesh(%s, %s) as ok", (lat, lng)).fetchone()["ok"]


def authority_for_point(lat: float, lng: float) -> dict | None:
    with transaction() as conn:
        return conn.execute(
            "select id, code, name, name_bn, kind, boundary_quality from authority_for_point(%s, %s)",
            (lat, lng),
        ).fetchone()


# --- Reports -------------------------------------------------------------------------

class DailyLimitReached(Exception):
    """The user has already sent settings.DAILY_REPORT_LIMIT reports today."""


class ReportGone(Exception):
    """The report stopped being 'processing' while it was processed (e.g. an admin rejected it)."""


def reports_today(user_id: str | None) -> int:
    """Reports the user sent since midnight in Bangladesh (failed ones don't count)."""
    if user_id is None:
        return 0
    with transaction() as conn:
        return conn.execute("select reports_today(%s) as n", (user_id,)).fetchone()["n"]


def create_report(*, user_id: str | None, lat: float, lng: float, location_source: str,
                  accuracy_m: float | None, captured_at: datetime | None, media_type: str = "image",
                  video_duration_s: float | None = None, daily_limit: int | None = None) -> str:
    """Insert a 'processing' report. With daily_limit, raises DailyLimitReached when the user
    already has that many today; a per-user lock makes the check safe against parallel uploads."""
    with transaction() as conn:
        if daily_limit is not None and user_id is not None:
            conn.execute("select pg_advisory_xact_lock(hashtext('roadvision.daily:' || %s))", (user_id,))
            used = conn.execute("select reports_today(%s) as n", (user_id,)).fetchone()["n"]
            if used >= daily_limit:
                raise DailyLimitReached(used)
        row = conn.execute(
            """
            insert into reports (user_id, location, location_source, accuracy_m, captured_at, media_type,
                                 video_duration_s)
            values (%s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s, %s, %s, %s, %s)
            returning id
            """,
            (user_id, lng, lat, location_source, accuracy_m, captured_at, media_type, video_duration_s),
        ).fetchone()
        return str(row["id"])


def _metrics(result, model_name: str, video_frame_s: float | None = None) -> dict:
    return {
        "video_frame_s": video_frame_s,
        "pothole_count": result.pothole_count,
        "max_confidence": result.max_confidence,
        "mask_area_ratio": result.mask_area_ratio,
        "detections": json.dumps(result.detections),
        "image_width": result.width,
        "image_height": result.height,
        "processing_ms": result.elapsed_ms,
        "model": model_name,
    }


_SET_METRICS = """
    pothole_count = %(pothole_count)s, max_confidence = %(max_confidence)s,
    mask_area_ratio = %(mask_area_ratio)s, detections = %(detections)s::jsonb,
    image_width = %(image_width)s, image_height = %(image_height)s,
    processing_ms = %(processing_ms)s, model = %(model)s, video_frame_s = %(video_frame_s)s
"""


def finish_report(report_id: str, result, model_name: str, stages: dict[str, str],
                  video_frame_s: float | None = None) -> int:
    """Store the stage images, mark the report done and attach it to a pothole. Returns the pothole id.
    Raises ReportGone if the report is no longer 'processing'."""
    with transaction() as conn:
        _lock_processing(conn, report_id)
        for stage, public_id in stages.items():
            h, w = result.stages[stage].shape[:2]
            conn.execute(
                """
                insert into report_stages (report_id, stage, public_id, width, height)
                values (%s, %s, %s, %s, %s)
                on conflict (report_id, stage) do update
                  set public_id = excluded.public_id, width = excluded.width, height = excluded.height
                """,
                (report_id, stage, public_id, w, h),
            )
        conn.execute(
            f"update reports set status = 'done', error = null, {_SET_METRICS} where id = %(id)s",
            {**_metrics(result, model_name, video_frame_s), "id": report_id},
        )
        return conn.execute(
            "select cluster_report(%s, %s) as pothole_id", (report_id, settings.CLUSTER_RADIUS_M)
        ).fetchone()["pothole_id"]


def _lock_processing(conn, report_id: str) -> None:
    row = conn.execute("select status::text from reports where id = %s for update", (report_id,)).fetchone()
    if row is None or row["status"] != "processing":
        raise ReportGone(report_id)


def mark_no_pothole(report_id: str, result, model_name: str, video_frame_s: float | None = None) -> None:
    with transaction() as conn:
        _lock_processing(conn, report_id)
        conn.execute(
            f"update reports set status = 'no_pothole', error = null, {_SET_METRICS} where id = %(id)s",
            {**_metrics(result, model_name, video_frame_s), "id": report_id},
        )


def mark_failed(report_id: str, error: str) -> None:
    with transaction() as conn:
        conn.execute(
            "update reports set status = 'failed', error = %s where id = %s and status = 'processing'",
            (error[:500], report_id),
        )


def fail_interrupted_reports() -> int:
    """Reports still 'processing' when the API starts were cut off by a restart."""
    with transaction() as conn:
        return conn.execute(
            """
            update reports set status = 'failed',
                   error = 'Processing was interrupted because the server restarted. Please upload again.'
            where status = 'processing'
            """
        ).rowcount


def get_report(report_id: str) -> dict | None:
    with transaction() as conn:
        report = conn.execute(
            """
            select r.id::text, r.user_id::text, r.status::text, r.pothole_id, r.media_type,
                   r.location_source::text, r.accuracy_m,
                   ST_Y(r.location::geometry) as lat, ST_X(r.location::geometry) as lng,
                   r.pothole_count, r.max_confidence, r.mask_area_ratio, r.detections,
                   r.image_width, r.image_height, r.processing_ms, r.model, r.error,
                   r.captured_at, r.created_at, r.video_duration_s, r.video_frame_s, r.reject_reason,
                   a.id as authority_id, a.name as authority_name, a.name_bn as authority_name_bn,
                   a.kind::text as authority_kind
            from reports r
            left join potholes p on p.id = r.pothole_id
            left join authorities a on a.id = p.authority_id
            where r.id = %s
            """,
            (report_id,),
        ).fetchone()
        if report is None:
            return None
        report["stages"] = {
            row["stage"]: {"public_id": row["public_id"], "width": row["width"], "height": row["height"]}
            for row in conn.execute(
                "select stage::text, public_id, width, height from report_stages where report_id = %s",
                (report_id,),
            )
        }
        return report


# --- Moderation ----------------------------------------------------------------------

def is_admin(user_id: str | None) -> bool:
    if user_id is None:
        return False
    with transaction() as conn:
        return conn.execute("select exists (select 1 from admins where user_id = %s) as ok",
                            (user_id,)).fetchone()["ok"]


def reject_report(report_id: str, admin_id: str | None, reason: str | None) -> dict | None:
    """Hide a report: status 'rejected', its stage rows removed and its pothole recounted
    (a pothole left with no reports disappears from the map). Returns None if the report
    doesn't exist. Deleting the images from storage is the caller's job, after this commits."""
    with transaction() as conn:
        row = conn.execute("select status::text, pothole_id from reports where id = %s for update",
                           (report_id,)).fetchone()
        if row is None:
            return None
        if row["status"] == "rejected":
            return {"already": True, "pothole_id": row["pothole_id"]}
        conn.execute(
            """update reports set status = 'rejected', rejected_at = now(), rejected_by = %s, reject_reason = %s
               where id = %s""",
            (admin_id, (reason or "").strip()[:500] or None, report_id),
        )
        conn.execute("delete from report_stages where report_id = %s", (report_id,))
        if row["pothole_id"] is not None:
            conn.execute("select recount_pothole(%s)", (row["pothole_id"],))
        return {"already": False, "pothole_id": row["pothole_id"]}


# --- People deleting their own data -------------------------------------------------------

def delete_own_report(report_id: str, user_id: str) -> dict | None:
    """Delete one of the user's reports for good (its pothole is recounted). Returns None
    if the report doesn't exist or isn't theirs. The caller deletes the images afterwards."""
    with transaction() as conn:
        row = conn.execute("select user_id::text, pothole_id from reports where id = %s for update",
                           (report_id,)).fetchone()
        if row is None or row["user_id"] != user_id:
            return None
        conn.execute("delete from reports where id = %s", (report_id,))   # stages go with it (cascade)
        if row["pothole_id"] is not None:
            conn.execute("select recount_pothole(%s)", (row["pothole_id"],))
        return {"pothole_id": row["pothole_id"]}


def own_report_ids(user_id: str) -> list[str]:
    with transaction() as conn:
        return [r["id"] for r in conn.execute("select id::text from reports where user_id = %s", (user_id,))]


# --- Feedback ----------------------------------------------------------------------------------

def feedback_counts(user_id: str | None) -> tuple[int, int]:
    """(feedback from this user in the last 24 h, all feedback in the last 24 h)."""
    with transaction() as conn:
        row = conn.execute(
            """select count(*) filter (where user_id = %s) as mine, count(*) as total
               from feedback where created_at > now() - interval '1 day'""", (user_id,)).fetchone()
        return row["mine"], row["total"]


def add_feedback(*, user_id: str | None, message: str, page: str | None, lang: str | None,
                 user_agent: str | None) -> int:
    with transaction() as conn:
        return conn.execute(
            "insert into feedback (user_id, message, page, lang, user_agent) values (%s, %s, %s, %s, %s) returning id",
            (user_id, message, page, lang, user_agent)).fetchone()["id"]
