# RoadVision BD

**Pothole detection with digital image processing and YOLO segmentation, plus a web app that turns a phone photo into a report for the office responsible for that road in Bangladesh.**

![The pipeline on one road photo: original, enhancement, restoration, morphology, segmentation and YOLO detection](screenshots/pipeline.gif)

RoadVision BD has two parts that share one image pipeline:

- **Desktop app** ([`desktop/`](desktop/)): a Tkinter window that applies four classical digital image processing (DIP) steps to a road image and runs a custom-trained YOLO segmentation model on images, videos and a live webcam.
- **Web app** (`webapp/`): people take a photo or video on their phone; the server reads its location, runs the same DIP steps and YOLO, puts the pothole on a public map, and assigns it to the responsible city corporation or upazila, which gets a daily email summary.

---

## Table of contents

- [Screenshots](#screenshots)
- [How it works](#how-it-works)
  - [The DIP pipeline](#the-dip-pipeline)
  - [YOLO detection](#yolo-detection)
- [Model and dataset](#model-and-dataset)
- [Desktop app](#desktop-app)
- [Web app](#web-app)
- [Project structure](#project-structure)
- [Module reference](#module-reference)
- [Customization](#customization)
- [Troubleshooting](#troubleshooting)
- [Future work](#future-work)
- [Acknowledgements and license](#acknowledgements-and-license)

---

## Screenshots

### Desktop app screenshots

| Detection | A DIP step (segmentation) |
| --- | --- |
| ![Desktop app after running detection: five potholes with red masks and confidence labels](screenshots/desktop-detection.png) | ![Desktop app showing the adaptive threshold result beside the original](screenshots/desktop-segmentation.png) |

### Web app screenshots

| Pothole map | Report with its pipeline |
| --- | --- |
| ![Map of Bangladesh with clustered pothole pins and area search](screenshots/web/map.png) | ![Report page with the six stage thumbnails, the detection result and a detections table](screenshots/web/report.png) |

| Pothole page (photos within 20 ft) | Authority page |
| --- | --- |
| ![Pothole page with a 20 ft radius map, the responsible authority and nearby photos](screenshots/web/pothole.png) | ![Dhaka South City Corporation page with counts by status and its boundary on a map](screenshots/web/authority.png) |

| On a phone | Dark mode |
| --- | --- |
| ![Three phone screens: the map, the report page and a report's pipeline viewer](screenshots/web/phone.png) | ![The map in dark mode](screenshots/web/map-dark.png) |

---

## How it works

```mermaid
flowchart LR
    IN["Road photo<br/>(or a video frame)"] --> E["Enhancement<br/>histogram equalization"]
    IN --> R["Restoration<br/>Gaussian blur 5×5"]
    IN --> M["Morphology<br/>closing 5×5"]
    IN --> S["Segmentation<br/>adaptive threshold"]
    IN --> Y["YOLO segmentation<br/>models/best.pt"]
    Y --> OUT["Masks, boxes,<br/>confidence, count"]
```

Each DIP step is a small, stateless function that takes a BGR image and returns a new one. **The steps run independently on the original image**, not on each other's output, so the effect of each technique can be seen on its own. Detection also runs on the original image.

### The DIP pipeline

| | Step | What it does | OpenCV call and parameters |
| --- | --- | --- | --- |
| <img src="screenshots/pipeline/1-original.jpg" alt="Original road photo" width="160"> | **Original** | The input photo | |
| <img src="screenshots/pipeline/2-enhanced.jpg" alt="Histogram-equalized grayscale" width="160"> | **1. Enhancement** | Spreads the grey levels over 0–255 so the dark cavity of a pothole stands out | Grayscale, then `cv2.equalizeHist` |
| <img src="screenshots/pipeline/3-restored.jpg" alt="Gaussian-blurred photo" width="160"> | **2. Restoration** | Smooths sensor noise and fine gravel texture | `cv2.GaussianBlur`, 5×5 kernel, σ from the kernel size |
| <img src="screenshots/pipeline/4-morphology.jpg" alt="Grayscale after closing" width="160"> | **3. Morphology** | Fills small dark gaps and thin cracks while large dark regions keep their shape | Grayscale, then `cv2.morphologyEx(MORPH_CLOSE)`, 5×5 kernel of ones |
| <img src="screenshots/pipeline/5-segmented.jpg" alt="Binary mask from adaptive threshold" width="160"> | **4. Segmentation** | Marks pixels darker than their own neighbourhood, so dark regions are found even under uneven light | Grayscale, then `cv2.adaptiveThreshold`, Gaussian, `THRESH_BINARY_INV`, block 11, C = 2 |
| <img src="screenshots/pipeline/6-detected.jpg" alt="Potholes detected with masks and boxes" width="160"> | **5. Detection** | Finds each pothole: red mask, green box, confidence | YOLO segmentation, see below |

The maths behind each step:

- **Histogram equalization** maps each grey level `r` through the cumulative distribution: `s = (L − 1) × CDF(r)` with `L = 256`.
- **Gaussian blur** convolves with `G(x, y) = e^(−(x² + y²) / 2σ²) / 2πσ²`. With σ = 0, OpenCV derives it from the kernel size: `σ = 0.3 × ((5 − 1) / 2 − 1) + 0.8 = 1.1`.
- **Closing** is dilation followed by erosion: `A • B = (A ⊕ B) ⊖ B`. On a grayscale image that is a local maximum, then a local minimum, which removes dark details smaller than the 5×5 kernel.
- **Adaptive threshold** computes a threshold per pixel, `T(x, y)` = Gaussian-weighted mean of its 11×11 block − 2, and outputs 255 where `I(x, y) ≤ T` (inverted binary).

The classical steps explain what happens to the pixels, but they have no idea what a pothole is: the segmentation step also marks gravel texture and shadows. Deciding whether a pothole is there is the job of the trained model.

### YOLO detection

`detection/draw.py` does detection in two parts, used by both apps:

1. **`detect(model, frame)`** runs the model and returns one dict per pothole: box, confidence, mask polygon and mask area in pixels.
2. **`draw(frame, detections)`** fills each mask polygon in red, blends it in at 35% opacity, then draws a green box and a label such as `Pothole 87%`. If a box touches the top of the image, the label moves inside it.

`annotate(model, frame)` combines both and returns `(annotated_image, pothole_count)`. A detection-only model (no masks) also works; only boxes are drawn then.

Inside the network, a YOLO segmentation model has three parts: a **backbone** of convolutions that extracts features at three scales, a **neck** that merges coarse and fine feature maps so small and large potholes are both found, and a **head** that predicts, for each location, a box, a class score and 32 mask coefficients. The coefficients are combined with 32 prototype masks to give each pothole's pixels, and non-maximum suppression removes overlapping boxes.

---

## Model and dataset

| Property | Value |
| --- | --- |
| Weights | `models/best.pt` (about 6.8 MB) |
| Architecture | Ultralytics YOLOv8 segmentation, fine-tuned from COCO-pretrained weights |
| Task | Instance segmentation |
| Classes | 1: `Pothole` |
| Input size | 640 × 640 |

> The weights in the repository were trained with **YOLOv8** segmentation. The training notebook has since been switched to **YOLO26** nano segmentation (`yolo26n-seg.pt`). The code works with either: re-run the notebook and replace `models/best.pt`.

### Dataset

[Pothole Segmentation YOLOv8](https://universe.roboflow.com/farzad/pothole_segmentation_yolov8/dataset/1) from Roboflow Universe, licensed CC BY 4.0. Every pothole is labelled with a polygon mask.

| Split | Images | Image size |
| --- | --- | --- |
| Train | 720 | 640 × 640 |
| Validation | 60 | 640 × 640 |

### Training

Training runs in [PotholeDetection_py.ipynb](PotholeDetection_py.ipynb) on **Google Colab** with a GPU.

```mermaid
flowchart LR
    RF["Roboflow dataset<br/>YOLOv8 format"] --> GD["Google Drive<br/>data.yaml, train/, valid/"]
    GD --> NB["Colab notebook<br/>GPU runtime"]
    PT["Pretrained<br/>segmentation weights"] --> NB
    NB --> TR["model.train()<br/>up to 150 epochs"]
    TR --> BEST["runs/.../weights/best.pt"]
    BEST --> APP["models/best.pt<br/>desktop app and API"]
```

1. Download the dataset in YOLOv8 format and upload it to Google Drive, for example to `/content/drive/MyDrive/Pothole_Segmentation_YOLOv8/` (with `data.yaml`, `train/` and `valid/`).
2. Open the notebook in Colab, choose a GPU runtime and mount Drive. Change `dataset_path` if your copy is elsewhere.
3. Run all cells. The notebook installs `ultralytics>=8.4.0`, checks image counts and sizes, shows 15 random training images, trains, and prints the path of the best weights.
4. Copy that `best.pt` to `models/best.pt`.

| Parameter | Value | Meaning |
| --- | --- | --- |
| `epochs` | 150 | Maximum number of epochs |
| `patience` | 15 | Stop early after 15 epochs without improvement |
| `imgsz` | 640 | Input image size |
| `batch` | 16 | Images per batch |
| `optimizer` | `auto` | Chosen by Ultralytics |
| `lr0` / `lrf` | 0.0001 / 0.01 | Initial learning rate, and the final rate as a fraction of it |
| `dropout` | 0.25 | Dropout regularization |
| `device` | 0 | First CUDA GPU |
| `seed` | 42 | Reproducible runs |

Training output (`runs/`) is ignored by git.

---

## Desktop app

### Features

- **Three inputs**: still images (`.jpg .jpeg .png .bmp .tif .tiff .webp`), videos (`.mp4 .avi .mov .mkv`) and a live webcam.
- **Step-by-step preview**: each DIP step shown beside the original.
- **Live statistics**: pothole count, inference time for images, smoothed FPS for video and camera.
- **Save results** as PNG or JPEG.
- **Stays responsive**: the model loads in a background thread, and video frames are processed one per tick inside the Tk event loop.
- **Windows-friendly**: high-DPI aware, and file paths with non-ASCII characters open and save correctly.

### Requirements

- Python 3.10 or newer (3.8+ works).
- Tkinter, included with the standard Python installers on Windows and macOS. On Debian/Ubuntu: `sudo apt install python3-tk`.
- The packages in [desktop/requirements.txt](desktop/requirements.txt): `opencv-python`, `numpy`, `matplotlib`, `ultralytics>=8.4.0`, `torch`, `torchvision`, `pillow`.
- Optional: an NVIDIA GPU with CUDA for faster inference, and a webcam for live mode.

### Install and run

```bash
git clone https://github.com/Fatin007/RoadVision_BD.git
cd RoadVision_BD

python -m venv .venv
.venv\Scripts\activate          # Windows
source .venv/bin/activate       # macOS / Linux

pip install -r desktop/requirements.txt
python desktop/main.py
```

> **GPU users:** `pip install torch` may install a CPU-only build. Install PyTorch first with the command for your system from [pytorch.org](https://pytorch.org/get-started/locally/), then the requirements.

The window opens at once. The badge in the top-right corner shows **Loading model…** and then **Model ready · best.pt · segment**. If loading fails it turns red and a dialog explains why; the DIP steps still work without the model.

### Using it

1. **Open image or video** (`Ctrl+O`). The sidebar shows the file name and resolution (and duration for videos).
2. For an image, click **Enhancement**, **Restoration**, **Morphology** or **Segmentation** to see that step in the right-hand panel.
3. Click **Detect potholes**. For a video the button reads **Run detection on video** and plays the annotated frames with a live count and FPS.
4. **Live camera** runs detection on webcam `0`. **Stop** or `Esc` ends a video or camera stream.
5. **Save result** (`Ctrl+S`) writes the right-hand panel to disk.

Buttons are enabled only when they make sense:

| Control | Enabled when |
| --- | --- |
| Processing steps | An image is loaded and no stream is running |
| Detect potholes / Run detection on video | The model is ready, a file is loaded, no stream is running |
| Live camera | The model is ready and no stream is running |
| Stop | A video or camera stream is running |
| Save result | The result panel has an image and no stream is running |

---

## Web app

`webapp/` is a website for reporting potholes in Bangladesh. It currently runs on your own computer with free cloud services for the database, images and email; phones reach it through a Cloudflare tunnel.

### What it does

- **Report** with a photo or a video of up to 60 s, taken with the phone camera or uploaded. Sign-in is by an email link.
- **Location** comes from the photo's EXIF GPS, the video's metadata, the phone's GPS, or a pin dropped on the map. The accuracy is stored and shown.
- **Processing**: the server runs the four DIP steps and YOLO on the photo, or on the video frame with the most confident detection (one frame per second, 30 at most). All six stage images are stored in Cloudinary; videos are never stored.
- **Grouping**: reports within **20 ft (6.1 m)** of each other become one pothole.
- **Map and pages**: a map of all potholes coloured by status, with search by division, district, upazila or city corporation; a page per pothole with every photo within 20 ft; a step-by-step pipeline viewer per report; a page per authority.
- **Responsible authority**: the smallest boundary containing the point wins: city corporation or cantonment board before upazila. The database holds 557 authorities (12 city corporations, 1 cantonment board, 544 upazilas).
- **Daily email summary** per authority for potholes reported by at least 2 people, or once with confidence ≥ 0.6. Until contacts are verified, every summary goes to a test inbox (`NOTIFY_LIVE=false`).
- **Also**: English and Bangla, light and dark mode, installable as an app, 20 reports per person per day, admin moderation, self-service deletion of reports and accounts, a feedback form.

### Architecture

```mermaid
flowchart LR
    P["Phone browser<br/>Next.js website"] -- "upload (/api)" --> A["Processing API<br/>FastAPI: EXIF / ffmpeg,<br/>4 DIP steps, YOLO"]
    A -- "6 stage images" --> C[("Cloudinary")]
    A -- "reports, potholes" --> D[("Supabase<br/>Postgres + PostGIS + Auth")]
    P -- "map, search, reports" --> D
    P -- "images" --> C
    A -- "daily summary" --> R["Resend email"] --> G["City corporation /<br/>upazila"]
```

Uploads go through the API, which holds the secret keys. Browsing reads Supabase and Cloudinary directly, so the map works even while the API is busy. The API processes uploads one at a time on a single worker thread and returns `202` at once; the page shows progress until the report is done.

```mermaid
sequenceDiagram
    actor User
    participant Web as Website
    participant API
    participant DB as Supabase
    participant CL as Cloudinary

    User->>Web: take photo or video
    Web->>Web: read EXIF GPS, else phone GPS, else map pin
    Web->>API: POST /reports (file, location)
    API->>DB: create report (processing)
    API-->>Web: 202 + report id
    API->>API: DIP steps + YOLO (best frame for videos)
    API->>CL: upload 6 stage images
    API->>DB: group into a pothole within 6.1 m, assign authority, mark done
    Web->>API: poll GET /reports/{id}
    Web-->>User: result and pipeline viewer
```

### Built with

| Part | Folder | Built with |
| --- | --- | --- |
| Website | [`webapp/web`](webapp/web) | Next.js 16, React 19, Tailwind CSS 4, Leaflet + OpenStreetMap, lucide icons |
| Processing API | [`webapp/server`](webapp/server) | FastAPI, OpenCV, Ultralytics YOLO, ffmpeg / ffprobe |
| Database | [`webapp/db`](webapp/db) | Supabase Postgres + PostGIS, row-level security, BBS boundaries from geoBoundaries |
| Scripts | [`webapp/scripts`](webapp/scripts) | migrations, boundary import, daily digest, admins, usage, feedback |

### API

| Endpoint | Purpose |
| --- | --- |
| `POST /reports` | Upload a photo or video; processed in the background |
| `GET /reports/{id}` | Status and results of a report |
| `POST /reports/{id}/reject` | Admins: hide a report and delete its images |
| `DELETE /reports/{id}` | Delete one of your own reports |
| `GET /me/quota` | Reports you can still send today |
| `DELETE /me` | Delete your account and everything you reported |
| `POST /feedback` | Send feedback (sign-in optional) |
| `GET /health` | Model, database, storage and video status |
| `POST /jobs/digest` | Send the daily summaries (needs `X-Digest-Secret`) |

Interactive docs are at <http://localhost:7860/docs> while the API runs.

### Run it locally

You need accounts on Supabase, Cloudinary and Resend (all free), with keys in `webapp/server/.env` and `webapp/web/.env.local`. Both files are ignored by git. The full guide is [webapp/docs/SETUP.md](webapp/docs/SETUP.md).

```bash
pip install -r webapp/server/requirements.txt
python webapp/scripts/migrate.py                 # once, after filling in webapp/server/.env
python webapp/run_api.py                         # API on http://127.0.0.1:7860

cd webapp/web && npm install && npm run dev      # website on http://localhost:3000
```

Run the API tests (104 of them) with `python -m pytest webapp/server/tests`.

- Setup, keys and troubleshooting: [webapp/docs/SETUP.md](webapp/docs/SETUP.md)
- Running a beta test with real people: [webapp/docs/BETA.md](webapp/docs/BETA.md)
- Plan and sprint history: [plan.md](plan.md)
- Database schema and data sources: [webapp/db/README.md](webapp/db/README.md)

---

## Project structure

```text
RoadVision_BD/
├── PotholeDetection_py.ipynb   # Colab notebook for training the model
├── plan.md                     # Web app plan and sprint history
│
├── desktop/                    # Desktop app
│   ├── main.py                 #   Entry point: python desktop/main.py
│   ├── requirements.txt        #   Desktop app dependencies
│   ├── gui/app.py              #   Window: sidebar, image panels, status bar
│   ├── gui/stream.py           #   Stream: non-blocking video / camera reader for Tk
│   └── utils/file_handler.py   #   File dialog, format check, Unicode-safe reading
│
├── processing/                 # The four DIP steps (shared by both apps)
│   ├── enhancement.py          #   enhance(): histogram equalization
│   ├── restoration.py          #   restore(): 5×5 Gaussian blur
│   ├── morphology.py           #   apply_morphology(): 5×5 closing
│   └── segmentation.py         #   segment(): adaptive threshold
├── detection/                  # YOLO (shared by both apps)
│   ├── model.py                #   MODEL_PATH, load_model()
│   └── draw.py                 #   detect(), draw(), annotate()
├── models/best.pt              # Trained segmentation weights
├── screenshots/                # Images used in this README
│
└── webapp/
    ├── run_api.py              # Starts the processing API
    ├── server/                 # FastAPI app (app/), tests (tests/), requirements
    ├── web/                    # Next.js website
    ├── db/                     # SQL migrations (001–007) and seed data
    ├── scripts/                # migrate, import_boundaries, run_digest, make_admin, usage, feedback, ...
    ├── docs/                   # SETUP.md, BETA.md
    └── deploy/                 # Parked: files for running it on a server later
```

---

## Module reference

### Shared pipeline

- **`processing/`**: `enhance(image)`, `restore(image)`, `apply_morphology(image)`, `segment(image)`. Each takes a BGR image and returns a processed image.
- **`detection/model.py`**: `MODEL_PATH` (`<project>/models/best.pt`) and `load_model()`, which raises `FileNotFoundError` with instructions if the weights are missing.
- **`detection/draw.py`**: `detect()`, `draw()` and `annotate()`, plus the constants `BOX_COLOR`, `MASK_COLOR` and `MASK_ALPHA = 0.35`.

### Desktop app modules

All under [`desktop/`](desktop/).

- **`main.py`**: puts the repository root on the import path (for `processing/`, `detection/` and `models/`), enables per-monitor DPI awareness on Windows and starts `PotholeDetectionApp`.
- **`gui/app.py`**: `PROCESSING_STEPS` (the sidebar buttons are generated from it), `ImagePanel` (a canvas that scales an OpenCV image to fit) and `PotholeDetectionApp` (`open_file`, `show_step`, `detect`, `start_camera`, `stop_stream`, `save_result`).
- **`gui/stream.py`**: `Stream(root, source, process, on_frame, on_done)` reads one frame per Tk tick from a file or camera and always releases the capture.
- **`utils/file_handler.py`**: `upload_file()` returns `(path, type, image)`; `IMAGE_EXTS` and `VIDEO_EXTS` list the accepted formats.

### Processing API (`webapp/server/app/`)

| Module | Role |
| --- | --- |
| `main.py` | Routes, background worker, JSON error handler |
| `pipeline.py` | Runs the four DIP steps and YOLO; picks the best video frame |
| `location.py` | EXIF GPS and capture time; Bangladesh bounds check |
| `video.py` | ffprobe / ffmpeg: duration, GPS, capture time, sampled frames |
| `media.py` | Decoding uploads, encoding JPEGs |
| `storage.py` | Cloudinary storage of stage images (in-memory in tests) |
| `db.py` | All database writes: reports, grouping, authority lookup, limits |
| `auth.py` | Checks Supabase login tokens |
| `notify.py` | Daily digest emails through Resend |
| `logs.py` | key=value or JSON logs with an `X-Request-ID` per request |
| `settings.py` | Settings from environment variables |

---

## Customization

- **Other weights**: replace `models/best.pt`, or change `MODEL_PATH` in [detection/model.py](detection/model.py).
- **Colours and mask opacity**: `BOX_COLOR`, `MASK_COLOR` and `MASK_ALPHA` in [detection/draw.py](detection/draw.py) (BGR order).
- **DIP parameters**: kernel sizes, block size and `C` are set in the functions in [processing/](processing/).
- **A new desktop processing step**: write a function that takes and returns an image, and add a `(name, description, function)` entry to `PROCESSING_STEPS` in [desktop/gui/app.py](desktop/gui/app.py).
- **Another camera**: change the `0` in `start_camera()` in [desktop/gui/app.py](desktop/gui/app.py) to another index or a stream URL.
- **Confidence filter**: pass `conf=` to the model call in `detect()`, for example `model(frame, conf=0.4, verbose=False)`.
- **Web app limits**: `MAX_IMAGE_MB`, `MAX_VIDEO_MB`, `MAX_VIDEO_SECONDS`, `MAX_IMAGE_SIDE` and `DAILY_REPORT_LIMIT` in `webapp/server/.env`.

---

## Troubleshooting

| Problem | Cause and fix |
| --- | --- |
| "No trained weights at …/models/best.pt" | The weights file is missing. Restore it from the repository or train with the notebook. |
| Badge says *Model failed to load* | Usually a version mismatch. YOLO26 weights need `ultralytics>=8.4.0`: `pip install -U ultralytics`. |
| `No module named 'tkinter'` | Install Tk support, for example `sudo apt install python3-tk`. |
| "Could not open the camera" | No webcam at index 0, or another app is using it. |
| A video won't open | OpenCV can't decode it. Re-encode to H.264 MP4 with `ffmpeg`. |
| Low FPS | Inference is on the CPU. Install a CUDA build of PyTorch. |
| Processing buttons are greyed out | They work on still images only, and not while a stream runs. |
| Web app problems (sign-in links, uploads, emails) | See the troubleshooting section of [webapp/docs/SETUP.md](webapp/docs/SETUP.md). |

---

## Future work

- Put the web app online and switch on emails to verified authorities
- A severity score from the mask area
- Blur faces and number plates before images are stored
- Export the model to ONNX to drop PyTorch and run on a smaller server
- Route potholes on national highways to RHD
- Let authorities mark potholes as fixed
- Batch processing of image folders and export of annotated videos in the desktop app

---

## Acknowledgements and license

- Detection is built on [Ultralytics YOLO](https://github.com/ultralytics/ultralytics); image processing uses [OpenCV](https://opencv.org/).
- Training data: [Pothole Segmentation YOLOv8](https://universe.roboflow.com/farzad/pothole_segmentation_yolov8/dataset/1) on Roboflow Universe, CC BY 4.0.
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors; administrative boundaries from [geoBoundaries](https://www.geoboundaries.org) (BBS, OCHA).

This project was created for academic and research purposes. Ultralytics YOLO is licensed under AGPL-3.0, so check its terms before any commercial use.
