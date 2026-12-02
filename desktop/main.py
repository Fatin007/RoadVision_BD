"""RoadVision BD desktop app. Run from anywhere: python desktop/main.py"""

import sys
import tkinter as tk
from pathlib import Path

# The image pipeline (processing/, detection/) and the model (models/) live at the
# repository root, shared with the web app's API.
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
for path in (ROOT, HERE):
    if str(path) not in sys.path:
        sys.path.insert(0, str(path))

from gui.app import PotholeDetectionApp  # noqa: E402

if sys.platform == "win32":
    # Render crisply on high-DPI displays instead of being bitmap-scaled by Windows.
    try:
        import ctypes
        ctypes.windll.shcore.SetProcessDpiAwareness(1)
    except (AttributeError, OSError):
        pass

root = tk.Tk()
app = PotholeDetectionApp(root)
root.mainloop()
