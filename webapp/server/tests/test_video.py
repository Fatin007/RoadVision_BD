"""Reading videos: GPS tags, duration, and frame sampling (needs ffmpeg on PATH)."""

import shutil
import subprocess
from pathlib import Path

import pytest

from webapp.server.app import video

SAMPLE = Path(__file__).parent / "data" / "pothole.jpg"
needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="ffmpeg not installed")


def make_video(path: Path, *, seconds: float = 4, location: str | None = None, source: str = "photo",
               rotate: int | None = None) -> Path:
    """A small H.264 MP4: the pothole photo held still, or a plain grey picture."""
    if source == "photo":
        inp = ["-loop", "1", "-i", str(SAMPLE)]
    else:
        inp = ["-f", "lavfi", "-i", "color=c=gray:s=320x240:r=5"]
    meta = ["-metadata", f"location={location}"] if location else []
    rot = ["-display_rotation", str(rotate)] if rotate is not None else []
    subprocess.run(["ffmpeg", "-v", "error", "-y", *rot, *inp, "-t", str(seconds), "-r", "5",
                    "-vf", "scale=480:-2", "-pix_fmt", "yuv420p", *meta,
                    "-metadata", "creation_time=2026-12-01T08:30:00Z", str(path)], check=True)
    return path


@pytest.mark.parametrize("tag, expected", [
    ("+23.7275+090.4105/", (23.7275, 90.4105)),
    ("+23.7275+090.4105+012.345/", (23.7275, 90.4105)),     # iPhone: with altitude
    ("-33.8688+151.2093/", (-33.8688, 151.2093)),
    ("+00.0000+000.0000/", None),                            # no fix
    ("", None),
    (None, None),
    ("garbage", None),
])
def test_iso6709(tag, expected):
    got = video.parse_iso6709(tag)
    assert got == (pytest.approx(expected) if expected else None)


def test_is_video():
    assert video.is_video("video/mp4", "clip.mp4")
    assert video.is_video("application/octet-stream", "VID_2026.MOV")   # some Android pickers
    assert not video.is_video("image/jpeg", "photo.jpg")


@needs_ffmpeg
def test_probe_reads_gps_time_and_duration(tmp_path):
    info = video.probe(make_video(tmp_path / "v.mp4", location="+23.7275+090.4105/"))
    assert info.duration_s == pytest.approx(4, abs=0.3)
    assert (info.lat, info.lng) == (pytest.approx(23.7275), pytest.approx(90.4105))
    assert info.captured_at and info.captured_at.year == 2026
    assert info.width == 480


@needs_ffmpeg
def test_probe_without_gps(tmp_path):
    info = video.probe(make_video(tmp_path / "v.mp4"))
    assert not info.has_location


def test_probe_rejects_non_video(tmp_path):
    if not shutil.which("ffprobe"):
        pytest.skip("ffprobe not installed")
    bad = tmp_path / "x.mp4"
    bad.write_bytes(b"\x00\x00\x00\x18ftypmp42 definitely not a video")
    with pytest.raises(video.NotAVideo):
        video.probe(bad)


@needs_ffmpeg
def test_short_video_gives_one_frame_per_second(tmp_path):
    path = make_video(tmp_path / "v.mp4", seconds=5)
    frames = video.sample_frames(path, 5, max_frames=30, max_side=1280)
    assert 5 <= len(frames) <= 6
    assert [t for t, _ in frames[:3]] == [0, 1, 2]


@needs_ffmpeg
def test_long_video_is_capped_at_max_frames(tmp_path):
    path = make_video(tmp_path / "v.mp4", seconds=50, source="grey")
    frames = video.sample_frames(path, 50, max_frames=30, max_side=200)
    assert len(frames) == 30
    assert frames[-1][0] > 45                         # spread over the whole clip
    assert max(frames[0][1].shape[:2]) <= 200         # downscaled


@needs_ffmpeg
def test_rotated_phone_video_comes_out_upright(tmp_path):
    path = make_video(tmp_path / "v.mp4", seconds=2, source="grey", rotate=90)
    _, frame = video.sample_frames(path, 2, max_frames=30, max_side=1280)[0]
    h, w = frame.shape[:2]
    assert h > w      # 320x240 landscape stored, displayed as portrait
