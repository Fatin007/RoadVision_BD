# RoadVision BD Web App: Plan

## Context

RoadVision BD is currently a Tkinter desktop app. It runs four classical image processing (DIP) steps and a YOLO segmentation model (`models/best.pt`, one class, `Pothole`) on images, videos and a webcam. The goal is a public web app for Bangladesh where:

1. A user takes a photo with their phone camera, or uploads an image or video.
2. The server reads the location (EXIF GPS), runs the full DIP pipeline plus detection, and stores every stage image in **Cloudinary**.
3. Anyone can search an area and see all potholes in it on a map.
4. The responsible authority for that location is informed. For example, a pothole inside Dhaka South is reported to Dhaka South City Corporation.
5. Clicking a pothole on the map shows all photos taken within **20 ft (6.1 m)**.
6. Clicking one photo shows its full DIP pipeline: original, enhanced, restored, morphology, segmented and detected.

Constraints: hosting must be free; the database is Supabase or Neon; images go to Cloudinary.

---

## 1. Recommended stack (all free tiers)

| Layer | Choice | Why |
|---|---|---|
| Frontend | **Next.js (React, TypeScript) on Vercel Hobby** | Free, global CDN, works well as a mobile PWA. Hobby plan is for non-commercial use, which fits a civic or academic project. |
| Map | **Leaflet + react-leaflet + OpenStreetMap tiles**, `leaflet.markercluster` | Free, no API key, good OSM coverage of Bangladesh. |
| Processing API | **FastAPI (Python) in a Docker container on Hugging Face Spaces (free CPU: 2 vCPU, 16 GB RAM)** | The existing pipeline needs OpenCV + Ultralytics + PyTorch, roughly 1–2 GB RAM. Render, Railway and Vercel free tiers are too small. Spaces is free and needs no credit card. |
| Database | **Supabase (Postgres + PostGIS)** | Chosen over Neon because Supabase also includes **Auth**, Row Level Security and an auto-generated REST/RPC API. The frontend can read map data directly, so browsing works even while the API is asleep. Both offer PostGIS, so the schema works on Neon too if you switch. |
| Image storage | **Cloudinary free** | Stores all six stage images per report and serves resized thumbnails with `f_auto,q_auto`. |
| Email to authorities | **Resend free** (3,000/month, 100/day) | Simple API. A daily digest per authority stays well inside the limit. |
| Scheduled jobs | **GitHub Actions cron** | Daily authority digest, and keep-alive pings so Supabase and the Space don't sleep. |
| Boundaries data | **OSM** (city corporations, pourashavas) + **HDX / BBS admin boundaries** (division, district, upazila) | Free polygons for deciding which authority is responsible. |

Free-tier limits to keep in mind. Re-check them when you sign up, since providers change them:
- **Supabase**: 500 MB database. The project **pauses after 7 days with no activity**; the keep-alive cron prevents this.
- **HF Spaces**: the Space **sleeps after ~48 h idle**, and the first request after that takes ~30–60 s. Upload processing is asynchronous, so users see "processing…" instead of a timeout.
- **Cloudinary**: 25 credits per month. One credit is about 1 GB storage, 1 GB bandwidth, or 1,000 transformations. A report is ~6 images × ~150 KB ≈ 1 MB, so a few thousand reports fit.
- **Vercel Hobby**: non-commercial use only.

---

## 2. Architecture

```mermaid
flowchart LR
    U["Phone / browser<br/>Next.js PWA (Vercel)"]
    API["FastAPI on HF Spaces<br/>EXIF + DIP + YOLO"]
    DB[("Supabase<br/>Postgres + PostGIS + Auth")]
    CL[("Cloudinary<br/>stage images")]
    GH["GitHub Actions cron<br/>digest + keep-alive"]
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

```sql
create extension if not exists postgis;

create type authority_kind as enum ('city_corporation','pourashava','upazila_lged','rhd');
create type report_status  as enum ('processing','done','no_pothole','failed','rejected');
create type loc_source     as enum ('exif','device','video_meta','manual');
create type stage_name     as enum ('original','enhanced','restored','morphology','segmented','detected');
create type pothole_status as enum ('open','notified','acknowledged','fixed');

create table authorities (
  id          serial primary key,
  name        text not null,          -- "Dhaka South City Corporation"
  name_bn     text,
  kind        authority_kind not null,
  priority    int not null,           -- 1 = city corp, 2 = pourashava, 3 = upazila
  boundary    geography(MultiPolygon, 4326) not null,
  email       text,                   -- verified manually before enabling
  notify_enabled boolean not null default false,
  website     text
);
create index on authorities using gist (boundary);

create table potholes (                -- a cluster of reports at one spot
  id           bigserial primary key,
  location     geography(Point, 4326) not null,
  authority_id int references authorities(id),
  status       pothole_status not null default 'open',
  report_count int not null default 0,
  max_confidence real,
  first_reported_at timestamptz not null default now(),
  last_reported_at  timestamptz not null default now(),
  notified_at  timestamptz
);
create index on potholes using gist (location);
create index on potholes (authority_id);

create table reports (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id),
  pothole_id    bigint references potholes(id),
  location      geography(Point, 4326) not null,
  location_source loc_source not null,
  accuracy_m    real,
  media_type    text not null check (media_type in ('image','video')),
  status        report_status not null default 'processing',
  pothole_count int,
  max_confidence real,
  mask_area_ratio real,                -- rough size indicator for future severity
  captured_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index on reports using gist (location);
create index on reports (pothole_id);

create table report_stages (
  report_id  uuid references reports(id) on delete cascade,
  stage      stage_name not null,
  public_id  text not null,            -- Cloudinary public id: roadvision/<report_id>/<stage>
  width int, height int,
  primary key (report_id, stage)
);

create table notifications (
  id           bigserial primary key,
  authority_id int references authorities(id),
  pothole_ids  bigint[] not null,
  sent_at      timestamptz not null default now(),
  provider_id  text,
  status       text not null
);
```

**RLS:** anyone can `select` on `potholes`, `authorities` (without the email column, via a view), done `reports` and `report_stages`. Only the service role can insert or update.

### Key queries (Postgres functions called through `supabase.rpc`)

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
- The **12 city corporations** (Dhaka North, Dhaka South, Chattogram, Gazipur, Narayanganj, Cumilla, Khulna, Rajshahi, Sylhet, Barishal, Rangpur, Mymensingh): boundaries from OSM.
- **Pourashavas** (municipalities): boundaries from OSM, where they exist.
- Everywhere else: the **upazila**, routed to the LGED Upazila Engineer. Boundaries come from the HDX/BBS adm3 layer.
- **RHD** for national highways is later work. It needs matching the point to OSM `highway=trunk/primary` roads.

**Data import:** `scripts/import_boundaries.py` loads GeoJSON into `authorities` with GeoPandas and psycopg, simplifying polygons to keep the database small. A CSV (`db/seed/authority_contacts.csv`) holds emails and websites. **Every contact must be checked by hand against official `.gov.bd` sites**, and `notify_enabled` stays `false` until it has been.

**How notifications are sent:**
- A **daily digest** goes to each authority, not one email per photo, to avoid spamming government inboxes.
- A pothole is included once it has **≥ 2 reports from different users**, or 1 report with confidence ≥ 0.6, and hasn't been notified in the last 14 days.
- The email contains a count, a list of pothole locations with map links, thumbnails and a link to a public page for that authority (`/authority/<id>`).
- Flow: a GitHub Actions cron calls `POST /jobs/digest` with a secret header. The API builds the emails, sends them through Resend, writes `notifications` rows and sets `potholes.status = 'notified'`.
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

New `server/app/pipeline.py`:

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
├── main.py, gui/                 # desktop app (unchanged)
├── processing/, detection/       # shared pipeline (small addition: detect())
├── models/best.pt
├── server/                       # FastAPI → HF Spaces (Docker)
│   ├── app/
│   │   ├── main.py               # routes: POST /reports, GET /reports/{id}, POST /jobs/digest, GET /health
│   │   ├── pipeline.py           # wraps processing/ + detection/
│   │   ├── location.py           # EXIF (Pillow), video GPS (ffprobe), Bangladesh bounds check
│   │   ├── storage.py            # Cloudinary upload/delete
│   │   ├── db.py                 # psycopg / asyncpg + SQL for clustering, authority lookup
│   │   ├── auth.py               # verify Supabase JWT
│   │   └── notify.py             # digest builder + Resend
│   ├── Dockerfile                # python:3.11-slim, CPU torch wheels, opencv-python-headless, ffmpeg
│   ├── requirements.txt
│   └── tests/
├── web/                          # Next.js → Vercel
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
├── scripts/import_boundaries.py
└── .github/workflows/
    ├── keepalive.yml             # every 3 days: query Supabase, GET API /health
    ├── digest.yml                # daily 09:00 BST: POST /jobs/digest
    └── deploy-space.yml          # push server/ + shared modules to the HF Space
```

**Deploying to HF Spaces:** the Space needs `processing/`, `detection/` and `models/best.pt` alongside `server/`. `deploy-space.yml` copies them into a build folder and pushes it to the Space repo. Secrets (Supabase service key, Cloudinary, Resend, digest secret) are stored as Space secrets.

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

**Assumptions:** one developer, **1-week sprints**, 9 sprints (about 2 months). Every sprint ends with something **deployed and demoable** on the real free hosts, so hosting problems show up early instead of at the end. With two people, run the server and web tasks of each sprint in parallel and expect roughly 5–6 weeks.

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
    section Launch
    S6 Authority notifications        :s6, after s5, 7d
    S7 Video and hardening            :s7, after s6, 7d
    S8 Beta launch                    :s8, after s7, 7d
```

### Sprint 0: Setup and walking skeleton

**Goal:** an empty app is live on every host, and deploys are automated.

- [ ] Push `main` to GitHub. Work on short-lived feature branches merged by pull request.
- [ ] Create accounts and projects: Supabase, Cloudinary, Hugging Face (Docker Space), Vercel, Resend.
- [ ] Create the `server/`, `web/`, `db/`, `scripts/` and `.github/workflows/` folders, plus `.env.example` files for server and web. Add `.env*` to `.gitignore`.
- [ ] `server/`: FastAPI with `GET /health`, and a Dockerfile (python:3.11-slim, CPU-only torch, `opencv-python-headless`, ffmpeg) that loads `models/best.pt` at startup.
- [ ] `deploy-space.yml`: on push to `main`, copy `server/`, `processing/`, `detection/` and `models/` into a build folder and push it to the Space.
- [ ] `web/`: Next.js (TypeScript, App Router, Tailwind) with a placeholder home page, connected to Vercel.

**Done when:** the Vercel URL loads, and `GET <space-url>/health` returns `{"model": "ready"}`.
**Risk:** Docker image size and build time on HF. Fix it here, not in Sprint 2.

### Sprint 1: Database and boundaries

**Goal:** the database knows every authority's area and answers all the location queries.

- [ ] `db/migrations/001_init.sql`: PostGIS, enums, tables, indexes (section 4).
- [ ] RLS policies: public read for done reports, stages, potholes and the `authorities_public` view (no email column). Writes only with the service role.
- [ ] RPC functions: `potholes_in_bbox`, `potholes_in_authority`, `reports_near(lat, lng, radius_m default 6.1)`, `authority_for_point`, `search_areas(q)`.
- [ ] Download boundaries: the 12 city corporations and pourashavas from OSM, upazilas (adm3) and the country outline (adm0) from HDX.
- [ ] `scripts/import_boundaries.py`: simplify polygons and load them into `authorities` with the right `kind` and `priority`.
- [ ] `db/seed/authority_contacts.csv` with columns only. Contacts are filled in during Sprint 6.
- [ ] SQL tests from section 10: 5 m vs 8 m radius, Dhaka North vs Dhaka South points, one rural upazila.

**Done when:** `authority_for_point` returns the correct authority for 10 hand-picked coordinates across several divisions.

### Sprint 2: Processing API

**Goal:** an image sent with `curl` ends up as six images in Cloudinary and a pothole on the database.

- [ ] Add `detect()` to `detection/draw.py` and make `annotate` use it. Check that the desktop app still works.
- [ ] `server/app/pipeline.py`: resize to 1280 px, run the 4 DIP steps and detection, return the stages and detections.
- [ ] `server/app/location.py`: EXIF GPS with Pillow, the Bangladesh point-in-polygon check through the database.
- [ ] `server/app/storage.py`: upload to `roadvision/<report_id>/<stage>`, and delete a folder.
- [ ] `server/app/db.py`: insert the report, cluster it into a pothole within 6.1 m (in one transaction), set the authority, write stage rows.
- [ ] `server/app/auth.py`: verify the Supabase JWT.
- [ ] `POST /reports` returns `202` with `report_id` and processes in a background task. `GET /reports/{id}` returns the status.
- [ ] `no_pothole` handling: delete the Cloudinary folder and keep only the database row.
- [ ] `server/tests/`: pipeline, EXIF, and clustering against a test database.

**Done when:** a geotagged pothole photo sent to the deployed Space produces six images in Cloudinary and a new `potholes` row with the right authority.

### Sprint 3: Web report flow

**Goal:** a user on a phone can report a pothole from start to finish.

- [ ] Supabase Auth in the web app: email magic link and Google, and a sign-in page.
- [ ] `/report/new`: *Take photo* (`capture="environment"`) and *Upload photo/video* buttons.
- [ ] Location: `exifr` on the original file, then `navigator.geolocation` with accuracy, then a draggable pin on a small map. Show where the location came from.
- [ ] Downscale to 1600 px in the browser after reading EXIF, then upload with the JWT.
- [ ] Progress screen: subscribe to the report row with Supabase realtime, with polling as a fallback for when the Space is waking up.
- [ ] Result screen: detected image, pothole count, authority name and a link to the pipeline page (built in Sprint 5).

**Done when:** a photo taken on a real Android phone and one on an iPhone both appear in the database with a sensible location.

### Sprint 4: Map, area search and the 20 ft radius

**Goal:** anyone can find potholes in an area and see every photo of one spot.

- [ ] Home page: full-screen Leaflet map centred on Bangladesh. Load potholes with `potholes_in_bbox` when the map moves (debounced), and cluster markers.
- [ ] Colour pins by status (open, notified, fixed) and add a legend.
- [ ] Area search: a typeahead using `search_areas` (English and Bangla names). Selecting a result zooms to its boundary, outlines it and lists the count.
- [ ] `/pothole/[id]`: a mini map with a 6.1 m circle and a photo grid from `reports_near`, showing date, confidence and GPS accuracy. Shows the authority and status.
- [ ] Cloudinary thumbnails (`w_400,c_fill,f_auto,q_auto`) for grids and pin pop-ups.

**Done when:** searching "Dhaka South" shows only potholes inside its boundary, and clicking a pin lists every photo within 20 ft.

### Sprint 5: Pipeline viewer

**Goal:** clicking any photo shows the full DIP pipeline.

- [ ] `/report/[id]`: six stages as tabs on desktop and a swipeable filmstrip on mobile.
- [ ] A short explanation and the parameters for each stage, matching `PROCESSING_STEPS` in `gui/app.py`.
- [ ] An original-vs-detected comparison slider, and zoom on tap.
- [ ] Detection list: confidence per pothole and mask area.
- [ ] "My reports" page for signed-in users, showing their status (processing, done, no pothole).
- [ ] Share link and Open Graph image (the detected stage) for each report.

**Done when:** every stage of a report loads on a slow mobile connection in a reasonable time, using Cloudinary transformations rather than full-size images.

### Sprint 6: Authority notifications

**Goal:** each authority automatically gets a daily summary of new potholes in its area.

- [ ] **Manual task:** find and verify contact emails for the 12 city corporations and a few pilot upazilas on official `.gov.bd` sites. Fill in `authority_contacts.csv` and import it.
- [ ] Verify a sending domain in Resend.
- [ ] `server/app/notify.py`: pick potholes using the rules in section 5, build one HTML email per authority, send it, write `notifications` rows and mark potholes `notified`.
- [ ] `POST /jobs/digest`, protected by a secret header. `digest.yml` runs it daily at 09:00 Bangladesh time.
- [ ] `NOTIFY_LIVE=false` sends everything to your test inbox, and `notify_enabled` must be true per authority.
- [ ] `/authority/[id]`: a public page with that authority's map, open potholes, and the date of the last notification.

**Done when:** a manual run of `digest.yml` delivers a correct digest for Dhaka South to the test inbox, and running it again the same day sends nothing new.

### Sprint 7: Video and hardening

**Goal:** video support, plus protection against abuse and free-tier limits.

- [ ] Video upload: read GPS with `ffprobe`, sample 1 frame per second (30 at most), run the full pipeline on the best frame, and discard the video.
- [ ] Limits: 10 MB per image, 50 MB and 60 s per video, 20 reports per user per day (checked in the database).
- [ ] Admin role: reject a report, which hides it and deletes its Cloudinary folder.
- [ ] `keepalive.yml`: every 3 days, query Supabase and call `/health` on the Space.
- [ ] Error and empty states: Space waking up, upload failed, location outside Bangladesh, no pothole found.
- [ ] Structured logs in the API, and a usage check against the Cloudinary and Supabase dashboards.

**Done when:** a 30-second phone video produces a report, and the 21st upload of the day is refused with a clear message.

### Sprint 8: Beta launch

**Goal:** real people use the app in one city, and launch-blocking issues are fixed.

- [ ] PWA: manifest, icons, "Add to home screen".
- [ ] Bangla translation of the main screens (`next-intl`).
- [ ] Privacy page: what is stored, that EXIF is stripped from public images, and how to request deletion.
- [ ] Closed beta with 10–20 users in Dhaka. Collect feedback and fix the top issues.
- [ ] Turn on `NOTIFY_LIVE` for verified authorities only.
- [ ] Update `README.md` with the web app architecture, setup and deploy steps.

**Done when:** beta users have submitted at least 50 real reports, and no critical bugs are open.

### Backlog (after launch)

- Authorities log in and mark potholes as acknowledged or fixed.
- RHD routing for national highways using OSM road classes.
- Severity score from mask area and number of reports.
- Blurring faces and number plates before upload to Cloudinary.
- Export the model to ONNX to drop PyTorch and move to a smaller, faster host.
- Retrain the model on Bangladeshi road images collected through the app (with consent).

---

## 10. Verification

- **Pipeline unit tests** (`server/tests`): run `pipeline.run` on `screenshots/` images and check that six stages come back with the expected shapes and that the detected count is ≥ 1 on the pothole sample.
- **Location tests:** a geotagged JPEG returns the right latitude and longitude; a stripped JPEG returns `None`; a point in India is rejected.
- **SQL tests:** insert reports 5 m and 8 m from a point. The radius query returns only the 5 m one. Clustering attaches the 5 m report to the existing pothole and creates a new pothole for the 8 m one. Known coordinates in Dhaka North and Dhaka South resolve to the correct city corporation.
- **End to end on a real phone** (deployed URLs): photograph a pothole. Check that `roadvision/<report_id>/` in Cloudinary has 6 images, the pin appears on the map, the 20 ft page lists the photo, and the pipeline viewer shows all stages. Run `digest.yml` by hand and confirm the email arrives in the test inbox.
- **Cold start:** after the Space has slept, an upload still finishes, with the UI showing "processing…" instead of an error.
