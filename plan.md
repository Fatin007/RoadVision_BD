# RoadVision BD Web App: Plan

## Context

RoadVision BD is currently a Tkinter desktop app. It runs four classical image processing (DIP) steps and a YOLO segmentation model (`models/best.pt`, one class, `Pothole`) on images, videos and a webcam. The goal is a public web app for Bangladesh where:

1. A user takes a photo with their phone camera, or uploads an image or video.
2. The server reads the location (EXIF GPS), runs the full DIP pipeline plus detection, and stores every stage image in **Cloudinary**.
3. Anyone can search an area and see all potholes in it on a map.
4. The responsible authority for that location is informed. For example, a pothole inside Dhaka South is reported to Dhaka South City Corporation.
5. Clicking a pothole on the map shows all photos taken within **20 ft (6.1 m)**.
6. Clicking one photo shows its full DIP pipeline: original, enhanced, restored, morphology, segmented and detected.

Constraints: free services only; the database is Supabase; images go to Cloudinary. **For now the app runs only on the developer's computer.** Putting it online is parked: the files and guide are in `webapp/deploy/` for later.

---

## 1. Stack (local app, free cloud services)

| Layer | Choice | Why |
|---|---|---|
| Frontend | **Next.js (React, TypeScript)**, run locally with `npm run dev` | Works well as a mobile PWA. Can move to Vercel's free Hobby plan later without changes. |
| Map | **Leaflet + react-leaflet + OpenStreetMap tiles**, `leaflet.markercluster` | Free, no API key, good OSM coverage of Bangladesh. |
| Processing API | **FastAPI (Python) on your computer**, started with `python webapp/run_api.py` | Imports the existing pipeline (`processing/`, `detection/`, `models/best.pt`) directly, so the desktop app and the web app share one codebase. |
| Database | **Supabase (Postgres + PostGIS)** | Chosen over Neon because Supabase also includes **Auth**, Row Level Security and an auto-generated REST/RPC API. The frontend can read map data directly, so the map doesn't depend on the API. Both offer PostGIS, so the schema works on Neon too if you switch. |
| Image storage | **Cloudinary free** | Stores all six stage images per report and serves resized thumbnails with `f_auto,q_auto`. |
| Email to authorities | **Resend free** (3,000/month, 100/day) | Simple API. A daily digest per authority stays well inside the limit. |
| Scheduled jobs | **Run by hand** (a small script), optionally on a schedule with Windows Task Scheduler | The daily authority digest. Cloud schedulers can't reach an API on your computer. |
| Boundaries data | **BBS admin boundaries via geoBoundaries** (country, division, district, upazila / thana; CC BY 3.0 IGO). City corporations are built from their thanas (approximate). | OpenStreetMap has no city corporation boundaries for Bangladesh. |

**Later, for going online (parked):** API in Docker on a VPS behind Caddy (automatic HTTPS, free sslip.io address), website on Vercel. See `webapp/deploy/README.md`. Hugging Face Spaces was the first idea, but its Docker Spaces now need a paid plan.

Free-tier limits to keep in mind. Re-check them when you sign up, since providers change them:
- **Supabase**: 500 MB database. The project **pauses after 7 days with no activity**; restore it from the dashboard after a break.
- **Cloudinary**: 25 credits per month. One credit is about 1 GB storage, 1 GB bandwidth, or 1,000 transformations. A report is ~6 images × ~150 KB ≈ 1 MB, so a few thousand reports fit.

---

## 2. Architecture

```mermaid
flowchart LR
    U["Browser / phone<br/>Next.js (local, localhost:3000)"]
    API["FastAPI (local, localhost:7860)<br/>EXIF + DIP + YOLO"]
    DB[("Supabase<br/>Postgres + PostGIS + Auth")]
    CL[("Cloudinary<br/>stage images")]
    GH["Digest script<br/>run by hand or Task Scheduler"]
    RS["Resend email"]
    AUTH["City corporation /<br/>pourashava / LGED"]

    U -- "upload (JWT)" --> API
    API -- "6 stage images" --> CL
    API -- "report, pothole, stages" --> DB
    U -- "map, search, radius queries (RPC)" --> DB
    U -- "image URLs" --> CL
    GH -- "trigger daily digest" --> API
    API --> RS --> AUTH
```

- **Writes** (uploads) go through the FastAPI server, which holds the Supabase service key and the Cloudinary secret.
- **Reads** (map, search, 20 ft radius, pipeline view) go from the browser straight to Supabase via Postgres RPC functions. Public read access is granted with RLS.

### Upload flow

```mermaid
sequenceDiagram
    actor User
    participant Web as Next.js
    participant API as FastAPI
    participant DB as Supabase
    participant CL as Cloudinary

    User->>Web: take photo / pick file
    Web->>Web: read EXIF GPS (exifr), else device GPS, else pin on map
    Web->>Web: downscale image to max 1600 px
    Web->>API: POST /reports (file, lat, lng, source, accuracy)
    API->>DB: insert report (status=processing)
    API-->>Web: 202 + report_id
    API->>API: EXIF from original bytes (overrides client if present)
    API->>API: check point is inside Bangladesh
    API->>API: run 4 DIP steps + YOLO annotate
    API->>CL: upload original, enhanced, restored, morphology, segmented, detected
    API->>DB: insert stage rows, attach to pothole cluster, set authority
    API->>DB: status=done (or no_pothole / failed)
    Web->>DB: poll or realtime subscribe on report status
    Web-->>User: show result + pipeline
```

---

## 3. Getting the location

Location matters most, and EXIF alone is **not reliable** on the web:

| Source | When | Notes |
|---|---|---|
| **EXIF GPS** | Uploaded photo files | Read on the server with Pillow from the **original bytes**. Also read in the browser with `exifr` *before* downscaling, because re-encoding on a canvas removes EXIF. |
| **Device geolocation** | Photos taken in-app with `<input type="file" accept="image/*" capture="environment">` | Many mobile browsers remove GPS from camera captures, so call `navigator.geolocation` at capture time and send `accuracy` too. |
| **Video metadata** | Uploaded videos | Android and iPhone store an ISO 6709 `location` tag. Read it with `ffprobe` on the server. |
| **Manual pin** | Nothing else is available | User drops or adjusts a pin on the map. Store `location_source = 'manual'`. |

Always store `location_source` and `accuracy_m`. Reject points outside Bangladesh's polygon.

**Privacy:** stored images are re-encoded by OpenCV, which removes EXIF, so the public copies carry no device metadata. Blurring faces and number plates is listed as later work.

---

## 4. Database schema (Supabase, PostGIS)

The schema lives in [webapp/db/migrations/001_init.sql](webapp/db/migrations/001_init.sql); [webapp/db/README.md](webapp/db/README.md) describes the tables and data sources.

| Table | Holds |
|---|---|
| `admin_areas` | Country, divisions, districts, upazilas / metropolitan thanas (BBS), with parent links. Used for search, map outlines and the Bangladesh check. |
| `authorities` | Who is responsible for roads: city corporations, Dhaka Cantonment Board, LGED office per upazila (`kind`, `priority`, boundary, private `email`). |
| `potholes` | One row per location; clusters all reports within 6.1 m. |
| `reports` | One row per upload: location and its source, accuracy, status, detection stats, error. |
| `report_stages` | Cloudinary public id of each of the six pipeline images. |
| `notifications` | Emails sent to authorities. |

**RLS:** the browser can read `admin_areas`, `potholes`, `authorities` (all columns except `email` and `notify_enabled`, using column privileges), finished reports plus the user's own, and the stages of visible reports. `notifications` is not readable. There are no write policies, so only the API's service role can write.

### Key queries (Postgres functions called through `supabase.rpc`)

Implemented as `potholes_in_bbox`, `potholes_in_area`, `reports_near`, `search_areas`, `area_boundary`, `authority_for_point`, `in_bangladesh`, and the server-only `cluster_report`.

- **Potholes in the visible map area**
  `where location && ST_MakeEnvelope(:w,:s,:e,:n,4326)::geography`
- **Search by area**: the user picks an authority, district or upazila from a typeahead over `authorities.name/name_bn`. Then:
  `select p.* from potholes p join authorities a on ST_Covers(a.boundary, p.location) where a.id = :id`
  The map zooms to `ST_Extent` of the boundary.
- **Photos within 20 ft of a clicked point**
  `select r.*, … from reports r where r.status='done' and ST_DWithin(r.location, ST_MakePoint(:lng,:lat)::geography, 6.1) order by r.created_at desc`
- **Clustering a new report into a pothole** (server-side, in one transaction): find the nearest `potholes` row within 6.1 m. If there is one, attach the report and update the counts. If not, create a new pothole.
- **Authority for a point**:
  `select id from authorities where ST_Covers(boundary, :pt) order by priority limit 1`
  The smallest authority wins: city corporation, then pourashava, then the upazila's LGED office.

Phone GPS is often off by 5–15 m, which is more than 20 ft. The UI shows the accuracy of each photo. The radius stays 6.1 m as requested but is a single constant, so it's easy to change.

---

## 5. Authority notification (Bangladesh)

**Which authority:**
- The **12 city corporations** (Dhaka North, Dhaka South, Chattogram, Gazipur, Narayanganj, Cumilla, Khulna, Rajshahi, Sylhet, Barishal, Rangpur, Mymensingh): built from their BBS thanas / upazilas listed in `webapp/db/seed/urban_authority_areas.csv`. Approximate, because OSM has no city corporation boundaries; outside Dhaka and Chattogram the whole Sadar upazila is used.
- **Dhaka Cantonment Board** for the Cantonment thana.
- **Pourashavas** (municipalities): not yet; no free boundary source found.
- Everywhere else: the **upazila**, routed to the LGED Upazila Engineer. Boundaries come from the BBS adm3 layer.
- **RHD** for national highways is later work. It needs matching the point to OSM `highway=trunk/primary` roads.

**Data import:** `webapp/scripts/import_boundaries.py` downloads the simplified BBS layers and loads them with psycopg; PostGIS repairs and unions the polygons. A CSV (`webapp/db/seed/authority_contacts.csv`) holds emails and websites. **Every contact must be checked by hand against official `.gov.bd` sites**, and `notify_enabled` stays `false` until it has been.

**How notifications are sent:**
- A **daily digest** goes to each authority, not one email per photo, to avoid spamming government inboxes.
- A pothole is included once it has **≥ 2 reports from different users**, or 1 report with confidence ≥ 0.6, and hasn't been notified in the last 14 days.
- The email contains a count, a list of pothole locations with map links, thumbnails and a link to a public page for that authority (`/authority/<id>`).
- Flow: `webapp/scripts/run_digest.py` (run by hand, or daily with Windows Task Scheduler) calls `POST /jobs/digest` with a secret header. The API builds the emails, sends them through Resend, writes `notifications` rows and sets `potholes.status = 'notified'`.
- During development every email goes to your own test inbox. A `NOTIFY_LIVE=false` setting enforces this.

---

## 6. Reusing the existing code

The server imports the current modules as they are, so the desktop app and the web app share one pipeline:

| Existing | Used for |
|---|---|
| `processing/enhancement.py` `enhance` | enhanced stage |
| `processing/restoration.py` `restore` | restored stage |
| `processing/morphology.py` `apply_morphology` | morphology stage |
| `processing/segmentation.py` `segment` | segmented stage |
| `detection/model.py` `load_model`, `MODEL_PATH` | loads the model once at API startup |
| `detection/draw.py` `annotate` | detected stage + pothole count |

One small change to the existing code: add `detect(model, frame)` to `detection/draw.py`, returning a list of `{box, conf, mask_area}`. `annotate` then uses it, so the API can save `max_confidence` and `mask_area_ratio`. The desktop GUI keeps working unchanged.

New `webapp/server/app/pipeline.py`:

```python
STAGES = [("enhanced", enhance), ("restored", restore),
          ("morphology", apply_morphology), ("segmented", segment)]

def run(model, image_bgr):
    image = resize_max(image_bgr, 1280)          # caps CPU time and storage
    out = {"original": image}
    for name, fn in STAGES:
        out[name] = fn(image)
    out["detected"], dets = annotate_with_dets(model, image)
    return out, dets
```

**Videos:** sample 1 frame per second (30 frames at most, videos up to 60 s and 50 MB). Run detection on each sampled frame, pick the frame with the highest confidence, and run the full pipeline on that frame. The video itself is **not** stored, to save Cloudinary credits.

If no pothole is found, the report becomes `no_pothole`, its Cloudinary images are deleted, and it isn't shown on the map. The user sees "No pothole detected", with an option to send it for manual review later.

---

## 7. Repository layout

```
RoadVision_BD/
├── desktop/                      # desktop app (moved here after Sprint 8)
├── processing/, detection/       # shared pipeline (small addition: detect())
├── models/best.pt
└── webapp/                       # everything for the web app
    ├── run_api.py                # starts the API: python webapp/run_api.py
    ├── server/                   # FastAPI
    │   ├── app/
    │   │   ├── main.py           # routes: POST /reports, GET /reports/{id}, POST /jobs/digest, GET /health
    │   │   ├── pipeline.py       # wraps processing/ + detection/
    │   │   ├── location.py       # EXIF (Pillow), video GPS (ffprobe), Bangladesh bounds check
    │   │   ├── storage.py        # Cloudinary upload/delete
    │   │   ├── db.py             # psycopg + SQL for clustering, authority lookup
    │   │   ├── auth.py           # verify Supabase JWT
    │   │   └── notify.py         # digest builder + Resend
    │   ├── requirements.txt
    │   ├── .env.example
    │   └── tests/
    ├── web/                      # Next.js
    │   ├── app/
    │   │   ├── page.tsx              # map home: clustered pins, area search box
    │   │   ├── report/new/page.tsx   # camera / upload, location capture, progress
    │   │   ├── pothole/[id]/page.tsx # photos within 20 ft
    │   │   ├── report/[id]/page.tsx  # full DIP pipeline viewer (6 stages, zoom, compare slider)
    │   │   └── authority/[id]/page.tsx
    │   └── lib/supabase.ts, lib/cloudinary.ts, lib/exif.ts
    ├── db/
    │   ├── migrations/001_init.sql   # schema + RLS + RPC functions above
    │   └── seed/authority_contacts.csv
    ├── scripts/
    │   ├── import_boundaries.py
    │   └── run_digest.py         # calls POST /jobs/digest
    ├── docs/SETUP.md             # local setup of every service
    └── deploy/                   # PARKED: Dockerfile, docker-compose + Caddy, deploy workflow, guide
```

The API is started from the repository root as the package `webapp.server.app.main`, so it imports `processing/` and `detection/` exactly as the desktop app does.

---

## 8. Pages and UX

- **Home / map:** clustered pothole pins, coloured by status (open / notified / fixed). A search box suggests city corporations, districts and upazilas in English and Bangla. A "Report a pothole" button is always visible.
- **Report:** two buttons, *Take photo* and *Upload photo/video*. Shows where the location came from ("from photo GPS", "from your device, ±8 m") and a draggable pin for corrections. After upload, a progress screen updates through realtime and then shows the result.
- **Pothole page** (map pin click): a mini map with a 20 ft circle and a grid of all photos in that radius (thumbnail, date, confidence, accuracy). Also shows the responsible authority and notification status.
- **Pipeline viewer** (photo click): the six stages as tabs or a filmstrip, an original-vs-detected comparison slider, the parameter for each step (from the same descriptions as `PROCESSING_STEPS` in `gui/app.py`) and detection boxes with confidence.
- **Auth:** Supabase Auth with email magic link and Google. Browsing needs no login; reporting does, to limit spam.
- **Limits:** 20 uploads per user per day, files up to 10 MB for images and 50 MB for videos.

---

## 9. Sprint plan

**Assumptions:** one developer, **1-week sprints**, 9 sprints (about 2 months). Every sprint ends with something **working end to end on your computer**, using the real Supabase and Cloudinary projects. With two people, run the server and web tasks of each sprint in parallel and expect roughly 5–6 weeks.

```mermaid
gantt
    title RoadVision BD web app
    dateFormat YYYY-MM-DD
    axisFormat %d %b

    section Foundation
    S0 Setup and walking skeleton     :s0, 2026-12-07, 7d
    S1 Database and boundaries        :s1, after s0, 7d
    section Core
    S2 Processing API                 :s2, after s1, 7d
    S3 Web report flow                :s3, after s2, 7d
    S4 Map, search, 20 ft radius      :s4, after s3, 7d
    S5 Pipeline viewer                :s5, after s4, 7d
    section Finish
    S6 Authority notifications        :s6, after s5, 7d
    S7 Video and hardening            :s7, after s6, 7d
    S8 Local beta and polish          :s8, after s7, 7d
```

### Sprint 0: Setup and walking skeleton

**Goal:** the empty API and website run locally and talk to each other.

- [x] Create a `sprint-0` branch. Work on short-lived feature branches merged into `main`.
- [x] Create `webapp/` with `server/`, `web/`, `db/`, `scripts/`, `docs/`, plus `.env.example` files for server and web. Ignore real `.env` files in git.
- [x] `webapp/server/`: FastAPI with `GET /health`; the model loads from `models/best.pt` in the background at startup.
- [x] `webapp/run_api.py`: one command to start the API from any folder, reloading only on Python changes.
- [x] `webapp/web/`: Next.js (TypeScript, App Router, Tailwind) with a placeholder home page and a live API status badge.
- [x] `webapp/docs/SETUP.md`: local setup guide for every service.
- [x] Park the deployment files (Dockerfile, docker-compose + Caddy, deploy workflow, VPS and Vercel guide) in `webapp/deploy/`.
- [ ] Create accounts: Supabase, Cloudinary, Resend (needed from Sprints 1, 2 and 6).

**Done when:** http://localhost:3000 shows the green "Processing server ready" badge, and it turns red and back to green when the API is stopped and restarted.

### Sprint 1: Database and boundaries

**Goal:** the database knows every authority's area and answers all the location queries.

- [x] `webapp/db/migrations/001_init.sql`: PostGIS, enums, tables (with `admin_areas` added for search and the Bangladesh check), indexes.
- [x] RLS policies: public read for areas, potholes, done reports and their stages; authority emails hidden with column privileges. Writes only with the service role.
- [x] Functions: `in_bangladesh`, `authority_for_point`, `potholes_in_bbox`, `potholes_in_area`, `reports_near` (default 6.1 m), `search_areas`, `area_boundary`, and server-only `cluster_report`.
- [x] `webapp/scripts/migrate.py`: applies pending migrations and records them.
- [x] `webapp/scripts/import_boundaries.py`: BBS boundaries from geoBoundaries (country, divisions, districts, upazilas), one LGED authority per upazila, city corporations and Dhaka Cantonment from `urban_authority_areas.csv`. Safe to re-run.
- [x] `webapp/db/seed/authority_contacts.csv` with columns only. Contacts are filled in during Sprint 6.
- [x] `webapp/server/tests/test_geo_db.py`: Bangladesh check, 11 hand-picked locations, 5 m vs 8 m radius, clustering, area search, RLS.
- [x] Run the migration, import and tests against the Supabase project (29 tests pass).
- [ ] Check `urban_authority_areas.csv` against official ward maps (rows marked `partial` first).

**Done when:** `authority_for_point` returns the correct authority for 10 hand-picked coordinates across several divisions (the tests cover 11).

### Sprint 2: Processing API

**Goal:** an image sent with `curl` ends up as six images in Cloudinary and a pothole on the database.

- [x] Add `detect()` to `detection/draw.py` and make `annotate` use it. The desktop app's output is pixel-identical.
- [x] `webapp/server/app/pipeline.py`: resize to 1280 px, run the 4 DIP steps and detection, return the stages and detections.
- [x] `webapp/server/app/location.py` + `media.py`: EXIF GPS and capture time, EXIF rotation, decoding with Pillow's own `Image.open` (Ultralytics' patched one tries to pip-install a HEIC plugin; `YOLO_AUTOINSTALL=false` is also set).
- [x] `webapp/server/app/storage.py`: Cloudinary upload to `roadvision/<report_id>/<stage>`, delete a folder; in-memory storage for tests (`STORAGE=memory`).
- [x] `webapp/server/app/db.py`: insert the report, store stages, mark done and call `cluster_report` in one transaction.
- [x] `webapp/db/migrations/002_report_details.sql`: per-report detections, image size, processing time, model.
- [x] `webapp/server/app/auth.py`: verify Supabase login tokens with the project's JWKS (ES256), falling back to Supabase's `/auth/v1/user` for older HS256 projects.
- [x] `POST /reports` returns `202` with the report id, location and authority, and processes on a single background worker. `GET /reports/{id}` returns the status and results.
- [x] Photos with no pothole are marked `no_pothole` and never uploaded to Cloudinary. If storing fails, already-uploaded stages are deleted and the report is marked `failed`. Reports cut off by a restart are marked `failed` at startup.
- [x] Tests: `test_pipeline.py` (14) and `test_api.py` (13, real model and database, images in memory). With Sprint 1's 29, 56 in total.
- [x] `webapp/scripts/dev_token.py` (token for a dev user) and `webapp/scripts/smoke_upload.py` (upload and wait).
- [x] Add `CLOUDINARY_URL` and run `smoke_upload.py` against real Cloudinary: six images stored, routed to Dhaka South, about 2.7 s of processing.

**Done when:** a geotagged pothole photo sent to the local API produces six images in Cloudinary and a new `potholes` row with the right authority.

### Sprint 3: Web report flow

**Goal:** a user on a phone can report a pothole from start to finish.

- [x] Supabase Auth in the web app: email magic link with a 6-digit code as backup, optional Google (`NEXT_PUBLIC_AUTH_GOOGLE=true`), sign-in page, header with sign-in state.
- [x] `/report/new`: *Take photo* (`capture="environment"`) and *Upload photo* buttons.
- [x] Location: `exifr` on the original file, then `navigator.geolocation` with accuracy (requested when *Take photo* is tapped), then a draggable pin / tap on a Leaflet map. Shows where the location came from and warns when accuracy is worse than 30 m. The API now accepts `location_source=exif` from the browser.
- [x] Downscale to 1600 px in the browser after reading EXIF (`createImageBitmap` keeps photos upright), then upload with the login token and an upload progress bar.
- [x] Progress screen: polls `GET /api/reports/{id}` every 1.5 s. Supabase realtime was dropped: processing takes seconds, so polling is simpler and needs no extra setup.
- [x] Result screen: detected image, pothole count, best confidence, pothole number and authority (English and Bangla); clear messages for "no pothole found" and failures.
- [x] Phone testing: `/api/*` is forwarded to the Python API by `next.config.ts`; `*.trycloudflare.com` allowed for the dev server; tunnel steps in `webapp/docs/SETUP.md` section 5.
- [x] Checked: lint, type check and production build pass; all pages load; an upload through the website's `/api` forwarding with a real login was processed and stored (then deleted). Database tests no longer assume an empty database.
- [x] Publishable key and Supabase URL settings added; signed in and reported from a real phone through the tunnel (phone GPS, ±106 m, routed to Dhaka South).

**Done when:** a photo taken on a real Android phone and one on an iPhone both appear in the database with a sensible location.

### Sprint 4: Map, area search and the 20 ft radius

**Goal:** anyone can find potholes in an area and see every photo of one spot.

- [x] Home page: full-screen Leaflet map of Bangladesh. Potholes load with `potholes_in_bbox` 300 ms after the map stops moving, shown as clustered pins (`leaflet.markercluster` 1.5, the release for Leaflet 1.9).
- [x] Pins coloured by status (reported, notified, acknowledged, fixed) with a legend; each pin's popup shows reports, last report and a link to its page.
- [x] Area search: typeahead over `search_areas` (English, Bangla and old spellings). Choosing an area outlines it, zooms to it and shows how many potholes it has.
- [x] `/pothole/[id]`: mini map with the 20 ft (6.1 m) circle and each photo's position, photo grid from `reports_near` (date, confidence, location source, accuracy, distance), authority card, coordinates and a Google Maps link. Migration `003` adds `pothole_detail`.
- [x] Cloudinary thumbnails (`w_480,h_360,c_fill,g_auto,f_auto,q_auto`) built from `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`.
- [x] Report result screen links to the pothole page and the map.
- [x] Checked: 31 database tests (including every map function as the anonymous browser role); the map's data calls with the public key; lint, type check and build; all pages load.

**Done when:** searching "Dhaka South" shows only potholes inside its boundary, and clicking a pin lists every photo within 20 ft.

### Sprint 5: Pipeline viewer

**Goal:** clicking any photo shows the full DIP pipeline.

- [x] `/report/[id]`: the six stages as a strip of thumbnails (tabs on wide screens, a scrollable filmstrip on phones); swipe or arrow keys to move between stages; tap the image to zoom to full resolution.
- [x] Each stage's operation, parameters and purpose (`lib/stages.ts`, matching `processing/*.py` and `PROCESSING_STEPS` in `gui/app.py`); notes that every step runs on the original photo.
- [x] Before/after slider comparing the original and detected images.
- [x] Detection list: confidence and share of the image per pothole; hovering or tapping a row highlights its box on the image.
- [x] "My reports" (`/my-reports`, linked in the header when signed in): all of the user's reports with status, including failed and no-pothole ones.
- [x] Share button (phone share sheet, or copy link) and Open Graph / Twitter preview: title with pothole count and authority, 1200×630 detected image.
- [x] Migration `004`: `report_detail` and `my_reports`, read straight from Supabase so the pages work without the API; RLS shows unfinished reports only to their owner (tested).
- [x] Pothole page photos and the report result screen link to the step-by-step view.

**Done when:** every stage of a report loads on a slow mobile connection in a reasonable time, using Cloudinary transformations rather than full-size images. Measured for the sample report: strip thumbnails ~8 KB each, main view ~19 KB (WebP), full-resolution zoom ~23 KB, share preview ~47 KB.

### Sprint 6: Authority notifications

**Goal:** each authority automatically gets a daily summary of new potholes in its area.

- [x] `webapp/server/app/notify.py`: picks potholes (≥ 2 different reporters, or confidence ≥ 0.6; not in a digest of the same mode in 14 days; open or notified), one HTML + plain-text email per authority (English and Bangla intro, photos, Google Maps and pothole links), sends through Resend with an idempotency key, records `notifications`, marks potholes `notified` in live mode.
- [x] Test mode by default (`NOTIFY_LIVE=false`): every digest goes to `NOTIFY_TEST_INBOX`, recorded as `test`, potholes not marked, so test runs never block or reach real authorities. Live mode needs `notify_enabled`, an email and a verified date.
- [x] `webapp/scripts/run_digest.py` (`--dry-run`, `--preview file.html`) and `POST /jobs/digest` protected by `X-Digest-Secret`. Daily schedule with Windows Task Scheduler (SETUP 8.3).
- [x] `/authority/[id]`: map with the boundary and potholes, counts by status, date of the last email; linked from pothole pages and the map search. Migration `005`: `authority_summary` (returns no contacts).
- [x] `authority_contacts.csv` gains `notify_enabled`; `import_boundaries.py --contacts-only` applies it.
- [x] Tests: `test_notify.py` (11: rules, test vs live, no repeats, failures, dry run, HTML escaping) and the endpoint's secret (2).
- [x] Add `RESEND_API_KEY` and `NOTIFY_TEST_INBOX`, then send a real test digest (sent 2026-12-02; a second run sent nothing).
- [ ] **Manual, before going live:** verify contacts on official `.gov.bd` sites, delete test reports, verify a sending domain (SETUP 8.4).

**Done when:** a manual run of `run_digest.py` delivers a correct digest for Dhaka South to the test inbox, and running it again the same day sends nothing new.

### Sprint 7: Video and hardening

**Goal:** video support, plus protection against abuse and free-tier limits.

- [x] Video upload (record or pick, up to 60 s / 50 MB): `webapp/server/app/video.py` reads GPS (ISO 6709 `location` tags) and capture time with `ffprobe`, takes 1 frame per second (30 at most, spread over the clip, upright) with `ffmpeg`, the full pipeline runs on the most confident frame, and the video is deleted. Reports store `video_duration_s` and `video_frame_s`; location source `video_meta`.
- [x] Limits: 10 MB per photo, 50 MB and 60 s per video (checked in the browser and the API), 20 reports per user per day counted in the database (`reports_today`, midnight Bangladesh time, failed reports excluded, per-user lock against parallel uploads). `GET /me/quota`; the report page shows what's left. Next.js `proxyClientMaxBodySize` raised to 60 MB (its 10 MB default cut videos short).
- [x] Admins (`admins` table, `make_admin.py`, `is_admin()`): `POST /reports/{id}/reject` hides a report, deletes its stage rows and Cloudinary images, and recounts its pothole (`recount_pothole`; a pothole left without reports disappears). A report rejected while processing is never finished. Moderation panel on the report page. Migration `006`.
- [x] Error and empty states: site-wide error page with retry, "page not found", root-layout fallback; clear messages for API unreachable, unexpected server errors (JSON 500), upload too large, video too long or unreadable, daily limit, no location, location outside Bangladesh (checked before upload), no pothole found, removed reports.
- [x] Structured logs (`logs.py`): one `key=value` (or JSON) line per request with `X-Request-ID`, and per report (accepted, frames scanned, done with timings). `scripts/usage.py` checks Cloudinary, database and email usage against the free plans.
- [x] Tests: `test_video.py` (14) and API tests for video, limits and rejecting (10 new): 97 in total.

**Done when:** a 30-second phone video produces a report, and the 21st upload of the day is refused with a clear message. *(Checked with a 30 s 1080p test video through the website and the dev account; still to do: one real phone video through the tunnel.)*

### Sprint 8: Local beta and polish

**Goal:** a few people try the app through the tunnel, and the rough edges are fixed.

- [x] PWA: `app/manifest.ts` (name, icons, shortcuts), generated icons (normal, maskable, Apple, favicon), a minimal service worker that only serves an offline page (`public/sw.js`, never cached), and an **Install app** button (Chrome/Android prompt, iPhone instructions).
- [x] Bangla translation of every screen. Instead of `next-intl` (which needs `/bn` URLs or cookies, making pages dynamic under Cache Components), a small built-in switch: `lib/i18n.ts` holds English and Bangla side by side (missing translations fail the type check), Bangla digits and dates, Noto Sans Bengali font, choice kept on the device. API error messages are still English.
- [x] Privacy page (`/privacy`, both languages) matching what the code does, plus self-service deletion: `DELETE /reports/{id}` (owner) and `DELETE /me` (account, all reports and images, then the Supabase user).
- [x] Feedback button (works signed out; `POST /feedback`, migration `007`, daily caps) and `scripts/feedback.py` to read it.
- [x] Beta guide [`webapp/docs/BETA.md`](webapp/docs/BETA.md): sign-in for testers, production mode, invitation text in English and Bangla, tasks, monitoring, severity triage.
- [x] `README.md`: web app overview, architecture, local setup. Production builds can go to `.next-prod` (`NEXT_DIST_DIR`) so they don't break `npm run dev`.
- [x] Tests: owner and account deletion, feedback (7 new, 104 in total). Checked on phone-width screens (360 px) in both languages.
- [ ] **Turn on Google sign-in** (or your own SMTP) so testers can sign in (BETA.md 1.1).
- [ ] Short test sessions with 5–10 people over the Cloudflare tunnel. Collect feedback and fix the top issues.

**Done when:** testers have submitted at least 30 real reports, and no critical bugs are open.

### Backlog

- **Going online:** follow `webapp/deploy/README.md` (VPS + Caddy for the API, Vercel for the website). Then verify a sending domain in Resend and turn on `NOTIFY_LIVE` for verified authorities only.
- Authorities log in and mark potholes as acknowledged or fixed.
- RHD routing for national highways using OSM road classes.
- Severity score from mask area and number of reports.
- Blurring faces and number plates before upload to Cloudinary.
- Export the model to ONNX to drop PyTorch and move to a smaller, faster host.
- Retrain the model on Bangladeshi road images collected through the app (with consent).

---

## 10. Verification

- **Pipeline unit tests** (`webapp/server/tests`): run `pipeline.run` on `screenshots/` images and check that six stages come back with the expected shapes and that the detected count is ≥ 1 on the pothole sample.
- **Location tests:** a geotagged JPEG returns the right latitude and longitude; a stripped JPEG returns `None`; a point in India is rejected.
- **SQL tests:** insert reports 5 m and 8 m from a point. The radius query returns only the 5 m one. Clustering attaches the 5 m report to the existing pothole and creates a new pothole for the 8 m one. Known coordinates in Dhaka North and Dhaka South resolve to the correct city corporation.
- **End to end on a real phone** (through the Cloudflare tunnel): photograph a pothole. Check that `roadvision/<report_id>/` in Cloudinary has 6 images, the pin appears on the map, the 20 ft page lists the photo, and the pipeline viewer shows all stages. Run `run_digest.py` and confirm the email arrives in the test inbox.
- **Restart resilience:** stop the API (`Ctrl+C`) during an upload and start it again. The report ends as `failed` (not stuck on `processing`), and the UI says so.
