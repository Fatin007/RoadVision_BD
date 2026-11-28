import cv2
import numpy as np

BOX_COLOR = (0, 255, 0)
MASK_COLOR = (0, 0, 255)
MASK_ALPHA = 0.4


def annotate(model, frame):
    """Run the model on a BGR frame and return a copy with masks, boxes and scores drawn on it."""
    output = frame.copy()

    for r in model(frame, verbose=False):
        # The model is a segmentation model: shade each pothole's outline if masks are present.
        if r.masks is not None:
            overlay = output.copy()
            for polygon in r.masks.xy:
                if len(polygon):
                    cv2.fillPoly(overlay, [polygon.astype(np.int32)], MASK_COLOR)
            output = cv2.addWeighted(overlay, MASK_ALPHA, output, 1 - MASK_ALPHA, 0)

        for box in r.boxes:
            x1, y1, x2, y2 = map(int, box.xyxy[0])
            conf = float(box.conf[0])
            cv2.rectangle(output, (x1, y1), (x2, y2), BOX_COLOR, 2)
            cv2.putText(output, f"Pothole:{conf:.2f}", (x1, max(y1 - 10, 12)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, BOX_COLOR, 2)

    return output
