"""The commune and département screens and the search (lacarte.api.areas): GET
/api/area/cameras, /api/area/history and /api/search, in `live` mode, on the La Défense
build with game tables of the tests' own — a fictitious city of two arrondissements
(99101, 99102 of 99100), a fictitious commune (98001) and a fourth one without camera —:
their shapes, the effective state of each row (the same as GET /api/camera), paging, and
their privacy first (no unsigned author, no uuid, no hidden camera). Fictitious accounts."""

import json
import os
import re
import threading
import time
import uuid
import zlib
from pathlib import Path

import psycopg
import pytest
import sessions
import shapely
from fastapi.testclient import TestClient
from sessions import headers
from shapely import box
from test_api_app import TODAY

from lacarte import participation, regions
from lacarte.api import app as api
from lacarte.api import areas, gametables, kept, leaderboard, live, state
from lacarte_jeu import points, rules

KINDS = rules.game()["rarity"]["kinds"]["values"]
CLASSES = rules.game()["rarity"]["owner_classes"]["values"]
UNITS = {"99101": "Villetest 1er Arrondissement", "99102": "Villetest 2e Arrondissement",
         "98001": "Écluse-sur-Témoin", "98002": "Hameau Vide"}  # fmt: skip
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
TIME = re.compile(r"\d{2}:\d{2}")
ROW_KEYS = {"camera", "name", "kind", "surveyed", "street", "day", "rarity", "added", "position"}
TODO_KEYS = {"camera", "name", "kind", "surveyed", "street", "task", "points", "position"}


def write_tables(d, conn):
    """jeu/ for the database's build: its cameras split in three units by longitude (two
    arrondissements of one city, then a commune), a fourth unit without camera in the
    south-west corner; every pair common, domes rare, nothing unique."""
    build, *ll = conn.execute(
        "SELECT build_id, ST_XMin(bounds), ST_YMin(bounds), ST_XMax(bounds), ST_YMax(bounds)"
        " FROM meta").fetchone()  # fmt: skip
    (xmin, xmax), (ymin, ymax) = live.TO_M.transform([ll[0], ll[2]], [ll[1], ll[3]])
    rows = conn.execute(
        "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras ORDER BY ST_X(geom), camera_id"
    ).fetchall()
    xs = [r[1] for r in rows]
    cut = [xmin - 1000, xs[len(xs) // 3], xs[2 * len(xs) // 3], xmax + 1000]
    codes = ["99101", "99102", "98001"]
    by: dict[str, list[str]] = {}
    for cam, x, _ in rows:
        i = max(j for j in range(3) if x >= cut[j])
        by.setdefault(codes[i], []).append(cam)
    empty = box(xmin + 20, ymin + 20, xmin + 60, ymin + 60)
    assert not any(empty.buffer(200).covers(shapely.Point(x, y)) for _, x, y in rows)
    shapes = [("98002", empty)] + [
        (code, box(cut[i], ymin - 1000, cut[i + 1], ymax + 1000)) for i, code in enumerate(codes)
    ]
    index, blobs, offset = [], [], 0
    for code, shape in shapes:
        blob = zlib.compress(shapely.to_wkb(shape))
        index.append([code, *(int(v) for v in shape.bounds), offset, len(blob)])
        blobs.append(blob)
        offset += len(blob)
    d.mkdir(parents=True, exist_ok=True)
    (d / "units.wkb").write_bytes(b"".join(blobs))
    (d / "cameras.json").write_text(json.dumps({
        "version": 1, "build_id": build, "crs": 2154, "rescue_m": 100.0,
        "communes": {c: sorted(ids) for c, ids in by.items()}, "names": UNITS,
        "parent_names": {"99100": "Villetest"}, "index": index,
        "departements": {"98": "Haute-Témoin", "99": "Test-Saint-Denis"},
        "postcodes": {"98000": ["98001", "98002"], "99010": ["99101"],
                      "99020": ["99102"]}}))  # fmt: skip
    pairs = {k: dict.fromkeys(CLASSES, "rare" if k == "dome" else "common") for k in KINDS}
    (d / "tables.json").write_text(json.dumps({
        "version": 1, "build_id": build, "kinds": KINDS, "owner_classes": CLASSES,
        "pairs": pairs,
        "communes": {c: [0, 6 * len(ids), 0, [50] * len(KINDS)] for c, ids in by.items()},
        "parents": {"99101": "99100", "99102": "99100"}}))  # fmt: skip
    gametables.forget()
    return by


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn, tmp_path_factory):
    sessions.configure(pg_dsn)
    d = tmp_path_factory.mktemp("jeu") / "jeu"
    before = list(gametables.DIRS)
    gametables.DIRS[:] = [d]
    with psycopg.connect(pg_dsn) as conn:
        c_by = write_tables(d, conn)
    with TestClient(api.app) as c:
        c.jeu, c.by = d, c_by
        yield c
    gametables.DIRS[:] = before
    gametables.forget()


HIDDEN: list[str] = []  # the cameras a test hid (hide()), shown again after it
TEST_ACCOUNT = "artest"  # a test account of this module's own (accounts.test)


def hide(pg_dsn, cam_id):
    HIDDEN.append(cam_id)
    sql(pg_dsn, "INSERT INTO hidden_cameras (camera_id) VALUES (%s)", (cam_id,))


@pytest.fixture(autouse=True)
def fresh(pg_dsn, client):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions, live_fields CASCADE")
        conn.execute("UPDATE accounts SET daily_limit = NULL, history_pseudonym = false,"
                     " created_on = NULL")  # fmt: skip
        client.by = write_tables(client.jeu, conn)
    api.limits.hits.clear()
    yield
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM hidden_cameras WHERE camera_id = ANY(%s)", (HIDDEN,))
        conn.execute("DELETE FROM accounts WHERE pseudonym = %s", (TEST_ACCOUNT,))
    HIDDEN.clear()


@pytest.fixture(scope="module")
def build_id(pg_dsn, pg_loaded):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT build_id FROM meta").fetchone()[0]


def ok(r):
    assert r.status_code == 200, r.text
    assert r.headers["cache-control"] == "no-store"
    assert not UUID.search(r.text), "a uuid in the answer"
    return r.json()


def cams(client, **params):
    return ok(client.get("/api/area/cameras", params=params))


def hist(client, **params):
    return ok(client.get("/api/area/history", params=params))


def search(client, q, **params):
    return ok(client.get("/api/search", params={"q": q, **params}))


def camera(pg_dsn, cam_id):
    with psycopg.connect(pg_dsn) as conn:
        return live.camera(conn, cam_id)


def send(client, cam_id, build_id, kind, who="ana", **fields):
    uid = str(uuid.uuid4())
    body = {"kind": kind, "uuid": uid, "camera": cam_id, "build_id": build_id, "day": TODAY,
            "on_site": True, **fields}  # fmt: skip
    r = client.post("/api/contributions", json=body, headers=headers(who))
    assert r.status_code == 200, r.text
    return uid


def add(client, build_id, near: str, pg_dsn, who="ana", dx=9.0):
    cam = camera(pg_dsn, near)
    lon, lat = live.TO_LL.transform(cam.x + dx, cam.y + dx)
    uid = str(uuid.uuid4())
    r = client.post("/api/contributions", headers=headers(who), json={
        "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
        "lon": lon, "lat": lat, "placement": "free"})  # fmt: skip
    assert r.status_code == 200, r.text
    return uid, participation.added_id(uid)


def sql(pg_dsn, query, args=()):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        return conn.execute(query, args).fetchall() if "RETURNING" in query else (
            conn.execute(query, args))  # fmt: skip


def legacy(pg_dsn, cam_id, author_id, *, kind="verify", answer="present", day=TODAY,
           status="applied", on_site=True, published=False):  # fmt: skip
    """A row written directly (as the owner): an accepted legacy one, or a published one."""
    uid = str(uuid.uuid4())
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
            " build_id, author_id, day, answer, geom, payload, body_sha256, osm_tags, status,"
            " on_site, published_on, published_seq)"
            " SELECT %s, %s, c.camera_id, c.osm_type, c.osm_id, c.osm_version, 'b', %s, %s,"
            " %s, c.geom, '{}', 'areas', '{}', %s, %s, %s,"
            " CASE WHEN %s THEN nextval('contributions_published_seq') END"
            " FROM cameras c WHERE c.camera_id = %s",
            (uid, kind, author_id, day, answer, status, on_site,
             day if published else None, published, cam_id),
        )  # fmt: skip
    return uid


def ages(pg_dsn, uid, days=180):
    """A row published `days` days earlier (as the owner)."""
    sql(pg_dsn, "UPDATE contributions SET published_on = published_on - %s,"
                " received_on = received_on - %s WHERE uuid = %s", (days, days, uid))  # fmt: skip


def rename(pg_dsn, cam_id, author_id, name="Zéphyr Fictif"):
    return legacy(pg_dsn, cam_id, author_id, kind="name", answer=name, status="published",
                  published=True)  # fmt: skip


def sheet(client, cam_id):
    return ok(client.get("/api/camera", params={"camera": cam_id}))


def signs(pg_dsn, who, on=True):
    sql(pg_dsn, "UPDATE accounts SET history_pseudonym = %s WHERE id = %s",
        (on, sessions.account_id(who, pg_dsn)))  # fmt: skip


# --- route 1 -----------------------------------------------------------------------------


def test_an_area_s_cameras_their_shape_and_counts(client):
    body = cams(client, insee="98001")
    n = len(client.by["98001"])
    assert body["units"] == {"98001": n}
    assert set(body) == {"area", "total", "counts", "units", "kind", "sort", "matched", "page",
                         "per_page", "rows", "todo", "owners", "surveyed",
                         "operators"}  # fmt: skip
    assert body["area"] == {"insee": "98001", "dep": None, "units": ["98001"]}
    assert body["total"] == body["matched"] == n and sum(body["counts"].values()) == n
    assert list(body["counts"]) == [k for k in KINDS if k in body["counts"]]
    assert (body["kind"], body["sort"], body["page"], body["per_page"]) == (None, "recent", 0, 8)
    assert len(body["rows"]) == 8
    for row in body["rows"]:
        assert set(row) == ROW_KEYS
        assert row["camera"] in client.by["98001"] and row["day"] is None
        assert row["surveyed"]["of"] == 6 and len(row["position"]) == 2
        assert row["rarity"]["step"] in ("common", "rare") and row["added"] is False
    assert set(body["todo"]) == {"total", "rows"} and len(body["todo"]["rows"]) <= 3
    for row in body["todo"]["rows"]:
        assert set(row) == TODO_KEYS and row["task"] in ("still_there", "complete")
    # Page 1: the next eight, none of page 0's.
    nxt = cams(client, insee="98001", page=1)
    assert len(nxt["rows"]) == min(8, n - 8)
    assert not {r["camera"] for r in nxt["rows"]} & {r["camera"] for r in body["rows"]}
    # A kind filters the rows, never the counts.
    kind = next(iter(body["counts"]))
    only = cams(client, insee="98001", kind=kind, sort="empty")
    assert only["matched"] == body["counts"][kind] and only["counts"] == body["counts"]
    assert all(r["kind"] == kind for r in only["rows"])
    ns = [r["surveyed"]["n"] for r in only["rows"]]
    assert ns == sorted(ns)


def test_a_city_folds_its_arrondissements_a_departement_its_communes(client):
    one = cams(client, insee="99101")
    two = cams(client, insee="99102")
    city = cams(client, insee="99100")
    assert city["area"] == {"insee": "99100", "dep": None, "units": ["99101", "99102"]}
    assert (
        city["total"]
        == one["total"] + two["total"]
        == len(client.by["99101"]) + len(client.by["99102"])
    )
    assert one["area"]["units"] == ["99101"] and one["total"] == len(client.by["99101"])
    dep = cams(client, dep="98")
    assert dep["area"] == {"insee": None, "dep": "98", "units": ["98001", "98002"]}
    assert dep["total"] == len(client.by["98001"])
    assert cams(client, insee="98002")["total"] == 0  # a commune without camera


def films(client, **area):
    """The owners, the gauge and the operators of an area, as its cameras' own sheets say them."""
    body = cams(client, **area)
    pages = range((body["matched"] + 7) // 8)
    ids = [r["camera"] for p in pages for r in cams(client, **area, page=p)["rows"]]
    owners, named = dict.fromkeys(body["owners"], 0), {}
    lines, by_line = 0, dict.fromkeys(state.LINES, 0)
    for s in (sheet(client, i) for i in ids):
        for k, ln in s["lines"].items():
            by_line[k] += ln["status"] in state.COUNTED
        owner = s["lines"]["owner"]
        owners[owner["value"] or "unknown"] += 1
        if owner["name"]:
            named[owner["name"]] = named.get(owner["name"], 0) + 1
        lines += s["surveyed"]["n"]
    assert body["owners"] == owners and sum(owners.values()) == body["total"] == len(ids)
    # The gauge's six parts, each line as the sheets count it (surveyed or offered), and their
    # sum the total: no other count.
    assert body["surveyed"] == {"n": lines, "of": 6 * len(ids), "lines": by_line}
    assert sum(by_line.values()) == lines
    assert {n: named[n] for n, _ in body["operators"]} == dict(map(tuple, body["operators"]))
    assert len(body["operators"]) == min(5, len(named))
    return body


def test_who_films_and_the_gauge_are_of_the_cameras_counted(client, build_id, pg_dsn):
    """A village's first camera, then none again; the only cameras of a commune taken off: the
    owners, the lines surveyed and the operators are those of the cameras the count has."""
    nothing = {"public": 0, "private_outdoor": 0, "private_indoor": 0, "unknown": 0}
    assert films(client, insee="98002")["owners"] == nothing
    uid, cam = add(client, build_id, client.by["98001"][5], pg_dsn)
    sql(pg_dsn, "UPDATE contributions SET payload = jsonb_set(payload, '{game}',"
                " coalesce(payload->'game', '{}') || '{\"commune\": \"98002\"}') WHERE uuid = %s",
        (uid,))  # fmt: skip
    first = films(client, insee="98002")
    assert first["owners"] == {**nothing, "unknown": 1} and first["surveyed"]["n"] >= 1
    send(client, cam, build_id, "operator", answer="public")
    one = films(client, insee="98002")
    assert one["owners"] == {**nothing, "public": 1}
    assert one["surveyed"]["n"] == first["surveyed"]["n"] + 1
    dep = films(client, dep="98")
    assert dep["total"] == len(client.by["98001"]) + 1
    r = client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers())
    assert r.status_code == 200, r.text
    last = films(client, insee="98002")
    assert (last["owners"], last["surveyed"]["n"], last["surveyed"]["of"]) == (nothing, 0, 0)
    assert set(last["surveyed"]["lines"].values()) == {0}
    ana = sessions.account_id("ana", pg_dsn)
    for gone in client.by["99102"]:
        legacy(pg_dsn, gone, ana, answer="not_found", status="published", published=True)
    assert films(client, insee="99102")["owners"] == nothing
    # A city is its arrondissements together.
    assert films(client, insee="99100")["owners"] == films(client, insee="99101")["owners"]


def test_an_added_camera_is_said_where_it_stands_not_where_the_nearest_one_is(
    client, build_id, pg_dsn
):
    """A village's first camera is in that village, in no street the site knows; one added
    beside a camera of the build is in its street, up to review.add_street_within_m. The
    team's label, its journal and the old scale's communes say the same."""
    within = participation.rules()["review"]["add_street_within_m"]
    with psycopg.connect(pg_dsn) as conn:
        rows = conn.execute(
            "SELECT camera_id, ST_X(geom), ST_Y(geom), street FROM cameras").fetchall()  # fmt: skip
        alone = shapely.STRtree([shapely.Point(x, y) for _, x, y, _ in rows])
        tabs = gametables.get(conn)

        def beside(d: float):
            """A point whose nearest camera is `d` metres away, has a street and its commune."""
            for i, (cam, x, y, street) in enumerate(rows):
                for dx, dy in ((d, 0), (-d, 0), (0, d), (0, -d)):
                    at = shapely.Point(x + dx, y + dy)
                    if (street and alone.nearest(at) == i
                            and tabs.place(at.x, at.y) == tabs.camera_commune[cam]):  # fmt: skip
                        return at, street, tabs.name(tabs.camera_commune[cam])
            raise AssertionError(f"no camera alone at {d} m")

        spots = [beside(3.0), beside(within - 1.0), beside(within + 1.0)]
        code = next(r for r in tabs.index["index"] if r[0] == "98002")
    spots.append((shapely.Point((code[1] + code[3]) / 2, (code[2] + code[4]) / 2), None,
                  "Hameau Vide"))  # fmt: skip
    added = []
    for at, _, _ in spots:
        lon, lat = live.TO_LL.transform(at.x, at.y)
        uid = str(uuid.uuid4())
        r = client.post("/api/contributions", headers=headers("ana"), json={
            "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
            "lon": lon, "lat": lat, "placement": "free"})  # fmt: skip
        assert r.status_code == 200, r.text
        added.append(participation.added_id(uid))
    near, edge, past, village = spots
    said = [near[1:], edge[1:], (None, past[2]), village[1:]]
    with psycopg.connect(pg_dsn) as conn:
        names = api.labels(conn, added)
        assert [(names[c]["street"], names[c]["commune"]) for c in added] == said
        assert leaderboard.communes(conn, set(added)) == len({t for _, t in said})
    r = client.get("/api/review/suivi/journal", params={"filter": "adds", "days": 7},
                   headers=headers("rvw"))  # fmt: skip
    towns = {}
    for e in r.json()["entries"]:
        towns[e["commune"]] = towns.get(e["commune"], 0) + e["n"]
    assert towns == {t: [x for _, x in said].count(t) for _, t in said}


def test_one_count_per_area_wherever_it_is_read(client, build_id, pg_dsn):
    """An add, a removal and a hidden camera change the commune's panel, its row in its
    département's list, its city's and the search alike (Paris was 5,653 by the build in one
    panel and 5,655 by the contributions in another)."""
    unit = client.by["99101"]
    add(client, build_id, unit[5], pg_dsn)
    ana = sessions.account_id("ana", pg_dsn)
    legacy(pg_dsn, unit[3], ana, answer="not_found", status="published", published=True)
    hide(pg_dsn, unit[4])
    one, two = cams(client, insee="99101")["total"], cams(client, insee="99102")["total"]
    assert one + two == len(unit) + len(client.by["99102"]) + 1 - 2
    for body in (cams(client, insee="99100"), cams(client, dep="99")):
        assert body["total"] == one + two
        assert body["units"] == {"99101": one, "99102": two}
    rows = {r["insee"]: r["cameras"] for r in search(client, "ville")["communes"]["rows"]}
    assert rows == {"99100": one + two, "99101": one, "99102": two}


@pytest.mark.parametrize(("params", "status"), [
    ({"insee": "99999"}, 404), ({"dep": "97"}, 404), ({"insee": "75056"}, 404),
    ({}, 422), ({"insee": "98001", "dep": "98"}, 422), ({"insee": "abc"}, 422),
    ({"insee": "9800"}, 422), ({"dep": "1"}, 422), ({"insee": "98001", "sort": "new"}, 422),
    ({"insee": "98001", "kind": "drone"}, 422), ({"insee": "98001", "page": -1}, 422),
])  # fmt: skip
def test_unknown_areas_404_bad_requests_422(client, params, status):
    assert client.get("/api/area/cameras", params=params).status_code == status
    hp = {k: v for k, v in params.items() if k in ("insee", "dep")}
    if status == 404 or not set(params) - {"insee", "dep"}:
        assert client.get("/api/area/history", params=hp).status_code == status
    assert (
        client.get(
            "/api/area/history", params={"insee": "98001", "before": "2026-13-01"}
        ).status_code
        == 422
    )


def test_rows_are_what_the_camera_s_sheet_says(client, build_id, pg_dsn):
    """Renamed, reshaped and added: name, kind and n/6 as GET /api/camera, the day of the
    latest change, the added flag; the changed ones first in `recent`."""
    unit = client.by["98001"]
    renamed, reshaped = unit[0], unit[1]
    ana = sessions.account_id("ana", pg_dsn)
    rename(pg_dsn, renamed, ana)
    send(client, reshaped, build_id, "shape", answer="ptz")
    _, added = add(client, build_id, unit[2], pg_dsn)
    body = cams(client, insee="98001")
    assert body["total"] == len(unit) + 1
    top = {r["camera"]: r for r in body["rows"][:3]}
    assert set(top) == {renamed, reshaped, added}
    for cam, row in top.items():
        s = sheet(client, cam)
        assert (row["name"], row["kind"], row["surveyed"]) == (s["name"], s["kind"], s["surveyed"])
        assert row["position"] == s["lines"]["position"]["value"]
        assert row["day"] == TODAY and row["added"] is (cam == added)
    assert top[renamed]["name"] == "Zéphyr Fictif" and top[reshaped]["kind"] == "ptz"
    # The rest: every row of every page as its sheet, on a sample.
    rest = cams(client, insee="98001", page=2)["rows"]
    for row in rest[:3]:
        s = sheet(client, row["camera"])
        assert (row["name"], row["kind"], row["surveyed"]) == (s["name"], s["kind"], s["surveyed"])


def test_removed_hidden_and_undone_adds_are_out(client, build_id, pg_dsn):
    unit = client.by["98001"]
    gone, hidden = unit[3], unit[4]
    ana = sessions.account_id("ana", pg_dsn)
    legacy(pg_dsn, gone, ana, answer="not_found", status="published", published=True)
    hide(pg_dsn, hidden)
    uid, undone = add(client, build_id, unit[5], pg_dsn)
    r = client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers())
    assert r.status_code == 200, r.text
    body = cams(client, insee="98001")
    assert body["total"] == len(unit) - 2
    seen = set()
    for page in range(0, body["total"] // 8 + 1):
        seen |= {r["camera"] for r in cams(client, insee="98001", page=page)["rows"]}
    assert len(seen) == body["total"] and not {gone, hidden, undone} & seen
    text = json.dumps(hist(client, insee="98001"))
    assert hidden not in text
    name = sheet(client, unit[6])["name"]
    assert hidden not in json.dumps(search(client, name, limit=20))


def test_todo_public_unseen_or_nearly_empty_with_the_game_s_points(client):
    body = cams(client, insee="99100")
    todo = body["todo"]
    assert todo["total"] > 0 and len(todo["rows"]) == min(3, todo["total"])
    keys = [(-r["points"], r["camera"]) for r in todo["rows"]]
    assert [k[0] for k in keys] == sorted(k[0] for k in keys)
    for row in todo["rows"]:
        s = sheet(client, row["camera"])
        step = s["rarity"]["step"]
        if row["task"] == "complete":
            assert s["surveyed"]["n"] <= areas.NEARLY_EMPTY_MAX
            want = sum(v for k, v in s["points"].items() if k != "still_there"
                       and s["lines"][k]["status"] in ("empty", "assumed"))  # fmt: skip
            assert row["points"] == want
        else:
            assert s["lines"]["owner"]["value"] == "public"
            assert row["points"] == points.still_there_points(step)


def every_row(client, **params):
    rows, page = [], 0
    while True:
        got = cams(client, **params, page=page)["rows"]
        if not got:
            return rows
        rows += got
        page += 1


def test_still_there_until_someone_saw_it_on_site(client, build_id, pg_dsn):
    """Two cameras past « presque vide », made public by an answer sent from afar: each one
    « toujours là ? » until a sighting on site (published, or a legacy one accepted); a
    sighting from afar, half a year later, changes nothing."""
    full = [r["camera"] for r in every_row(client, insee="99101") if r["surveyed"]["n"] >= 3]
    assert len(full) >= 2
    a, b = full[:2]
    start = cams(client, insee="99101")["todo"]["total"]
    made = 0
    for cam in (a, b):
        if sheet(client, cam)["lines"]["owner"]["value"] != "public":
            uid = send(client, cam, build_id, "operator", who="bob", answer="public",
                       on_site=False)  # fmt: skip
            assert cams(client, insee="99101")["todo"]["total"] == start + made
            ages(pg_dsn, uid)  # not asked of a camera changed in the last 180 days
            made += 1
    total = cams(client, insee="99101")["todo"]["total"]
    assert total == start + made
    ages(pg_dsn, send(client, a, build_id, "verify", who="ana", answer="present", on_site=False))
    assert cams(client, insee="99101")["todo"]["total"] == total
    ages(pg_dsn, send(client, a, build_id, "verify", who="eve", answer="present"))
    assert cams(client, insee="99101")["todo"]["total"] == total - 1
    legacy(pg_dsn, b, sessions.account_id("bob", pg_dsn))  # accepted, on site
    assert cams(client, insee="99101")["todo"]["total"] == total - 2


def test_rare_and_recent_orders(client, pg_dsn):
    ranks = {s["step"]: i for i, s in enumerate(rules.game()["rarity"]["steps"]["values"])}
    rare = [ranks[r["rarity"]["step"]] for r in every_row(client, insee="99100", sort="rare")]
    assert rare == sorted(rare, reverse=True) and len(set(rare)) > 1
    recent = every_row(client, insee="99100")
    with psycopg.connect(pg_dsn) as conn:
        osm = dict(conn.execute(
            "SELECT camera_id, osm_timestamp FROM cameras WHERE camera_id = ANY(%s)",
            ([r["camera"] for r in recent],)).fetchall())  # fmt: skip
    keys = [(osm[r["camera"]].timestamp(), r["camera"]) for r in recent]
    assert all(r["day"] is None for r in recent)
    # Newest OSM edit first (never shown), then the id.
    assert keys == sorted(keys, key=lambda k: (-k[0], k[1]))


# --- route 2 -----------------------------------------------------------------------------


def test_history_signed_authors_grouped_anonymous_ones_never(client, build_id, pg_dsn):
    unit = client.by["98001"]
    signs(pg_dsn, "ivo")
    _, a1 = add(client, build_id, unit[0], pg_dsn, who="ivo")
    _, a2 = add(client, build_id, unit[1], pg_dsn, who="ivo")
    send(client, unit[2], build_id, "operator", who="bob", answer="public")
    send(client, unit[3], build_id, "operator", who="bob", answer="business")
    send(client, unit[4], build_id, "verify", who="ivo", answer="present")
    body = hist(client, insee="98001")
    assert body["area"] == {"insee": "98001", "dep": None, "units": ["98001"]}
    days = [e for e in body["history"] if "day" in e]
    group = next(e for e in days if e["what"] == "added")
    assert (group["by"], group["count"], group["day"]) == ("ivo", 2, TODAY)
    assert {c["camera"] for c in group["cameras"]} == {a1, a2}
    assert all(len(c["position"]) == 2 for c in group["cameras"])
    ops = [e for e in days if e["what"] == "operator"]
    assert len(ops) == 2 and all(e["by"] is None and e["count"] == 1 for e in ops)
    for e in ops:  # the class the owner line says
        assert e["value"] == sheet(client, e["camera"]["camera"])["lines"]["owner"]["value"]
    assert {e["camera"]["camera"] for e in ops} == {unit[2], unit[3]}
    for e in ops:
        assert set(e["camera"]) == {"camera", "name", "position"}
        assert e["camera"]["name"] == sheet(client, e["camera"]["camera"])["name"]
    seen = next(e for e in days if e["what"] == "seen")
    assert (seen["by"], seen["on_site"]) == ("ivo", True)
    # (As a whole value: a drawn camera name may hold the letters, « Pivotant ».)
    assert '"bob"' not in json.dumps(body) and not TIME.search(json.dumps(body))
    # The OSM facts by month, from the build's cameras of the area.
    months = [e for e in body["history"] if e["what"] == "osm"]
    assert all(set(e) == {"month", "what", "edited", "count"} for e in months)
    if body["next"] is None:
        assert sum(e["count"] for e in months) == len(unit)
    # She stops signing: anonymous, and no longer grouped.
    signs(pg_dsn, "ivo", False)
    body = hist(client, insee="98001")
    adds = [e for e in body["history"] if e["what"] == "added"]
    assert len(adds) == 2 and all(e["by"] is None for e in adds)
    assert '"ivo"' not in json.dumps(body)


def test_history_undone_add_removed_camera_test_account_and_hidden(client, build_id, pg_dsn):
    unit = client.by["99101"]
    uid, undone = add(client, build_id, unit[0], pg_dsn)
    assert client.post("/api/contributions/undo", json={"uuid": uid},
                       headers=headers()).status_code == 200  # fmt: skip
    ana = sessions.account_id("ana", pg_dsn)
    legacy(pg_dsn, unit[1], ana, answer="not_found", status="published", published=True)
    tester = sessions.account_id(TEST_ACCOUNT, pg_dsn)
    sql(pg_dsn, "UPDATE accounts SET test = true WHERE id = %s", (tester,))
    legacy(pg_dsn, unit[2], tester)
    legacy(pg_dsn, unit[3], ana)
    hide(pg_dsn, unit[3])
    body = hist(client, insee="99100")
    entries = [e for e in body["history"] if "camera" in e]
    by_cam = {}
    for e in entries:
        by_cam.setdefault(e["camera"]["camera"], []).append(e)
    # Nothing of a camera that is not on the map, however it left (lacarte.api.hidden.told).
    assert not {undone, unit[1], unit[2], unit[3]} & set(by_cam)
    assert not any(c in json.dumps(body) for c in (undone, unit[1], unit[3]))


def test_history_pages_never_split_a_day(client, pg_dsn):
    """Legacy accepted rows on 30 days, five on some: pages of about 20, each day on one
    page, `before` strictly older, `next` null at the end, the OSM months among them."""
    unit = client.by["98001"]
    ana = sessions.account_id("ana", pg_dsn)
    want = 0
    for i in range(30):
        day = f"2026-{1 + i // 28:02d}-{1 + i % 28:02d}"
        for j in range(5 if i % 7 == 3 else 1):
            legacy(
                pg_dsn,
                unit[(i + j) % len(unit)],
                ana,
                day=day,
                kind="move" if j % 2 else "verify",
                answer=None if j % 2 else "present",
            )
            want += 1
    pages, before = [], None
    while True:
        body = hist(client, insee="98001", **({"before": before} if before else {}))
        pages.append(body["history"])
        if body["next"] is None:
            break
        assert body["next"] < (before or "9999")
        before = body["next"]
        assert len(pages) < 50
    assert len(pages) > 1

    def key(e):
        return e.get("day") or e["month"] + "-01"

    seen_days: dict[str, int] = {}
    for n, page in enumerate(pages):
        keys = [key(e) for e in page]
        assert keys == sorted(keys, reverse=True)
        for k in set(keys):
            assert seen_days.setdefault(k, n) == n, f"day {k} split"
        if n + 1 < len(pages):
            assert len(page) >= areas.HISTORY_PAGE
    changes = [e for p in pages for e in p if e["what"] != "osm"]
    assert len(changes) == want and all(e["by"] is None for e in changes)
    assert sum(e["count"] for p in pages for e in p if e["what"] == "osm") == len(unit)


# --- route 3 -----------------------------------------------------------------------------


def test_search_communes_accents_case_prefix_first(client):
    body = search(client, "VILLE")
    assert set(body) == {"q", "departements", "communes", "cameras", "places"}
    rows = body["communes"]["rows"]
    assert [r["insee"] for r in rows] == ["99100", "99101", "99102"]
    assert rows[0] == {
        "insee": "99100",
        "name": "Villetest",
        "dep": "99",
        "dep_name": None,
        "population": None,
        "postcode": None,
        "cameras": len(client.by["99101"]) + len(client.by["99102"]),
        "parent": None,
        "match": [0, 5],
    }
    assert rows[1]["parent"] == "99100"
    eclu = search(client, "ecluse")["communes"]["rows"]
    assert [(r["insee"], r["match"]) for r in eclu] == [("98001", [0, 6])]
    temoin = search(client, "temoin")["communes"]["rows"][0]
    assert UNITS["98001"][slice(*temoin["match"])] == "Témoin"
    inside = search(client, "test")["communes"]  # inside « Villetest »: substring, last
    assert inside["total"] == 3 and all(r["match"] == [5, 9] for r in inside["rows"])
    word = search(client, "sur temoin")["communes"]["rows"][0]
    assert UNITS["98001"][slice(*word["match"])] == "sur-Témoin"
    for q in ("", "v", " é "):
        assert search(client, q) == {"q": q, "departements": {"total": 0, "rows": []},
                                     "communes": {"total": 0, "rows": []},
                                     "cameras": {"total": 0, "rows": []},
                                     "places": {"total": 0, "rows": []}}  # fmt: skip
    assert search(client, "ville", limit=1)["communes"]["total"] == 3
    assert len(search(client, "ville", limit=1)["communes"]["rows"]) == 1
    assert client.get("/api/search", params={"q": "ville", "limit": 21}).status_code == 422


def test_search_cameras_by_their_name_now(client, build_id, pg_dsn):
    unit = client.by["98001"]
    renamed = unit[0]
    old = sheet(client, renamed)["name"]
    before = search(client, old, limit=20)["cameras"]
    ana = sessions.account_id("ana", pg_dsn)
    rename(pg_dsn, renamed, ana)
    found = search(client, "zephyr")["cameras"]
    assert found["total"] == 1
    row = found["rows"][0]
    assert set(row) == {"camera", "name", "kind", "street", "insee", "commune", "position",
                        "match"}  # fmt: skip
    s = sheet(client, renamed)
    assert (row["camera"], row["name"], row["kind"], row["match"]) == (
        renamed, "Zéphyr Fictif", s["kind"], [0, 6])  # fmt: skip
    assert (row["insee"], row["commune"]) == ("98001", UNITS["98001"])
    assert row["position"] == s["lines"]["position"]["value"]
    after = search(client, old, limit=20)["cameras"]
    assert after["total"] == before["total"] - 1
    assert renamed not in [r["camera"] for r in after["rows"]]
    # Every camera found by its name is the sheet's.
    for r in after["rows"][:3]:
        assert sheet(client, r["camera"])["name"] == r["name"]
    # An add, found by its drawn name; undone, no longer.
    uid, added = add(client, build_id, unit[1], pg_dsn)
    name = sheet(client, added)["name"]
    assert added in [r["camera"] for r in search(client, name, limit=20)["cameras"]["rows"]]
    client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers())
    assert added not in json.dumps(search(client, name, limit=20))


def test_search_departements_by_number_and_name(client):
    by = client.by
    found = search(client, "99")["departements"]
    assert found == {"total": 1, "rows": [{
        "dep": "99", "name": "Test-Saint-Denis", "match": None,
        "cameras": len(by["99101"]) + len(by["99102"])}]}  # fmt: skip
    row = search(client, "haute t")["departements"]["rows"][0]
    assert row["dep"] == "98" and row["match"] == [0, 7]
    # « st » for « saint », a whole word followed by another; the last one is still being typed
    row = search(client, "st denis")["departements"]["rows"][0]
    assert "Test-Saint-Denis"[slice(*row["match"])] == "Saint-Denis"
    assert areas.spelled("rue st") == ["rue st"]
    assert areas.spelled("av ste foy") == ["av ste foy", "avenue sainte foy"]


def test_search_communes_by_postal_code(client):
    rows = search(client, "99010")["communes"]["rows"]
    assert [(r["insee"], r["postcode"], r["match"]) for r in rows] == [("99101", "99010", None)]
    # one code, several communes; from its third digit on
    assert [r["insee"] for r in search(client, "98000")["communes"]["rows"]] == ["98001", "98002"]
    assert {r["postcode"] for r in search(client, "990")["communes"]["rows"]} == {"99010", "99020"}
    assert search(client, "97100")["communes"]["total"] == 0


def test_search_a_postal_code_with_its_commune(client):
    """« 75009 paris », « paris 75009 », as an address is written; the code or the name still being
    typed; another town's code does not hide the town."""

    def communes(q):
        return [(r["insee"], r["postcode"]) for r in search(client, q)["communes"]["rows"]]

    for q in ("99010 villetest", "villetest 99010", "99010 Vill", "villetest 990 "):
        assert ("99101", "99010") in communes(q), q
    assert communes("99010 villetest") == communes("villetest 99010") == [("99101", "99010")]
    town = search(client, "villetest 99010")
    assert town["communes"]["rows"][0]["match"] == [0, 9]
    assert town["places"]["total"] == 0  # the commune, not its streets named alike
    assert {code for _, code in communes("98000 villetest")} == {None}  # not its code
    assert communes("98000 villetest")[0] == ("99100", None)
    assert communes("98 villetest") == []


def test_search_ranks_names_found_alike_by_their_cameras():
    """« toul » shows Toulouse, « ren » Rennes; the very name typed stays first; a city's
    arrondissements wait for its own name."""
    names = {"01001": "Toul", "01002": "Toulaud", "01003": "Toulon", "01004": "Toulouse",
             "02001": "Bas-Toulx", "03001": "Toulville 1er", "03002": "Toulville 2e"}  # fmt: skip
    cameras = {"01001": 1, "01003": 5, "01004": 9, "02001": 50, "03001": 30, "03002": 40}
    tabs = gametables.Tables.__new__(gametables.Tables)
    tabs.index = {"names": names, "parent_names": {"03000": "Toulville"},
                  "departements": {"01": "Toulonnais", "02": "Toulousain"},
                  "communes": {u: [u] * n for u, n in cameras.items()}}  # fmt: skip
    tabs.tables = {"parents": {"03001": "03000", "03002": "03000"}}
    tabs.camera_commune = {}
    idx = areas.base_index(tabs)

    def found(q, group="communes"):
        rows = areas.search_answer(NoDatabase(), idx, q, 20)[group]["rows"]
        return [r["insee" if group == "communes" else "name"] for r in rows]

    assert found("toul") == ["01001", "03000", "01004", "01003", "01002", "03002", "03001", "02001"]
    assert found("toulo") == ["01004", "01003"]
    assert found("toulville") == ["03000", "03002", "03001"]
    assert found("toulville 1er") == ["03001"]
    assert found("toulo", "departements") == ["Toulousain", "Toulonnais"]


def test_search_a_street_with_its_town_or_a_house_number(client, pg_dsn):
    """« 10 rue de rivoli paris »: the number left out, the end the commune's name, its city's or
    its postal code; the longest street name answers, in that commune only."""
    with psycopg.connect(pg_dsn) as conn:
        streets = [r[0] for r in conn.execute(
            "SELECT DISTINCT street FROM cameras WHERE street IS NOT NULL"
            " AND camera_id = ANY(%s) ORDER BY 1", (client.by["99101"],))]  # fmt: skip
    street = next(s for s in streets if s and s[0].isalpha() and " " in s)

    def places(q):
        return {(p["name"], p["insee"]) for p in search(client, q, limit=20)["places"]["rows"]}

    for q in (f"{street} villetest", f"12 {street} villetest", f"3 bis {street} 99010",
              f"{street}, 99010 Villetest"):  # fmt: skip
        got = places(q)
        assert (street, "99101") in got, q
        assert {c for _, c in got} <= {"99101", "99102"}, q
    assert (street, "99101") in places(f"4 {street}")
    assert not places(f"{street} écluse-sur-nulle-part")
    # a commune found by the whole query is no street with its commune
    assert not places("villetest 1er")


def test_search_places_are_streets_of_a_commune(client, pg_dsn):
    with psycopg.connect(pg_dsn) as conn:
        rows = conn.execute(
            "SELECT street, camera_id FROM cameras WHERE street IS NOT NULL"
            " AND camera_id = ANY(%s) ORDER BY street, camera_id",
            (client.by["98001"],)).fetchall()  # fmt: skip
    if not rows:
        pytest.skip("no street in the build")
    by: dict[str, list[str]] = {}
    for street, cam in rows:
        by.setdefault(street, []).append(cam)
    street, ids = max(by.items(), key=lambda kv: len(kv[1]))
    got = [p for p in search(client, street, limit=20)["places"]["rows"]
           if p["insee"] == "98001" and p["name"] == street]  # fmt: skip
    assert len(got) == 1
    place = got[0]
    assert set(place) == {"name", "insee", "commune", "position", "cameras", "match"}
    assert place["cameras"] == len(ids) and place["commune"] == UNITS["98001"]
    assert place["match"] == [0, len(street)] and len(place["position"]) == 2
    hide(pg_dsn, ids[0])
    got = [p for p in search(client, street, limit=20)["places"]["rows"]
           if p["insee"] == "98001" and p["name"] == street]  # fmt: skip
    assert (got[0]["cameras"] if got else 0) == len(ids) - 1


@pytest.fixture
def streets(pg_dsn, client):
    """Streets of the table (migration 042), over those the build's cameras stand by; a street
    of 99101 its cameras name, in the table twice: two villages, each with its own cameras."""
    with psycopg.connect(pg_dsn) as conn:
        street, ids = conn.execute(
            "SELECT street, array_agg(camera_id) FROM cameras WHERE street IS NOT NULL"
            " AND camera_id = ANY(%s) GROUP BY 1 ORDER BY count(*) DESC, 1 LIMIT 1",
            (client.by["99101"],)).fetchone()  # fmt: skip
        x, y = conn.execute("SELECT avg(ST_X(geom)), avg(ST_Y(geom)) FROM cameras"
                            " WHERE camera_id = ANY(%s)", (ids,)).fetchone()  # fmt: skip
        x, y = int(x), int(y)
        rows = [("Rue Zoé Bulot", "98002", x + 40, y + 40, 400),
                ("Rue Zoé Bulot", "98001", x + 90, y, 90),
                ("Rue Zoé Bulot Prolongée", "98001", x + 95, y, 900),
                ("Avenue Zoé", "98001", x + 99, y, 5000), ("Rue Zoé", "99102", x + 9, y, 10),
                ("Rue du 8 Mai 1945", "98002", x, y + 9, 100),
                (street, "99101", x, y, 300), (street, "99101", x + 9000, y, 200)]  # fmt: skip
        for name, insee, *rest in rows:
            conn.execute("INSERT INTO streets (name, words, insee, x, y, metres)"
                         " VALUES (%s, %s, %s, %s, %s, %s)",
                         (name, areas.fold_query(name), insee, *rest))  # fmt: skip
    yield street, sorted(ids)
    sql(pg_dsn, "TRUNCATE streets")


def places(client, q, **params):
    return [(p["name"], p["insee"], p["cameras"])
            for p in search(client, q, **{"limit": 20, **params})["places"]["rows"]]  # fmt: skip


@pytest.mark.parametrize("q", [
    "10 rue Zoé Bulot Hameau Vide", "Hameau Vide 10 rue Zoé Bulot",
    "hameau vide, 10 bis rue zoe bulot", "RUE ZOE BULOT HAMEAU V", "zoe bulot hameau",
])  # fmt: skip
def test_search_an_address_whose_street_has_no_camera(client, streets, q):
    """An address typed on the first screen answered nothing (2026-12-31)."""
    assert places(client, q) == [("Rue Zoé Bulot", "98002", 0)]
    row = search(client, q)["places"]["rows"][0]
    assert row["commune"] == UNITS["98002"] and row["match"] and len(row["position"]) == 2


def test_search_a_street_everywhere_the_very_name_first(client, streets):
    assert places(client, "rue zoé bulot") == [
        ("Rue Zoé Bulot", "98002", 0), ("Rue Zoé Bulot", "98001", 0),
        ("Rue Zoé Bulot Prolongée", "98001", 0)]  # fmt: skip
    # with a postal code, before or after; another town's code: the town's street all the same
    by_code = [("Rue Zoé Bulot", "98002", 0), ("Rue Zoé Bulot", "98001", 0),
               ("Rue Zoé Bulot Prolongée", "98001", 0)]  # fmt: skip
    assert places(client, "3 rue zoé bulot 98000") == by_code
    assert places(client, "98000 rue zoé bulot") == by_code
    assert places(client, "rue zoé bulot 99010 hameau vide") == by_code[:1]
    # its words apart, once nothing holds them together
    assert places(client, "rue bulot hameau vide") == by_code[:1]
    assert search(client, "rue bulot hameau vide")["places"]["rows"][0]["match"] is None
    # a number that is the name's own
    assert places(client, "8 mai 1945 hameau vide") == [("Rue du 8 Mai 1945", "98002", 0)]
    assert places(client, "14 rue du 8 mai 1945 hameau vide")[0][1] == "98002"
    assert places(client, "rue zoé bulot villetest") == []
    body = search(client, "rue zoé", limit=1)["places"]
    assert len(body["rows"]) == 1 and body["total"] == 4  # « avenue zoé » does not hold it


def test_search_a_common_word_alone_reads_no_table(client, streets):
    """« rue » is in a million streets: the build cameras' answer, as before; the town is enough."""
    for q in ("rue", "avenue", "rue de", "rue de la pla"):
        assert not {"98002"} & {code for _, code, _ in places(client, q)}, q
    assert ("Avenue Zoé", "98001", 0) in places(client, "avenue écluse-sur-témoin")
    assert not areas.telling("rue de la") and not areas.telling("che")
    assert areas.telling("rue zoe") and areas.telling("rue de la rep")


def test_search_two_streets_of_one_name_share_no_camera(client, streets, pg_dsn):
    """Each village's own: the cameras of the build are the nearest one's; none counted twice, a
    hidden one not at all, and the street stays when its last camera goes."""
    street, ids = streets
    mine = [p for p in places(client, f"{street} villetest") if p[:2] == (street, "99101")]
    assert mine == [(street, "99101", len(ids)), (street, "99101", 0)]
    for cam in ids:
        hide(pg_dsn, cam)
    mine = [p for p in places(client, f"{street} villetest") if p[:2] == (street, "99101")]
    assert mine == [(street, "99101", 0)] * 2


@pytest.mark.parametrize("q", [
    "'", "''; DROP TABLE streets; --", "rue & | ! :* zoé", "\\", "rue zoé\x00", "%", "__", "zoé:*",
    "a " * 50, "rue de la " * 10, "é" * 100,
])  # fmt: skip
def test_search_takes_any_text(client, streets, q):
    r = client.get("/api/search", params={"q": q})
    assert r.status_code == 200, r.text


def test_fold_maps_offsets_back_to_the_original():
    for text in ("Œuvre-Été", "L’Haÿ-les-Roses", "Straße Ünter", "Saint-Étienne"):
        folded, where = areas.fold_chars(text)
        assert len(where) == len(folded) and where == sorted(where)
    folded, where = areas.fold_chars("L’Œil")
    assert folded == "l oeil" and areas.span(where, 2, 4) == [2, 5]


# --- what a device keeps of a commune (lacarte.api.kept) ----------------------------------


def test_a_kept_commune_s_sheets_are_those_nobody_in_particular_reads(client, build_id, pg_dsn):
    """GET /api/area/kept: every camera's sheet as GET /api/camera answers it without a session,
    but for the history (a signature is its author's to take back) and « vous la voyez aussi ? »;
    the panel's list whole."""
    one, two, three, gone, hidden, *_ = client.by["98001"]
    signs(pg_dsn, "ana")
    send(client, one, build_id, "operator", answer="public")
    rename(pg_dsn, two, sessions.account_id("ana", pg_dsn))
    _, added = add(client, build_id, three, pg_dsn)
    sql(pg_dsn, "UPDATE contributions SET payload = jsonb_set(payload, '{game}',"
                " coalesce(payload->'game', '{}') || '{\"commune\": \"98001\"}')"
                " WHERE camera_id = %s", (added,))  # fmt: skip
    legacy(pg_dsn, gone, sessions.account_id("ana", pg_dsn), answer="not_found",
           status="published", published=True)  # fmt: skip
    hide(pg_dsn, hidden)
    r = client.get("/api/area/kept", params={"insee": "98001"})
    body = ok(r)
    assert body["build_id"] == build_id and body["area"]["units"] == ["98001"]
    cameras = body["cameras"]
    assert set(cameras) == (set(client.by["98001"]) | {added}) - {gone, hidden}
    for cam, copy in cameras.items():
        read = sheet(client, cam)
        months = [{k: h[k] for k in ("what", "month", "edited")}
                  for h in read["history"] if h["what"] == "osm"]  # fmt: skip
        assert copy["history"] == months and copy["participants"]["signed"] == []
        for own in ("history", "participants", "still"):
            del read[own]
        assert {k: v for k, v in copy.items() if k not in ("history", "participants", "still")} == (
            read), cam  # fmt: skip
        assert (copy["rights"], copy["paid"], copy["pending_points"]) == (None, [], None)
    assert cameras[two]["name"] == "Zéphyr Fictif" and cameras[added]["added"] is True
    # A signed author's pseudonym is in GET /api/camera, never here.
    assert "ana" in client.get("/api/camera", params={"camera": one}).text
    assert '"ana"' not in r.text
    # The list, whole, in the panel's own order.
    n = len(cameras)
    pages = [cams(client, insee="98001", page=p) for p in range((n + 7) // 8)]
    assert body["list"]["rows"] == [row for p in pages for row in p["rows"]]
    assert {k: v for k, v in body["list"].items() if k not in ("rows", "per_page")} == {
        k: v for k, v in pages[0].items() if k not in ("rows", "per_page")}  # fmt: skip


def test_a_kept_commune_s_answer_is_the_same_signed_in(client, build_id, pg_dsn):
    """Whoever asks, and with a session's cookie: the same bytes, nothing of the reader."""
    send(client, client.by["98001"][0], build_id, "shape", answer="dome")
    nobody = client.get("/api/area/kept", params={"insee": "98001"})
    signed = client.get("/api/area/kept", params={"insee": "98001"}, headers=headers("ana"))
    assert nobody.content == signed.content and "set-cookie" not in signed.headers
    # A city is its arrondissements; no département, no unknown place.
    city = ok(client.get("/api/area/kept", params={"insee": "99100"}))
    assert set(city["cameras"]) == {*client.by["99101"], *client.by["99102"]}
    assert ok(client.get("/api/area/kept", params={"insee": "98002"}))["cameras"] == {}
    for params, status in (({"insee": "97411"}, 404), ({"insee": "9"}, 422), ({}, 422)):
        assert client.get("/api/area/kept", params=params).status_code == status


def asked_together(client, n, wait_s=20):
    """`n` communes asked for at once, each from a thread of its own; their answers, later."""
    said = []
    ask = lambda: said.append(client.get("/api/area/kept", params={"insee": "98001"}))  # noqa: E731
    threads = [threading.Thread(target=ask, daemon=True) for _ in range(n)]
    for t in threads:
        t.start()
    return said, lambda: [t.join(wait_s) for t in threads]


def test_one_kept_commune_is_worked_out_at_a_time_and_nobody_else_waits(client, monkeypatch):
    """Paris is two seconds of work: eight at once took every connection of the API, and a
    camera's sheet waited nine seconds behind them."""
    now, most, go = [0], [0], threading.Event()
    answer = kept.kept_answer

    def slow(*args):
        now[0] += 1
        most[0] = max(most[0], now[0])
        go.wait(20)
        now[0] -= 1
        return answer(*args)

    monkeypatch.setattr(kept, "kept_answer", slow)
    said, end = asked_together(client, 6)
    while not now[0]:
        time.sleep(0.01)
    time.sleep(0.2)
    read, t0 = [], time.monotonic()
    cam = client.by["98001"][0]
    reader = threading.Thread(target=lambda: read.append(sheet(client, cam)), daemon=True)
    reader.start()
    reader.join(3)
    took = time.monotonic() - t0
    go.set()
    end()
    reader.join(20)
    assert read and took < 2, f"a sheet waited {took:.1f} s behind them"
    assert most[0] == 1, f"{most[0]} worked out at once"
    assert [r.status_code for r in said] == [200] * 6, "the others waited their turn"


def test_too_many_kept_communes_at_once_are_told_to_ask_again(client, monkeypatch):
    go = threading.Event()
    answer = kept.kept_answer
    monkeypatch.setattr(kept, "kept_answer", lambda *a: go.wait(20) and answer(*a))
    monkeypatch.setattr(kept.turns, "max_waiting", 2)
    monkeypatch.setattr(kept.turns, "wait_s", 0.3)
    said, end = asked_together(client, 5)
    while len(said) < 4:
        time.sleep(0.01)
    go.set()
    end()
    assert sorted(r.status_code for r in said) == [200, 503, 503, 503, 503]
    busy = next(r for r in said if r.status_code == 503)
    assert busy.json() == {"error": "busy"} and int(busy.headers["retry-after"]) > 0
    # Its turn given back, even by one refused or in error.
    assert client.get("/api/area/kept", params={"insee": "97411"}).status_code == 404
    assert client.get("/api/area/kept", params={"insee": "98001"}).status_code == 200


# --- the cameras a kept commune's copy still shows (GET /api/area/shown) ----------------------

AREA = {"insee": "98001"}


def around(client, pg_dsn, insee="98001"):
    """The box a device keeps the tiles of: the commune's cameras, and those beside it."""
    (box_,) = sql_one(pg_dsn, "SELECT ST_Extent(ST_Transform(geom, 4326)) FROM cameras"
                      " WHERE camera_id = ANY(%s)", (client.by[insee],))  # fmt: skip
    w, s, e, n = (float(v) for v in re.findall(r"[\d.]+", box_))
    return f"{w - 0.002},{s},{e},{n}"


def sql_one(pg_dsn, query, args=()):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        return conn.execute(query, args).fetchone()


def shown(client, bbox, known=None, **more):
    r = client.get("/api/area/shown", params={**AREA, "bbox": bbox, **more,
                                              **({"known": known} if known else {})})  # fmt: skip
    return ok(r)


def ids_of(body):
    return {c for part in body["cameras"].values() for c in part}


def marks(body):
    return ",".join(f"{k}:{v}" for k, v in {**body["marks"], "n": body["named"]}.items())


def test_the_cameras_shown_now_are_those_of_the_commune_and_of_what_is_kept_around(
    client, build_id, pg_dsn
):
    """Every camera of the box kept (the tiles draw them) and of the commune (its sheets), less
    those off the map: by whichever way, and nothing said of it."""
    bbox = around(client, pg_dsn)
    before = ids_of(shown(client, bbox))
    assert set(client.by["98001"]) < before, "and some of the commune beside"
    one, two, three, *_ = client.by["98001"]
    beside = sorted(before - set(client.by["98001"]))[0]
    uid, added = add(client, build_id, three, pg_dsn)
    assert ids_of(shown(client, bbox)) == before | {added}
    hide(pg_dsn, one)
    hide(pg_dsn, beside)
    legacy(pg_dsn, two, sessions.account_id("ana", pg_dsn), answer="not_found",
           status="published", published=True)  # fmt: skip
    body = shown(client, bbox)
    assert ids_of(body) == (before | {added}) - {one, two, beside}
    assert set(body) == {"marks", "cameras", "named", "names"}, "neither who left nor how"
    # What the sheets of the copy say, and the map's living layer, said here too.
    sheets = ok(client.get("/api/area/kept", params=AREA))["cameras"]
    assert set(sheets) <= ids_of(body)
    # Put back, it is there again; an add taken back is not.
    sql(pg_dsn, "DELETE FROM hidden_cameras WHERE camera_id = %s", (one,))
    r = client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers())
    assert r.status_code == 200, r.text
    assert ids_of(shown(client, bbox)) == before - {two, beside}


def test_only_what_changed_since_the_last_time_is_sent_again(client, pg_dsn):
    bbox = around(client, pg_dsn)
    first = shown(client, bbox)
    assert set(first["cameras"]) == set(first["marks"])
    again = client.get("/api/area/shown", params={**AREA, "bbox": bbox, "known": marks(first)})
    assert ok(again) == {"marks": first["marks"], "cameras": {}, "named": first["named"]}
    assert len(again.content) < 400
    gone = client.by["98001"][0]
    hide(pg_dsn, gone)
    now = shown(client, bbox, marks(first))
    assert [k for k, v in now["marks"].items() if first["marks"].get(k) != v] in (
        [gone[-1]], [])  # fmt: skip
    assert set(now["cameras"]) <= {gone[-1]} and gone not in ids_of(now)
    # What is not a list of marks is as none: the whole list.
    assert set(shown(client, bbox, "x" * 300)["cameras"]) == set(now["marks"])


def test_the_cameras_shown_are_the_same_for_all_and_bounded(client, pg_dsn):
    bbox = around(client, pg_dsn)
    params = {**AREA, "bbox": bbox}
    nobody = client.get("/api/area/shown", params=params)
    signed = client.get("/api/area/shown", params=params, headers=headers("ana"))
    assert nobody.content == signed.content and "set-cookie" not in signed.headers
    # A commune the tables no longer know (merged since): the box alone, not nothing.
    renamed = ok(client.get("/api/area/shown", params={"insee": "97411", "bbox": bbox}))
    assert ids_of(renamed) == ids_of(nobody.json())
    for bad in ({"insee": "9", "bbox": bbox}, {**AREA, "bbox": "1,2"}, {**AREA, "bbox": "0,0,9,9"},
                AREA, {"bbox": bbox}):  # fmt: skip
        assert client.get("/api/area/shown", params=bad).status_code == 422


# --- France (measured, printed; skipped without its tables) -----------------------------

FRANCE = Path(os.environ.get("LACARTE_FRANCE_BUILD", regions.ROOT / "data/build/france"))


class NoDatabase:
    """The search's queries on a database with no contribution nor hidden camera."""

    def execute(self, *_):
        return self

    def fetchall(self):
        return []

    def __iter__(self):
        return iter(())


def france_rows(path: Path):
    """(camera id, kind, street, x, y) from the build's cameras.tsv.gz (the db export)."""
    import gzip

    with gzip.open(path, "rt") as f:
        for line in f:
            c = line.rstrip("\n").split("\t")
            wkb = shapely.from_wkb(bytes.fromhex(c[5]))
            street = None if c[-1] == r"\N" else c[-1]
            yield c[0], c[7], street, wkb.x, wkb.y


@pytest.mark.skipif(not (FRANCE / "jeu" / "tables.json").exists(), reason="no France tables")
def test_france_index_time_memory_and_queries():
    import tracemalloc

    tabs = gametables.read(FRANCE / "jeu")
    rows = list(france_rows(FRANCE / "db" / "cameras.tsv.gz")) if (
        FRANCE / "db" / "cameras.tsv.gz").exists() else []  # fmt: skip
    t = time.perf_counter()
    idx = areas.camera_index(areas.base_index(tabs), rows)
    built = time.perf_counter() - t
    tracemalloc.start()  # once more, for the memory it holds (slower under tracemalloc)
    again = areas.camera_index(areas.base_index(tabs), rows)
    mem = tracemalloc.get_traced_memory()[0]
    tracemalloc.stop()
    assert len(again.names) == len(idx.names)
    del again
    print(f"\nFrance: {len(rows)} cameras, {len(idx.communes)} communes, {len(idx.names)}"
          f" distinct names, {len(idx.places)} places; index {built:.2f} s,"
          f" {mem / 1e6:.0f} MB")  # fmt: skip
    for q in ("par", "saint", "lyon", "rue de la", "meduse", "zz"):
        t = time.perf_counter()
        body = areas.search_answer(NoDatabase(), idx, q, 4)
        ms = (time.perf_counter() - t) * 1000
        print(f"  q={q!r}: {ms:.1f} ms, communes {body['communes']['total']}, cameras"
              f" {body['cameras']['total']}, places {body['places']['total']}")  # fmt: skip
    assert idx.communes
