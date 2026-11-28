import sys
import tkinter as tk

from gui.app import PotholeDetectionApp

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
