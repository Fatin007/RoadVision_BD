"""Location logic in the database: Bangladesh check, authority lookup, the 20 ft radius,
pothole clustering, area search and row-level security.

Needs a migrated, imported database (see webapp/docs/SETUP.md). Every test is rolled back.
"""

import psycopg
import pytest

MOTIJHEEL = (23.7330, 90.4172)  # Shapla Chattar, Dhaka South

AUTHORITY_CASES = [
    # (label, lat, lng, expected authority code or upazila name)
    ("Motijheel", 23.7330, 90.4172, "cc:dhaka-south"),
    ("Dhanmondi 27", 23.7561, 90.3739, "cc:dhaka-south"),
    ("Gulshan 2", 23.7925, 90.4078, "cc:dhaka-north"),
    ("Uttara sector 7", 23.8740, 90.3970, "cc:dhaka-north"),
    ("Chattogram GEC", 22.3590, 91.8213, "cc:chattogram"),
    ("Rajshahi Shaheb Bazar", 24.3667, 88.6000, "cc:rajshahi"),
    ("Khulna Shibbari", 22.8160, 89.5500, "cc:khulna"),
    ("Gazipur Chowrasta", 24.0000, 90.4200, "cc:gazipur"),
    ("Narayanganj Chashara", 23.6238, 90.5000, "cc:narayanganj"),
    ("Savar bazar", 23.8583, 90.2667, "Savar Upazila"),
    ("Sreemangal town", 24.3065, 91.7296, "Sreemangal Upazila"),
]


def add_report(db, lat, lng, metres=0.0, bearing_deg=0.0, status="done", confidence=0.8):
    """Insert a report `metres` away from (lat, lng) in direction `bearing_deg`; return its id."""
    return db.execute(
        """
        insert into reports (location, location_source, media_type, status, max_confidence)
        values (ST_Project(ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, %s, radians(%s)),
                'device', 'image', %s, %s)
        returning id
        """,
        (lng, lat, metres, bearing_deg, status, confidence),
    ).fetchone()[0]


def free_spot(db, near=MOTIJHEEL):
    """A point 50-150 m from `near` with no existing pothole within 20 m, so tests don't
    depend on an empty database (real reports may exist at the test locations)."""
    for _ in range(50):
        lat, lng = db.execute(
            """select ST_Y(g::geometry), ST_X(g::geometry) from (
                 select ST_Project(ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography,
                                   50 + random() * 100, random() * 2 * pi()) as g) x""",
            (near[1], near[0]),
        ).fetchone()
        busy = db.execute(
            "select exists (select 1 from potholes where ST_DWithin(location, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 20))",
            (lng, lat),
        ).fetchone()[0]
        if not busy:
            return lat, lng
    raise AssertionError("no free test spot found")


# --- Bangladesh check ------------------------------------------------------------

@pytest.mark.parametrize("lat,lng,expected", [
    (23.8103, 90.4125, True),    # Dhaka
    (22.5726, 88.3639, False),   # Kolkata, India
    (19.5000, 90.0000, False),   # Bay of Bengal
])
def test_in_bangladesh(db, lat, lng, expected):
    assert db.execute("select in_bangladesh(%s, %s)", (lat, lng)).fetchone()[0] is expected


# --- Authority lookup --------------------------------------------------------------

@pytest.mark.parametrize("label,lat,lng,expected", AUTHORITY_CASES, ids=[c[0] for c in AUTHORITY_CASES])
def test_authority_for_point(db, label, lat, lng, expected):
    row = db.execute("select code, name, kind from authority_for_point(%s, %s)", (lat, lng)).fetchone()
    assert row is not None, f"no authority for {label}"
    code, name, kind = row
    if expected.startswith(("cc:", "cb:")):
        assert code == expected
    else:
        assert (name, kind) == (expected, "upazila_lged")


def test_every_city_corporation_exists(db):
    count = db.execute("select count(*) from authorities where kind = 'city_corporation'").fetchone()[0]
    assert count == 12


def test_every_upazila_has_a_district(db):
    orphans = db.execute(
        "select count(*) from admin_areas where level <> 'country' and parent_id is null").fetchone()[0]
    assert orphans == 0


# --- 20 ft radius --------------------------------------------------------------------

def test_reports_near_uses_20_ft_radius(db):
    lat, lng = free_spot(db)
    at_point = add_report(db, lat, lng)
    at_5m = add_report(db, lat, lng, metres=5, bearing_deg=90)
    at_8m = add_report(db, lat, lng, metres=8, bearing_deg=270)
    hidden = add_report(db, lat, lng, metres=1, status="processing")

    ids = {r[0] for r in db.execute("select id from reports_near(%s, %s)", (lat, lng))}
    assert at_point in ids and at_5m in ids
    assert at_8m not in ids
    assert hidden not in ids


# --- Clustering ------------------------------------------------------------------------

def test_cluster_report_groups_within_6_1_m(db):
    lat, lng = free_spot(db)
    first = add_report(db, lat, lng, confidence=0.5)
    near = add_report(db, lat, lng, metres=5, bearing_deg=0, confidence=0.9)
    far = add_report(db, lat, lng, metres=8, bearing_deg=180)

    a = db.execute("select cluster_report(%s)", (first,)).fetchone()[0]
    assert db.execute("select cluster_report(%s)", (near,)).fetchone()[0] == a
    b = db.execute("select cluster_report(%s)", (far,)).fetchone()[0]
    assert b != a

    count, conf, authority = db.execute(
        """select p.report_count, p.max_confidence, a.code
           from potholes p join authorities a on a.id = p.authority_id where p.id = %s""", (a,)
    ).fetchone()
    assert count == 2
    assert conf == pytest.approx(0.9)
    assert authority == "cc:dhaka-south"

    # Running it again for the same report changes nothing.
    assert db.execute("select cluster_report(%s)", (near,)).fetchone()[0] == a
    assert db.execute("select report_count from potholes where id = %s", (a,)).fetchone()[0] == 2


def test_potholes_in_area_and_bbox(db):
    lat, lng = free_spot(db)
    pid = db.execute("select cluster_report(%s)", (add_report(db, lat, lng),)).fetchone()[0]
    dscc = db.execute("select id from authorities where code = 'cc:dhaka-south'").fetchone()[0]
    dncc = db.execute("select id from authorities where code = 'cc:dhaka-north'").fetchone()[0]

    in_south = {r[0] for r in db.execute("select id from potholes_in_area('authority', %s)", (dscc,))}
    in_north = {r[0] for r in db.execute("select id from potholes_in_area('authority', %s)", (dncc,))}
    assert pid in in_south and pid not in in_north

    in_box = {r[0] for r in db.execute(
        "select id from potholes_in_bbox(%s, %s, %s, %s)", (lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01))}
    assert pid in in_box


# --- Area search ------------------------------------------------------------------------

@pytest.mark.parametrize("query,area_type,name", [
    ("Dhaka South", "authority", "Dhaka South City Corporation"),
    ("ঢাকা দক্ষিণ", "authority", "Dhaka South City Corporation"),
    ("Chittagong", "admin", "Chattogram"),       # old spelling finds the division
    ("Savar", "admin", "Savar"),
])
def test_search_areas(db, query, area_type, name):
    rows = db.execute("select area_type, name from search_areas(%s)", (query,)).fetchall()
    assert (area_type, name) in rows


def test_search_needs_two_characters(db):
    assert db.execute("select count(*) from search_areas('D')").fetchone()[0] == 0


def test_area_boundary_returns_outline(db):
    dscc = db.execute("select id from authorities where code = 'cc:dhaka-south'").fetchone()[0]
    name, geojson, west, south, east, north = db.execute(
        "select * from area_boundary('authority', %s)", (dscc,)).fetchone()
    assert name == "Dhaka South City Corporation"
    assert geojson["type"] in ("Polygon", "MultiPolygon")
    assert west < MOTIJHEEL[1] < east and south < MOTIJHEEL[0] < north


# --- Row-level security (what the browser can see) --------------------------------------

def test_browser_cannot_read_authority_emails(db):
    db.execute("set local role anon")
    db.execute("select id, name from authorities limit 1")  # public columns are fine
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with db.transaction():
            db.execute("select email from authorities limit 1")


def test_browser_sees_only_finished_reports(db):
    lat, lng = MOTIJHEEL
    done = add_report(db, lat, lng)
    processing = add_report(db, lat, lng, status="processing")
    db.execute("set local role anon")
    visible = {r[0] for r in db.execute("select id from reports where id in (%s, %s)", (done, processing))}
    assert visible == {done}


def test_browser_cannot_write(db):
    db.execute("set local role anon")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with db.transaction():
            db.execute("""insert into reports (location, location_source, media_type)
                          values (ST_MakePoint(90.4, 23.7)::geography, 'manual', 'image')""")


def test_browser_cannot_run_clustering(db):
    lat, lng = MOTIJHEEL
    rid = add_report(db, lat, lng)
    db.execute("set local role anon")
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with db.transaction():
            db.execute("select cluster_report(%s)", (rid,))


# --- Pothole page -----------------------------------------------------------------------

def test_pothole_detail_returns_location_and_authority(db):
    lat, lng = free_spot(db)
    pid = db.execute("select cluster_report(%s)", (add_report(db, lat, lng),)).fetchone()[0]
    row = db.execute(
        "select lat, lng, report_count, authority_name from pothole_detail(%s)", (pid,)).fetchone()
    assert row[0] == pytest.approx(lat, abs=1e-6) and row[1] == pytest.approx(lng, abs=1e-6)
    assert row[2] == 1 and row[3] == "Dhaka South City Corporation"
    assert db.execute("select count(*) from pothole_detail(-1)").fetchone()[0] == 0


def test_browser_can_use_map_functions(db):
    """Everything the map and pothole page call must work for the anonymous browser role."""
    lat, lng = free_spot(db)
    pid = db.execute("select cluster_report(%s)", (add_report(db, lat, lng),)).fetchone()[0]
    db.execute("set local role anon")
    assert db.execute("select count(*) from pothole_detail(%s)", (pid,)).fetchone()[0] == 1
    assert db.execute("select count(*) from reports_near(%s, %s)", (lat, lng)).fetchone()[0] >= 1
    assert db.execute("select count(*) from potholes_in_bbox(%s, %s, %s, %s)",
                      (lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01)).fetchone()[0] >= 1
    assert db.execute("select count(*) from search_areas('Dhaka')").fetchone()[0] > 0
    assert db.execute("select count(*) from area_boundary('admin', (select id from admin_areas where level = 'division' limit 1))").fetchone()[0] == 1


# --- Report pages ------------------------------------------------------------------------

def as_user(db, user_id):
    """Act as a signed-in browser user for the rest of the transaction."""
    db.execute("set local role authenticated")
    db.execute("select set_config('request.jwt.claims', %s, true)",
               ('{"sub": "%s", "role": "authenticated"}' % user_id,))


def test_report_detail_shows_finished_reports_to_everyone(db):
    lat, lng = free_spot(db)
    rid = add_report(db, lat, lng)
    db.execute("""insert into report_stages (report_id, stage, public_id, width, height)
                  values (%s, 'detected', 'test/detected', 640, 480)""", (rid,))
    db.execute("select cluster_report(%s)", (rid,))
    db.execute("set local role anon")
    status, is_mine, authority, stages = db.execute(
        "select status, is_mine, authority_name, stages from report_detail(%s)", (rid,)).fetchone()
    assert status == "done" and is_mine is False
    assert authority == "Dhaka South City Corporation"
    assert stages["detected"] == {"public_id": "test/detected", "width": 640, "height": 480}


def test_unfinished_reports_are_visible_only_to_their_owner(db):
    owner = db.execute("select id from auth.users order by created_at limit 1").fetchone()
    if owner is None:
        pytest.skip("no Supabase user exists yet (run webapp/scripts/dev_token.py once)")
    lat, lng = free_spot(db)
    rid = db.execute(
        """insert into reports (user_id, location, location_source, media_type, status, error)
           values (%s, ST_SetSRID(ST_MakePoint(%s, %s), 4326)::geography, 'device', 'image', 'failed', 'boom')
           returning id""", (owner[0], lng, lat)).fetchone()[0]

    db.execute("savepoint s")
    db.execute("set local role anon")
    assert db.execute("select count(*) from report_detail(%s)", (rid,)).fetchone()[0] == 0
    assert db.execute("select count(*) from my_reports()").fetchone()[0] == 0
    db.execute("rollback to savepoint s")

    as_user(db, owner[0])
    status, is_mine = db.execute("select status, is_mine from report_detail(%s)", (rid,)).fetchone()
    assert (status, is_mine) == ("failed", True)
    assert rid in {r[0] for r in db.execute("select id from my_reports()")}
