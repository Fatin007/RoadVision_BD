"""Turning uploaded bytes into images, and images into JPEG bytes."""

import io

import cv2
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

# Refuse absurdly large images before decoding them (decompression bombs).
Image.MAX_IMAGE_PIXELS = 60_000_000


def _original_pillow_open():
    """Pillow's own Image.open.

    Ultralytics replaces Image.open with a wrapper that tries to pip-install a HEIC
    plugin when a file isn't recognised. Uploads must not trigger that, so use the
    original function it keeps a copy of.
    """
    try:
        from ultralytics.utils import patches

        return getattr(patches, "_image_open", Image.open)
    except Exception:
        return Image.open


open_image = _original_pillow_open()

# iPhone HEIC photos: decoded only if a HEIF plugin is already installed (never installed here).
for _plugin in ("pi_heif", "pillow_heif"):
    try:
        __import__(_plugin).register_heif_opener()
        break
    except Exception:
        pass


class NotAnImage(ValueError):
    """The upload is not an image Pillow can read."""


def decode_image(data: bytes) -> np.ndarray:
    """Decode image bytes to a BGR array, rotated upright according to its EXIF orientation.

    Phone cameras often store the photo sideways plus an orientation tag; without
    exif_transpose the pipeline would see the road rotated by 90 degrees.
    """
    try:
        with open_image(io.BytesIO(data)) as img:
            img = ImageOps.exif_transpose(img)
            rgb = np.asarray(img.convert("RGB"))
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, ImportError) as exc:
        raise NotAnImage(str(exc)) from exc
    return cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)


def encode_jpeg(image: np.ndarray, quality: int = 85) -> bytes:
    """Encode a BGR or grayscale array as JPEG. Re-encoding also drops all EXIF metadata."""
    ok, buf = cv2.imencode(".jpg", image, [cv2.IMWRITE_JPEG_QUALITY, quality])
    if not ok:
        raise ValueError("could not encode image as JPEG")
    return buf.tobytes()
