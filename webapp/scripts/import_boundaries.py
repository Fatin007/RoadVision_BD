"""Load Bangladesh boundaries and road authorities into the database.

    python webapp/scripts/import_boundaries.py              # download (once) and import
    python webapp/scripts/import_boundaries.py --refresh    # download the source files again

What it does:
  1. Downloads the official BBS boundaries (country, 8 divisions, 64 districts, 544 upazilas
     and metropolitan thanas) from geoBoundaries into webapp/db/data/ (git-ignored).
  2. Upserts them into admin_areas and links each area to its parent by location.
  3. Creates one 'upazila_lged' authority per upazila (the LGED Upazila Engineer).
  4. Builds city corporations and the Dhaka Cantonment Board from the areas listed in
     webapp/db/seed/urban_authority_areas.csv (approximate boundaries).
  5. Applies contact details from webapp/db/seed/authority_contacts.csv, if any
     (only this step: --contacts-only).

Safe to run again: rows are matched by stable keys, so ids (and anything referencing
them) stay the same.

Source: geoBoundaries gbOpen BGD (BBS / OCHA ROAP, 2020), licence CC BY 3.0 IGO.
"""

import argparse
import csv
import json
import sys
import urllib.request
from collections import OrderedDict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from webapp.server.app.settings import REPO_ROOT, connect  # noqa: E402

DATA_DIR = REPO_ROOT / "webapp" / "db" / "data"
SEED_DIR = REPO_ROOT / "webapp" / "db" / "seed"
API = "https://www.geoboundaries.org/api/current/gbOpen/BGD/{level}/"
USER_AGENT = "RoadVisionBD-boundary-import/0.1"

LEVELS = OrderedDict([("ADM0", "country"), ("ADM1", "division"), ("ADM2", "district"), ("ADM3", "upazila")])

# Spelling fixes and alternative names: (level, name in source) -> (name to store, alt names)
NAME_FIXES = {
    ("division", "Rajshani"): ("Rajshahi", []),
    ("division", "Chittagong"): ("Chattogram", ["Chittagong"]),
    ("division", "Barisal"): ("Barishal", ["Barisal"]),
    ("district", "Chittagong"): ("Chattogram", ["Chittagong"]),
    ("district", "Barisal"): ("Barishal", ["Barisal"]),
    ("district", "Comilla"): ("Cumilla", ["Comilla"]),
    ("district", "Bogra"): ("Bogura", ["Bogra"]),
    ("district", "Jessore"): ("Jashore", ["Jessore"]),
    ("district", "Brahamanbaria"): ("Brahmanbaria", ["Brahamanbaria"]),
    ("district", "Maulvibazar"): ("Moulvibazar", ["Maulvibazar"]),
    ("district", "Nawabganj"): ("Chapai Nawabganj", ["Nawabganj", "Chapainawabganj"]),
    ("district", "Jhalokati"): ("Jhalokati", ["Jhalakathi"]),
    ("district", "Netrakona"): ("Netrokona", ["Netrakona"]),
}
DIVISION_BN = {
    "Dhaka": "ঢাকা", "Chattogram": "চট্টগ্রাম", "Rajshahi": "রাজশাহী", "Khulna": "খুলনা",
    "Barishal": "বরিশাল", "Sylhet": "সিলেট", "Rangpur": "রংপুর", "Mymensingh": "ময়মনসিংহ",
}
COUNTRY_BN = "বাংলাদেশ"

# Turn any GeoJSON (multi)polygon into a valid MultiPolygon geography.
GEOM_SQL = "ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326)), 3))::geography"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=120) as resp:
        return resp.read()


def download(refresh: bool) -> dict:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    out = {}
    for code in LEVELS:
        path = DATA_DIR / f"geoBoundaries-BGD-{code}_simplified.geojson"
        if refresh or not path.exists():
            meta = json.loads(fetch(API.format(level=code)))
            print(f"Downloading {code} ({meta.get('admUnitCount')} areas) ...", flush=True)
            path.write_bytes(fetch(meta["simplifiedGeometryGeoJSON"]))
        out[code] = json.loads(path.read_text(encoding="utf-8"))["features"]
    return out


def import_admin_areas(conn, layers: dict) -> None:
    for code, level in LEVELS.items():
        rows = 0
        for f in layers[code]:
            p = f["properties"]
            name, alts = NAME_FIXES.get((level, p["shapeName"]), (p["shapeName"], []))
            if level == "country":
                name, name_bn = "Bangladesh", COUNTRY_BN
            else:
                name_bn = DIVISION_BN.get(name) if level == "division" else None
            conn.execute(
                f"""
                insert into admin_areas (source_id, level, name, name_bn, alt_names, boundary)
                values (%s, %s, %s, %s, %s, {GEOM_SQL})
                on conflict (source_id) do update
                  set level = excluded.level, name = excluded.name,
                      name_bn = coalesce(excluded.name_bn, admin_areas.name_bn),
                      alt_names = excluded.alt_names, boundary = excluded.boundary
                """,
                (p["shapeID"], level, name, name_bn, alts, json.dumps(f["geometry"])),
            )
            rows += 1
        print(f"  {level:9s} {rows}")

    # Parent = the next level up that contains a point inside the area (nearest as fallback).
    for child, parent in (("division", "country"), ("district", "division"), ("upazila", "district")):
        conn.execute(
            """
            update admin_areas c
            set parent_id = coalesce(
              (select p.id from admin_areas p
               where p.level = %(parent)s
                 and ST_Covers(p.boundary, ST_PointOnSurface(c.boundary::geometry)::geography)
               limit 1),
              (select p.id from admin_areas p
               where p.level = %(parent)s
               order by p.boundary <-> ST_PointOnSurface(c.boundary::geometry)::geography
               limit 1))
            where c.level = %(child)s
            """,
            {"parent": parent, "child": child},
        )


def import_upazila_authorities(conn) -> None:
    n = conn.execute(
        """
        insert into authorities (code, name, kind, priority, boundary, boundary_quality, area_id, district_id)
        select 'upazila:' || u.source_id, u.name || ' Upazila', 'upazila_lged', 3, u.boundary,
               'official', u.id, u.parent_id
        from admin_areas u
        where u.level = 'upazila'
        on conflict (code) do update
          set name = excluded.name, boundary = excluded.boundary,
              area_id = excluded.area_id, district_id = excluded.district_id
        """
    ).rowcount
    print(f"  upazila authorities {n}")


def read_urban_csv() -> "OrderedDict[str, dict]":
    groups = OrderedDict()
    with open(SEED_DIR / "urban_authority_areas.csv", encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            g = groups.setdefault(row["authority_code"], {
                "name": row["authority"], "name_bn": row["authority_bn"] or None,
                "kind": row["kind"], "areas": [],
            })
            g["areas"].append((row["district"], row["area"]))
    return groups


def import_urban_authorities(conn) -> None:
    groups = read_urban_csv()
    missing = []
    for code, g in groups.items():
        ids = []
        for district, area in g["areas"]:
            row = conn.execute(
                """
                select u.id from admin_areas u join admin_areas d on d.id = u.parent_id
                where u.level = 'upazila' and lower(u.name) = lower(%s)
                  and (lower(d.name) = lower(%s) or lower(%s) = any (select lower(x) from unnest(d.alt_names) x))
                """,
                (area, district, district),
            ).fetchall()
            if len(row) != 1:
                missing.append(f"{code}: '{area}' in district '{district}' ({len(row)} matches)")
            else:
                ids.append(row[0][0])
        if not ids:
            continue
        priority = 1
        conn.execute(
            """
            insert into authorities (code, name, name_bn, kind, priority, boundary, boundary_quality, district_id)
            select %(code)s, %(name)s, %(name_bn)s, %(kind)s, %(priority)s,
                   ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(u.boundary::geometry)), 3))::geography,
                   'approximate',
                   (select parent_id from admin_areas where id = %(first)s)
            from admin_areas u where u.id = any(%(ids)s)
            on conflict (code) do update
              set name = excluded.name, name_bn = excluded.name_bn, kind = excluded.kind,
                  priority = excluded.priority, boundary = excluded.boundary,
                  boundary_quality = excluded.boundary_quality, district_id = excluded.district_id
            """,
            {"code": code, "name": g["name"], "name_bn": g["name_bn"], "kind": g["kind"],
             "priority": priority, "ids": ids, "first": ids[0]},
        )
        print(f"  {g['name']:36s} from {len(ids)} area(s)")

    stale = conn.execute(
        "select code from authorities where code !~ '^upazila:' and not (code = any(%s))",
        (list(groups),),
    ).fetchall()
    for (code,) in stale:
        print(f"  note: authority {code} is no longer in the CSV; delete it by hand if it is unused")
    if missing:
        raise SystemExit("These rows in urban_authority_areas.csv match no single upazila:\n  "
                         + "\n  ".join(missing))


def apply_contacts(conn) -> None:
    """Contact details from authority_contacts.csv.

    Emails go to an authority only when its row has an email, a verified_on date AND
    notify_enabled = yes. Rows missing any of these are switched off.
    """
    path = SEED_DIR / "authority_contacts.csv"
    if not path.exists():
        return
    applied = enabled = 0
    with open(path, encoding="utf-8", newline="") as fh:
        for row in csv.DictReader(fh):
            code = (row.get("authority_code") or "").strip()
            if not code:
                continue
            email = (row.get("email") or "").strip()
            verified = (row.get("verified_on") or "").strip()
            on = (row.get("notify_enabled") or "").strip().lower() in ("yes", "true", "1")
            if on and not (email and verified):
                print(f"  note: {code} has notify_enabled but no email or verified_on; keeping it off")
            notify = on and bool(email) and bool(verified)
            updated = conn.execute(
                """
                update authorities
                set email = nullif(%s, ''), website = coalesce(nullif(%s, ''), website), notify_enabled = %s
                where code = %s
                """,
                (email, (row.get("website") or "").strip(), notify, code),
            ).rowcount
            if not updated:
                print(f"  note: contact for unknown authority {code}")
            applied += updated
            enabled += int(bool(updated) and notify)
    print(f"  contacts applied {applied}, email summaries switched on for {enabled}")


def main():
    parser = argparse.ArgumentParser(description="Import Bangladesh boundaries and authorities.")
    parser.add_argument("--refresh", action="store_true", help="download the boundary files again")
    parser.add_argument("--contacts-only", action="store_true",
                        help="only apply db/seed/authority_contacts.csv (fast)")
    args = parser.parse_args()

    if args.contacts_only:
        with connect() as conn:
            apply_contacts(conn)
        return

    layers = download(args.refresh)
    with connect() as conn:
        exists = conn.execute("select to_regclass('public.admin_areas') is not null").fetchone()[0]
        if not exists:
            raise SystemExit("Tables are missing. Run: python webapp/scripts/migrate.py")
        conn.execute("set search_path = public, extensions")
        with conn.transaction():
            print("Admin areas:")
            import_admin_areas(conn, layers)
            print("Authorities:")
            import_upazila_authorities(conn)
            import_urban_authorities(conn)
            apply_contacts(conn)
        totals = conn.execute(
            "select kind, count(*) from authorities group by kind order by kind").fetchall()
        print("Done. Authorities by kind: " + ", ".join(f"{k} {c}" for k, c in totals))


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as exc:  # e.g. DATABASE_URL missing
        sys.exit(str(exc))
