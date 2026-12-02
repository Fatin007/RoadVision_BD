# RoadVision BD: Pothole Detection with YOLO and Digital Image Processing

RoadVision BD is a desktop application that finds potholes in road images, videos and live camera feeds. It combines two approaches in one window:

- **Classical digital image processing (DIP)**: histogram equalization, Gaussian blur, morphological closing and adaptive thresholding. You can apply each step to an image and see the result next to the original.
- **Deep learning instance segmentation**: a custom-trained Ultralytics YOLO segmentation model draws a shaded mask, a bounding box and a confidence label on every pothole it finds.

The GUI is built with Tkinter and uses a dark theme. Model loading runs in a background thread, and video and camera frames are processed inside the Tk event loop, so the window stays responsive.

The same pipeline also powers a **web app** in [`webapp/`](webapp/): people in Bangladesh report potholes from their phones, and each one is mapped and sent to the responsible city corporation or upazila. See [Web app](#web-app).

![Demo](screenshots/demo.gif)

---

## Table of contents

- [Features](#features)
- [Web app](#web-app)
- [Screenshots](#screenshots)
- [How it works](#how-it-works)
- [Project structure](#project-structure)
- [Requirements](#requirements)
- [Installation](#installation)
- [Running the app](#running-the-app)
- [Using the app](#using-the-app)
- [The detection model](#the-detection-model)
- [Training your own model](#training-your-own-model)
- [Module reference](#module-reference)
- [Customization](#customization)
- [Troubleshooting](#troubleshooting)
- [Future work](#future-work)
- [Acknowledgements and license](#acknowledgements-and-license)

---

## Features

- **Three input sources**: still images, video files and a live webcam.
- **Supported formats**
  - Images: `.jpg`, `.jpeg`, `.png`, `.bmp`, `.tif`, `.tiff`, `.webp`
  - Videos: `.mp4`, `.avi`, `.mov`, `.mkv`
- **Step-by-step DIP preview**: four processing steps (enhancement, restoration, morphology, segmentation), each shown beside the original.
- **Pothole segmentation**: semi-transparent red masks, green bounding boxes and per-detection confidence labels (for example `Pothole 87%`).
- **Live statistics**: pothole count, inference time in milliseconds for images, and a smoothed FPS counter for video and camera streams.
- **Save results**: export the result panel as PNG or JPEG.
- **Responsive UI**: the model loads in a background thread, and a status badge in the header shows loading, ready or failed.
- **High-DPI aware on Windows**: the window scales to the display instead of being bitmap-stretched.
- **Non-ASCII file paths** work on Windows for both opening and saving (via `np.fromfile`/`cv2.imdecode` and `ndarray.tofile`).
- **Keyboard shortcuts**: `Ctrl+O` open, `Ctrl+S` save, `Esc` stop a stream.

---

## Web app

`webapp/` is a website for reporting potholes in Bangladesh, built on the same `processing/` and `detection/` code as the desktop app. It currently runs on your own computer (with free cloud services for the database, images and email); phones reach it through a Cloudflare tunnel.

**What it does**

- **Report** with a photo or a short video (up to 60 s) from the phone camera, or by uploading one. The location comes from the photo's or video's GPS, the phone's GPS, or a pin on the map.
- The server runs the **four DIP steps and YOLO** on the photo (or the best video frame) and stores all six stage images in Cloudinary. Reports within **20 ft** of each other are grouped into one pothole.
- A **map** of all potholes with area search (divisions, districts, upazilas, city corporations), a page per pothole with every photo taken within 20 ft, and a **step-by-step pipeline viewer** for each report.
- Each pothole is assigned to the **responsible authority** (city corporation, cantonment board or upazila), which gets one **daily email summary** of new potholes (test inbox only until contacts are verified).
- **English and Bangla**, installable as an app (PWA), daily upload limit, admin moderation, self-service deletion of reports and accounts, and a feedback form.

```mermaid
flowchart LR
    P["Phone browser<br/>Next.js website"] -- "/api (upload)" --> A["FastAPI<br/>EXIF / ffmpeg + DIP + YOLO"]
    P -- "map, search, reports (RPC)" --> D[("Supabase<br/>Postgres + PostGIS + Auth")]
    A -- "6 stage images" --> C[("Cloudinary")]
    A -- "reports, potholes" --> D
    P -- "images" --> C
    A -- "daily summary" --> R["Resend email"] --> G["City corporation /<br/>upazila"]
```

| Part | Folder | Built with |
|---|---|---|
| Website | [`webapp/web`](webapp/web) | Next.js 16, React 19, Tailwind CSS 4, Leaflet + OpenStreetMap |
| Processing API | [`webapp/server`](webapp/server) | FastAPI, OpenCV, Ultralytics YOLO, ffmpeg |
| Database | [`webapp/db`](webapp/db) | Supabase Postgres + PostGIS, row-level security, BBS boundaries from geoBoundaries |
| Scripts | [`webapp/scripts`](webapp/scripts) | migrations, boundary import, daily digest, admins, usage, feedback |

**Run it locally** (full guide: [webapp/docs/SETUP.md](webapp/docs/SETUP.md)):

```bash
pip install -r webapp/server/requirements.txt
python webapp/scripts/migrate.py                 # once, after filling in webapp/server/.env
python webapp/run_api.py                         # API on http://127.0.0.1:7860

cd webapp/web && npm install && npm run dev      # website on http://localhost:3000
```

- Setup, keys and troubleshooting: [webapp/docs/SETUP.md](webapp/docs/SETUP.md)
- Running a beta test with real people: [webapp/docs/BETA.md](webapp/docs/BETA.md)
- Plan and sprint history: [plan.md](plan.md)
- Database schema and data sources: [webapp/db/README.md](webapp/db/README.md)

---

## Screenshots

| GUI | Detection result |
| --- | --- |
| ![GUI](screenshots/gui.png) | ![Detected potholes](screenshots/detected-potholes.png) |

### DIP pipeline stages

| Enhancement (histogram equalization) | Restoration (Gaussian blur) |
| --- | --- |
| ![Enhanced](screenshots/enhanced.png) | ![Restored](screenshots/restored.png) |

| Morphology (closing) | Segmentation (adaptive threshold) |
| --- | --- |
| ![Morphology](screenshots/morphology.png) | ![Segmented](screenshots/segmented.png) |

---

## How it works

```mermaid
flowchart TD
    subgraph Input
        IMG["Image file"]
        VID["Video file"]
        CAM["Webcam (index 0)"]
    end

    FH["utils/file_handler.py<br/>upload_file()<br/>format check + Unicode-safe decode"]
    VC["cv2.VideoCapture<br/>(detection/stream.py)"]

    IMG --> FH
    VID --> FH
    FH -- "video path" --> VC
    CAM --> VC

    FH -- "BGR image" --> CHOICE{"User action"}
    VC -- "BGR frame, one per tick" --> ANN

    CHOICE -- "Processing step" --> DIP
    CHOICE -- "Detect potholes" --> ANN

    subgraph DIP["processing/ (classical DIP)"]
        E["enhance()<br/>histogram equalization"]
        R["restore()<br/>Gaussian blur 5×5"]
        M["apply_morphology()<br/>closing 5×5"]
        S["segment()<br/>adaptive threshold"]
    end

    subgraph ANN["detection/draw.py · annotate()"]
        Y["YOLO inference<br/>(models/best.pt)"]
        MK["Mask overlay, 35% red"]
        BX["Boxes + confidence labels"]
        Y --> MK --> BX
    end

    DIP -- "processed image" --> GUI
    ANN -- "annotated frame + count" --> GUI

    GUI["gui/app.py · PotholeDetectionApp<br/>Original | Result panels<br/>status bar, FPS, save"]
```

### 1. Digital image processing steps

Each step is a small, stateless function that takes a BGR image and returns a new image. The GUI only offers them for still images.

| Step | Function | Operation | Parameters | Output |
| --- | --- | --- | --- | --- |
| Enhancement | `processing.enhancement.enhance` | Grayscale conversion, then `cv2.equalizeHist` | none | Grayscale with stretched contrast, so dark pothole regions stand out |
| Restoration | `processing.restoration.restore` | `cv2.GaussianBlur` | 5×5 kernel, σ chosen automatically | Colour image with sensor noise and fine texture smoothed out |
| Morphology | `processing.morphology.apply_morphology` | Grayscale, then `cv2.morphologyEx(MORPH_CLOSE)` | 5×5 square kernel of ones | Grayscale with small dark gaps and cracks filled in |
| Segmentation | `processing.segmentation.segment` | Grayscale, then `cv2.adaptiveThreshold` | Gaussian method, `THRESH_BINARY_INV`, block size 11, C = 2 | Binary mask where locally dark regions (possible potholes) are white |

The steps are independent: each one runs on the **original** image, not on the output of the previous step. This makes it easy to compare what each technique does on its own.

### 2. YOLO detection

`detection/draw.py::annotate(model, frame)`:

1. Runs the YOLO model on the BGR frame (`model(frame, verbose=False)`).
2. If the model returns segmentation masks, fills each mask polygon in red on an overlay and blends it into the frame at 35 % opacity.
3. Draws a green bounding box for every detection, plus a filled label with the confidence. If the box touches the top of the image, the label moves inside the box.
4. Returns `(annotated_frame, pothole_count)`.

A detection-only model (no masks) also works: the mask step is skipped and only boxes are drawn.

### 3. Streaming video and camera

`detection/stream.py::Stream` wraps `cv2.VideoCapture`. Instead of a blocking loop, it schedules one frame at a time with `root.after(...)`. Each tick it:

1. reads a frame,
2. runs `annotate` on it,
3. hands the raw and annotated frames to the GUI, which updates both panels and the FPS counter (an exponential moving average, `0.9·old + 0.1·new`),
4. schedules the next tick.

The stream stops at the end of the video, when you press **Stop** or `Esc`, or when the window closes. The capture device is always released.

```mermaid
sequenceDiagram
    actor User
    participant App as PotholeDetectionApp
    participant Stream
    participant Cap as cv2.VideoCapture
    participant Draw as annotate()
    participant Tk as Tk event loop

    User->>App: Run detection on video / Live camera
    App->>Stream: Stream(root, source, process, on_frame, on_done)
    App->>Stream: start()
    Stream->>Cap: open source
    alt source cannot be opened
        Stream-->>App: False
        App-->>User: "Could not open ..." dialog
    else opened
        Stream->>Tk: after(0, _step)
        loop every tick while running
            Tk->>Stream: _step()
            Stream->>Cap: read()
            alt frame read
                Stream->>Draw: process(frame)
                Draw-->>Stream: annotated frame, count
                Stream->>App: on_frame(frame, output, count)
                App->>App: update panels, count, FPS
                Stream->>Tk: after(1, _step)
            else end of video
                Stream->>Stream: stop()
            end
        end
    end
    User->>App: Stop / Esc / close window
    App->>Stream: stop()
    Stream->>Cap: release()
    Stream->>App: on_done()
    App->>App: re-enable controls
```

---

## Project structure

```
RoadVision_BD/
├── main.py                     # Entry point: sets Windows DPI awareness, starts the Tk app
├── __init__.py
├── requirements.txt            # Python dependencies
├── PotholeDetection_py.ipynb   # Google Colab notebook for training the YOLO model
│
├── gui/
│   └── app.py                  # PotholeDetectionApp (window, sidebar, panels, actions) and ImagePanel
│
├── processing/                 # Classical DIP steps (pure functions, BGR in, image out)
│   ├── enhancement.py          # enhance(): histogram equalization
│   ├── restoration.py          # restore(): 5×5 Gaussian blur
│   ├── morphology.py           # apply_morphology(): 5×5 morphological closing
│   └── segmentation.py         # segment(): adaptive Gaussian threshold
│
├── detection/
│   ├── model.py                # MODEL_PATH and load_model()
│   ├── draw.py                 # annotate(): inference + mask/box/label drawing
│   └── stream.py               # Stream: non-blocking video/camera reader for Tk
│
├── utils/
│   └── file_handler.py         # upload_file(): file dialog, extension routing, Unicode-safe reading
│
├── models/
│   └── best.pt                 # Trained pothole segmentation weights (~6.8 MB)
│
├── screenshots/                # Images and GIF used in this README
│
└── webapp/                     # The web app (see "Web app" above)
    ├── run_api.py              # Starts the processing API
    ├── server/                 # FastAPI app (app/), tests (tests/), requirements
    ├── web/                    # Next.js website
    ├── db/                     # SQL migrations and seed data
    ├── scripts/                # migrate, import_boundaries, run_digest, make_admin, usage, feedback, ...
    ├── docs/                   # SETUP.md, BETA.md
    └── deploy/                 # Parked: files for running it on a server later
```

### Module dependencies

```mermaid
flowchart LR
    main["main.py"] --> app["gui/app.py"]

    app --> fh["utils/file_handler.py"]
    app --> model["detection/model.py"]
    app --> draw["detection/draw.py"]
    app --> stream["detection/stream.py"]
    app --> enh["processing/enhancement.py"]
    app --> res["processing/restoration.py"]
    app --> mor["processing/morphology.py"]
    app --> seg["processing/segmentation.py"]

    model --> weights[("models/best.pt")]
    model -.-> ultra(["ultralytics"])
    draw -.-> cv(["OpenCV"])
    stream -.-> cv
    fh -.-> cv
    app -.-> tk(["Tkinter + Pillow"])
```

---

## Requirements

- **Python 3.8 or newer** (3.10+ recommended)
- **Tkinter**, which ships with the standard Python installers on Windows and macOS. On Debian/Ubuntu install it with `sudo apt install python3-tk`.
- Python packages from [requirements.txt](requirements.txt):

  | Package | Purpose |
  | --- | --- |
  | `opencv-python` | Image I/O, DIP operations, video capture, drawing |
  | `numpy` | Array handling |
  | `matplotlib` | Plotting (used by Ultralytics and the notebook) |
  | `ultralytics>=8.4.0` | YOLO model loading and inference (8.4+ is needed for YOLO26) |
  | `torch`, `torchvision` | Deep learning backend for Ultralytics |
  | `pillow` | Converting frames for display in Tkinter (`ImageTk`) |

- Optional: an NVIDIA GPU with CUDA for faster inference. The app runs on CPU as well; video and camera FPS will just be lower.
- Optional: a webcam for the live camera mode (the app uses device index `0`).

---

## Installation

```bash
# 1. Clone the repository
git clone https://github.com/Fatin007/RoadVision_BD.git
cd RoadVision_BD

# 2. Create and activate a virtual environment (recommended)
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

# 3. Install dependencies
pip install -r requirements.txt
```

> **GPU users:** `pip install torch` may install a CPU-only build. For CUDA support, install PyTorch first using the command for your system from [pytorch.org](https://pytorch.org/get-started/locally/), then run `pip install -r requirements.txt`.

Make sure the trained weights are at `models/best.pt`. They are included in the repository.

---

## Running the app

From the project root:

```bash
python main.py
```

The window opens right away. The badge in the top-right corner shows **Loading model…** (amber) while the weights load in the background, then **Model ready · best.pt · segment** (green). If loading fails, the badge turns red and an error dialog explains why. The image processing steps still work without the model.

The model path is resolved relative to the project folder, so you can launch `main.py` from any working directory.

```mermaid
sequenceDiagram
    participant Main as main.py
    participant App as PotholeDetectionApp
    participant Worker as Background thread
    participant Model as detection/model.py

    Main->>App: PotholeDetectionApp(root)
    App->>App: build header, sidebar, panels, status bar
    App->>Worker: start thread
    Worker->>Model: load_model()
    App->>App: badge shows "Loading model…"
    loop every 150 ms until a result arrives
        App->>App: _poll_model()
    end
    alt weights found and loaded
        Model-->>Worker: YOLO instance
        App->>App: badge green, enable detection buttons
    else missing file or load error
        Model-->>Worker: exception
        App->>App: badge red, show error dialog
    end
```

---

## Using the app

The window has three areas:

- **Sidebar (left)**: source, image processing and detection controls.
- **Panels (centre)**: *Original* on the left and *Result* on the right. Images scale to fit and keep their aspect ratio.
- **Status bar (bottom)**: the current action on the left, counts, timing and FPS on the right.

### Analyse an image

1. Click **Open image or video** (`Ctrl+O`) and pick an image. It appears in the *Original* panel, and the sidebar card shows its name and resolution.
2. Click **Enhancement**, **Restoration**, **Morphology** or **Segmentation** to see that step in the *Result* panel. The active step is shown in bold.
3. Click **Detect potholes** to run the YOLO model. The result shows masks, boxes and confidence scores, and the status bar shows the pothole count and inference time.
4. Click **Save result** (`Ctrl+S`) to export the *Result* panel as PNG or JPEG.

### Analyse a video

1. Open a video file. The *Original* panel shows its first frame, and the sidebar shows resolution and duration.
2. Click **Run detection on video**. Frames play in both panels with a live pothole count and FPS.
3. Press **Stop** or `Esc` to stop early. Playback also stops at the end of the file.

The DIP steps are disabled for videos; they apply to still images only.

### Live camera

Click **Live camera** to run detection on webcam `0`. Press **Stop** or `Esc` to end it.

### Button availability

Buttons are enabled only when they make sense:

| Control | Enabled when |
| --- | --- |
| Processing steps | An image is loaded and no stream is running |
| Detect potholes / Run detection on video | Model is ready, an image or video is loaded, no stream running |
| Live camera | Model is ready and no stream is running |
| Stop | A video or camera stream is running |
| Save result | The result panel has an image and no stream is running |

```mermaid
stateDiagram-v2
    [*] --> NoFile: app starts
    NoFile --> ImageLoaded: open image
    NoFile --> VideoLoaded: open video
    NoFile --> Streaming: Live camera

    ImageLoaded --> ImageLoaded: processing step / detect
    ImageLoaded --> VideoLoaded: open video
    ImageLoaded --> Streaming: Live camera

    VideoLoaded --> ImageLoaded: open image
    VideoLoaded --> Streaming: Run detection on video / Live camera

    Streaming --> ImageLoaded: Stop / Esc / end of stream (image loaded)
    Streaming --> VideoLoaded: Stop / Esc / end of video (video loaded)
    Streaming --> NoFile: Stop / Esc (camera, nothing loaded)

    note right of Streaming
        Only Stop is enabled.
        Steps, Detect, Camera and Save are disabled.
    end note
```

---

## The detection model

| Property | Value |
| --- | --- |
| File | `models/best.pt` |
| Task | Instance segmentation (`segment`) |
| Classes | 1: `Pothole` |
| Framework | Ultralytics YOLO |
| Input size used in training | 640 × 640 |

> **Note:** the `best.pt` currently in the repository was trained with **YOLOv8** segmentation. The training notebook has since been updated to **YOLO26** (`yolo26n-seg`). The app code works with either: re-run the notebook and replace `models/best.pt` to switch to a YOLO26 model.

### Dataset

The model is trained on the [Pothole Segmentation YOLOv8 dataset](https://universe.roboflow.com/farzad/pothole_segmentation_yolov8/dataset/1) from Roboflow Universe (licence: CC BY 4.0).

| Split | Images | Image size |
| --- | --- | --- |
| Train | 720 | 640 × 640 |
| Validation | 60 | 640 × 640 |

---

## Training your own model

Training is done in [PotholeDetection_py.ipynb](PotholeDetection_py.ipynb), which is designed for **Google Colab** with a GPU runtime.

1. Download the dataset in YOLOv8 format from Roboflow and upload it to Google Drive, for example at `/content/drive/MyDrive/Pothole_Segmentation_YOLOv8/` (it must contain `data.yaml`, `train/` and `valid/`).
2. Open the notebook in Colab, select a GPU runtime and mount Google Drive.
3. Update `dataset_path` in the notebook if your dataset is elsewhere.
4. Run all cells. The notebook:
   - installs `ultralytics>=8.4.0`,
   - loads the pre-trained `yolo26n-seg.pt` (nano segmentation) checkpoint,
   - prints the dataset config and checks image counts and sizes,
   - shows 15 random training images,
   - trains the model,
   - prints the path to the best weights.
5. Download that `best.pt` and copy it to `models/best.pt` in this project.

```mermaid
flowchart LR
    RF["Roboflow dataset<br/>YOLOv8 format"] --> GD["Google Drive<br/>data.yaml, train/, valid/"]
    GD --> NB["Colab notebook<br/>GPU runtime"]
    PT["yolo26n-seg.pt<br/>pre-trained"] --> NB
    NB --> CHK["Inspect dataset<br/>counts, sizes, samples"]
    CHK --> TR["model.train()<br/>150 epochs, early stop"]
    TR --> BEST["runs/.../weights/best.pt"]
    BEST --> APP["Copy to models/best.pt"]
    APP --> RUN["python main.py"]
```

### Training hyperparameters

| Parameter | Value | Meaning |
| --- | --- | --- |
| `epochs` | 150 | Maximum number of training epochs |
| `imgsz` | 640 | Input image size |
| `patience` | 15 | Early stopping after 15 epochs without improvement |
| `batch` | 16 | Batch size |
| `optimizer` | `auto` | Ultralytics picks the optimizer |
| `lr0` | 0.0001 | Initial learning rate |
| `lrf` | 0.01 | Final learning rate factor (`lr0 × lrf`) |
| `dropout` | 0.25 | Dropout regularization |
| `device` | 0 | First CUDA GPU |
| `seed` | 42 | Random seed for reproducibility |

Training output (`runs/`) is ignored by git.

---

## Module reference

### `main.py`
Enables per-monitor DPI awareness on Windows (`SetProcessDpiAwareness(1)`), creates the Tk root and starts `PotholeDetectionApp`.

### `gui/app.py`
- **`C`**: the dark theme colour palette.
- **`PROCESSING_STEPS`**: a list of `(name, description, function)` tuples. Sidebar buttons are generated from this list.
- **`ImagePanel(tk.Frame)`**: a titled canvas that shows an OpenCV image (BGR or grayscale) scaled to fit. It uses `INTER_AREA` when shrinking and `INTER_LINEAR` when enlarging, and re-renders on resize.
- **`PotholeDetectionApp`**: builds the header, sidebar, panels and status bar. Main methods:
  - `open_file()`: loads an image or reads the first frame and metadata of a video.
  - `show_step(name, desc, fn)`: applies one DIP step to the loaded image.
  - `detect()`: runs detection on the image, or starts a video stream.
  - `start_camera()` / `stop_stream()`: control live streams.
  - `save_result()`: writes the result panel to disk.
  - `_load_model_async()` / `_poll_model()`: load the model in a thread and poll for it from the Tk loop.
  - `_refresh_controls()`: enables and disables buttons based on the current state.

### `detection/model.py`
- **`MODEL_PATH`**: `<project root>/models/best.pt`.
- **`load_model()`**: returns a `ultralytics.YOLO` instance, or raises `FileNotFoundError` with instructions if the weights are missing.

### `detection/draw.py`
- **`annotate(model, frame) -> (image, count)`**: runs inference and draws the results.
- Constants: `BOX_COLOR` (green), `MASK_COLOR` (red), `MASK_ALPHA = 0.35`.

### `detection/stream.py`
- **`Stream(root, source, process, on_frame, on_done=None)`**: `source` is a file path or camera index. `start()` returns `False` if the source cannot be opened. `stop()` releases the capture and calls `on_done` once.

### `processing/`
`enhance(image)`, `restore(image)`, `apply_morphology(image)`, `segment(image)`. Each takes a BGR image and returns a processed image; see [How it works](#1-digital-image-processing-steps).

### `utils/file_handler.py`
- **`upload_file() -> (path, type, image)`**: opens a file dialog. `type` is `"image"`, `"video"` or `None`. `image` is the decoded BGR array for images and `None` for videos.
- `IMAGE_EXTS` / `VIDEO_EXTS`: the accepted extensions.

---

## Customization

- **Use different weights**: replace `models/best.pt`, or change `MODEL_PATH` in [detection/model.py](detection/model.py).
- **Change colours or mask opacity**: edit `BOX_COLOR`, `MASK_COLOR` and `MASK_ALPHA` in [detection/draw.py](detection/draw.py). Colours are in BGR order.
- **Add a processing step**: write a function that takes a BGR image and returns an image, then add a `(name, description, function)` entry to `PROCESSING_STEPS` in [gui/app.py](gui/app.py). The sidebar button is created automatically.
- **Tune DIP parameters**: kernel sizes, block size and the constant `C` are set directly in the functions in [processing/](processing/).
- **Use another camera**: change the `0` in `start_camera()` in [gui/app.py](gui/app.py) to another device index or a stream URL (for example an RTSP address).
- **Support more file types**: extend `IMAGE_EXTS` or `VIDEO_EXTS` in [utils/file_handler.py](utils/file_handler.py).
- **Filter by confidence**: pass `conf=` to the model call in `annotate`, for example `model(frame, conf=0.4, verbose=False)`.

---

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| "No trained weights at …/models/best.pt" | The weights file is missing. Train with the notebook or restore `models/best.pt` from the repository. |
| Badge says *Model failed to load* | Usually a version mismatch. YOLO26 weights need `ultralytics>=8.4.0`; run `pip install -U ultralytics`. |
| `ModuleNotFoundError: No module named 'tkinter'` | Install Tk support, for example `sudo apt install python3-tk` on Debian/Ubuntu. |
| "Could not open the camera" | No webcam at index 0, or another application is using it. Close other apps or change the index. |
| "Could not read <video>" / "Could not open <video>" | OpenCV cannot decode the file. Re-encode it to H.264 MP4 (for example with `ffmpeg`). |
| Low FPS on video or camera | Inference is running on CPU. Install a CUDA build of PyTorch, or use a smaller input resolution. |
| Processing step buttons are greyed out | They only work on still images, and are disabled while a stream is running. |
| Blurry UI on Windows | DPI awareness is set at startup; if it still looks blurry, check *Display scaling* in Windows settings and restart the app. |

---

## Future work

- Put the web app online (`webapp/deploy/`) and switch on emails to verified authorities
- Road damage severity estimation (for example from mask area)
- Blurring faces and number plates before images are stored
- Batch processing for folders of images
- Exporting annotated videos

---

## Acknowledgements and license

- Detection is built on [Ultralytics YOLO](https://github.com/ultralytics/ultralytics).
- Training data: [Pothole Segmentation YOLOv8](https://universe.roboflow.com/farzad/pothole_segmentation_yolov8/dataset/1) on Roboflow Universe, licensed CC BY 4.0.
- Image processing uses [OpenCV](https://opencv.org/).

This project was created for academic and research purposes. Ultralytics YOLO is licensed under AGPL-3.0, so check its terms before using this project commercially.
