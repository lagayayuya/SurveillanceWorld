"""Surveillance Go's game on the server (migration 029, lacarte.api.game and score), in `live`
mode, with game tables of the tests' own (three units over the La Défense cameras, a fourth
with none): points at publish (the boards' +20 / +5 / +5, times the rarity, rounded), pending
and counted, contests, undo and restore, tiers and their rights, names (drawn, written,
held), badges, the dashboard, the profile, the leaderboard and the settings — their
privacy first."""

import dataclasses
import json
import random
import re
import uuid
import zlib
from datetime import date, timedelta

import psycopg
import pytest
import sessions
import shapely
import test_api_app
from fastapi.testclient import TestClient
from sessions import headers
from shapely import box
from test_api_app import TODAY

from lacarte import participation
from lacarte.api import app as api
from lacarte.api import game, gametables, leaderboard, live, score
from lacarte_jeu import names, points, rules

near_wall = test_api_app.near_wall  # a fixture: an outdoor camera, a point by a facade
KINDS = rules.game()["rarity"]["kinds"]["values"]
CLASSES = rules.game()["rarity"]["owner_classes"]["values"]
UNITS = {"75101": "Paris 1er Arrondissement", "75102": "Paris 2e Arrondissement",
         "92062": "Puteaux", "92044": "Levallois-Perret"}  # fmt: skip


def write_tables(d, conn, step="common", little=()):
    """jeu/ for the database's build: the region split into three units by longitude, a
    fourth one, without camera, a small square in its south-west corner (listed first: it
    wins over the third it lies in); every pair at `step`, 50 cameras of each kind
    everywhere (none unique), `little` units little surveyed."""
    build, *ll = conn.execute(
        "SELECT build_id, ST_XMin(bounds), ST_YMin(bounds), ST_XMax(bounds), ST_YMax(bounds)"
        " FROM meta").fetchone()  # fmt: skip
    (xmin, xmax), (ymin, ymax) = live.TO_M.transform([ll[0], ll[2]], [ll[1], ll[3]])
    rows = conn.execute(
        "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras ORDER BY ST_X(geom), camera_id"
    ).fetchall()
    xs = [r[1] for r in rows]
    cut = [xmin - 1000, xs[len(xs) // 3], xs[2 * len(xs) // 3], xmax + 1000]
    codes = ["75101", "75102", "92062"]
    by: dict[str, list[str]] = {}
    for cam, x, _ in rows:
        i = max(j for j in range(3) if x >= cut[j])
        by.setdefault(codes[i], []).append(cam)
    empty = box(xmin + 20, ymin + 20, xmin + 60, ymin + 60)
    assert not any(empty.buffer(200).covers(shapely.Point(x, y)) for _, x, y in rows)
    shapes = [("92044", empty)] + [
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
        "parent_names": {"75056": "Paris"}, "index": index}))  # fmt: skip
    (d / "tables.json").write_text(json.dumps({
        "version": 1, "build_id": build, "kinds": KINDS, "owner_classes": CLASSES,
        "pairs": {k: dict.fromkeys(CLASSES, step) for k in KINDS},
        "communes": {c: [0, 6 * len(ids), int(c in little), [50] * len(KINDS)]
                     for c, ids in by.items()},
        "parents": {"75101": "75056", "75102": "75056"}}))  # fmt: skip
    gametables.forget()


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn, tmp_path_factory):
    sessions.configure(pg_dsn)
    d = tmp_path_factory.mktemp("jeu") / "jeu"
    before = list(gametables.DIRS)
    gametables.DIRS[:] = [d]
    with psycopg.connect(pg_dsn) as conn:
        write_tables(d, conn)
    with TestClient(api.app) as c:
        c.jeu = d
        yield c
    gametables.DIRS[:] = before
    gametables.forget()


@pytest.fixture(autouse=True)
def fresh(pg_dsn, client):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions, live_fields, admin_log CASCADE")
        conn.execute("UPDATE site_thresholds SET value = 1 WHERE key = 'names_hold'")
        conn.execute("UPDATE accounts SET daily_limit = NULL, history_pseudonym = false,"
                     " created_on = NULL, public = false, leaderboard = false")  # fmt: skip
        write_tables(client.jeu, conn)
    api.limits.hits.clear()


@pytest.fixture(scope="module")
def build_id(pg_dsn, pg_loaded):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT build_id FROM meta").fetchone()[0]


@pytest.fixture(scope="module")
def domes(pg_dsn, pg_loaded):
    """Outdoor small domes of the build whose height is assumed and direction not surveyed:
    lines worth +20, and the position worth +5."""
    with psycopg.connect(pg_dsn) as conn:
        ids = [r[0] for r in conn.execute(
            "SELECT camera_id FROM cameras WHERE NOT indoor AND osm_type IS NOT NULL"
            " AND kind = 'dome' AND height_certainty = 'default'"
            " AND direction_certainty = 'default' ORDER BY camera_id LIMIT 4")]  # fmt: skip
        assert len(ids) == 4
        return [live.camera(conn, i) for i in ids]


def send(client, cam, build_id, kind, who="ana", uid=None, **fields):
    uid = uid or str(uuid.uuid4())
    body = {"kind": kind, "uuid": uid, "camera": cam.camera_id, "build_id": build_id,
            "day": TODAY, "on_site": True, **fields}  # fmt: skip
    return uid, client.post("/api/contributions", json=body, headers=headers(who))


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def row(pg_dsn, uid, cols="points, payload->'game', status"):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute(f"SELECT {cols} FROM contributions WHERE uuid = %s",
                            (uid,)).fetchone()  # fmt: skip


def age(pg_dsn, uid, days):
    """A row published `days` days earlier (as the owner: the trigger lets only it)."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET published_on = published_on - %s,"
                     " received_on = received_on - %s WHERE uuid = %s",
                     (days, days, uid))  # fmt: skip


def account(pg_dsn, who):
    return sessions.account_id(who, pg_dsn)


def give(pg_dsn, who, pts, cam=None):
    """`pts` counted points: a published sighting of the account's, 8 days old, of `cam` or
    of the build's last camera (none of the tests' domes)."""
    uid = str(uuid.uuid4())
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
            " build_id, author_id, day, answer, geom, payload, body_sha256, osm_tags, status,"
            " points) SELECT %(u)s, 'verify', c.camera_id, c.osm_type, c.osm_id,"
            " c.osm_version, 'b',"
            " %(a)s, current_date, 'present', ST_SetSRID(ST_MakePoint(0, 0), 2154), '{}', 'x',"
            " '{}', 'published', %(p)s FROM cameras c WHERE c.camera_id = coalesce(%(c)s,"
            " (SELECT max(camera_id) FROM cameras WHERE osm_type IS NOT NULL))",
            {"u": uid, "c": cam, "a": account(pg_dsn, who), "p": pts},
        )  # fmt: skip
    age(pg_dsn, uid, 8)
    return uid


def sheet(client, cam_id, who=None):
    return ok(client.get("/api/camera", params={"camera": cam_id},
                         headers=headers(who) if who else {}))  # fmt: skip


# --- points at publish (board « Fiche »: +20 on an empty line, +5 on a surveyed one) ---------


def test_an_empty_line_is_20_a_surveyed_one_5_and_toujours_la_5(client, domes, build_id, pg_dsn):
    cam = domes[0]
    s = sheet(client, cam.camera_id)
    assert s["rarity"] == {"step": "common", "multiplier_pct": 100}
    assert s["points"]["height"] == 20 and s["points"]["position"] == 5
    assert s["points"]["still_there"] == 5
    u1, r1 = send(client, cam, build_id, "height", answer="first")
    assert ok(r1)["game"]["points"] == 20 and r1.json()["game"]["lines"] == {"height": 20}
    pts, g, _ = row(pg_dsn, u1)
    assert pts == 20 and g == {"step": "common", "lines": {"height": 20},
                               "commune": score.communes(None, gametables.for_build(
                                   build_id), [cam.camera_id])[cam.camera_id]}  # fmt: skip
    u2, r2 = send(client, cam, build_id, "verify", who="bob", answer="present")
    assert ok(r2)["game"]["points"] == 5
    # A correction of a line another surveyed: +5.
    u3, r3 = send(client, cam, build_id, "height", who="bob", answer="upper")
    assert ok(r3)["game"]["lines"] == {"height": 5}
    # « Je ne sais pas » earns nothing, and is no legacy row (points 0, not NULL).
    u4, r4 = send(client, cam, build_id, "tilt", who="bob", answer="unknown")
    assert row(pg_dsn, u4)[0] == 0


def test_correcting_one_s_own_answer_earns_nothing(client, domes, build_id, pg_dsn):
    cam = domes[0]
    _, r1 = send(client, cam, build_id, "height", answer="first")
    _, r2 = send(client, cam, build_id, "height", answer="upper")
    assert ok(r1)["game"]["points"] == 20 and ok(r2)["game"]["points"] == 0
    _, r3 = send(client, cam, build_id, "verify", answer="present")
    _, r4 = send(client, cam, build_id, "verify", answer="present")
    assert ok(r3)["game"]["points"] == 5 and ok(r4)["game"]["points"] == 0
    # And her sheet says so: 0 on the lines she was paid for, not to anyone else.
    mine, theirs = sheet(client, cam.camera_id, "ana"), sheet(client, cam.camera_id)
    assert mine["points"]["height"] == 0 and mine["points"]["still_there"] == 0
    assert theirs["points"]["height"] == 5 and theirs["points"]["still_there"] == 5


def test_a_shape_that_offers_lines_credits_them_with_the_shape(client, domes, build_id, pg_dsn):
    """Board « Modif · multi-boules »: « 1 modification +45 » — the shape +5, the direction
    and the tilt it makes offered +20 each."""
    cam = domes[1]
    s = sheet(client, cam.camera_id)
    assert s["lines"]["direction"]["status"] != "surveyed"
    _, r = send(client, cam, build_id, "shape", answer="multidome", dome_count=3)
    lines = ok(r)["game"]["lines"]
    assert lines["shape"] == 5 and lines["direction"] == 20
    assert r.json()["game"]["points"] == sum(lines.values())
    # The direction now offered is worth 0 to whoever comes after.
    assert sheet(client, cam.camera_id, "bob")["points"]["direction"] == 0


def test_points_are_times_the_rarity_rounded_and_fixed_at_publish(client, domes, build_id,
                                                                   pg_dsn):  # fmt: skip
    """Board « Fiche rare »: très rare ×1,75 → +9 on a correction, +35 on an empty line."""
    cam = domes[2]
    u1, r1 = send(client, cam, build_id, "height", answer="first")
    assert ok(r1)["game"]["points"] == 20
    with psycopg.connect(pg_dsn) as conn:
        write_tables(client.jeu, conn, step="very_rare")
    s = sheet(client, cam.camera_id, "bob")
    assert s["rarity"] == {"step": "very_rare", "multiplier_pct": 175}
    assert s["points"]["position"] == 9 and s["points"]["direction"] == 35
    _, r2 = send(client, cam, build_id, "verify", who="bob", answer="present")
    assert ok(r2)["game"]["points"] == 9 and r2.json()["game"]["rarity"]["step"] == "very_rare"
    assert row(pg_dsn, u1)[0] == 20  # written at publish: the tables changed, not its points


def test_a_little_surveyed_commune_takes_one_step_more(client, domes, build_id, pg_dsn):
    cam = domes[0]
    tabs = gametables.for_build(build_id)
    code = tabs.camera_commune[cam.camera_id]
    with psycopg.connect(pg_dsn) as conn:
        write_tables(client.jeu, conn, little=(code,))
    assert sheet(client, cam.camera_id)["rarity"]["step"] == "uncommon"
    _, r = send(client, cam, build_id, "verify", answer="present")
    assert ok(r)["game"]["points"] == 6  # 5 × 1.25 = 6.25


def test_an_add_pays_its_position_and_each_answer_once(client, domes, build_id, pg_dsn):
    """Board « Ajouter · infos »: position, forme, propriétaire, « 3 infos +60 »."""
    lon, lat = live.TO_LL.transform(domes[0].x + 9, domes[0].y + 9)
    uid = str(uuid.uuid4())
    r = client.post("/api/contributions", headers=headers(), json={
        "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
        "lon": lon, "lat": lat, "placement": "free", "name_draw": 2})  # fmt: skip
    body = ok(r)
    assert body["game"]["lines"] == {"position": 20} and body["game"]["pending"] is True
    added = participation.added_id(uid)
    g = row(pg_dsn, uid)[1]
    assert g["commune"] == gametables.for_build(build_id).camera_commune[domes[0].camera_id]
    cam = live.added(live.add_template(psycopg.connect(pg_dsn)), added, 0, 0)
    # Its shape not said: nothing is offered yet, the position alone is surveyed (« 1 / 6 »).
    unshaped = sheet(client, added)
    assert unshaped["kind"] == "unknown" and unshaped["surveyed"]["n"] == 1
    assert [unshaped["lines"][k]["status"] for k in ("direction", "tilt")] == ["empty", "empty"]
    total = 20
    for kind, answer in (("shape", "bullet"), ("operator", "business")):
        _, r = send(client, cam, build_id, kind, answer=answer)
        assert ok(r)["game"]["lines"][{"shape": "shape", "operator": "owner"}[kind]] == 20
        total += r.json()["game"]["points"]
    assert r.json()["game"]["account"]["pending"] == total
    # Its name: the draw she kept, the creature of the shape she gave.
    assert r.json()["game"]["camera"]["name"] == names.camera_name(added, "fixed", 2).text
    _, again = send(client, cam, build_id, "shape", answer="dome")
    assert ok(again)["game"]["points"] == 0  # the shape was paid with the add
    # A shape corrected later does not rename the camera.
    assert sheet(client, added)["name"] == names.camera_name(added, "fixed", 2).text


def test_an_add_s_multi_dome_pays_the_lines_it_offers(client, domes, build_id):
    """What the add announces (web/src/go/ajouter tally): the position, then the shape with the
    direction and the tilt it offers (rules/game.yaml offered)."""
    lon, lat = live.TO_LL.transform(domes[0].x + 9, domes[0].y + 9)
    uid = str(uuid.uuid4())
    ok(client.post("/api/contributions", headers=headers(), json={
        "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
        "lon": lon, "lat": lat, "placement": "free", "name_draw": 2}))  # fmt: skip
    cam = dataclasses.replace(domes[0], camera_id=participation.added_id(uid))
    _, r = send(client, cam, build_id, "shape", answer="multidome")
    assert ok(r)["game"]["lines"] == {"shape": 20, "direction": 20, "tilt": 20}
    assert sheet(client, cam.camera_id)["surveyed"]["n"] == 4


def test_a_ptz_s_height_is_offered_as_the_rules_say(client, domes, build_id):
    """rules/game.yaml `offered`: the height is asked for every kind but the PTZ
    (rules/questions.yaml height.modify_excludes). The sheet says so, and its « n / 6 » is the
    count the game's tables make (lacarte_jeu.points.line_states)."""
    lon, lat = live.TO_LL.transform(domes[0].x + 12, domes[0].y + 12)
    uid = str(uuid.uuid4())
    ok(client.post("/api/contributions", headers=headers(), json={
        "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
        "lon": lon, "lat": lat, "placement": "free", "name_draw": 2}))  # fmt: skip
    cam = dataclasses.replace(domes[0], camera_id=participation.added_id(uid))
    _, r = send(client, cam, build_id, "shape", answer="ptz")
    assert ok(r)["game"]["lines"] == {"shape": 20, "height": 20, "direction": 20, "tilt": 20}
    s = sheet(client, cam.camera_id)
    assert {k: s["lines"][k]["status"] for k in ("height", "direction", "tilt")} == dict.fromkeys(
        ("height", "direction", "tilt"), "offered")  # fmt: skip
    known = {"position": True, "shape": True}
    assert s["surveyed"]["n"] == points.surveyed_count(points.line_states("ptz", known)) == 5


# --- what a send is announced to earn: the browser's sum (points.send_points, web/src/go/game/
# points.ts sendPoints) from what the API gives it is what the API pays --------------------------

KIND_OF = {"dome": "dome", "bullet": "fixed", "ptz": "ptz", "multi": "panorama",
           "multidome": "multidome"}  # fmt: skip


def uneven_tables(client, conn):
    """Rarities that differ with the kind and the owner, a commune with no PTZ nor multi-dome."""
    write_tables(client.jeu, conn, little=("75101", "92062"))
    file = client.jeu / "tables.json"
    t = json.loads(file.read_text())
    steps = [s for s in rules.STEPS if s != "unique"]
    t["pairs"] = {k: {c: steps[(i + 2 * j) % 4] for j, c in enumerate(CLASSES)}
                  for i, k in enumerate(KINDS)}  # fmt: skip
    for row_ in t["communes"].values():
        row_[3] = [0 if k in ("ptz", "multidome") else 7 for k in KINDS]
    file.write_text(json.dumps(t))
    gametables.forget()
    return t


def pieces_of(answers):
    lines = {"operator": "owner"}
    for kind, answer in answers:
        if answer in ("unknown", "not_visible"):
            continue
        extra = {"kind": KIND_OF[answer]} if kind == "shape" else {}
        if kind == "operator":
            extra = {"owner": "public" if answer == "public" else "private_outdoor"}
        yield {"line": lines.get(kind, kind), **extra}


def pay(client, cam, build_id, answers, who="ana"):
    lines: dict[str, int] = {}
    for kind, answer in answers:
        field = "direction" if kind == "direction" and isinstance(answer, int) else "answer"
        _, r = send(client, cam, build_id, kind, who=who, **{field: answer})
        for k, v in ok(r)["game"]["lines"].items():
            lines[k] = lines.get(k, 0) + v
    return lines


def announced(worth):
    return {k: v for k, v in worth["lines"].items() if v}


@pytest.mark.parametrize("answers", [
    [("shape", "bullet"), ("operator", "business"), ("direction", 90), ("height", "first")],
    [("shape", "multidome"), ("operator", "public"), ("height", "upper")],
    [("shape", "ptz"), ("operator", "household")],
    [("shape", "multi"), ("height", "unknown")],
    [("shape", "unknown"), ("direction", "not_visible"), ("operator", "unknown")],
])  # fmt: skip
def test_an_add_earns_what_its_place_says_it_will(client, domes, build_id, pg_dsn, answers):
    with psycopg.connect(pg_dsn) as conn:
        tables = uneven_tables(client, conn)
    lon, lat = live.TO_LL.transform(domes[0].x + 9, domes[0].y + 9)
    place = {"lon": lon, "lat": lat}
    said = ok(client.post("/api/modify/preview", json={"add": True, **place}, headers=headers()))
    assert said["build_id"] == tables["build_id"]
    assert said["game"]["kind"] == "unknown" and said["game"]["commune"]["code"] in UNITS
    new = {"kind": said["game"]["kind"], "owner": "unknown", "known": {},
           "commune": said["game"]["commune"]["code"], "counted": False, "new": True}  # fmt: skip
    worth = points.send_points(new, [{"line": "position"}, *pieces_of(answers)], tables)
    uid = str(uuid.uuid4())
    r = ok(client.post("/api/contributions", headers=headers(), json={
        "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
        **place, "placement": "free"}))  # fmt: skip
    cam = dataclasses.replace(domes[0], camera_id=participation.added_id(uid))
    lines = {**r["game"]["lines"], **pay(client, cam, build_id, answers)}
    s = sheet(client, cam.camera_id, "ana")
    assert (announced(worth), worth["step"]) == (lines, s["rarity"]["step"])
    assert worth["total"] == s["pending_points"]["points"]
    assert set(s["paid"]) == set(lines) and sheet(client, cam.camera_id)["paid"] == []


def as_the_browser_reads_it(s):
    """web/src/go/modifier/worth.ts cameraOf."""
    return {"kind": s["kind"], "owner": s["lines"]["owner"]["value"],
            "known": {k: ln.get("under", ln["status"]) == "surveyed"
                      for k, ln in s["lines"].items()},
            "commune": s["commune"]["code"], "counted": not s["added"],
            "paid": s["paid"]}  # fmt: skip


def test_a_change_earns_what_the_sheet_says_it_will(client, domes, build_id, pg_dsn):
    """Several sends one after the other on one camera, by two accounts: a shape that offers
    lines, then one that asks them again (surveyed under it, or not), the lines already paid."""
    with psycopg.connect(pg_dsn) as conn:
        tables = uneven_tables(client, conn)
    cam = domes[0]
    for who, answers in [
        ("ana", [("operator", "public"), ("direction", 40)]),
        ("ana", [("shape", "multidome"), ("height", "first")]),
        ("bob", [("shape", "bullet"), ("operator", "business"), ("direction", 90),
                 ("tilt", "slight")]),
        ("ana", [("shape", "ptz"), ("operator", "public")]),
        ("bob", [("shape", "dome"), ("height", "upper"), ("tilt", "steep")]),
    ]:  # fmt: skip
        read = as_the_browser_reads_it(sheet(client, cam.camera_id, who))
        worth = points.send_points(read, pieces_of(answers), tables)
        assert announced(worth) == pay(client, cam, build_id, answers, who), answers
        assert worth["step"] == sheet(client, cam.camera_id)["rarity"]["step"]


# --- pending and counted ---------------------------------------------------------------------


def dashboard(client, who="ana", **params):
    return ok(client.get("/api/me/dashboard", params=params, headers=headers(who)))


def test_pending_until_a_confirmation_or_the_seventh_day(client, domes, build_id, pg_dsn):
    cam, other = domes[0], domes[1]
    u1, _ = send(client, cam, build_id, "height", answer="first")
    u2, _ = send(client, other, build_id, "height", answer="first")
    d = dashboard(client)
    assert d["points"] == {"total": 0, "month": 0, "legacy": 0, "pending": 40}
    assert d["reviewing"] == 0  # her change of the old queue, unread by the team: said, not counted
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        old = conn.execute("UPDATE contributions SET status = 'pending', points = NULL"
                           " WHERE uuid = %s RETURNING points", (u2,)).fetchall()  # fmt: skip
        assert len(old) == 1 and dashboard(client)["reviewing"] == 1
        conn.execute("UPDATE contributions SET status = 'published', points = 20"
                     " WHERE uuid = %s", (u2,))  # fmt: skip
    due = (date.today() + timedelta(days=7)).isoformat()
    assert [(p["uuid"], p["counts_on"], p["waits"]) for p in d["pending"]] == [
        (u, due, "confirmation") for u in sorted((u1, u2), reverse=True)
    ]
    # Another account confirms the first camera: it counts today.
    send(client, cam, build_id, "verify", who="bob", answer="present")
    d = dashboard(client)
    assert d["points"]["total"] == 20 and d["points"]["pending"] == 20
    assert [p["uuid"] for p in d["pending"]] == [u2]
    # The second counts on its seventh day, not the sixth.
    age(pg_dsn, u2, 6)
    assert dashboard(client)["points"]["pending"] == 20
    age(pg_dsn, u2, 1)
    assert dashboard(client)["points"] == {"total": 40, "month": 40 if (
        date.today() - timedelta(days=7)).month == date.today().month else 20,
        "legacy": 0, "pending": 0}  # fmt: skip


def test_a_contest_freezes_and_a_confirmation_still_counts(client, domes, build_id, pg_dsn):
    cam = domes[0]
    u1, _ = send(client, cam, build_id, "height", answer="first")
    b1, _ = send(client, cam, build_id, "height", who="bob", answer="upper")  # another value
    age(pg_dsn, u1, 10)
    age(pg_dsn, b1, 10)  # the same day: within her seven
    d = dashboard(client)
    assert d["points"]["total"] == 0
    assert d["pending"][0]["counts_on"] is None and d["pending"][0]["waits"] == "contest"
    # A deletion request also contests; a « pas vu » alone does not.
    u2, _ = send(client, domes[1], build_id, "height", answer="first")
    give(pg_dsn, "bob", 1000)
    b2, r = send(client, domes[1], build_id, "remove", who="bob")
    assert ok(r)["status"] == "pending"
    age(pg_dsn, u2, 10)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET received_on = received_on - 10 WHERE uuid = %s",
                     (b2,))  # fmt: skip
    assert dashboard(client)["points"]["total"] == 0
    # Someone confirms the first camera: its points count.
    send(client, cam, build_id, "verify", who="cid", answer="present")
    assert dashboard(client)["points"]["total"] == 20


def test_an_undo_zeroes_and_a_restore_gives_back(client, domes, build_id, pg_dsn):
    cam = domes[0]
    u1, _ = send(client, cam, build_id, "height", answer="first")
    age(pg_dsn, u1, 8)
    assert dashboard(client)["points"]["total"] == 20
    ok(client.post("/api/contributions/undo", json={"uuid": u1}, headers=headers()))
    d = dashboard(client)
    assert d["points"]["total"] == 0 and d["pending"] == []
    ok(client.post("/api/contributions/restore", json={"uuid": u1}, headers=headers()))
    assert dashboard(client)["points"]["total"] == 20
    # Her sheet's « après l'envoi » box: the pending points, their day, the undo.
    u2, _ = send(client, domes[1], build_id, "height", answer="first")
    box_ = sheet(client, domes[1].camera_id, "ana")["pending_points"]
    assert box_["lines"] == ["height"]
    assert box_["points"] == 20 and box_["uuids"] == [u2] and box_["undo"] is True
    assert box_["counts_on"] == (date.today() + timedelta(days=7)).isoformat()
    assert sheet(client, domes[1].camera_id)["pending_points"] is None
    # She corrects her own answer (worth nothing more): « annuler » takes both back, or the
    # second would stand with nothing left to undo it.
    before = sheet(client, domes[1].camera_id, "ana")["lines"]["height"]["value"]
    u3, _ = send(client, domes[1], build_id, "height", answer="ground")
    assert sheet(client, domes[1].camera_id, "ana")["lines"]["height"]["value"] != before
    box_ = sheet(client, domes[1].camera_id, "ana")["pending_points"]
    assert box_["points"] == 20 and box_["uuids"] == sorted([u2, u3])
    for uid in box_["uuids"]:
        ok(client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers()))
    after = sheet(client, domes[1].camera_id, "ana")
    assert after["pending_points"] is None and after["lines"]["height"]["status"] != "surveyed"


# --- tiers and their rights ------------------------------------------------------------------


def test_each_right_waits_for_its_tier(client, domes, build_id, pg_dsn, near_wall):
    cam, to = near_wall
    send(client, domes[0], build_id, "height", answer="first")
    # 0 points: no rename, no move of another's camera; asking the team for a deletion is
    # everyone's (2026-12-28; before, from 1000 points).
    assert sheet(client, domes[1].camera_id, "ana")["rights"]["request_removal"] == {
        "allowed": True, "missing": 0}  # fmt: skip
    assert ok(send(client, domes[1], build_id, "remove")[1])["status"] == "pending"
    _, r = send(client, domes[0], build_id, "name", answer="Gertrude")
    assert (r.status_code, r.json()) == (403, {"error": "tier_rename"})
    rights = sheet(client, domes[0].camera_id, "ana")["rights"]
    assert rights["rename"] == {"allowed": False, "missing": 100, "needs_change": False}
    give(pg_dsn, "ana", 99)
    assert send(client, domes[0], build_id, "name", answer="Gertrude")[1].status_code == 403
    give(pg_dsn, "ana", 1)  # 100: repéreur·se
    assert ok(send(client, domes[0], build_id, "name", answer="Gertrude")[1])["status"] == (
        "published"
    )
    lon, lat = to
    body = {"lon": lon, "lat": lat, "placement": "free"}
    assert send(client, cam, build_id, "move", **body)[1].json() == {"error": "tier_move_other"}
    give(pg_dsn, "ana", 200)  # 300: arpenteur·se
    assert ok(send(client, cam, build_id, "move", **body)[1])["status"] == "published"
    give(pg_dsn, "ana", 700)  # 1000: vigie, a name and no right of its own
    # Pending points never open a right; staff are not exempt.
    give(pg_dsn, "rev", 0)
    uid = give(pg_dsn, "rvw", 500)
    age(pg_dsn, uid, -8)  # published today: pending
    assert not game.allows(psycopg.connect(pg_dsn), account(pg_dsn, "rvw"), "move_other")
    tier = dashboard(client)["tier"]
    assert tier["tier"] == "vigie" and tier["next"] is None


def test_a_rename_needs_a_change_of_one_s_own_not_a_sighting(client, domes, build_id, pg_dsn):
    give(pg_dsn, "ana", 150)
    send(client, domes[0], build_id, "verify", answer="present")
    _, r = send(client, domes[0], build_id, "name", answer="Gertrude")
    assert r.json() == {"error": "rename_needs_change"}
    u, _ = send(client, domes[0], build_id, "height", answer="first")
    ok(client.post("/api/contributions/undo", json={"uuid": u}, headers=headers()))
    assert send(client, domes[0], build_id, "name", answer="Gertrude")[1].status_code == 403
    send(client, domes[0], build_id, "tilt", answer="slight")
    assert ok(send(client, domes[0], build_id, "name", answer="Gertrude")[1])["game"]["points"] == 0


# --- names -----------------------------------------------------------------------------------


def test_a_camera_s_drawn_name_follows_its_build_kind(client, domes):
    cam = domes[0]
    assert sheet(client, cam.camera_id)["name"] == names.camera_name(cam.camera_id, "dome").text


def test_a_written_name_is_checked_with_its_reason(client, domes, build_id):
    give_change = send(client, domes[0], build_id, "height", answer="first")
    assert give_change[1].status_code == 200
    for text, reason in (
        ("www.x.fr", "link"),
        ("Œil 42", "number"),
        ("ab", "too_short"),
        ("Une Très Très Longue Méduse", "too_long"),
        ("<b>", "characters"),
    ):
        _, r = send(client, domes[0], build_id, "name", answer=text)
        assert r.json() == {"error": f"name_{reason}"}, text


def team(pg_dsn, uid, keep):
    """The team's gesture on a held name (game.decide_held, what lacarte.api.suivi calls):
    kept (restored), or refused (an undo event of the team's); once only."""
    with psycopg.connect(pg_dsn) as conn, conn.transaction():
        assert game.decide_held(conn, account(pg_dsn, "rev"), [uid], keep) == [uid]
        assert game.decide_held(conn, account(pg_dsn, "rev"), [uid], keep) == []


def test_a_name_perhaps_a_person_s_waits_for_the_team(client, domes, build_id, pg_dsn):
    cam = domes[0]
    drawn = names.camera_name(cam.camera_id, "dome").text
    give(pg_dsn, "ana", 100)
    send(client, cam, build_id, "height", answer="first")
    uid, r = send(client, cam, build_id, "name", answer="Jean Dupont")
    assert ok(r) == {"uuid": uid, "status": "held", "new": True}
    # Held: a `name` row undone, why alert, by no one, no event, no points; not in force.
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute(
            "SELECT status, undone_why, undone_by_id, points, payload->'held',"
            " (SELECT count(*) FROM contribution_events e WHERE e.uuid = c.uuid)"
            " FROM contributions c WHERE uuid = %s", (uid,)).fetchone() == (
            "undone", "alert", None, 0, True, 0)  # fmt: skip
    s = sheet(client, cam.camera_id)
    assert s["name"] == drawn and "Jean Dupont" not in json.dumps(s)
    history = client.get("/api/camera/history", params={"camera": cam.camera_id})
    assert "Jean Dupont" not in history.text
    # Its author cannot « rétablir » it; the same send again: still held; another body: 409.
    client.post("/api/contributions/restore", json={"uuid": uid}, headers=headers())
    assert row(pg_dsn, uid, "status")[0] == "undone"
    assert ok(send(client, cam, build_id, "name", uid=uid, answer="Jean Dupont")[1]) == {
        "uuid": uid, "status": "held", "new": False}  # fmt: skip
    assert send(client, cam, build_id, "name", uid=uid, answer="Autre")[1].status_code == 409
    # The team keeps it: published, the camera bears it, the resend says so.
    team(pg_dsn, uid, keep=True)
    assert sheet(client, cam.camera_id)["name"] == "Jean Dupont"
    again = ok(send(client, cam, build_id, "name", uid=uid, answer="Jean Dupont")[1])
    assert again["status"] == "published" and again["new"] is False
    # Kept, an ordinary name: in the history; undone by its author, its entry without its
    # text (tests/test_names_withdrawn.py), and its resend says undone, not refused.
    history = client.get("/api/camera/history", params={"camera": cam.camera_id})
    assert "Jean Dupont" in history.text
    ok(client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers()))
    history = client.get("/api/camera/history", params={"camera": cam.camera_id})
    assert "Jean Dupont" not in history.text and sheet(client, cam.camera_id)["name"] == drawn
    assert [e["what"] for e in history.json()["history"] if e.get("withdrawn")] == [
        "undone", "restored", "named"]  # fmt: skip
    resend = ok(send(client, cam, build_id, "name", uid=uid, answer="Jean Dupont")[1])
    assert resend["status"] == "undone"
    # An add's written name: the add is published with its drawn name, the name held
    # beside it (its add as target); refused, it stays undone and the resend says so.
    lon, lat = live.TO_LL.transform(cam.x + 9, cam.y + 9)
    add = str(uuid.uuid4())
    body = ok(client.post("/api/contributions", headers=headers(), json={
        "kind": "add", "uuid": add, "build_id": build_id, "day": TODAY, "on_site": True,
        "lon": lon, "lat": lat, "placement": "free", "name": "Marie Coupole"}))  # fmt: skip
    assert body["status"] == "published" and body["name_held"] is True
    added = participation.added_id(add)
    assert sheet(client, added)["name"] == names.camera_name(added, "unknown", 0).text
    with psycopg.connect(pg_dsn) as conn:
        h, target, payload = conn.execute(
            "SELECT uuid::text, target::text, payload FROM contributions WHERE kind = 'name'"
            " AND camera_id = %s", (added,)).fetchone()  # fmt: skip
        add_payload = conn.execute("SELECT payload FROM contributions WHERE uuid = %s",
                                   (add,)).fetchone()[0]  # fmt: skip
    assert "name" not in add_payload
    assert target == add and payload["origin"] == "add" and payload["held"] is True
    team(pg_dsn, h, keep=False)
    assert sheet(client, added)["name"] != "Marie Coupole"
    with psycopg.connect(pg_dsn) as conn:
        assert game.held_state(conn, h) == "refused"


def test_with_the_noms_switch_off_a_name_is_published_and_flagged(client, domes, build_id,
                                                                  pg_dsn):  # fmt: skip
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = 0 WHERE key = 'names_hold'")
    give(pg_dsn, "ana", 100)
    send(client, domes[0], build_id, "height", answer="first")
    uid, r = send(client, domes[0], build_id, "name", answer="Jean Dupont")
    assert ok(r)["status"] == "published"
    assert row(pg_dsn, uid, "payload->'name_alert'")[0] is True
    # « Madame Coupole »: no first name, no alert.
    uid, _ = send(client, domes[0], build_id, "name", answer="Madame Coupole")
    assert row(pg_dsn, uid, "payload ? 'name_alert'")[0] is False


# --- badges, dashboard, profile, leaderboard, settings ---------------------------------------


def test_badges_count_counted_rows_only(client, domes, build_id, pg_dsn):
    for cam in domes[:3]:
        u, _ = send(client, cam, build_id, "verify", answer="present")
        age(pg_dsn, u, 8)
    u, _ = send(client, domes[0], build_id, "height", answer="first")
    age(pg_dsn, u, 8)
    send(client, domes[3], build_id, "height", answer="first")  # pending: no badge
    b = dashboard(client)["badges"]
    fam = b["families"]
    assert fam["fact_checker"] == {"level": 0, "count": 3, "next": 10}
    assert fam["contestataire"]["count"] == 1 and fam["voyeur"]["count"] == 0
    assert fam["cameraphile"]["count"] == 1 and b["shapes"] == ["dome"]
    tabs = gametables.for_build(build_id)
    towns = {tabs.town(tabs.camera_commune[c.camera_id]) for c in domes[:3]}
    assert fam["pelerin"]["count"] == len(towns)
    assert b["of"] == 7 and b["earned"] == 0


def test_an_add_in_a_commune_without_camera_pioneers_it(client, build_id, pg_dsn):
    tabs = gametables.for_build(build_id)
    xmin, ymin, xmax, ymax = tabs.index["index"][0][1:5]
    x, y = (xmin + xmax) / 2, (ymin + ymax) / 2
    lon, lat = live.TO_LL.transform(x, y)
    with psycopg.connect(pg_dsn) as conn:
        template = live.add_template(conn)
    ids = []
    for who in ("bob", "ana"):  # bob first: the commune is his
        uid = str(uuid.uuid4())
        ok(client.post("/api/contributions", headers=headers(who), json={
            "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
            "lon": lon, "lat": lat, "placement": "free"}))  # fmt: skip
        assert row(pg_dsn, uid)[1]["commune"] == "92044"
        age(pg_dsn, uid, 8)
        ids.append(participation.added_id(uid))
    assert template is not None
    assert dashboard(client, "bob")["badges"]["families"]["pionnier"]["count"] == 1
    assert dashboard(client, "ana")["badges"]["families"]["pionnier"]["count"] == 0
    assert dashboard(client, "ana")["badges"]["families"]["voyeur"]["count"] == 1


def test_the_dashboard_s_inventory_ranks_and_communes(client, domes, build_id, pg_dsn):
    u, _ = send(client, domes[0], build_id, "height", answer="first")
    age(pg_dsn, u, 8)
    send(client, domes[1], build_id, "verify", answer="present")  # a sighting: no camera of hers
    give(pg_dsn, "bob", 50)
    d = dashboard(client)
    inv = d["inventory"]
    assert inv["counts"] == {"all": 1, "created": 0, "modified": 1}
    [c] = inv["cameras"]
    assert c["camera"] == domes[0].camera_id and c["kind"] == "dome" and c["rarity"] == "common"
    assert c["surveyed"]["of"] == 6 and c["created"] is False
    assert c["commune"]["code"] in UNITS and "street" not in c and c["added"] == TODAY
    # The camera's point (the commune's plan), on a public profile too.
    # In degrees, where its sheet puts it (not the projection's metres: a plan drawn anywhere).
    assert c["at"] == sheet(client, domes[0].camera_id)["lines"]["position"]["value"]
    assert -180 <= c["at"][0] <= 180 and 40 < c["at"][1] < 52
    assert d["cameras"] == 1 and len(d["communes"]) == 1
    # Not listed (private): her rank as if she were, among those listed (none yet).
    assert d["rank"]["listed"] is False and d["rank"]["all"] == 1
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET public = true, leaderboard = true"
                     " WHERE pseudonym = 'bob'")  # fmt: skip
    assert dashboard(client)["rank"]["all"] == 2
    assert dashboard(client, which="created")["inventory"]["cameras"] == []


def dated(pg_dsn, uid, day, changed=None):
    """A row made on `day`, published on it or on `changed`."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET day = %s, received_on = %s, published_on = %s"
                     " WHERE uuid = %s", (day, day, changed or day, uid))  # fmt: skip


def test_her_cameras_are_the_last_added_first_and_a_change_moves_none(
    client, domes, build_id, pg_dsn
):
    """The day a camera was added is that of her first change of it that counts: an old one
    touched again stays where it was. « Je ne sais pas » and a sighting add nothing."""
    days = ["2026-10-21", "2026-11-03", "2026-12-19"]
    for cam, day in zip(domes[:3], days, strict=True):
        uid, r = send(client, cam, build_id, "height", answer="first")
        ok(r)
        dated(pg_dsn, uid, day)
    ok(send(client, domes[0], build_id, "height", answer="upper")[1])  # today, the oldest
    for kind, answer in (("tilt", "unknown"), ("verify", "present")):
        uid, r = send(client, domes[1], build_id, kind, answer=answer)
        ok(r)
        dated(pg_dsn, uid, "2026-10-01")
    listed = [(c["camera"], c["added"]) for c in dashboard(client)["inventory"]["cameras"]]
    assert listed == [(domes[i].camera_id, days[i]) for i in (2, 1, 0)]
    # Added the same day, the last one sent comes first.
    ok(send(client, domes[3], build_id, "height", answer="first")[1])
    lon, lat = live.TO_LL.transform(domes[0].x + 9, domes[0].y + 9)
    uid = str(uuid.uuid4())
    ok(client.post("/api/contributions", headers=headers(), json={
        "kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
        "lon": lon, "lat": lat, "placement": "free", "name_draw": 2}))  # fmt: skip
    mine = participation.added_id(uid)
    order = [mine, domes[3].camera_id, domes[2].camera_id, domes[1].camera_id, domes[0].camera_id]
    ids = lambda **q: [c["camera"] for c in dashboard(client, **q)["inventory"]["cameras"]]  # noqa: E731
    assert ids() == order
    assert ids(which="created") == [mine] and ids(which="modified") == order[1:]


def many(pg_dsn, who, n):
    """`n` cameras of the build changed once each by the account, seven a day, one in five by a
    row of the old queue (no points, no order of publication); their ids."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        cams = [r[0] for r in conn.execute(
            "SELECT camera_id FROM cameras WHERE osm_type IS NOT NULL ORDER BY camera_id"
            " LIMIT %s", (n,))]  # fmt: skip
        assert len(cams) == n
        for i, cam in enumerate(cams):
            conn.execute(
                "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
                " build_id, author_id, day, answer, geom, payload, body_sha256, osm_tags, status,"
                " points) SELECT %s, 'height', c.camera_id, c.osm_type, c.osm_id, c.osm_version,"
                " 'b', %s, DATE '2026-12-20' - %s, 'first', ST_SetSRID(ST_MakePoint(0, 0), 2154),"
                " '{}', 'x', '{}', %s, %s FROM cameras c WHERE c.camera_id = %s",
                (str(uuid.uuid4()), account(pg_dsn, who), i // 7,
                 *(("applied", None) if i % 5 == 0 else ("published", 0)), cam),
            )  # fmt: skip
    return cams


def test_pages_of_24_repeat_and_skip_no_camera(client, build_id, pg_dsn):
    """Seven cameras a day over three pages: a day cut by a page's edge keeps its order."""
    cams = many(pg_dsn, "ana", 60)
    whole = dashboard(client, limit=100)["inventory"]["cameras"]
    assert len(whole) == 60 and {c["camera"] for c in whole} == set(cams)
    assert [c["added"] for c in whole] == sorted((c["added"] for c in whole), reverse=True)
    for which in ("all", "modified"):
        pages = [dashboard(client, which=which, offset=o)["inventory"] for o in (0, 24, 48)]
        assert [len(p["cameras"]) for p in pages] == [24, 24, 12]
        assert [c for p in pages for c in p["cameras"]] == whole


def test_a_profile_says_no_day_and_not_the_order_of_adding(client, domes, build_id, pg_dsn):
    """The whole answer of a public profile, read as text and key by key: no date, no day; its
    cameras in the order of before, the last changed first, which is not the account's."""
    # Added in the order 0, 1, 2; changed last in the order 2, 0, 1.
    for cam, day, changed in (
        (domes[0], "2026-10-21", "2026-12-02"),
        (domes[1], "2026-11-03", "2026-12-19"),
        (domes[2], "2026-12-01", None),
    ):
        uid, r = send(client, cam, build_id, "height", answer="first")
        ok(r)
        dated(pg_dsn, uid, day, changed)
    ok(client.post("/api/me/settings", json=SAID, headers=headers()))
    ids = [cam.camera_id for cam in domes[:3]]
    assert [c["camera"] for c in dashboard(client)["inventory"]["cameras"]] == ids[::-1]

    def keys(x):
        if isinstance(x, dict):
            return set(x) | {k for v in x.values() for k in keys(v)}
        return {k for v in x for k in keys(v)} if isinstance(x, list) else set()

    for who in (None, "bob", "ana"):  # nor to its own reader
        for q in ({}, {"which": "modified"}, {"offset": 1}, {"limit": 100}):
            r = client.get("/api/profile", params={"pseudonym": "ana", **q},
                           headers=headers(who) if who else {})  # fmt: skip
            p = ok(r)
            shown = [c["camera"] for c in p["inventory"]["cameras"]]
            assert shown == [ids[1], ids[0], ids[2]][q.get("offset", 0) :]
            assert not re.search(r"\d{4}-\d{2}-\d{2}", r.text), r.text
            assert not keys(p) & {"added", "day", "days", "date", "on", "published_on"}
            # The months it has always said, and no other: since when, the rank's.
            assert set(re.findall(r"\d{4}-\d{2}", r.text)) <= {p["since"], TODAY[:7]}


# « public » chosen on a page that says beside it what a profile shows of the cameras' places.
SAID = {"public": True, "places_said": True}
PROFILE_KEYS = {"pseudonym", "since", "points", "rank", "badges", "cameras", "towns",
                "communes", "inventory"}  # fmt: skip


def test_a_private_profile_is_the_same_404_as_an_unknown_one(client, domes, build_id, pg_dsn):
    u, _ = send(client, domes[0], build_id, "height", answer="first")
    age(pg_dsn, u, 8)
    private = client.get("/api/profile", params={"pseudonym": "ana"})
    unknown = client.get("/api/profile", params={"pseudonym": "nobody-here"})
    assert private.status_code == unknown.status_code == 404
    assert private.json() == unknown.json() == {"error": "unknown_profile"}
    ok(client.post("/api/me/settings", json=SAID, headers=headers()))
    p = ok(client.get("/api/profile", params={"pseudonym": "ANA"}))
    assert p["pseudonym"] == "ana" and p["points"]["total"] == 20 and p["cameras"] == 1
    assert p["rank"] is None  # public, but not in the leaderboard
    town = p["towns"][0]
    assert town["cameras"] == 1 and town["name"] in (*UNITS.values(), "Paris")
    # A public profile shows where its cameras are (« votre profil montrera où sont vos
    # caméras »), where their sheets put them, and nothing else of them nor of the account.
    [shown] = p["inventory"]["cameras"]
    assert set(shown) == {"camera", "name", "kind", "rarity", "commune", "surveyed", "created",
                          "at"}  # fmt: skip
    assert shown["at"] == sheet(client, shown["camera"])["lines"]["position"]["value"]
    assert set(p) == {*PROFILE_KEYS, "places"} and p["places"] is True
    # Private again: the positions leave at once, with the whole profile, as nobody's.
    ok(client.post("/api/me/settings", json={"public": False}, headers=headers()))
    again = client.get("/api/profile", params={"pseudonym": "ana"})
    assert (again.status_code, again.content, sorted(again.headers)) == (
        unknown.status_code, unknown.content, sorted(unknown.headers))  # fmt: skip
    assert again.headers.get("cache-control") != "public"


def test_a_profile_shows_no_camera_taken_off_nor_undone(client, domes, build_id, pg_dsn):
    """A position is shown of the cameras that stand: not of one found gone, hidden by the team,
    or whose only change was undone."""
    for i, cam in enumerate(domes[:3]):
        uid, r = send(client, cam, build_id, "height", answer="first")
        ok(r)
        age(pg_dsn, uid, 8)
        if i == 2:
            ok(client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers()))
    ok(client.post("/api/me/settings", json=SAID, headers=headers()))
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO hidden_cameras (camera_id) VALUES (%s)", (domes[0].camera_id,))
    try:
        p = ok(client.get("/api/profile", params={"pseudonym": "ana"}))
        assert [c["camera"] for c in p["inventory"]["cameras"]] == [domes[1].camera_id]
        assert p["cameras"] == 1
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("DELETE FROM hidden_cameras")


def test_a_profile_has_the_points_only_of_who_chose_public_having_been_told(
    client, domes, build_id, pg_dsn
):
    """An account public before the sentence, or made public by a page that did not say it,
    keeps the profile of before: how many cameras, no point of them (its list opens each at its
    place, as it did). Private then public, said: the points (migration 037: the day is kept, and
    leaves with « public »)."""
    uid, r = send(client, domes[0], build_id, "height", answer="first")
    ok(r)
    age(pg_dsn, uid, 8)
    lon, lat = sheet(client, domes[0].camera_id)["lines"]["position"]["value"]
    settings = lambda **new: ok(  # noqa: E731
        client.post("/api/me/settings", json=new, headers=headers()))  # fmt: skip

    def day():
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            return conn.execute(
                "SELECT places_public_on FROM accounts WHERE pseudonym = 'ana'"
            ).fetchone()[0]

    def never_where():
        r = client.get("/api/profile", params={"pseudonym": "ana"})
        p = ok(r)
        [cam] = p["inventory"]["cameras"]
        assert set(p) == PROFILE_KEYS
        assert set(cam) == {"camera", "name", "kind", "rarity", "commune", "surveyed", "created"}
        assert str(lon)[:6] not in r.text and str(lat)[:7] not in r.text
        assert ok(client.get("/api/me/settings", headers=headers()))["places"] is False

    def where():
        p = ok(client.get("/api/profile", params={"pseudonym": "ana"}))
        assert p["places"] is True and p["inventory"]["cameras"][0]["at"] == [lon, lat]
        assert ok(client.get("/api/me/settings", headers=headers()))["places"] is True

    # Every account public today: made so before the column.
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET public = true WHERE pseudonym = 'ana'")
    never_where()
    settings(**SAID)  # already public: no choice made
    never_where()
    settings(public=False)
    settings(public=True)  # a page from before, which says nothing
    never_where()
    settings(public=False)
    assert settings(**SAID)["places"] is True
    where()
    assert day() == date.today()
    settings(history_pseudonym=True)  # another choice keeps it
    where()
    assert settings(public=False)["places"] is False and day() is None
    # The API before this migration writes `public` alone, as its role, after a rollback: the
    # day left when it made the account private, and it sets none.
    settings(**SAID)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        for public in (False, True):
            conn.execute("UPDATE accounts SET public = %s WHERE pseudonym = 'ana'", (public,))
    assert day() is None
    never_where()


def test_an_account_public_from_before_shows_its_places_by_saying_so_and_stays_listed(
    client, domes, build_id, pg_dsn
):
    """« montrer le plan » beside the sentence: the day kept without going private, so without
    leaving the leaderboard; a gesture of its own, which nothing else sends."""
    uid, r = send(client, domes[0], build_id, "height", answer="first")
    ok(r)
    age(pg_dsn, uid, 8)
    settings = lambda **new: ok(  # noqa: E731
        client.post("/api/me/settings", json=new, headers=headers()))  # fmt: skip
    profile = lambda: ok(client.get("/api/profile", params={"pseudonym": "ana"}))  # noqa: E731
    # A private account has nothing to show: the gesture makes none public.
    assert settings(show_places=True)["places"] is False
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(
            "UPDATE accounts SET public = true, leaderboard = true WHERE pseudonym = 'ana'"
        )
    for old in ({"public": True}, SAID, {"history_pseudonym": True}):
        assert settings(**old)["places"] is False
    s = settings(show_places=True)
    assert (s["public"], s["leaderboard"], s["places"]) == (True, True, True)
    assert profile()["places"] is True and "at" in profile()["inventory"]["cameras"][0]
    # Said again, the day stays the first.
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET places_public_on = '2026-12-01' WHERE pseudonym = 'ana'")
        settings(show_places=True)
        day = conn.execute("SELECT places_public_on FROM accounts WHERE pseudonym = 'ana'")
        assert day.fetchone()[0] == date(2026, 12, 1)
    # With « private » in the same send, private wins.
    assert settings(public=False, show_places=True)["places"] is False


def every_public_answer(client, cam, code, names_):
    """What anyone reads where a pseudonym may be written, by route."""
    asked = [("/api/camera", {"camera": cam}), ("/api/camera/history", {"camera": cam}),
             ("/api/history", {"camera": cam}), ("/api/area/history", {"insee": code}),
             ("/api/classement", {"period": "all"}), ("/api/classement", {}),
             *(("/api/profile", {"pseudonym": p}) for p in names_)]  # fmt: skip
    return {(path, params.get("pseudonym")): client.get(path, params=params)
            for path, params in asked}  # fmt: skip


def signatures(body):
    """(pseudonym, whether the answer says its profile is public) of every signed line."""
    return [(e["by"], e.get("profile", False)) for e in body["history"] if e.get("by")]


def test_a_history_says_whose_profile_is_public(client, domes, build_id, pg_dsn):
    """The page writes a public pseudonym as a link: the answers say which, and of a private
    one nothing but the signature she chose."""
    cam, code = domes[0].camera_id, gametables.for_build(build_id).camera_commune
    send(client, domes[0], build_id, "height", answer="first")
    ok(client.post("/api/me/settings", json={"history_pseudonym": True}, headers=headers()))
    for public in (False, True, False):
        ok(client.post("/api/me/settings", json={"public": public}, headers=headers()))
        got = every_public_answer(client, cam, code[cam], ["ana"])
        for path in ("/api/camera", "/api/camera/history", "/api/area/history"):
            body = ok(got[(path, None)])
            assert signatures(body) == [("ana", public)], path
            assert ("profile" in body["history"][0]) == public, path  # not even a « false »
        parts = ok(got[("/api/camera/history", None)])["participants"]
        assert parts["signed"] == ["ana"] and parts["profiles"] == (["ana"] if public else [])
    # Public without signing: no history names her, so none says she has a profile.
    ok(client.post("/api/me/settings", json={"public": True, "history_pseudonym": False},
                   headers=headers()))  # fmt: skip
    for (path, _), r in every_public_answer(client, cam, code[cam], []).items():
        assert "ana" not in r.text and "profile" not in json.dumps(r.json().get("history")), path


def test_at_random_no_public_answer_betrays_a_private_or_deleted_account(client, domes, build_id,
                                                                         pg_dsn):  # fmt: skip
    """Accounts made public, private, signing or not, listed or not, deleted and made again, in
    any order: after each step every public answer names an account only as it chose, a link
    only to a public one, and a private one's profile answers exactly as nobody's."""
    rnd = random.Random(20261226)
    cam = domes[0].camera_id
    code = gametables.for_build(build_id).camera_commune[cam]
    people = {f"hasard-{i}": None for i in range(4)}
    kinds = [("height", {"answer": "first"}), ("height", {"answer": "upper"}),
             ("direction", {"direction": 90}), ("direction", {"direction": 200})]  # fmt: skip
    flags = ("public", "history_pseudonym", "leaderboard")

    def sign_up(name, i):
        sessions._tokens.pop((pg_dsn, name), None)
        kind, fields = kinds[i]
        uid, r = send(client, domes[0], build_id, kind, who=name, **fields)
        ok(r)
        age(pg_dsn, uid, 8)
        people[name] = dict.fromkeys(flags, False)

    for i, name in enumerate(people):
        sign_up(name, i)
    seen = set()
    for step in range(60):
        name = rnd.choice(list(people))
        has = people[name]
        if has is None:
            sign_up(name, list(people).index(name))
        elif rnd.random() < 0.15:
            with psycopg.connect(pg_dsn, autocommit=True) as conn:  # as « supprimer mon compte »
                conn.execute("DELETE FROM accounts WHERE pseudonym = %s", (name,))
            people[name] = None
        else:
            key, value = rnd.choice(flags), rnd.random() < 0.6
            if key == "public" and value and not has["public"]:
                has["leaderboard"] = False  # made public, out of the leaderboard until it says
            has[key] = value
            ok(client.post("/api/me/settings", json={key: value}, headers=headers(name)))
        got = every_public_answer(client, cam, code, [*people, "personne-ici"])
        nobody = got[("/api/profile", "personne-ici")]
        for who, on in people.items():
            on = on or dict.fromkeys(flags, False)
            r = got[("/api/profile", who)]
            if on["public"]:
                assert ok(r)["pseudonym"] == who, step
            else:
                same = [(x.status_code, x.content, sorted(x.headers)) for x in (r, nobody)]
                assert same[0] == same[1], (step, who)
            for path in ("/api/camera", "/api/camera/history", "/api/area/history"):
                signed = {s for s in signatures(ok(got[(path, None)])) if s[0] == who}
                want = {(who, on["public"])} if on["history_pseudonym"] else set()
                assert signed == want, (step, path, who)
            for path in ("/api/camera", "/api/camera/history"):
                parts = ok(got[(path, None)])["participants"]
                assert (who in parts["signed"], who in parts["profiles"]) == (
                    on["history_pseudonym"], on["history_pseudonym"] and on["public"]
                ), (step, path, who)  # fmt: skip
            listed = [x["pseudonym"] for x in ok(client.get(
                "/api/classement", params={"period": "all"}))["rows"]]  # fmt: skip
            assert (who in listed) == (on["public"] and on["leaderboard"]), (step, who)
            seen.add(tuple(on.values()))
            if not (on["history_pseudonym"] or on["public"]):
                assert all(who not in x.text for x in got.values()), (step, who)
    assert len(seen) >= 6  # the walk met most of the choices together


def test_the_leaderboard_shows_public_accounts_that_chose_it(client, domes, build_id, pg_dsn):
    for who, n in (("ana", 30), ("bob", 50), ("cid", 70)):
        give(pg_dsn, who, n, cam=domes[0].camera_id)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET public = true, leaderboard = true"
                     " WHERE pseudonym IN ('bob', 'ana')")  # fmt: skip
        conn.execute("UPDATE accounts SET public = false, leaderboard = true"
                     " WHERE pseudonym = 'cid'")  # fmt: skip
    board = ok(client.get("/api/classement", params={"period": "all"}))
    assert [(r["rank"], r["pseudonym"], r["points"]) for r in board["rows"]] == [
        (1, "bob", 50),
        (2, "ana", 30),
    ]
    assert board["me"] is None and board["total"] == 2
    row0 = board["rows"][0]
    assert row0["cameras"] == 1 and row0["towns"] == 1 and row0["town"]["code"]
    # cid (private) sees her own row, unlisted, to herself only.
    mine = ok(client.get("/api/classement", params={"period": "all"}, headers=headers("cid")))
    assert mine["me"]["rank"] == 1 and mine["me"]["listed"] is False
    assert "cid" not in [r["pseudonym"] for r in mine["rows"]]
    # Its page and its area.
    one = ok(client.get("/api/classement", params={"period": "all", "limit": 1, "offset": 1},
                        headers=headers("bob")))  # fmt: skip
    assert [r["pseudonym"] for r in one["rows"]] == ["ana"] and one["me"]["rank"] == 1
    tabs = gametables.for_build(build_id)
    code = tabs.camera_commune[domes[0].camera_id]
    town = tabs.town(code)
    for area, n in ((code, 2), (town, 2), ("13", 0), (score.departement(code), 2)):
        got = ok(client.get("/api/classement", params={"period": "all", "area": area}))
        assert got["total"] == n, area
    assert client.get("/api/classement", params={"area": "lyon"}).status_code == 422
    # This month: the points that counted this month only.
    month = ok(client.get("/api/classement"))
    assert month["period"] == "month"


def test_settings_change_what_others_see(client, domes, build_id, pg_dsn):
    assert ok(client.get("/api/me/settings", headers=headers("dan"))) == {
        "pseudonym": "dan",
        "public": False,
        "history_pseudonym": False,
        "leaderboard": False,
        "places": False,
    }
    r = client.post("/api/me/settings", json={"pseudonym": "x y"}, headers=headers("dan"))
    assert (r.status_code, r.json()) == (422, {"error": "pseudonym_invalid"})
    r = client.post("/api/me/settings", json={"pseudonym": "ANA"}, headers=headers("dan"))
    assert (r.status_code, r.json()) == (409, {"error": "pseudonym_taken"})
    # The team's and the site's names are nobody's, whatever their case and signs.
    for name in ("admin", "Surveillance-Go", "surveillance.go.officiel", "Mod_erateur",
                 "admin_2", "Admin-officiel", "equipe-go", "Admin_ivo", "ivo.modo"):  # fmt: skip
        r = client.post("/api/me/settings", json={"pseudonym": name}, headers=headers("dan"))
        assert (r.status_code, r.json()) == (409, {"error": "pseudonym_taken"}), name
    send(client, domes[0], build_id, "height", who="dan", answer="first")
    new = {"pseudonym": "dan_2", "history_pseudonym": True, "public": True}
    s = ok(client.post("/api/me/settings", json=new, headers=headers("dan")))
    assert s == {"pseudonym": "dan_2", "public": True, "history_pseudonym": True,
                 "leaderboard": False, "places": False}  # fmt: skip
    assert "dan_2" in sheet(client, domes[0].camera_id)["participants"]["signed"]
    ok(client.post("/api/me/settings", json={"pseudonym": "dan"}, headers=headers("dan")))


def test_a_private_account_made_public_is_not_ranked_unless_it_says_so(client, pg_dsn):
    """The page shows « au classement : non » while an account is private, whatever was
    chosen before: made public, it is what counts."""
    set_ = lambda **new: ok(  # noqa: E731
        client.post("/api/me/settings", json=new, headers=headers("dan")))  # fmt: skip
    board = lambda: [r["pseudonym"] for r in ok(  # noqa: E731
        client.get("/api/classement", params={"period": "all"}))["rows"]]  # fmt: skip
    set_(public=True, leaderboard=True)
    set_(public=False)
    s = set_(public=True)
    assert (s["public"], s["leaderboard"]) == (True, False) and "dan" not in board()
    # Said in the same request, it is kept; public already, « public » again changes nothing.
    set_(public=False)
    assert set_(public=True, leaderboard=True)["leaderboard"] is True
    assert set_(public=True)["leaderboard"] is True


def test_without_tables_the_game_runs_without_rarity(client, domes, build_id, pg_dsn):
    (client.jeu / "tables.json").unlink()
    gametables.forget()
    s = sheet(client, domes[0].camera_id)
    assert s["rarity"] is None and s["points"]["height"] == 20 and s["commune"] is None
    _, r = send(client, domes[0], build_id, "height", answer="first")
    assert ok(r)["game"]["points"] == 20 and r.json()["game"]["rarity"] is None
    assert dashboard(client)["points"]["pending"] == 20


# --- old data: nothing rewritten -------------------------------------------------------------


def test_legacy_rows_keep_their_old_points_and_scores(pg_dsn, pg_loaded, tmp_path):
    """On a copy migrated to 028 with accepted rows of the old review, every account's score
    by the old scale (lacarte.api.leaderboard) equals its score after 029, and every legacy
    row keeps `points` NULL."""
    import os
    import subprocess

    from test_db import other_database, sql

    from lacarte import db

    _, out = pg_loaded
    sql(pg_dsn, "DROP DATABASE IF EXISTS game_legacy")
    sql(pg_dsn, "CREATE DATABASE game_legacy")
    dsn = other_database(pg_dsn, "game_legacy")
    subprocess.run([str(db.MIGRATE_SCRIPT), dsn], check=True, capture_output=True,
                   env={**os.environ, "MIGRATE_UNTIL": "028_lifecycle"})  # fmt: skip
    db.load(out, dsn)
    with psycopg.connect(dsn, autocommit=True) as conn:
        ids = {n: sessions.account_id(n, conn=conn) for n in ("ana", "bob", "rev")}
        cams = [r[0] for r in conn.execute(
            "SELECT camera_id FROM cameras WHERE osm_type IS NOT NULL ORDER BY camera_id"
            " LIMIT 4")]  # fmt: skip
        rows = [("ana", "verify", "present", "validated", True), ("ana", "shape", "dome", "applied",
                 None), ("bob", "height", "first", "superseded", None), ("bob", "move", None,
                 "validated", None), ("ana", "tilt", "steep", "pending", None),
                ("bob", "verify", "present", "rejected", True)]  # fmt: skip
        for i, (who, kind, answer, status, on_site) in enumerate(rows):
            conn.execute(
                "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
                " build_id, author_id, day, geom, payload, body_sha256, osm_tags, answer,"
                " status, on_site, decided_by_id, decided_on) SELECT %s, %s, camera_id,"
                " osm_type, osm_id, osm_version, 'b', %s, current_date, geom, '{}', 'x', tags,"
                " %s, %s, %s, %s, CASE WHEN %s <> 'pending' THEN current_date END"
                " FROM cameras WHERE camera_id = %s",
                (str(uuid.uuid4()), kind, ids[who], answer, status, on_site,
                 None if status == "pending" else ids["rev"], status, cams[i % 4]),
            )  # fmt: skip
        before = {n: leaderboard.score(conn, sessions_account(conn, i), "all")["total"]
                  for n, i in ids.items()}  # fmt: skip
    assert before["ana"] > 0 and before["bob"] > 0
    assert db.migrate(dsn)[0] == "029_game"  # and those after it
    with psycopg.connect(dsn) as conn:
        after = {n: score.score(conn, i) for n, i in ids.items()}
        assert after == {n: game.score(conn, i) for n, i in ids.items()}  # the team page's
        assert conn.execute("SELECT count(*) FROM contributions WHERE points IS NOT NULL"
                            ).fetchone()[0] == 0  # fmt: skip
    assert after == before


def sessions_account(conn, account_id):
    from lacarte.api import auth

    row = conn.execute(f"SELECT {auth.ACCOUNT_COLUMNS} FROM accounts a WHERE a.id = %s",
                       (account_id,)).fetchone()  # fmt: skip
    return auth.Account(*row)


def test_029_and_030_give_the_same_schema_in_either_order(pg_dsn, pg_loaded):
    """030 (the team page) may reach a database before 029: the receipt function 029 makes,
    the « noms » switch both make and the indexes are the same either way (030 touches
    neither the receipt nor the guard)."""
    import os
    import subprocess

    from test_db import other_database, sql

    from lacarte import db

    def schema(dsn):
        return (sql(dsn, "SELECT pg_get_functiondef('contributions_receipt'::regproc)"),
                sql(dsn, "SELECT pg_get_functiondef('contributions_guard'::regproc)"),
                sql(dsn, "SELECT key, value FROM site_thresholds ORDER BY 1"),
                sql(dsn, "SELECT indexdef FROM pg_indexes WHERE tablename = 'contributions'"
                         " ORDER BY 1"))  # fmt: skip

    dsns = {}
    for name in ("order_029_030", "order_030_029"):
        sql(pg_dsn, f"DROP DATABASE IF EXISTS {name}")
        sql(pg_dsn, f"CREATE DATABASE {name}")
        dsns[name] = other_database(pg_dsn, name)
    db.migrate(dsns["order_029_030"])
    late = dsns["order_030_029"]
    subprocess.run([str(db.MIGRATE_SCRIPT), late], check=True, capture_output=True,
                   env={**os.environ, "MIGRATE_UNTIL": "028_lifecycle"})  # fmt: skip
    subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", late, "-1", "-f",
                    str(db.MIGRATIONS / "030_suivi.sql"), "-c",
                    "INSERT INTO schema_migrations VALUES ('030_suivi')"],
                   check=True, capture_output=True)  # fmt: skip
    assert db.migrate(late)[0] == "029_game"
    assert schema(late) == schema(dsns["order_029_030"])
    assert ["names_hold", "1"] in schema(late)[2]
