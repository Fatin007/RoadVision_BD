"""Reading GPS position and capture time from photo EXIF data."""

import io
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from PIL import UnidentifiedImageError

from .media import open_image

GPS_IFD = 0x8825
EXIF_IFD = 0x8769
DATETIME_ORIGINAL = 36867
OFFSET_TIME_ORIGINAL = 36881
BANGLADESH_TZ = timezone(timedelta(hours=6))


@dataclass
class PhotoMeta:
    lat: float | None = None
    lng: float | None = None
    captured_at: datetime | None = None

    @property
    def has_location(self) -> bool:
        return self.lat is not None and self.lng is not None


def _degrees(value) -> float:
    d, m, s = (float(x) for x in value)
    return d + m / 60 + s / 3600


def _ref(value) -> str:
    if isinstance(value, bytes):
        value = value.decode("ascii", "ignore")
    return str(value or "").strip().upper()[:1]


def _gps(exif) -> tuple[float, float] | None:
    gps = exif.get_ifd(GPS_IFD)
    if not gps or 2 not in gps or 4 not in gps:
        return None
    try:
        lat, lng = _degrees(gps[2]), _degrees(gps[4])
    except (TypeError, ValueError, ZeroDivisionError):
        return None
    if _ref(gps.get(1)) == "S":
        lat = -lat
    if _ref(gps.get(3)) == "W":
        lng = -lng
    if not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
        return None  # missing or junk GPS fix
    return lat, lng


def _captured_at(exif) -> datetime | None:
    ifd = exif.get_ifd(EXIF_IFD)
    raw = ifd.get(DATETIME_ORIGINAL)
    if not raw:
        return None
    try:
        dt = datetime.strptime(str(raw).strip(), "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None
    offset = ifd.get(OFFSET_TIME_ORIGINAL)  # e.g. "+06:00"
    try:
        sign = -1 if str(offset)[0] == "-" else 1
        hh, mm = str(offset).lstrip("+-").split(":")
        tz = timezone(sign * timedelta(hours=int(hh), minutes=int(mm)))
    except (ValueError, IndexError, TypeError):
        tz = BANGLADESH_TZ  # cameras often omit the offset; assume local time
    return dt.replace(tzinfo=tz)


def read_photo_meta(data: bytes) -> PhotoMeta:
    """GPS position and capture time from a photo's EXIF data. Missing parts are None."""
    try:
        with open_image(io.BytesIO(data)) as img:
            exif = img.getexif()
    except (UnidentifiedImageError, OSError, ValueError, ImportError):
        return PhotoMeta()
    meta = PhotoMeta(captured_at=_captured_at(exif))
    pos = _gps(exif)
    if pos:
        meta.lat, meta.lng = pos
    return meta
