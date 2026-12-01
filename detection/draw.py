import cv2
import numpy as np

BOX_COLOR = (94, 197, 34)      # green (BGR)
MASK_COLOR = (68, 68, 239)     # red (BGR)
MASK_ALPHA = 0.35


def detect(model, frame):
    """Run the model on a BGR frame and return one dict per detected pothole.

    Each dict has:
      box      (x1, y1, x2, y2) in pixels
      conf     confidence, 0–1
      polygon  segmentation outline as an (N, 2) float array, or None for box-only models
      mask_area  area of the outline in pixels (0 without a mask)
    """
    detections = []
    for r in model(frame, verbose=False):
        polygons = r.masks.xy if r.masks is not None else [None] * len(r.boxes)
        for box, polygon in zip(r.boxes, polygons):
            x1, y1, x2, y2 = map(int, box.xyxy[0])
            has_mask = polygon is not None and len(polygon) >= 3
            detections.append({
                "box": (x1, y1, x2, y2),
                "conf": float(box.conf[0]),
                "polygon": polygon if has_mask else None,
                "mask_area": float(cv2.contourArea(polygon.astype(np.float32))) if has_mask else 0.0,
            })
    return detections


def draw(frame, detections):
    """Return a copy of the frame with shaded masks, boxes and confidence labels."""
    output = frame.copy()

    polygons = [d["polygon"] for d in detections if d["polygon"] is not None]
    if polygons:
        overlay = output.copy()
        for polygon in polygons:
            cv2.fillPoly(overlay, [polygon.astype(np.int32)], MASK_COLOR)
        output = cv2.addWeighted(overlay, MASK_ALPHA, output, 1 - MASK_ALPHA, 0)

    for d in detections:
        x1, y1, x2, y2 = d["box"]
        label = f"Pothole {d['conf']:.0%}"
        cv2.rectangle(output, (x1, y1), (x2, y2), BOX_COLOR, 2)

        (tw, th), base = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
        ty = y1 - 6 if y1 - th - base - 6 >= 0 else y1 + th + base + 6
        cv2.rectangle(output, (x1, ty - th - base), (x1 + tw + 8, ty + base // 2), BOX_COLOR, -1)
        cv2.putText(output, label, (x1 + 4, ty - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.5,
                    (20, 20, 20), 1, cv2.LINE_AA)

    return output


def annotate(model, frame):
    """Run the model on a BGR frame.

    Returns (annotated copy, number of potholes found). Segmentation masks are shaded,
    and each detection gets a box and a confidence label.
    """
    detections = detect(model, frame)
    return draw(frame, detections), len(detections)
