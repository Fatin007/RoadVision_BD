"""Where the six stage images of a report are stored.

Cloudinary in normal use; tests swap in MemoryStorage. Images live at
<folder>/<report_id>/<stage>, for example roadvision/7f3c.../detected.
"""

import io
import logging
import threading
from typing import Protocol
from urllib.parse import unquote, urlsplit

log = logging.getLogger("roadvision.storage")


class Storage(Protocol):
    def upload(self, report_id: str, stage: str, jpeg: bytes) -> str: ...
    def delete_report(self, report_id: str) -> None: ...


class CloudinaryStorage:
    def __init__(self, url: str, folder: str = "roadvision"):
        import cloudinary

        parts = urlsplit(url)
        if parts.scheme != "cloudinary" or not parts.hostname or not parts.username or not parts.password:
            raise RuntimeError("CLOUDINARY_URL must look like cloudinary://<api_key>:<api_secret>@<cloud_name>")
        cloudinary.config(
            cloud_name=parts.hostname,
            api_key=unquote(parts.username),
            api_secret=unquote(parts.password),
            secure=True,
        )
        self.folder = folder.strip("/")

    def public_id(self, report_id: str, stage: str) -> str:
        return f"{self.folder}/{report_id}/{stage}"

    def upload(self, report_id: str, stage: str, jpeg: bytes) -> str:
        import cloudinary.uploader

        result = cloudinary.uploader.upload(
            io.BytesIO(jpeg),
            public_id=self.public_id(report_id, stage),
            resource_type="image",
            overwrite=True,
        )
        return result["public_id"]

    def url(self, public_id: str) -> str:
        import cloudinary

        return cloudinary.CloudinaryImage(public_id).build_url(secure=True, format="jpg")

    def delete_report(self, report_id: str) -> None:
        import cloudinary.api

        import cloudinary.exceptions

        prefix = f"{self.folder}/{report_id}/"
        try:
            cloudinary.api.delete_resources_by_prefix(prefix, resource_type="image")
        except Exception:  # cleanup is best effort; the report row records what happened
            log.warning("could not delete images under %s from Cloudinary", prefix, exc_info=True)
            return
        try:
            cloudinary.api.delete_folder(prefix.rstrip("/"))
        except cloudinary.exceptions.NotFound:
            pass  # accounts that don't create folders for public_id paths have nothing to remove
        except Exception:
            log.info("empty folder %s left in Cloudinary", prefix)


class MemoryStorage:
    """Keeps uploads in memory. Used by tests and for running without Cloudinary."""

    def __init__(self, folder: str = "memory"):
        self.folder = folder
        self.files: dict[str, bytes] = {}
        self._lock = threading.Lock()

    def upload(self, report_id: str, stage: str, jpeg: bytes) -> str:
        public_id = f"{self.folder}/{report_id}/{stage}"
        with self._lock:
            self.files[public_id] = jpeg
        return public_id

    def delete_report(self, report_id: str) -> None:
        prefix = f"{self.folder}/{report_id}/"
        with self._lock:
            for key in [k for k in self.files if k.startswith(prefix)]:
                del self.files[key]
