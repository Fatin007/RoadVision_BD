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

def create_report(*, user_id: str | None, lat: float, lng: float, location_source: str,
                  accuracy_m: float | None, captured_at: datetime | None, media_type: str = "image") -> str:
    with transaction() as conn:
        row = conn.execute(
            """
            insert into reports (user_id, location, location_source, accuracy_m, captured_at, media_type)
            values (%s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s, %s, %s, %s)
            returning id
            """,
            (user_id, lng, lat, location_source, accuracy_m, captured_at, media_type),
        ).fetchone()
        return str(row["id"])


def _metrics(result, model_name: str) -> dict:
    return {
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
    processing_ms = %(processing_ms)s, model = %(model)s
"""


def finish_report(report_id: str, result, model_name: str, stages: dict[str, str]) -> int:
    """Store the stage images, mark the report done and attach it to a pothole. Returns the pothole id."""
    with transaction() as conn:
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
            {**_metrics(result, model_name), "id": report_id},
        )
        return conn.execute(
            "select cluster_report(%s, %s) as pothole_id", (report_id, settings.CLUSTER_RADIUS_M)
        ).fetchone()["pothole_id"]


def mark_no_pothole(report_id: str, result, model_name: str) -> None:
    with transaction() as conn:
        conn.execute(
            f"update reports set status = 'no_pothole', error = null, {_SET_METRICS} where id = %(id)s",
            {**_metrics(result, model_name), "id": report_id},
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
                   r.captured_at, r.created_at,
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
