import cv2
import numpy as np

BOX_COLOR = (94, 197, 34)      # green (BGR)
MASK_COLOR = (68, 68, 239)     # red (BGR)
MASK_ALPHA = 0.35


def annotate(model, frame):
    """Run the model on a BGR frame.

    Returns (annotated copy, number of potholes found). Segmentation masks are shaded,
    and each detection gets a box and a confidence label.
    """
    output = frame.copy()
    count = 0

    for r in model(frame, verbose=False):
        if r.masks is not None:
            overlay = output.copy()
            for polygon in r.masks.xy:
                if len(polygon):
                    cv2.fillPoly(overlay, [polygon.astype(np.int32)], MASK_COLOR)
            output = cv2.addWeighted(overlay, MASK_ALPHA, output, 1 - MASK_ALPHA, 0)

        for box in r.boxes:
            count += 1
            x1, y1, x2, y2 = map(int, box.xyxy[0])
            conf = float(box.conf[0])
            label = f"Pothole {conf:.0%}"
            cv2.rectangle(output, (x1, y1), (x2, y2), BOX_COLOR, 2)

            (tw, th), base = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
            ty = y1 - 6 if y1 - th - base - 6 >= 0 else y1 + th + base + 6
            cv2.rectangle(output, (x1, ty - th - base), (x1 + tw + 8, ty + base // 2), BOX_COLOR, -1)
            cv2.putText(output, label, (x1 + 4, ty - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.5,
                        (20, 20, 20), 1, cv2.LINE_AA)

    return output, count
