from pathlib import Path
from tkinter import filedialog

import cv2
import numpy as np

IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff", ".webp"}
VIDEO_EXTS = {".mp4", ".avi", ".mov", ".mkv"}


def _patterns(exts):
    return " ".join(f"*{e}" for e in sorted(exts))


def upload_file():
    """Ask for an image or video. Returns (path, type, image); type is 'image', 'video' or None."""
    file_path = filedialog.askopenfilename(
        filetypes=[("Image Files", _patterns(IMAGE_EXTS)),
                   ("Video Files", _patterns(VIDEO_EXTS))]
    )

    if not file_path:
        return None, None, None

    ext = Path(file_path).suffix.lower()

    if ext in IMAGE_EXTS:
        # imdecode handles non-ASCII paths on Windows, which cv2.imread does not.
        data = np.fromfile(file_path, dtype=np.uint8)
        image = cv2.imdecode(data, cv2.IMREAD_COLOR)
        if image is None:
            return None, None, None
        return file_path, "image", image

    if ext in VIDEO_EXTS:
        return file_path, "video", None

    return None, None, None
