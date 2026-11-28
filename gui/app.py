import threading
import time
import tkinter as tk
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

import cv2
from PIL import Image, ImageTk

from detection.draw import annotate
from detection.model import MODEL_PATH, load_model
from detection.stream import Stream
from processing.enhancement import enhance
from processing.morphology import apply_morphology
from processing.restoration import restore
from processing.segmentation import segment
from utils.file_handler import upload_file

FONT = "Segoe UI"

C = {
    "bg": "#0f1115",
    "surface": "#161920",
    "panel": "#1c2028",
    "hover": "#252a34",
    "border": "#2a303b",
    "text": "#e8eaef",
    "muted": "#8a93a3",
    "faint": "#565e6c",
    "accent": "#3b82f6",
    "accent_hover": "#2f6fdb",
    "accent_down": "#2559b5",
    "accent_off": "#24324d",
    "success": "#22c55e",
    "warning": "#f59e0b",
    "danger": "#ef4444",
    "danger_hover": "#d63a3a",
}

PROCESSING_STEPS = [
    ("Enhancement", "Histogram equalization", enhance),
    ("Restoration", "Gaussian blur, 5×5", restore),
    ("Morphology", "Closing, 5×5 kernel", apply_morphology),
    ("Segmentation", "Adaptive threshold", segment),
]


def _setup_styles(root):
    style = ttk.Style(root)
    style.theme_use("clam")

    def button(name, bg, fg, hover, down, off_bg, off_fg, font, padding):
        style.configure(name, background=bg, foreground=fg, bordercolor=bg, lightcolor=bg,
                        darkcolor=bg, focuscolor=bg, font=font, padding=padding,
                        relief="flat", anchor="w")
        states = [("disabled", off_bg), ("pressed", down), ("active", hover)]
        style.map(name, background=states, bordercolor=states, lightcolor=states,
                  darkcolor=states, focuscolor=states,
                  foreground=[("disabled", off_fg)])

    button("Side.TButton", C["surface"], C["text"], C["hover"], C["border"],
           C["surface"], C["faint"], (FONT, 10), (14, 6))
    button("Selected.TButton", C["hover"], C["text"], C["hover"], C["border"],
           C["surface"], C["faint"], (FONT, 10, "bold"), (14, 6))
    button("Accent.TButton", C["accent"], "#ffffff", C["accent_hover"], C["accent_down"],
           C["accent_off"], "#6f7c94", (FONT, 10, "bold"), (14, 10))
    button("Danger.TButton", C["danger"], "#ffffff", C["danger_hover"], C["danger_hover"],
           C["surface"], C["faint"], (FONT, 10, "bold"), (14, 10))
    style.configure("Vertical.TScrollbar", background=C["surface"], troughcolor=C["bg"])


class ImagePanel(tk.Frame):
    """A titled panel that shows an OpenCV image scaled to fit, keeping its aspect ratio."""

    def __init__(self, parent, title, placeholder):
        super().__init__(parent, bg=C["panel"], highlightthickness=1,
                         highlightbackground=C["border"])
        header = tk.Frame(self, bg=C["panel"])
        header.pack(fill="x", padx=16, pady=(12, 8))
        self.title_var = tk.StringVar(value=title)
        self.caption_var = tk.StringVar()
        tk.Label(header, textvariable=self.title_var, bg=C["panel"], fg=C["text"],
                 font=(FONT, 10, "bold")).pack(side="left")
        tk.Label(header, textvariable=self.caption_var, bg=C["panel"], fg=C["muted"],
                 font=(FONT, 9)).pack(side="right")

        self.canvas = tk.Canvas(self, bg=C["bg"], highlightthickness=0)
        self.canvas.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        self.placeholder = placeholder
        self.default_title = title
        self.image = None
        self._photo = None
        self.canvas.bind("<Configure>", lambda _e: self._render())

    def show(self, image, title=None, caption=""):
        self.image = image
        self.title_var.set(title or self.default_title)
        self.caption_var.set(caption)
        self._render()

    def clear(self):
        self.show(None)

    def _render(self):
        c = self.canvas
        c.delete("all")
        w, h = c.winfo_width(), c.winfo_height()
        if w < 4 or h < 4:
            return
        if self.image is None:
            c.create_text(w // 2, h // 2, text=self.placeholder, fill=C["faint"],
                          font=(FONT, 10), justify="center")
            return

        img = self.image
        code = cv2.COLOR_GRAY2RGB if img.ndim == 2 else cv2.COLOR_BGR2RGB
        ih, iw = img.shape[:2]
        scale = min(w / iw, h / ih)
        size = (max(1, int(iw * scale)), max(1, int(ih * scale)))
        interp = cv2.INTER_AREA if scale < 1 else cv2.INTER_LINEAR
        rgb = cv2.cvtColor(cv2.resize(img, size, interpolation=interp), code)
        self._photo = ImageTk.PhotoImage(Image.fromarray(rgb))
        c.create_image(w // 2, h // 2, image=self._photo, anchor="center")


class PotholeDetectionApp:
    def __init__(self, root):
        self.root = root
        self.root.title("RoadVision BD — Pothole Detection")
        self.scale = root.winfo_fpixels("1i") / 96.0
        sw, sh = root.winfo_screenwidth(), root.winfo_screenheight()
        w, h = min(self.px(1280), int(sw * 0.92)), min(self.px(780), int(sh * 0.8))
        self.root.geometry(f"{w}x{h}+{(sw - w) // 2}+{max((sh - h) // 4, 0)}")
        self.root.minsize(min(self.px(960), w), min(self.px(600), h))
        self.root.configure(bg=C["bg"])
        _setup_styles(root)

        self.model = None
        self.file_path = None
        self.file_type = None
        self.image = None
        self.stream = None
        self.active_view = None
        self._fps_t = None
        self._fps = 0.0
        self._model_result = None

        self._build_header()
        self._build_sidebar()
        self._build_content()
        self._build_statusbar()

        root.grid_columnconfigure(1, weight=1)
        root.grid_rowconfigure(1, weight=1)

        root.bind("<Control-o>", lambda _e: self.open_file())
        root.bind("<Control-s>", lambda _e: self.save_result())
        root.bind("<Escape>", lambda _e: self.stop_stream())
        root.protocol("WM_DELETE_WINDOW", self.on_close)

        self._refresh_controls()
        self._load_model_async()

    # ---------- layout ----------

    def px(self, n):
        """Scale a size given at 96 DPI to the current display."""
        return int(n * self.scale)

    def _build_header(self):
        bar = tk.Frame(self.root, bg=C["surface"],
                       highlightthickness=1, highlightbackground=C["border"])
        bar.grid(row=0, column=0, columnspan=2, sticky="ew")
        bar.grid_columnconfigure(1, weight=1)

        brand = tk.Frame(bar, bg=C["surface"])
        brand.grid(row=0, column=0, padx=20, pady=10, sticky="w")
        tk.Label(brand, text="RoadVision BD", bg=C["surface"], fg=C["text"],
                 font=(FONT, 15, "bold")).pack(anchor="w")
        tk.Label(brand, text="Pothole detection with YOLO and digital image processing",
                 bg=C["surface"], fg=C["muted"], font=(FONT, 9)).pack(anchor="w")

        badge = tk.Frame(bar, bg=C["panel"], highlightthickness=1,
                         highlightbackground=C["border"])
        badge.grid(row=0, column=2, padx=20, sticky="e")
        self.model_dot = tk.Label(badge, text="●", bg=C["panel"], fg=C["warning"],
                                  font=(FONT, 10))
        self.model_dot.pack(side="left", padx=(10, 4), pady=3)
        self.model_label = tk.Label(badge, text="Loading model…", bg=C["panel"],
                                    fg=C["text"], font=(FONT, 9))
        self.model_label.pack(side="left", padx=(0, 12), pady=3)

    def _section(self, parent, title):
        tk.Label(parent, text=title.upper(), bg=C["surface"], fg=C["faint"],
                 font=(FONT, 8, "bold")).pack(anchor="w", padx=20, pady=(14, 5))

    def _build_sidebar(self):
        side = tk.Frame(self.root, bg=C["surface"], width=self.px(272),
                        highlightthickness=1, highlightbackground=C["border"])
        side.grid(row=1, column=0, sticky="ns")
        side.pack_propagate(False)

        self._section(side, "Source")
        self.open_btn = ttk.Button(side, text="Open image or video",
                                   style="Accent.TButton", command=self.open_file)
        self.open_btn.pack(fill="x", padx=16)

        card = tk.Frame(side, bg=C["panel"], highlightthickness=1,
                        highlightbackground=C["border"])
        card.pack(fill="x", padx=16, pady=(10, 0))
        self.src_name = tk.Label(card, text="No file loaded", bg=C["panel"], fg=C["text"],
                                 font=(FONT, 9, "bold"), anchor="w")
        self.src_name.pack(fill="x", padx=12, pady=(10, 0))
        self.src_meta = tk.Label(card, text="Images or videos supported",
                                 bg=C["panel"], fg=C["muted"], font=(FONT, 9), anchor="w")
        self.src_meta.pack(fill="x", padx=12, pady=(2, 10))

        self._section(side, "Image processing")
        self.step_buttons = {}
        for name, desc, fn in PROCESSING_STEPS:
            btn = ttk.Button(side, text=name, style="Side.TButton",
                             command=lambda n=name, d=desc, f=fn: self.show_step(n, d, f))
            btn.pack(fill="x", padx=16, pady=1)
            self.step_buttons[name] = btn

        self._section(side, "Detection")
        self.detect_btn = ttk.Button(side, text="Detect potholes", style="Accent.TButton",
                                     command=self.detect)
        self.detect_btn.pack(fill="x", padx=16)
        self.camera_btn = ttk.Button(side, text="Live camera", style="Side.TButton",
                                     command=self.start_camera)
        self.camera_btn.pack(fill="x", padx=16, pady=(6, 0))
        self.stop_btn = ttk.Button(side, text="Stop", style="Danger.TButton",
                                   command=self.stop_stream)
        self.stop_btn.pack(fill="x", padx=16, pady=(6, 0))

        self.save_btn = ttk.Button(side, text="Save result", style="Side.TButton",
                                   command=self.save_result)
        self.save_btn.pack(fill="x", padx=16, pady=(6, 16))

    def _build_content(self):
        content = tk.Frame(self.root, bg=C["bg"])
        content.grid(row=1, column=1, sticky="nsew", padx=16, pady=16)
        content.grid_columnconfigure(0, weight=1, uniform="p")
        content.grid_columnconfigure(1, weight=1, uniform="p")
        content.grid_rowconfigure(0, weight=1)

        self.original = ImagePanel(content, "Original", "Open an image or video to preview it here")
        self.original.grid(row=0, column=0, sticky="nsew", padx=(0, 8))
        self.result = ImagePanel(content, "Result",
                                 "Choose a processing step or run detection")
        self.result.grid(row=0, column=1, sticky="nsew", padx=(8, 0))

    def _build_statusbar(self):
        bar = tk.Frame(self.root, bg=C["surface"],
                       highlightthickness=1, highlightbackground=C["border"])
        bar.grid(row=2, column=0, columnspan=2, sticky="ew")
        self.status = tk.Label(bar, text="Ready", bg=C["surface"], fg=C["muted"],
                               font=(FONT, 9), anchor="w")
        self.status.pack(side="left", padx=16, pady=5)
        self.stats = tk.Label(bar, text="", bg=C["surface"], fg=C["muted"], font=(FONT, 9))
        self.stats.pack(side="right", padx=16)

    # ---------- state ----------

    def _set_status(self, text, stats=""):
        self.status.configure(text=text)
        self.stats.configure(text=stats)

    def _refresh_controls(self):
        streaming = self.stream is not None
        ready = self.model is not None
        has_image = self.image is not None and self.file_type == "image"
        has_video = self.file_type == "video"

        def state(btn, on):
            btn.state(["!disabled"] if on else ["disabled"])

        for name, btn in self.step_buttons.items():
            state(btn, has_image and not streaming)
            btn.configure(style="Selected.TButton" if name == self.active_view else "Side.TButton")
        state(self.detect_btn, ready and (has_image or has_video) and not streaming)
        self.detect_btn.configure(text="Run detection on video" if has_video else "Detect potholes")
        state(self.camera_btn, ready and not streaming)
        state(self.stop_btn, streaming)
        state(self.save_btn, self.result.image is not None and not streaming)

    def _load_model_async(self):
        def work():
            try:
                self._model_result = ("ok", load_model())
            except Exception as exc:  # shown to the user in the header and a dialog
                self._model_result = ("error", exc)

        threading.Thread(target=work, daemon=True).start()
        self._poll_model()

    def _poll_model(self):
        if self._model_result is None:
            self.root.after(150, self._poll_model)
            return
        status, value = self._model_result
        if status == "ok":
            self.model = value
            self.model_dot.configure(fg=C["success"])
            self.model_label.configure(text=f"Model ready · {MODEL_PATH.name} · {value.task}")
            self._set_status("Model loaded. Open an image or video to begin.")
        else:
            self.model_dot.configure(fg=C["danger"])
            self.model_label.configure(text="Model failed to load")
            self._set_status("Detection unavailable: model failed to load.")
            messagebox.showerror("Model error", str(value))
        self._refresh_controls()

    # ---------- actions ----------

    def open_file(self):
        self.stop_stream()
        path, ftype, image = upload_file()
        if path is None:
            return

        self.file_path, self.file_type, self.image = path, ftype, image
        self.active_view = None
        self.result.clear()
        name = Path(path).name

        if ftype == "image":
            h, w = image.shape[:2]
            self.original.show(image, "Original", f"{w} × {h}")
            meta = f"Image · {w} × {h}"
        else:
            cap = cv2.VideoCapture(path)
            ok, frame = cap.read()
            fps = cap.get(cv2.CAP_PROP_FPS) or 0
            frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
            cap.release()
            if not ok:
                messagebox.showerror("Video error", f"Could not read {name}.")
                self.file_path = self.file_type = None
                self.original.clear()
                self._refresh_controls()
                return
            h, w = frame.shape[:2]
            self.original.show(frame, "Original", "First frame")
            secs = frames / fps if fps else 0
            meta = f"Video · {w} × {h} · {secs:.0f}s" if secs else f"Video · {w} × {h}"

        self.src_name.configure(text=name if len(name) <= 34 else name[:31] + "…")
        self.src_meta.configure(text=meta)
        self._set_status(f"Loaded {name}")
        self._refresh_controls()

    def show_step(self, name, desc, fn):
        if self.image is None:
            return
        self.active_view = name
        self.result.show(fn(self.image), name, desc)
        self._set_status(f"{name} applied — {desc}")
        self._refresh_controls()

    def detect(self):
        if self.model is None:
            return
        if self.file_type == "video":
            self._start_stream(self.file_path, "video")
            return
        if self.image is None:
            return
        self.active_view = None
        self.root.configure(cursor="watch")
        self.root.update_idletasks()
        try:
            start = time.perf_counter()
            out, count = annotate(self.model, self.image)
            ms = (time.perf_counter() - start) * 1000
        finally:
            self.root.configure(cursor="")
        self.result.show(out, "Detected potholes", self._count_text(count))
        self._set_status("Detection complete", f"{self._count_text(count)} · {ms:.0f} ms")
        self._refresh_controls()

    def start_camera(self):
        self._start_stream(0, "camera")

    def _start_stream(self, source, kind):
        self.stop_stream()
        self.active_view = None
        self._fps_t, self._fps = None, 0.0
        self.stream = Stream(self.root, source, lambda f: annotate(self.model, f),
                             self._on_frame, self._on_stream_done)
        if not self.stream.start():
            self.stream = None
            what = "the camera" if kind == "camera" else Path(source).name
            messagebox.showerror("Stream error", f"Could not open {what}.")
            self._refresh_controls()
            return
        self._stream_kind = kind
        self._set_status("Live camera running — press Esc to stop" if kind == "camera"
                         else "Running detection on video — press Esc to stop")
        self._refresh_controls()

    def _on_frame(self, frame, output, count):
        now = time.perf_counter()
        if self._fps_t is not None:
            inst = 1.0 / max(now - self._fps_t, 1e-6)
            self._fps = inst if self._fps == 0 else 0.9 * self._fps + 0.1 * inst
        self._fps_t = now
        label = "Camera" if self._stream_kind == "camera" else "Video"
        self.original.show(frame, label, "Live")
        self.result.show(output, "Detected potholes", self._count_text(count))
        self.stats.configure(text=f"{self._count_text(count)} · {self._fps:.1f} FPS")

    def _on_stream_done(self):
        self.stream = None
        self._set_status("Stream stopped")
        self._refresh_controls()

    def stop_stream(self):
        if self.stream is not None:
            self.stream.stop()

    def save_result(self):
        if self.result.image is None or self.stream is not None:
            return
        path = filedialog.asksaveasfilename(
            defaultextension=".png",
            filetypes=[("PNG image", "*.png"), ("JPEG image", "*.jpg")],
            initialfile="roadvision_result.png",
        )
        if not path:
            return
        ext = Path(path).suffix.lower() or ".png"
        ok, buf = cv2.imencode(ext, self.result.image)
        if not ok:
            messagebox.showerror("Save error", "Could not encode the image.")
            return
        buf.tofile(path)  # tofile supports non-ASCII paths on Windows
        self._set_status(f"Saved {Path(path).name}")

    def on_close(self):
        self.stop_stream()
        self.root.destroy()

    @staticmethod
    def _count_text(n):
        return "No potholes" if n == 0 else f"{n} pothole" + ("" if n == 1 else "s")
