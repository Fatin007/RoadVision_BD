"""The full RoadVision pipeline: the four DIP steps plus YOLO detection.

Uses the same modules as the desktop app (processing/, detection/), so both always
produce the same results.
"""

import time
from dataclasses import dataclass, field

import cv2
import numpy as np

from detection.draw import detect, draw
from processing.enhancement import enhance
from processing.morphology import apply_morphology
from processing.restoration import restore
from processing.segmentation import segment

# (stage name, description, function). Descriptions match PROCESSING_STEPS in desktop/gui/app.py.
DIP_STAGES = [
    ("enhanced", "Histogram equalization", enhance),
    ("restored", "Gaussian blur, 5×5", restore),
    ("morphology", "Closing, 5×5 kernel", apply_morphology),
    ("segmented", "Adaptive threshold", segment),
]
STAGE_ORDER = ["original"] + [name for name, _, _ in DIP_STAGES] + ["detected"]


@dataclass
class PipelineResult:
    stages: dict[str, np.ndarray]           # stage name -> image (BGR or grayscale)
    detections: list[dict] = field(default_factory=list)  # JSON-ready, see detection_summary
    width: int = 0
    height: int = 0
    elapsed_ms: int = 0

    @property
    def pothole_count(self) -> int:
        return len(self.detections)

    @property
    def max_confidence(self) -> float | None:
        return max((d["conf"] for d in self.detections), default=None)

    mask_area_ratio: float | None = None    # share of the image covered by pothole masks


def resize_max(image: np.ndarray, max_side: int) -> np.ndarray:
    """Shrink so the longest side is at most max_side; never enlarge."""
    h, w = image.shape[:2]
    scale = max_side / max(h, w)
    if scale >= 1:
        return image
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    return cv2.resize(image, size, interpolation=cv2.INTER_AREA)


def _mask_union_ratio(detections: list[dict], h: int, w: int) -> float | None:
    polygons = [d["polygon"].astype(np.int32) for d in detections if d["polygon"] is not None]
    if not polygons:
        return None
    mask = np.zeros((h, w), np.uint8)
    cv2.fillPoly(mask, polygons, 1)
    return float(mask.mean())


def best_frame(model, frames: list[tuple[float, np.ndarray]]) -> tuple[int, float]:
    """Index of the frame with the most confident pothole detection, and that confidence
    (0 when no frame has one, in which case the middle frame is returned)."""
    best_i, best_conf = len(frames) // 2, 0.0
    for i, (_, frame) in enumerate(frames):
        conf = max((d["conf"] for d in detect(model, frame)), default=0.0)
        if conf > best_conf:
            best_i, best_conf = i, conf
    return best_i, best_conf


def run(model, image_bgr: np.ndarray, max_side: int = 1280) -> PipelineResult:
    start = time.perf_counter()
    image = resize_max(image_bgr, max_side)
    h, w = image.shape[:2]

    stages = {"original": image}
    for name, _, fn in DIP_STAGES:
        stages[name] = fn(image)

    raw = detect(model, image)
    stages["detected"] = draw(image, raw)

    detections = [
        {
            "box": list(d["box"]),
            "conf": round(d["conf"], 4),
            "mask_ratio": round(d["mask_area"] / (w * h), 6) if d["polygon"] is not None else None,
        }
        for d in sorted(raw, key=lambda d: d["conf"], reverse=True)
    ]
    result = PipelineResult(stages=stages, detections=detections, width=w, height=h)
    ratio = _mask_union_ratio(raw, h, w)
    result.mask_area_ratio = round(ratio, 6) if ratio is not None else None
    result.elapsed_ms = round((time.perf_counter() - start) * 1000)
    return result
