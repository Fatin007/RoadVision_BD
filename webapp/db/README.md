# Database

| Path | What it is |
|---|---|
| [migrations/](migrations/) | SQL files applied in order by `python webapp/scripts/migrate.py` (`001` schema, `002` per-report detection details, `003` pothole details for the pothole page, `004` report page and My reports, `005` authority page summary, `006` video fields, admins, rejecting reports and the daily limit, `007` beta tester feedback). Never edit a migration that has already been applied; add a new numbered file instead. |
| [seed/urban_authority_areas.csv](seed/urban_authority_areas.csv) | Which BBS areas (thanas / upazilas) make up each city corporation and the Dhaka Cantonment Board. |
| [seed/authority_contacts.csv](seed/authority_contacts.csv) | Hand-verified contact details for authorities, and whether each may receive emails (`notify_enabled`). Apply with `import_boundaries.py --contacts-only`. See `docs/SETUP.md` section 8.4. |
| `data/` | Downloaded boundary files. Git-ignored; re-created by `import_boundaries.py`. |

## Tables

| Table | Holds | Browser can read |
|---|---|---|
| `admin_areas` | Country, 8 divisions, 64 districts, 544 upazilas and metropolitan thanas, with boundaries | yes |
| `authorities` | Who is responsible for roads: 12 city corporations, Dhaka Cantonment Board, and the LGED office of each upazila | yes, except `email` and `notify_enabled` |
| `potholes` | One row per pothole location; groups all reports within 6.1 m (20 ft) | yes |
| `reports` | One row per uploaded photo or video: location and its source, status, detections (box, confidence, mask share per pothole), image size, processing time, model | finished ones, and your own |
| `report_stages` | Cloudinary ids of the six pipeline images per report | when the report is visible |
| `notifications` | Emails sent to authorities | no |

Only the API (Supabase secret key) can write. The functions the website calls are listed at the top of [migrations/001_init.sql](migrations/001_init.sql).

## Where the boundaries come from

**Administrative areas:** [geoBoundaries](https://www.geoboundaries.org) gbOpen BGD, levels ADM0–ADM3, simplified geometry. The original source is the Bangladesh Bureau of Statistics (BBS) and OCHA ROAP, 2020. Licence: **CC BY 3.0 IGO**, so the app must credit "geoBoundaries / BBS / OCHA" wherever the map is shown.

Some source names are fixed on import (for example `Rajshani` → Rajshahi). Current official spellings are stored as the name, and older ones as `alt_names`, so both work in search (Chattogram / Chittagong, Barishal / Barisal, Cumilla / Comilla, Bogura / Bogra, Jashore / Jessore).

**City corporations: approximate.** OpenStreetMap has no city corporation boundaries for Bangladesh, so each one is built as the union of the BBS areas listed in `seed/urban_authority_areas.csv`:

- In Dhaka and Chattogram the BBS layer contains the metropolitan **thanas**, which follow the city closely. Thanas that were annexed in 2016 (Dakshinkhan, Uttar Khan, Turag, Demra) are marked `partial`.
- In the other ten cities, the city corporation is only **part** of a Sadar upazila. The whole upazila is used, so a point in that upazila's rural area is routed to the city corporation. These rows are marked `partial`.
- Dhaka **Cantonment** is its own authority (Dhaka Cantonment Board), not DNCC.

Every row should be checked against official ward maps before emails go to real authorities (Sprint 6). When official boundary files are available, they can replace the CSV approach.

**Upazila authorities:** every BBS upazila gets an `upazila_lged` authority (the LGED Upazila Engineer). It is used wherever no city corporation or cantonment covers a point. **Pourashavas** (municipalities) and **RHD** (national highways) aren't included yet.

## How a point is matched to an authority

`authority_for_point(lat, lng)` picks the covering authority with the lowest `priority` (1 city corporation / cantonment, 2 pourashava, 3 upazila), and the smallest area on a tie. If simplified boundaries leave a small gap, it falls back to the nearest authority within 2 km.
