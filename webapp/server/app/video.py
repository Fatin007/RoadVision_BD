"""Reading phone videos with ffprobe / ffmpeg: duration, GPS position, capture time, and
evenly spaced frames to look for potholes in.

The video itself is never stored: only the best frame goes through the pipeline.
"""

import json
import re
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np

from . import settings

VIDEO_EXTENSIONS = {".mp4", ".mov", ".m4v", ".3gp", ".webm", ".mkv"}

# ISO 6709 as phones write it, decimal degrees: "+23.7275+090.4105/" or "+23.7275+090.4105+012.000/"
_ISO6709 = re.compile(r"^\s*([+-]\d{1,2}(?:\.\d+)?)([+-]\d{1,3}(?:\.\d+)?)")
_LOCATION_TAGS = ("com.apple.quicktime.location.ISO6709", "location", "location-eng")
_TIME_TAGS = ("com.apple.quicktime.creationdate", "creation_time")  # Apple's tag keeps the local offset


class NotAVideo(ValueError):
    """ffprobe could not read the file, or it has no video track."""


class FfmpegMissing(RuntimeError):
    """ffmpeg / ffprobe is not installed (or not on PATH / FFMPEG_DIR)."""


@dataclass
class VideoInfo:
    duration_s: float
    width: int
    height: int
    lat: float | None = None
    lng: float | None = None
    captured_at: datetime | None = None

    @property
    def has_location(self) -> bool:
        return self.lat is not None and self.lng is not None


def is_video(content_type: str | None, filename: str | None) -> bool:
    if (content_type or "").lower().startswith("video/"):
        return True
    return Path(filename or "").suffix.lower() in VIDEO_EXTENSIONS


def _run(tool: str, args: list[str], timeout: float) -> subprocess.CompletedProcess:
    try:
        return subprocess.run([settings.ffmpeg_bin(tool), *args], capture_output=True, timeout=timeout,
                              check=False)
    except FileNotFoundError as exc:
        raise FfmpegMissing(f"{tool} is not installed. See webapp/docs/SETUP.md (video uploads).") from exc


def available() -> bool:
    try:
        return _run("ffprobe", ["-version"], 10).returncode == 0
    except (FfmpegMissing, subprocess.TimeoutExpired):
        return False


def parse_iso6709(value: str | None) -> tuple[float, float] | None:
    m = _ISO6709.match(value or "")
    if not m:
        return None
    lat, lng = float(m.group(1)), float(m.group(2))
    if not (-90 <= lat <= 90 and -180 <= lng <= 180) or (lat == 0 and lng == 0):
        return None
    return lat, lng


def _parse_time(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    if dt.year < 2005:   # cameras without a clock write 1904 / 1970
        return None
    return dt if dt.tzinfo else None


def probe(path: Path) -> VideoInfo:
    proc = _run("ffprobe", ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", str(path)], 30)
    if proc.returncode != 0:
        raise NotAVideo(proc.stderr.decode("utf-8", "replace")[:200])
    data = json.loads(proc.stdout or b"{}")
    streams = [s for s in data.get("streams", []) if s.get("codec_type") == "video"]
    if not streams:
        raise NotAVideo("no video track")
    stream, fmt = streams[0], data.get("format", {})
    try:
        duration = float(fmt.get("duration") or stream.get("duration") or 0)
    except ValueError:
        duration = 0.0
    if duration <= 0:
        raise NotAVideo("unknown duration")

    tags = {**(stream.get("tags") or {}), **(fmt.get("tags") or {})}
    info = VideoInfo(duration_s=duration, width=int(stream.get("width") or 0), height=int(stream.get("height") or 0))
    for key in _LOCATION_TAGS:
        pos = parse_iso6709(tags.get(key))
        if pos:
            info.lat, info.lng = pos
            break
    for key in _TIME_TAGS:
        info.captured_at = _parse_time(tags.get(key))
        if info.captured_at:
            break
    return info


def sample_frames(path: Path, duration_s: float, max_frames: int, max_side: int) -> list[tuple[float, np.ndarray]]:
    """Up to max_frames frames spread evenly over the video (1 per second for short ones),
    upright (ffmpeg applies the phone's rotation) and at most max_side px on the longest side.
    Returns (time in seconds, BGR image) pairs."""
    fps = min(1.0, max_frames / max(duration_s, 0.001))
    scale = f"scale=w={max_side}:h={max_side}:force_original_aspect_ratio=decrease"
    with tempfile.TemporaryDirectory(prefix="rv-frames-") as tmp:
        proc = _run("ffmpeg", [
            "-v", "error", "-nostdin", "-i", str(path), "-an", "-sn",
            "-vf", f"fps={fps:.6f},{scale}", "-frames:v", str(max_frames), "-q:v", "3",
            str(Path(tmp) / "f%03d.jpg"),
        ], timeout=240)
        files = sorted(Path(tmp).glob("f*.jpg"))
        if proc.returncode != 0 and not files:
            raise NotAVideo(proc.stderr.decode("utf-8", "replace")[:200])
        frames = []
        for i, f in enumerate(files):
            img = cv2.imread(str(f), cv2.IMREAD_COLOR)
            if img is not None:
                frames.append((round(min(i / fps, duration_s), 2), img))
        return frames
