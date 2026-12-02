# RoadVision BD Web App: Local Setup Guide

The web app runs entirely on your own computer: the **API** (Python, FastAPI, YOLO) and the **website** (Next.js). It uses three free cloud services that need no server of your own: **Supabase** for the database and login, **Cloudinary** for images, and **Resend** for emails. Sections marked *(Sprint N)* can wait until that sprint.

Putting the app online is planned for later. Everything for that is parked in [../deploy/README.md](../deploy/README.md).

Website menus change from time to time. If a button has a slightly different name than written here, look for the closest match.

---

## Contents

1. [What runs where](#1-what-runs-where)
2. [Install tools](#2-install-tools)
3. [Run the API](#3-run-the-api)
4. [Run the website](#4-run-the-website)
5. [Testing on your phone (Sprint 3)](#5-testing-on-your-phone-sprint-3)
6. [Supabase: database and login (Sprint 1)](#6-supabase-database-and-login-sprint-1)
7. [Cloudinary: image storage (Sprint 2)](#7-cloudinary-image-storage-sprint-2)
8. [Resend: emails to authorities (Sprint 6)](#8-resend-emails-to-authorities-sprint-6)
9. [Videos, limits and admins (Sprint 7)](#9-videos-limits-and-admins-sprint-7)
10. [Beta test, Bangla and the installable app (Sprint 8)](#10-beta-test-bangla-and-the-installable-app-sprint-8)
11. [Where every key goes](#11-where-every-key-goes)
12. [Check that Sprint 0 is done](#12-check-that-sprint-0-is-done)
13. [Troubleshooting](#13-troubleshooting)
14. [Keeping secrets safe](#14-keeping-secrets-safe)

---

## 1. What runs where

```mermaid
flowchart LR
    subgraph PC["Your computer"]
        WEB["Website<br/>Next.js · localhost:3000"]
        API["API<br/>FastAPI + YOLO · localhost:7860"]
        WEB -- "/health, uploads" --> API
    end
    API --> SB[("Supabase<br/>database + login")]
    API --> CL[("Cloudinary<br/>images")]
    API --> RS["Resend<br/>email"]
    WEB -- "map data, login" --> SB
    WEB -- "image links" --> CL
```

Project layout:

```
RoadVision_BD/
├── desktop/                desktop app (python desktop/main.py)
├── processing/, detection/  image pipeline + YOLO, shared by the desktop app and the API
├── models/best.pt           trained model
└── webapp/
    ├── run_api.py           starts the API
    ├── server/              FastAPI code + settings (.env)
    ├── web/                 Next.js website + settings (.env.local)
    ├── db/                  database migrations and seed data (Sprint 1)
    ├── scripts/             one-off scripts, e.g. importing boundaries (Sprint 1)
    ├── docs/SETUP.md        this guide
    └── deploy/              parked deployment files (not used)
```

| Service | Used for | Needed from | Cost |
|---|---|---|---|
| Supabase | Database (Postgres + PostGIS) and user login | Sprint 1 | Free |
| Cloudinary | Stores the six pipeline images per report | Sprint 2 | Free |
| Resend | Sends daily emails to authorities | Sprint 6 | Free |

None of them need a credit card on the free plan. Sprint 0 needs none of them.

---

## 2. Install tools

| Tool | Version | Check with | Get it from |
|---|---|---|---|
| Git | any recent | `git --version` | https://git-scm.com |
| Python | 3.11 or newer | `python --version` | https://www.python.org |
| Node.js | 20 or newer | `node -v` | https://nodejs.org (LTS) |
| ffmpeg | any recent | `ffmpeg -version` | `winget install Gyan.FFmpeg` or `scoop install ffmpeg` (needed for video reports, Sprint 7) |

---

## 3. Run the API

All commands start from the repository root (`RoadVision_BD/`).

### 3.1 First time only

**Windows (PowerShell):**

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r webapp/server/requirements.txt
copy webapp\server\.env.example webapp\server\.env
```

**macOS / Linux:**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r webapp/server/requirements.txt
cp webapp/server/.env.example webapp/server/.env
```

Notes:
- If PowerShell refuses to run `Activate.ps1`, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.
- If you have an NVIDIA GPU, install PyTorch with the command from https://pytorch.org/get-started/locally/ instead of the CPU line. Detection becomes much faster.
- If you already installed the desktop app's requirements (`desktop/requirements.txt`) in this environment, PyTorch and Ultralytics are already there; the `webapp/server/requirements.txt` line adds FastAPI and Uvicorn.

### 3.2 Every time

Activate the environment (`.venv\Scripts\Activate.ps1` or `source .venv/bin/activate`), then:

```bash
python webapp/run_api.py
```

It restarts automatically when you change Python code in `webapp/server/`, `processing/` or `detection/`. Stop it with `Ctrl+C`.

| Option | What it does |
|---|---|
| `--port 8000` | Use another port (default 7860) |
| `--lan` | Also accept connections from other devices on your network |
| `--no-reload` | Don't restart on code changes |

**Test it:** open http://localhost:7860/health. After a few seconds you should see:

```json
{"status":"ok","model":"ready","weights":"best.pt","task":"segment","error":null}
```

`"model": "loading"` means it's still loading; refresh. Interactive API docs are at http://localhost:7860/docs.

---

## 4. Run the website

In a second terminal:

**First time only:**

```bash
cd webapp/web
npm install
cp .env.example .env.local        # Windows PowerShell: copy .env.example .env.local
```

**Every time:**

```bash
cd webapp/web
npm run dev
```

Open http://localhost:3000. With the API running, the badge turns green: **Processing server ready · segment model loaded**. Changes to the website's code appear in the browser immediately.

Other commands, run in `webapp/web`:

| Command | What it does |
|---|---|
| `npm run lint` | Check the code for problems |
| `npm run build` | Build the production version (catches type errors) |
| `npm run start` | Run the production build locally |

---

## 5. Testing on your phone *(Sprint 3)*

Taking photos and reading the phone's location only work on **HTTPS** pages (or `localhost`). Opening `http://<your-PC-IP>:3000` from a phone loads the site, but the browser blocks location access. A free **Cloudflare quick tunnel** gives your local website a temporary HTTPS address, with no account needed.

1. Install `cloudflared` once: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/ (on Windows: `winget install --id Cloudflare.cloudflared`).
2. Start the API and the website as usual (sections 3 and 4).
3. In a third terminal:

   ```bash
   cloudflared tunnel --url http://localhost:3000
   ```

   It prints an address like `https://random-words.trycloudflare.com`.
4. Add that address to Supabase so sign-in links work there: **Authentication → URL Configuration → Redirect URLs** → `https://random-words.trycloudflare.com/**` (section 6.4).
5. Open the address on your phone and sign in **on the phone**.

Only the website needs the tunnel: it forwards `/api/...` to the API on your computer, so the phone never talks to port 7860 directly. The address changes every time you start the tunnel and stops working when you close it. While it runs, anyone with the link can reach your local site, so only run it while testing.

---

## 6. Supabase: database and login *(Sprint 1)*

### 6.1 Create the project

1. Go to https://supabase.com and sign in with GitHub.
2. Create an organization (type **Personal**, plan **Free**) if asked.
3. Click **New project**:
   - **Name:** `roadvision-bd`
   - **Database password:** click **Generate a password** and **save it in your password manager**. You'll need it for the connection string, and Supabase can't show it again (you can only reset it).
   - **Region:** the closest to Bangladesh, **Mumbai** (South Asia) if offered, otherwise **Singapore**.
4. Click **Create new project** and wait about 2 minutes.

### 6.2 Collect the keys

Open **Project Settings** (gear icon):

| What | Where | Looks like | Used by |
|---|---|---|---|
| Project URL | **Data API** (or the **Connect** button) | `https://abcdefgh.supabase.co` | website + API |
| Publishable key | **API Keys** | `sb_publishable_...` | website only |
| Secret key | **API Keys** | `sb_secret_...` | **API only** |
| JWKS URL | shown with the keys | `https://abcdefgh.supabase.co/auth/v1/.well-known/jwks.json` | API (checks login tokens, Sprint 2) |
| Database connection string | **Connect** button at the top of the project → **Session pooler** | `postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-0-ap-south-1.pooler.supabase.com:5432/postgres` | API + scripts |

Notes:
- Supabase shows the URL, both keys and the JWKS URL together as a ready-made `.env` block. The **database connection string is not part of it**; get it from the **Connect** button.
- Older projects show **anon** and **service_role** keys instead. They do the same job as publishable and secret.
- **The secret key bypasses all security rules.** Only put it in `webapp/server/.env`, never in the website's settings.
- **Use the Session pooler connection string**, not "Direct connection". On the free plan the direct connection only works over IPv6, which many home internet connections don't support. Replace `[YOUR-PASSWORD]` with the database password from 6.1.

### 6.3 Turn on PostGIS

Sprint 1's migration enables it with `create extension if not exists postgis;`. You can also turn it on now in **Database → Extensions**: search for `postgis` and switch it on.

### 6.4 Login settings (Sprint 3)

1. Put the **publishable key** in `webapp/web/.env.local` as `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...` (the URL line is already there), and restart `npm run dev`.
2. **Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:3000`
   - **Redirect URLs:** add `http://localhost:3000/**`. When testing on a phone through a tunnel (section 5), also add that tunnel address, for example `https://random-words.trycloudflare.com/**`.
3. **Authentication → Providers → Email:** keep it on. Sign-in uses a one-time email link, so no passwords are involved.
4. **Recommended: show a 6-digit code in the email as well.** Phone mail apps sometimes open links in their own browser, where the session doesn't reach your normal browser; the code works anywhere. In **Authentication → Emails → Templates → Magic Link**, add this line to the message body and save:

   ```html
   <p>Or enter this code: <strong>{{ .Token }}</strong></p>
   ```

5. **Email limits:** Supabase's built-in email sender is for testing and allows only a few emails per hour. If you see "Too many emails were sent recently", wait, or set up your own SMTP later under **Authentication → Emails → SMTP Settings** (Resend, section 8, can provide one).
6. **Google sign-in (optional):** create an OAuth client in Google Cloud Console, enter its id and secret under **Authentication → Providers → Google**, then add `NEXT_PUBLIC_AUTH_GOOGLE=true` to `webapp/web/.env.local`. Without that line the Google button is hidden.

### 6.5 Free plan behaviour

A free project **pauses after 7 days without database activity**. If you take a break from the project, open the Supabase dashboard and click **Restore project**; it takes a minute or two.

### 6.6 Where the values go

`webapp/server/.env`:

```
SUPABASE_URL=https://abcdefgh.supabase.co
SUPABASE_SECRET_KEY=sb_secret_...
SUPABASE_JWKS_URL=https://abcdefgh.supabase.co/auth/v1/.well-known/jwks.json
DATABASE_URL=<session pooler connection string with your password>
```

`webapp/web/.env.local`:

```
NEXT_PUBLIC_SUPABASE_URL=https://abcdefgh.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Restart the API and the website after changing either file.

The website's names start with `NEXT_PUBLIC_` (Next.js only exposes those to the browser), so copy the values, not the lines. The website needs these from Sprint 3.

### 6.7 Create the tables and load the boundaries (Sprint 1)

With `DATABASE_URL` in `webapp/server/.env` and the virtual environment active, from the repository root:

```bash
pip install -r webapp/server/requirements-dev.txt     # adds psycopg, python-dotenv, pytest

python webapp/scripts/migrate.py                       # creates tables, functions, security rules
python webapp/scripts/import_boundaries.py             # ~1–3 minutes: areas + authorities
python -m pytest webapp/server/tests -v                # checks the location logic
```

What you should see:
- `migrate.py` ends with `Applied 1 migration(s).` Running it again says `Database is up to date.`
- `import_boundaries.py` lists 1 country, 8 divisions, 64 districts and 544 upazilas, then 12 city corporations and the Dhaka Cantonment Board.
- `pytest` reports all tests passed. They run inside transactions that are rolled back, so they leave no data behind.

You can look at the result in Supabase under **Table Editor** (`admin_areas`, `authorities`), or run a query in the **SQL Editor**:

```sql
select * from authority_for_point(23.7330, 90.4172);   -- Motijheel → Dhaka South City Corporation
select * from search_areas('Chattogram');
```

Both scripts are safe to run again. To change which thanas belong to a city corporation, edit `webapp/db/seed/urban_authority_areas.csv` and run `import_boundaries.py` again. Data sources and limits are described in [../db/README.md](../db/README.md).

---

## 7. Cloudinary: image storage *(Sprint 2)*

1. Go to https://cloudinary.com/users/register_free and sign up. Choose the free plan.
2. When asked, pick any product area, for example "Programmable Media".
3. Open the **Dashboard** (or **Settings → API Keys**). Note:
   - **Cloud name**
   - **API Key**
   - **API Secret** (click to reveal)
   - **API environment variable**, a ready-made line in the format `CLOUDINARY_URL=cloudinary://<api_key>:<api_secret>@<cloud_name>`
4. Put the `CLOUDINARY_URL` line in `webapp/server/.env`.
5. Don't create an *unsigned* upload preset. All uploads go through the API, which signs them with the secret.

The website only needs the cloud name to build image links. Sprint 4 adds `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` to `webapp/web/.env.local`; it isn't secret.

**Free plan:** 25 credits per month, shared between storage, bandwidth and image transformations. Check usage under **Settings → Usage** (or the dashboard) now and then.

Each report with potholes stores six JPEGs (about 0.5–1 MB in total) under `roadvision/<report_id>/`. Photos where no pothole is found are not stored at all. To use a different folder, set `CLOUDINARY_FOLDER`.

### 7.1 Try the processing API (Sprint 2)

With `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY` and `CLOUDINARY_URL` in `webapp/server/.env`:

```bash
pip install -r webapp/server/requirements-dev.txt
python webapp/scripts/migrate.py            # applies 002_report_details.sql
python webapp/run_api.py                     # terminal 1
python webapp/scripts/smoke_upload.py        # terminal 2
```

`smoke_upload.py` signs in as a development user (`dev@roadvision.local`, created in your Supabase project the first time; no email is sent), uploads the test photo at Motijheel, waits, and prints the six Cloudinary image links. Open the `detected` link to see the result. You can also pass your own photo:

```bash
python webapp/scripts/smoke_upload.py path/to/photo.jpg --lat 23.7925 --lng 90.4078
```

To call the API yourself, get a token with `python webapp/scripts/dev_token.py` and send it as `Authorization: Bearer <token>`. The interactive docs at http://localhost:7860/docs list every endpoint.

| Endpoint | What it does |
|---|---|
| `POST /reports` | Upload a photo (`file`) with `lat`, `lng`, `location_source` (`device` or `manual`), optional `accuracy_m` and `captured_at`. GPS inside the photo takes priority. Returns `202` with the report id, the location used and the responsible authority; processing continues in the background. |
| `GET /reports/{id}` | Status (`processing`, `done`, `no_pothole`, `failed`), detections, pothole, authority and the six stage images. Unfinished reports are only visible to their owner. |
| `GET /health` | Whether the model, database and image storage are ready. |

Without Cloudinary you can still try everything by adding `STORAGE=memory` to `webapp/server/.env`. Images then only live in the API's memory and disappear when it stops, so delete test reports afterwards.

**Run all server tests** (database, pipeline and API; about a minute, nothing is left behind):

```bash
python -m pytest webapp/server/tests
```

---

## 8. Resend: emails to authorities *(Sprint 6)*

Once a day, each authority with new potholes gets **one** summary email listing them, with photos, map links and a link to its page on the site. A pothole is included when 2 or more different people reported it, or one report has at least 60% confidence, and it hasn't been in a summary in the last 14 days.

### 8.1 Create a Resend account and key

1. Go to https://resend.com/signup and sign up. **Remember the email address you sign up with**: without your own domain, Resend only delivers to that address.
2. **API Keys → Create API Key**, permission **Sending access**. Copy the key (`re_...`).
3. Add to `webapp/server/.env`:

   ```
   RESEND_API_KEY=re_...
   NOTIFY_TEST_INBOX=the-email-you-signed-up-to-resend-with
   NOTIFY_LIVE=false
   ```

4. Generate a secret for the `/jobs/digest` endpoint and add it as `DIGEST_SECRET=`:

   ```bash
   python -c "import secrets; print(secrets.token_urlsafe(32))"
   ```

### 8.2 Send a test summary

Test mode (`NOTIFY_LIVE=false`, the default) sends **every** authority's summary to `NOTIFY_TEST_INBOX` and does not mark potholes as notified, so real authorities never see test runs.

```bash
python webapp/scripts/run_digest.py --dry-run             # what would be sent (sends nothing)
python webapp/scripts/run_digest.py --preview digest.html # write the email to a file and open it in a browser
python webapp/scripts/run_digest.py                       # send to your test inbox
```

Running it a second time on the same day sends nothing new. The API doesn't need to be running.

### 8.3 Send it every day automatically (Windows Task Scheduler)

1. Open **Task Scheduler** → **Create Basic Task…**, name it `RoadVision digest`.
2. **Trigger:** Daily, 09:00.
3. **Action:** Start a program.
   - **Program/script:** the full path to your Python, e.g. `F:\Web_Projects\RoadVision_BD\.venv\Scripts\python.exe` (find yours with `where python`).
   - **Add arguments:** `webapp\scripts\run_digest.py`
   - **Start in:** `F:\Web_Projects\RoadVision_BD`
4. Finish. Your computer must be on at that time; right-click the task → **Run** to try it now.

If the API is running elsewhere later, a scheduler can instead call `POST /jobs/digest` with the header `X-Digest-Secret: <DIGEST_SECRET>` (add `?dry_run=true` to test).

### 8.4 Before emailing real authorities

Do **all** of these first:

1. **Verify every contact by hand** on the authority's official website (`.gov.bd`). Never guess an address. Fill in `webapp/db/seed/authority_contacts.csv`, one row per authority:

   | Column | Example |
   |---|---|
   | `authority_code` | `cc:dhaka-south` (see `code` in the `authorities` table, or `urban_authority_areas.csv`) |
   | `email` | the address published on the official site |
   | `website` | the official site |
   | `phone` | optional |
   | `verified_source` | the exact page where you found the address |
   | `verified_on` | the date you checked, e.g. `2026-12-02` |
   | `notify_enabled` | `yes` only when you're ready for that authority to receive emails |

   Then apply it: `python webapp/scripts/import_boundaries.py --contacts-only`. An authority gets emails only if its row has an email, a `verified_on` date **and** `notify_enabled = yes`.
2. **Delete test reports** (for example the Motijheel sample from Sprint 2), so no authority is told about a test pothole.
3. **Check the city corporation boundaries** in `urban_authority_areas.csv` (rows marked `partial`).
4. **Verify a sending domain** in Resend (**Domains → Add Domain**, add the DNS records it shows, wait for *Verified*), then set `NOTIFY_FROM=RoadVision BD <reports@your-domain>` and `NOTIFY_REPLY_TO=` an inbox you read. `onboarding@resend.dev` cannot send to other people.
5. Set `SITE_URL` to the address authorities can open. `http://localhost:3000` only works on your computer, so links in real emails need the site to be online (`webapp/deploy/README.md`).
6. Only then set `NOTIFY_LIVE=true`, and run `--dry-run` once to see exactly who would receive what.

**Free plan:** 3,000 emails per month and 100 per day; one email per authority per day stays far below that.

---

## 9. Videos, limits and admins *(Sprint 7)*

### 9.1 Video reports

People can record or upload a video (up to **60 seconds** and **50 MB**) instead of a photo. The API:

1. reads the GPS position and time stored in the video (`ffprobe`), if the phone saved them;
2. takes one frame per second (at most 30, spread over the whole clip) with `ffmpeg`;
3. runs pothole detection on every frame and the full pipeline on the best one;
4. deletes the video. Only the six stage images of that frame are stored.

Install ffmpeg (section 2) and restart the API. `/health` then shows `"video": "ready"`. If ffmpeg isn't on PATH, set `FFMPEG_DIR` in `webapp/server/.env` to the folder holding `ffmpeg.exe` and `ffprobe.exe`. Without ffmpeg, photos still work and video uploads get a clear "video uploads are off" message.

### 9.2 Limits

| Limit | Default | Setting in `webapp/server/.env` |
|---|---|---|
| Photo size | 10 MB | `MAX_IMAGE_MB` |
| Video size | 50 MB | `MAX_VIDEO_MB` (if raised, also raise `proxyClientMaxBodySize` in `webapp/web/next.config.ts`) |
| Video length | 60 s | `MAX_VIDEO_SECONDS` |
| Reports per person per day | 20 | `DAILY_REPORT_LIMIT` |

The daily count resets at midnight Bangladesh time. Failed reports (server errors) don't count. The report page shows how many reports are left today.

### 9.3 Admins: rejecting reports

An admin sees a **Moderation** panel at the bottom of every report page. **Reject report** hides the report everywhere and deletes its images from Cloudinary. If it was the only report of its pothole, the pothole disappears from the map too. Use it for test photos, photos that aren't of a road, or abuse.

```bash
python webapp/scripts/make_admin.py you@example.com            # sign in to the website once first
python webapp/scripts/make_admin.py --list
python webapp/scripts/make_admin.py you@example.com --remove
```

Reload the website after changing admins.

### 9.4 Logs

The API writes one line per request and per report, with `key=value` fields:

```
2026-12-02 16:32:50 INFO roadvision.report: video scanned report_id=5e48... frames=30 best_frame_s=16.0 best_conf=0.897
2026-12-02 16:35:51 INFO roadvision.request: request method=POST path=/reports/5355.../reject status=200 ms=3287 rid=ac7185efc055
```

Every response carries an `X-Request-ID` header matching `rid=` in the log. `LOG_FORMAT=json` writes one JSON object per line instead. Logs never contain tokens, passwords or email addresses.

### 9.5 Checking free-plan usage

```bash
python webapp/scripts/usage.py
```

It shows Cloudinary credits and storage, the database size (free plan: 500 MB), report counts and emails sent today and this month (Resend free plan: 100 a day, 3,000 a month). Lines over 80% are flagged. Compare with the dashboards now and then: **Cloudinary → Dashboard → Usage**, **Supabase → Project → Reports**.

New Cloudinary accounts come with demo images (`samples/`, `media/`). You can delete them in **Media Library** to free space; RoadVision only uses the `roadvision/` folder.

---

## 10. Beta test, Bangla and the installable app *(Sprint 8)*

**Running a test with real people:** follow [BETA.md](BETA.md). Most important: Supabase's built-in email only reaches your own team, so turn on Google sign-in (6.4 step 6) or your own email sender before inviting anyone.

**Bangla:** the **বাংলা / English** button in the header switches every screen. The choice is remembered on the device; on a first visit the site follows the phone's language. All text lives in `webapp/web/lib/i18n.ts` (English and Bangla side by side; TypeScript refuses to build if a Bangla line is missing). Messages that come from the API are still English.

**Installable app (PWA):** phones can add the site to the home screen (**Install app** in the footer, or the browser menu). Pieces: `app/manifest.ts`, the icons in `public/icons/` and `app/icon.png` / `app/apple-icon.png`, and `public/sw.js`, which only shows `/offline` when there's no connection (it never caches pages, data or images). Installing needs HTTPS, so test it through the tunnel. After changing `sw.js`, phones pick it up on their next visit.

**Production build without breaking `npm run dev`:** a normal `npm run build` writes into the same `.next` folder as the dev server and breaks it. Build into a separate folder instead:

```powershell
$env:NEXT_DIST_DIR = ".next-prod"; npm run build
$env:NEXT_DIST_DIR = ".next-prod"; npm start
```

**Privacy and deleting data:** `/privacy` explains what is stored and shown (keep it in step with the code). People can delete a report (**Delete this report** on its page) or their whole account and all reports (**My reports → Delete my account**); both also delete the images from Cloudinary.

**Feedback:** the **Feedback** button in the footer works without signing in. Read it with `python webapp/scripts/feedback.py` (BETA.md section 4).

---

## 11. Where every key goes

| Name | Secret? | `webapp/server/.env` | `webapp/web/.env.local` | Sprint |
|---|---|---|---|---|
| `WEB_ORIGIN` | no | ✓ (default `http://localhost:3000`) | | 0 |
| `API_URL` | no | | ✓ (where `/api` is forwarded; default `http://127.0.0.1:7860`) | 3 |
| `SUPABASE_URL` | no | ✓ | | 1 |
| `SUPABASE_SECRET_KEY` | **yes** | ✓ | | 1 |
| `SUPABASE_JWKS_URL` | no | ✓ | | 2 |
| `DATABASE_URL` | **yes** | ✓ | | 1 |
| `NEXT_PUBLIC_SUPABASE_URL` | no | | ✓ | 3 |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | no* | | ✓ | 3 |
| `NEXT_PUBLIC_AUTH_GOOGLE` | no | | ✓ (`true` shows the Google button) | 3 |
| `CLOUDINARY_URL` | **yes** | ✓ | | 2 |
| `CLOUDINARY_FOLDER` | no | ✓ (default `roadvision`) | | 2 |
| `STORAGE` | no | ✓ (`memory` = no Cloudinary, for testing) | | 2 |
| `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME` | no | | ✓ | 4 |
| `RESEND_API_KEY` | **yes** | ✓ | | 6 |
| `DIGEST_SECRET` | **yes** | ✓ | | 6 |
| `NOTIFY_LIVE` | no | ✓ | | 6 |
| `NOTIFY_TEST_INBOX` | no | ✓ | | 6 |
| `NOTIFY_FROM` | no | ✓ (default `onboarding@resend.dev`) | | 6 |
| `NOTIFY_REPLY_TO` | no | ✓ | | 6 |
| `SITE_URL` | no | ✓ (links in emails; default `http://localhost:3000`) | | 6 |
| `MAX_IMAGE_MB`, `MAX_VIDEO_MB`, `MAX_VIDEO_SECONDS`, `DAILY_REPORT_LIMIT` | no | ✓ (defaults 10, 50, 60, 20) | | 7 |
| `FFMPEG_DIR` | no | ✓ (only if ffmpeg isn't on PATH) | | 7 |
| `LOG_FORMAT`, `LOG_LEVEL` | no | ✓ (`text` or `json`; `INFO`) | | 7 |
| `NEXT_DIST_DIR` | no | | set in the terminal, not a file: `.next-prod` for a production build next to `npm run dev` (10) | 8 |

\* The publishable key is designed to be public. Database security rules (RLS, Sprint 1) decide what it can read.

Keep a private copy of every value in a password manager. The services show several of them only once.

---

## 12. Check that Sprint 0 is done

- [ ] `python webapp/run_api.py` starts, and http://localhost:7860/health shows `"model": "ready"`.
- [ ] `npm run dev` in `webapp/web` starts, and http://localhost:3000 shows the green **Processing server ready** badge.
- [ ] Stopping the API turns the badge red ("unreachable, retrying"), and starting it again turns it green without reloading the page.
- [ ] The desktop app still starts with `python desktop/main.py`.

---

## 13. Troubleshooting

| Problem | Likely cause and fix |
|---|---|
| `ModuleNotFoundError: No module named 'fastapi'` (or `uvicorn`) | The virtual environment isn't active, or step 3.1 was skipped. Activate it and run `pip install -r webapp/server/requirements.txt`. |
| `ModuleNotFoundError: No module named 'detection'` | Start the API with `python webapp/run_api.py`, not by running `webapp/server/app/main.py` directly. |
| `/health` shows `"model": "error"` | The `error` field says why. It's usually a missing `models/best.pt` or an Ultralytics version problem (`pip install -U "ultralytics>=8.4.0"`). |
| `[Errno 10048]` / `address already in use` | Something else uses port 7860, often an API you started earlier. Close it, or use `--port 8000` and set `NEXT_PUBLIC_API_URL=http://localhost:8000` in `webapp/web/.env.local`. |
| Badge says "unreachable", and the browser console shows a **CORS** error | The website's address isn't in `WEB_ORIGIN` in `webapp/server/.env`. The default `http://localhost:3000` covers normal use. Restart the API after editing. |
| Badge says "unreachable" with no CORS error | The API isn't running, or `NEXT_PUBLIC_API_URL` in `webapp/web/.env.local` is wrong. Restart `npm run dev` after editing `.env.local`. |
| Sign-in page says "Sign-in isn't set up" | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or the URL) is missing in `webapp/web/.env.local`. Add it and restart `npm run dev`. |
| The sign-in link opens a page that says "Signing you in…" forever, or lands on the wrong site | The link's address isn't in **Redirect URLs** (6.4), or it opened in a different browser. Use the 6-digit code instead. |
| Digest fails with `Resend rejected the email (403)` and "only send testing emails to your own email address" | Without a verified domain, Resend only delivers to your Resend account's email. Set `NOTIFY_TEST_INBOX` to exactly that address. |
| `/health` shows `"video": "ffmpeg not found"` | Install ffmpeg (section 2) and restart the API, or set `FFMPEG_DIR` (9.1). |
| A video upload fails at about 10 MB, or after 30 seconds, with "socket hang up" in the `npm run dev` window | `proxyClientMaxBodySize` is missing from `webapp/web/next.config.ts`. It must be above `MAX_VIDEO_MB`. Restart `npm run dev` after changing it. |
| "You've sent 20 reports today" | The daily limit (9.2). It resets at midnight Bangladesh time; raise `DAILY_REPORT_LIMIT` for testing. |
| Testers never receive the sign-in email | Supabase's built-in sender only emails your own team. Turn on Google sign-in or your own SMTP (BETA.md 1.1). |
| **Install app** doesn't appear | Installing needs HTTPS: open the site through the tunnel, not `http://<PC-IP>:3000`. On iPhone use Safari → Share → Add to Home Screen. |
| `npm run dev` breaks after a build (`Jest worker encountered … child process exceptions`) | The build overwrote the dev server's `.next` folder. Stop `npm run dev`, delete `webapp/web/.next`, start it again. Next time build with `NEXT_DIST_DIR=.next-prod` (10). |
| "Too many emails were sent recently" | Supabase's built-in email sender allows only a few emails per hour. Wait, or set up SMTP (6.4). |
| Location is blocked on the phone | The page isn't on HTTPS. Open it through the tunnel address (section 5), not `http://<PC-IP>:3000`. |
| `npm run dev` shows `EPERM: operation not permitted, rename ... .next\dev\...` | Windows briefly locked a file (often antivirus scanning). Next.js retries and the page loads after a refresh. If it keeps happening, exclude `webapp/web/.next` from real-time scanning. |
| `npm run dev` says port 3000 is in use | Next.js picks 3001 instead. Add `http://localhost:3001` to `WEB_ORIGIN`, or close the other program. |
| Supabase connection times out | You used the Direct connection string. Use the **Session pooler** string (6.2). |
| Your connection string uses port `6543` and ends with `?pgbouncer=true` | That's the **Transaction pooler** string. It works too; the scripts ignore `pgbouncer=true` automatically. |
| `password authentication failed` or a strange "invalid dsn" error | The database password is wrong, or contains characters such as `@ : / ? #` that must be URL-encoded in `DATABASE_URL` (`@` → `%40`, `#` → `%23`, `/` → `%2F`). Or reset the password in **Project Settings → Database** to one with only letters and digits. |
| `migrate.py` fails with `type "geography" does not exist` | PostGIS isn't available. Turn it on in **Database → Extensions** (6.3) and run `migrate.py` again. |
| Tests are all **skipped** | `DATABASE_URL` is missing, or `migrate.py` / `import_boundaries.py` haven't run yet. The skip message says which. |
| Supabase says the project is paused | Free projects pause after 7 days without activity. Restore it from the dashboard. |
| PowerShell: "running scripts is disabled" | `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` |

---

## 14. Keeping secrets safe

- Real keys only go in `webapp/server/.env` and `webapp/web/.env.local`. Both are ignored by git; only the `.env.example` templates are committed.
- Before every commit, check `git status` for any `.env` file.
- Only variables starting with `NEXT_PUBLIC_` reach the browser. Never give a secret that prefix.
- If a secret leaks (committed, pasted in a chat, shown in a screenshot), **rotate it right away** in that service's dashboard and update your `.env` file. Deleting the commit isn't enough, because the key stays in git history.
