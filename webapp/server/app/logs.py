"""Structured logging for the API.

Every log line carries key=value fields (or one JSON object per line with LOG_FORMAT=json),
so a line like

    2026-12-02 16:04:11 INFO roadvision.report: report done report_id=3f2a.. media=image potholes=2 ms=1840

can be searched and counted. Pass fields with log.info("msg", extra=fields(report_id=...)).

Never log tokens, passwords, email addresses or file contents.
"""

import json
import logging
import time
import uuid

from . import settings


def fields(**kw) -> dict:
    """extra= argument for a log call: log.info("report done", extra=fields(report_id=rid))."""
    return {"fields": {k: v for k, v in kw.items() if v is not None}}


def _fields_of(record: logging.LogRecord) -> dict:
    return getattr(record, "fields", None) or {}


def _fmt_value(v) -> str:
    s = str(v)
    return f'"{s}"' if (" " in s or not s) else s


class TextFormatter(logging.Formatter):
    def __init__(self):
        super().__init__("%(asctime)s %(levelname)s %(name)s: %(message)s", "%Y-%m-%d %H:%M:%S")

    def format(self, record):
        line = super().format(record)
        extra = " ".join(f"{k}={_fmt_value(v)}" for k, v in _fields_of(record).items())
        if extra:
            # keep a traceback (if any) after the fields
            head, sep, tail = line.partition("\n")
            line = f"{head} {extra}{sep}{tail}"
        return line


class JsonFormatter(logging.Formatter):
    def format(self, record):
        out = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(record.created)),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
            **_fields_of(record),
        }
        if record.exc_info:
            out["exc"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str, ensure_ascii=False)


def setup() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter() if settings.env("LOG_FORMAT").lower() == "json" else TextFormatter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(settings.env("LOG_LEVEL", "INFO").upper() or "INFO")
    # The request middleware below logs every request; uvicorn's own access log would duplicate it.
    logging.getLogger("uvicorn.access").disabled = True
    for noisy in ("httpx", "httpcore", "urllib3"):
        logging.getLogger(noisy).setLevel(logging.WARNING)


_req_log = logging.getLogger("roadvision.request")


def _request_id(header: str | None) -> str:
    if header and len(header) <= 64 and header.replace("-", "").isalnum():
        return header
    return uuid.uuid4().hex[:12]


async def request_logger(request, call_next):
    """FastAPI middleware: one log line per request with status and duration, and an
    X-Request-ID header on the response so a user's error can be matched to the log."""
    rid = _request_id(request.headers.get("x-request-id"))
    start = time.perf_counter()
    status = 500
    try:
        response = await call_next(request)
        status = response.status_code
        response.headers["X-Request-ID"] = rid
        return response
    finally:
        ms = round((time.perf_counter() - start) * 1000)
        level = logging.DEBUG if request.url.path == "/health" else (
            logging.WARNING if status >= 500 else logging.INFO)
        _req_log.log(level, "request", extra=fields(
            method=request.method, path=request.url.path, status=status, ms=ms, rid=rid))
