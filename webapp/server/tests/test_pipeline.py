"""The image pipeline and photo decoding / EXIF reading. No database needed."""

import io
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from detection.model import load_model
from webapp.server.app.location import read_photo_meta
from webapp.server.app.media import NotAnImage, decode_image, encode_jpeg
from webapp.server.app.pipeline import STAGE_ORDER, resize_max, run

SAMPLE = Path(__file__).parent / "data" / "pothole.jpg"


@pytest.fixture(scope="module")
def model():
    return load_model()


def jpeg_with_exif(gps=None, taken=None, offset=None, orientation=None, size=(64, 32)) -> bytes:
    """A small JPEG with the given EXIF fields."""
    img = Image.new("RGB", size, (120, 120, 120))
    exif = Image.Exif()
    if gps:
        exif[0x8825] = gps
    if taken:
        exif_ifd = {36867: taken}
        if offset:
            exif_ifd[36881] = offset
        exif[0x8769] = exif_ifd
    if orientation:
        exif[0x0112] = orientation
    buf = io.BytesIO()
    img.save(buf, "JPEG", exif=exif)
    return buf.getvalue()


# --- Pipeline -----------------------------------------------------------------------

def test_pipeline_produces_all_six_stages(model):
    image = decode_image(SAMPLE.read_bytes())
    result = run(model, image)

    assert list(result.stages) == STAGE_ORDER
    h, w = image.shape[:2]
    assert result.stages["original"].shape == (h, w, 3)
    assert result.stages["restored"].shape == (h, w, 3)
    assert result.stages["detected"].shape == (h, w, 3)
    for gray in ("enhanced", "morphology", "segmented"):
        assert result.stages[gray].shape == (h, w)
    assert (result.width, result.height) == (w, h)


def test_pipeline_finds_potholes_in_sample(model):
    result = run(model, decode_image(SAMPLE.read_bytes()))
    assert result.pothole_count >= 1
    assert 0 < result.max_confidence <= 1
    assert 0 < result.mask_area_ratio < 1
    confs = [d["conf"] for d in result.detections]
    assert confs == sorted(confs, reverse=True)
    x1, y1, x2, y2 = result.detections[0]["box"]
    assert 0 <= x1 < x2 <= result.width and 0 <= y1 < y2 <= result.height


def test_pipeline_finds_nothing_in_blank_image(model):
    result = run(model, np.full((480, 640, 3), 128, np.uint8))
    assert result.pothole_count == 0
    assert result.max_confidence is None
    assert result.mask_area_ratio is None


def test_large_images_are_resized_before_processing(model):
    big = np.full((3000, 4000, 3), 128, np.uint8)
    result = run(model, big, max_side=1280)
    assert (result.width, result.height) == (1280, 960)


def test_resize_max_never_enlarges():
    small = np.zeros((100, 200, 3), np.uint8)
    assert resize_max(small, 1280) is small
    assert resize_max(np.zeros((1000, 4000), np.uint8), 1280).shape == (320, 1280)


# --- Decoding -----------------------------------------------------------------------

def test_decode_rejects_non_images():
    with pytest.raises(NotAnImage):
        decode_image(b"this is not an image")


def test_decode_applies_exif_rotation():
    # Orientation 6 = stored sideways; a 64x32 image should come out 32 wide, 64 tall.
    image = decode_image(jpeg_with_exif(orientation=6, size=(64, 32)))
    assert image.shape[:2] == (64, 32)


def test_encoded_jpeg_has_no_exif():
    image = decode_image(jpeg_with_exif(gps={1: "N", 2: (23.0, 44.0, 0.0), 3: "E", 4: (90.0, 25.0, 0.0)}))
    stored = encode_jpeg(image)
    assert not read_photo_meta(stored).has_location


# --- EXIF location and time --------------------------------------------------------------

def test_reads_gps_from_exif():
    data = jpeg_with_exif(gps={1: "N", 2: (23.0, 47.0, 33.0), 3: "E", 4: (90.0, 24.0, 28.08)})
    meta = read_photo_meta(data)
    assert meta.lat == pytest.approx(23.7925, abs=1e-4)
    assert meta.lng == pytest.approx(90.4078, abs=1e-4)


def test_southern_and_western_references_are_negative():
    meta = read_photo_meta(jpeg_with_exif(gps={1: "S", 2: (10.0, 30.0, 0.0), 3: "W", 4: (20.0, 0.0, 0.0)}))
    assert (meta.lat, meta.lng) == (pytest.approx(-10.5), pytest.approx(-20.0))


def test_photo_without_gps_has_no_location():
    assert not read_photo_meta(jpeg_with_exif()).has_location


def test_zero_zero_gps_is_ignored():
    meta = read_photo_meta(jpeg_with_exif(gps={1: "N", 2: (0.0, 0.0, 0.0), 3: "E", 4: (0.0, 0.0, 0.0)}))
    assert not meta.has_location


def test_capture_time_uses_offset_or_bangladesh_time():
    with_offset = read_photo_meta(jpeg_with_exif(taken="2026:11:30 14:05:00", offset="+05:30"))
    assert with_offset.captured_at == datetime(2026, 11, 30, 14, 5, tzinfo=timezone(timedelta(hours=5, minutes=30)))

    without = read_photo_meta(jpeg_with_exif(taken="2026:11:30 14:05:00"))
    assert without.captured_at.utcoffset() == timedelta(hours=6)


def test_non_image_has_no_meta():
    meta = read_photo_meta(b"nope")
    assert not meta.has_location and meta.captured_at is None
