"""Surveillance Go's lifecycle over HTTP, in `live` mode (migration 028, lacarte.api.lifecycle
and lacarte.api.state): published on receipt, a deletion waits, undone and published again
by the author or the team, the effective state, the living layer, the history."""

import json
import re
import uuid

import psycopg
import pytest
import sessions
import shapely
import shapely.geometry
import test_api_app
from fastapi.testclient import TestClient
from sessions import headers
from test_api_app import TODAY, move, verify

from lacarte import direction, optics, participation
from lacarte.api import app as api
from lacarte.api import game, live, state
from lacarte_jeu import rules

near_wall = test_api_app.near_wall  # a fixture: an outdoor camera and a point by a facade


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn):
    sessions.configure(pg_dsn)
    with TestClient(api.app) as c:
        yield c


@pytest.fixture(autouse=True)
def fresh(pg_dsn, client):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions, live_fields, admin_log CASCADE")
        conn.execute("UPDATE site_thresholds SET value = 50 WHERE key = 'brake_per_day'")
        conn.execute("UPDATE accounts SET daily_limit = NULL, history_pseudonym = false,"
                     " created_on = current_date")  # fmt: skip
    api.limits.hits.clear()


@pytest.fixture(autouse=True)
def every_right(monkeypatch):
    """The lifecycle's own rules, whatever the tier (the tiers' gates with real scores:
    tests/test_game_api.py)."""
    monkeypatch.setattr(game, "allows", lambda conn, account_id, right: True)


@pytest.fixture(scope="module")
def build_id(pg_dsn, pg_loaded):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT build_id FROM meta").fetchone()[0]


@pytest.fixture(scope="module")
def cams(pg_dsn, pg_loaded):
    """Three outdoor OSM cameras with buildings around, of a kind asked a direction and a
    tilt."""
    kinds = sorted(set(direction.kinds()) & set(participation.tilt_kinds()))
    with psycopg.connect(pg_dsn) as conn:
        ids = [r[0] for r in conn.execute(
            "SELECT camera_id FROM cameras k WHERE NOT indoor AND osm_type IS NOT NULL"
            " AND kind = ANY(%s) AND EXISTS (SELECT FROM buildings b"
            " WHERE ST_DWithin(b.geom, k.geom, 20)) ORDER BY camera_id LIMIT 3",
            (kinds,))]  # fmt: skip
        assert len(ids) == 3
        return [live.camera(conn, i) for i in ids]


def send(client, cam, build_id, kind, who="ana", uid=None, **fields):
    uid = uid or str(uuid.uuid4())
    body = {"kind": kind, "uuid": uid, "camera": cam.camera_id, "build_id": build_id,
            "day": TODAY, "on_site": True, **fields}  # fmt: skip
    return uid, client.post("/api/contributions", json=body, headers=headers(who))


def add(client, build_id, lonlat, who="ana", name=None):
    uid = str(uuid.uuid4())
    body = {"kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
            "lon": lonlat[0], "lat": lonlat[1], "placement": "free",
            **({"name": name} if name else {})}  # fmt: skip
    r = client.post("/api/contributions", json=body, headers=headers(who))
    assert r.status_code == 200, r.text
    return uid, participation.added_id(uid)


def db_row(pg_dsn, uid, cols="status, published_on, published_seq, received_on, prior, points"):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute(f"SELECT {cols} FROM contributions WHERE uuid = %s", (uid,)).fetchone()


def stored(pg_dsn, camera_id):
    with psycopg.connect(pg_dsn) as conn:
        row = conn.execute("SELECT bands - 'of' FROM live_fields WHERE camera_id = %s",
                           (camera_id,)).fetchone()  # fmt: skip
    return row[0] if row else None


def drawn(client, camera_id, at):
    """The field the living layer gives of this camera, None without: a row may be kept while
    its camera is off the map, never served."""
    feats = ok(client.get("/api/live", params={"bbox": bbox_around(*at)}))["features"]
    return next((f["properties"].get("bands") for f in feats
                 if f["properties"]["c"] == camera_id), None)  # fmt: skip


def sheet(client, cam_id):
    return client.get("/api/camera", params={"camera": cam_id})


def lonlat(cam):
    return live.to_lonlat(cam.x, cam.y)


def bbox_around(lon, lat, d=0.002):
    return f"{lon - d},{lat - d},{lon + d},{lat + d}"


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


# --- receipt ---------------------------------------------------------------------------------


def test_a_change_is_published_on_receipt_and_a_deletion_waits(client, cams, build_id, pg_dsn):
    cam = cams[0]
    u1, r1 = send(client, cam, build_id, "shape", answer="ptz")
    assert ok(r1)["status"] == "published" and r1.json()["new"] is True
    status, on, seq, received, prior, points = db_row(pg_dsn, u1)
    assert status == "published" and on.isoformat() == TODAY == received.isoformat()
    assert seq is not None and points is not None  # game.award: never NULL in live mode
    assert prior == {"line": "shape", "value": cam.kind, "status": prior["status"]}
    # « Toujours là ? non » and the explicit request: pending, for the team.
    u2, r2 = verify(client, cam, build_id, answer="not_found")
    u3, r3 = send(client, cam, build_id, "remove", who="bob")
    assert ok(r2)["status"] == ok(r3)["status"] == "pending"
    kind, answer, payload = db_row(pg_dsn, u3, "kind, answer, payload")
    assert (kind, answer, payload.get("request")) == ("verify", "not_found", "remove")
    assert db_row(pg_dsn, u2)[1] is None  # no published day
    # A sighting is published (it changes nothing drawn).
    u4, r4 = verify(client, cam, build_id, who="bob")
    assert ok(r4)["status"] == "published" and db_row(pg_dsn, u4)[4] is None


def test_from_afar_the_living_layer_gives_simplified_fields(client, cams, build_id):
    """`points=1` (the map from afar): the same cameras, their fields simplified, 4 m from the real
    ones at most, for the streets they film."""
    at = lonlat(cams[1])
    _, cam = add(client, build_id, (at[0] + 0.0004, at[1]))
    bbox = bbox_around(*at)
    near = ok(client.get("/api/live", params={"bbox": bbox}))["features"]
    far = ok(client.get("/api/live", params={"bbox": bbox, "points": 1}))["features"]
    assert any("bands" in f["properties"] for f in near)
    for f, g in zip(near, far, strict=True):
        bands, said = f["properties"].pop("bands", None), g["properties"].pop("far", None)
        assert (bands is None) == (said is None)
        if said is None:
            continue
        assert len(json.dumps(said, separators=(",", ":"))) <= 1500
        for b in {q[0] for q in said}:
            whole = [shapely.geometry.shape(q["geometry"]) for q in bands["features"]
                     if (q["properties"]["b"], q["properties"]["lv"]) == (b, 1)]  # fmt: skip
            mine = [shapely.Polygon(r[0], r[1:]) for e, lv, r in said if (e, lv) == (b, 1)]
            metres = [
                shapely.transform(shapely.union_all(g), lambda xy: xy * (111_320 * 0.66, 111_320))
                for g in (mine, whole)
            ]
            assert metres[0].hausdorff_distance(metres[1]) < 5
    assert far == near and cam in {f["properties"]["c"] for f in far}


def test_a_field_too_small_to_say_anything_says_so_unless_indoors(client, cams, build_id, pg_dsn):
    """`unread`, at every zoom: the estimates in which the camera stands in a wall or looks at its
    own (rules/reliability.yaml position_check). By estimate; an empty field is one. Nothing
    indoors, nor of a field that says something."""
    at = lonlat(cams[1])
    _, cam = add(client, build_id, (at[0] + 0.0004, at[1]))
    _, r = send(client, cams[1], build_id, "shape", answer="dome")
    assert r.status_code == 200, r.text
    ids = [cam, cams[1].camera_id]

    def said():
        out = []
        for more in ({}, {"points": 1}):
            params = {"bbox": bbox_around(*at), **more}
            seen = {
                f["properties"]["c"]: f["properties"].get("unread")
                for f in ok(client.get("/api/live", params=params))["features"]
            }
            out.append([seen[c] for c in ids])
        assert out[0] == out[1]
        return out[0]

    def store(*fields):
        """The fields of both cameras: (estimate, level, m2), a square each."""
        features = []
        for b, lv, m2 in fields:
            half = m2**0.5 / 2
            x, y = live.to_metres(*at)
            ring = [(x - half, y - half), (x + half, y - half), (x + half, y + half)]
            ring.append((x - half, y + half))
            shape = shapely.Polygon([live.to_lonlat(*p) for p in ring])
            features.append({"type": "Feature", "geometry": shapely.geometry.mapping(shape),
                             "properties": {"lv": lv, "b": b, "r": 3}})  # fmt: skip
        with psycopg.connect(pg_dsn) as conn:
            conn.execute(
                "UPDATE live_fields SET bands = jsonb_set(bands, '{features}', %s::jsonb)"
                " WHERE camera_id = ANY(%s)",
                (json.dumps(features), ids),
            )

    assert said() == [None, None]
    least = live.min_field_m2()
    first, last = optics.shown_estimates()
    store((first, 1, least * 0.95), (first, 2, least * 0.95), (last, 1, least * 1.05))
    assert said() == [[first], [first]]
    store()
    assert said() == [[first, last]] * 2
    with psycopg.connect(pg_dsn) as conn:
        conn.execute("UPDATE cameras SET indoor = true WHERE camera_id = %s", (ids[1],))
    try:
        assert said() == [[first, last], None]
    finally:
        with psycopg.connect(pg_dsn) as conn:
            conn.execute("UPDATE cameras SET indoor = false WHERE camera_id = %s", (ids[1],))


def test_the_same_send_again_is_a_no_op_and_another_body_a_conflict(client, cams, build_id, pg_dsn):
    cam = cams[0]
    uid, r = send(client, cam, build_id, "direction", direction=40)
    assert ok(r)["status"] == "published"
    seq, bands = db_row(pg_dsn, uid)[2], stored(pg_dsn, cam.camera_id)
    _, again = send(client, cam, build_id, "direction", uid=uid, direction=40)
    assert ok(again) == {**r.json(), "new": False}
    assert db_row(pg_dsn, uid)[2] == seq and stored(pg_dsn, cam.camera_id) == bands
    _, other = send(client, cam, build_id, "direction", uid=uid, direction=41)
    assert other.status_code == 409
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT count(*) FROM contributions").fetchone()[0] == 1


# --- the tier's gates (game.allows) ----------------------------------------------------------


def test_the_tier_gates_answer_403_with_their_reason(client, cams, build_id, near_wall,
                                                    monkeypatch):  # fmt: skip
    cam, to = near_wall
    asked = []

    def refused(conn, account_id, right):
        asked.append(right)
        return False

    monkeypatch.setattr(game, "allows", refused)
    _, r = move(client, cam, build_id, to)
    assert (r.status_code, r.json()) == (403, {"error": "tier_move_other"})
    _, r = send(client, cams[1], build_id, "name", answer="Gertrude")
    assert (r.status_code, r.json()) == (403, {"error": "rename_needs_change"})
    _, r = send(client, cams[1], build_id, "shape", answer="dome")
    assert r.status_code == 200
    _, r = send(client, cams[1], build_id, "name", answer="Gertrude")
    assert (r.status_code, r.json()) == (403, {"error": "tier_rename"})
    _, r = send(client, cams[1], build_id, "remove")
    assert (r.status_code, r.json()) == (403, {"error": "tier_request_removal"})
    assert asked == ["move_other", "rename", "request_removal"]
    # Her own add is hers to move, whatever her tier.
    _, added = add(client, build_id, live.TO_LL.transform(cam.x + 8, cam.y + 8))
    r = client.post("/api/contributions", headers=headers(), json={
        "kind": "move", "uuid": str(uuid.uuid4()), "camera": added, "build_id": build_id,
        "day": TODAY, "on_site": True, "lon": to[0], "lat": to[1],
        "placement": "free"})  # fmt: skip
    assert ok(r)["status"] == "published"


def test_a_name_is_checked_and_published(client, cams, build_id):
    cam = cams[1]
    send(client, cam, build_id, "shape", answer="dome")
    _, r = send(client, cam, build_id, "name", answer="\x07")
    assert (r.status_code, r.json()) == (422, {"error": "name_characters"})
    _, r = send(client, cam, build_id, "name", answer="  La   Gardienne ")
    assert ok(r)["status"] == "published"
    assert ok(sheet(client, cam.camera_id))["name"] == "La Gardienne"


# --- the brake ------------------------------------------------------------------------------


def test_a_young_account_is_braked_at_the_site_threshold(client, cams, build_id, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = 2 WHERE key = 'brake_per_day'")
    for answer in ("dome", "ptz"):
        assert send(client, cams[0], build_id, "shape", answer=answer)[1].status_code == 200
    _, r = send(client, cams[0], build_id, "shape", answer="bullet")
    assert (r.status_code, r.json()) == (429, {"error": "brake"})
    # An account a week old or more is not braked; from before 028 (no day) neither.
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = current_date - 7 WHERE pseudonym = 'ana'")
    assert send(client, cams[0], build_id, "shape", answer="bullet")[1].status_code == 200
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = NULL WHERE pseudonym = 'ana'")
    assert send(client, cams[0], build_id, "shape", answer="multi")[1].status_code == 200


def test_the_team_s_daily_limit_holds_any_account(client, cams, build_id, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = NULL, daily_limit = 1"
                     " WHERE pseudonym = 'bob'")  # fmt: skip
    assert send(client, cams[0], build_id, "shape", who="bob", answer="dome")[1].status_code == 200
    _, r = send(client, cams[0], build_id, "shape", who="bob", answer="ptz")
    assert (r.status_code, r.json()) == (429, {"error": "daily_limit"})


def test_the_brake_threshold_defaults_to_50_without_its_row(pg_dsn, pg_loaded):
    from lacarte.api import lifecycle

    with psycopg.connect(pg_dsn) as conn:
        conn.execute("DELETE FROM site_thresholds WHERE key = 'brake_per_day'")
        assert lifecycle.threshold(conn, "brake_per_day") == 50
        conn.rollback()
        assert lifecycle.threshold(conn, "brake_per_day") == 50


def test_a_deletion_request_is_braked_as_any_other_send(client, cams, build_id, pg_dsn):
    """Open to every account: a day's number holds them, the team's limit too, taken back or
    not, and a day of requests is the team's « burst » (tests/test_suivi.py)."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = 2 WHERE key = 'brake_per_day'")
    uid, r = send(client, cams[0], build_id, "remove")
    assert ok(r)["status"] == "pending"
    r = client.post("/api/contributions/withdraw", json={"uuid": uid}, headers=headers())
    assert r.status_code == 200, r.text
    assert send(client, cams[1], build_id, "remove")[1].status_code == 200
    _, r = send(client, cams[2], build_id, "remove")
    assert (r.status_code, r.json()) == (429, {"error": "brake"})
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = NULL, daily_limit = 0"
                     " WHERE pseudonym = 'bob'")  # fmt: skip
    _, r = send(client, cams[2], build_id, "remove", who="bob")
    assert (r.status_code, r.json()) == (429, {"error": "daily_limit"})


def test_every_account_asks_for_so_many_deletions_a_day(client, cams, build_id, pg_dsn,
                                                        monkeypatch):  # fmt: skip
    """Whatever its age, « non » and « fausse ou en double » together, taken back or not; and
    nothing else it sends is held by it."""
    ours = rules.game()
    held = {**ours, "removal_requests": {**ours["removal_requests"], "per_day": 2}}
    monkeypatch.setattr(rules, "game", lambda: held)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = NULL WHERE pseudonym = 'ana'")
    uid, r = send(client, cams[0], build_id, "remove")
    assert ok(r)["status"] == "pending"
    ok(client.post("/api/contributions/withdraw", json={"uuid": uid}, headers=headers()))
    assert ok(send(client, cams[1], build_id, "verify", answer="not_found")[1])
    for kind, more in (("remove", {}), ("verify", {"answer": "not_found"})):
        _, r = send(client, cams[2], build_id, kind, **more)
        assert (r.status_code, r.json()) == (429, {"error": "removals"})
    assert ok(send(client, cams[2], build_id, "verify", answer="present")[1])
    assert ok(send(client, cams[2], build_id, "shape", answer="dome")[1])
    with psycopg.connect(pg_dsn, autocommit=True) as conn:  # the day after
        conn.execute("UPDATE contributions SET received_on = received_on - 1")
    assert ok(send(client, cams[2], build_id, "remove")[1])["status"] == "pending"


def test_what_she_asked_is_hers_to_read_and_take_back(client, cams, build_id, pg_dsn):
    """« fausse ou en double » apart from « toujours là ? non », on her own sheet alone."""

    def asked(who):
        r = client.get("/api/camera", params={"camera": cams[0].camera_id}, headers=headers(who))
        return [(a["what"], a["request"], a["uuid"]) for a in ok(r).get("asked", [])]

    uid, _ = send(client, cams[0], build_id, "remove")
    non, _ = verify(client, cams[0], build_id, who="bob", answer="not_found")
    assert (asked("ana"), asked("bob")) == (
        [("removal", True, uid)], [("removal", False, non)])  # fmt: skip
    r = client.post("/api/contributions/withdraw", json={"uuid": uid}, headers=headers())
    assert r.status_code == 200 and asked("ana") == []


# --- the effective state and the living layer ------------------------------------------------


def test_an_osm_camera_without_change_is_the_build_s(client, cams):
    cam = cams[2]
    body = ok(sheet(client, cam.camera_id))
    assert body["camera"] == cam.camera_id and body["kind"] == cam.kind
    assert not (body["added"] or body["moved"] or body["reshaped"] or body["removed"])
    assert body["bands"] is None and body["osm"] is True
    assert body["lines"]["position"]["value"] == list(lonlat(cam))
    assert not any(ln["changed"] for ln in body["lines"].values())
    assert body["surveyed"]["of"] == 6 and 1 <= body["surveyed"]["n"] <= 6
    assert body["history"][-1]["what"] == "osm" and len(body["history"]) == 1
    assert body["participants"] == {"signed": [], "profiles": [], "anonymous": 0, "osm": True}
    assert {"rarity", "points", "pending_points"} <= body.keys()  # game.camera_extras
    with psycopg.connect(api.settings.dsn) as conn:
        assert state.effective(conn, cam.camera_id)["geometry"] is False
    feats = ok(client.get("/api/live", params={"bbox": bbox_around(*lonlat(cam))}))["features"]
    assert cam.camera_id not in [f["properties"]["c"] for f in feats]


def test_each_kind_of_change_sets_its_line(client, cams, build_id, near_wall, pg_dsn):
    cam, to = near_wall
    for kind, fields in (("shape", {"answer": "bullet"}), ("direction", {"direction": 123}),
                         ("operator", {"answer": "public"}), ("height", {"answer": "upper"}),
                         ("tilt", {"answer": "steep"})):  # fmt: skip
        assert ok(send(client, cam, build_id, kind, **fields)[1])["status"] == "published"
    _, r = move(client, cam, build_id, to)
    assert ok(r)["status"] == "published"
    q = participation.questions()
    body = ok(sheet(client, cam.camera_id))
    lines = body["lines"]
    assert lines["shape"]["value"] == q["shape"]["kinds"]["bullet"] == body["kind"]
    assert lines["direction"]["value"] == [123.0]
    assert lines["owner"]["value"] == "public"
    assert lines["height"]["value"] == float(q["height"]["classes"]["upper"])
    assert lines["tilt"]["value"] == float(q["tilt"]["classes"]["steep"])
    assert all(ln["changed"] and ln["status"] == "surveyed" for ln in lines.values())
    assert body["surveyed"]["n"] == 6 and body["moved"] and body["reshaped"]
    moved_to = live.to_lonlat(*db_row(pg_dsn, r.json()["uuid"], "ST_X(geom), ST_Y(geom)"))
    assert lines["position"]["value"] == list(moved_to)
    # The stored field, drawn at the new position: what GET /api/camera and /api/live give.
    bands = stored(pg_dsn, cam.camera_id)
    assert bands["features"] and body["bands"] == bands
    feats = ok(client.get("/api/live", params={"bbox": bbox_around(*moved_to)}))["features"]
    (f,) = [f for f in feats if f["properties"]["c"] == cam.camera_id]
    assert f["geometry"]["coordinates"] == list(moved_to)
    assert f["properties"]["from"] == list(lonlat(cam)) and f["properties"]["bands"] == bands
    assert f["properties"]["moved"] and f["properties"]["reshaped"]
    # The history says each, newest first, with what it replaced.
    hist = body["history"]
    assert [h["what"] for h in hist[:-1]] == ["moved", "tilt", "height", "operator",
                                              "direction", "shape"]  # fmt: skip
    shape = hist[-2]
    assert (shape["line"], shape["prior"], shape["value"]) == ("shape", cam.kind, "fixed")
    # What it replaced was surveyed or only assumed: « 4 m supposée → 4 m » (the sheet's).
    height = next(h for h in hist if h["what"] == "height")
    assert height["prior_status"] == ("assumed" if cam.height_certainty == "default"
                                      else "surveyed")  # fmt: skip


def test_undo_of_a_move_puts_the_field_back(client, cams, build_id, near_wall, pg_dsn):
    cam, to = near_wall
    ud, _ = send(client, cam, build_id, "direction", direction=200)
    at_home = stored(pg_dsn, cam.camera_id)
    um, r = move(client, cam, build_id, to)
    moved = stored(pg_dsn, cam.camera_id)
    assert ok(r)["status"] == "published" and moved != at_home
    r = client.post("/api/contributions/undo", json={"uuid": um}, headers=headers())
    assert ok(r)["undone"] == [um]
    assert stored(pg_dsn, cam.camera_id) == at_home
    body = ok(sheet(client, cam.camera_id))
    assert not body["moved"] and body["lines"]["position"]["value"] == list(lonlat(cam))
    # Undo the direction too: nothing published changes the geometry, the tiles' field holds.
    client.post("/api/contributions/undo", json={"uuid": ud}, headers=headers())
    assert stored(pg_dsn, cam.camera_id) is None
    assert ok(sheet(client, cam.camera_id))["bands"] is None
    # « Rétablir »: hers again, the same day and number.
    seq = db_row(pg_dsn, um)[2]
    r = client.post("/api/contributions/restore", json={"uuid": um}, headers=headers())
    assert ok(r)["restored"] == [um] and db_row(pg_dsn, um)[:3][::2] == ("published", seq)
    assert ok(sheet(client, cam.camera_id))["moved"]


def test_an_undone_change_says_nothing_and_stays_in_the_history(client, cams, build_id, pg_dsn):
    cam = cams[1]
    uid, _ = send(client, cam, build_id, "shape", answer="ptz")
    r = client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers())
    assert ok(r)["status"] == "undone"
    assert db_row(pg_dsn, uid, "status, undone_why, undone_on IS NOT NULL") == (
        "undone", "author", True)  # fmt: skip
    body = ok(sheet(client, cam.camera_id))
    assert body["kind"] == cam.kind and not body["lines"]["shape"]["changed"]
    whats = [(h["what"], h.get("of"), h.get("by_team")) for h in body["history"]]
    assert whats[:2] == [("undone", "shape", False), ("shape", None, None)]
    assert body["history"][1]["status"] == "undone"
    # Undone already: the same request again is a no-op; another's: unknown to her.
    assert ok(client.post("/api/contributions/undo", json={"uuid": uid},
                          headers=headers()))["undone"] == []  # fmt: skip
    r = client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers("bob"))
    assert r.status_code == 404
    # A pending deletion signal is not published: nothing to undo.
    u2, _ = verify(client, cam, build_id, answer="not_found")
    r = client.post("/api/contributions/undo", json={"uuid": u2}, headers=headers())
    assert (r.status_code, r.json()) == (409, {"error": "not_published"})


def test_a_send_is_undone_and_restored_whole(client, cams, build_id, pg_dsn):
    cam, batch = cams[0], str(uuid.uuid4())
    u1, _ = send(client, cam, build_id, "shape", answer="dome", batch=batch)
    u2, _ = send(client, cam, build_id, "height", answer="first", batch=batch)
    r = client.post("/api/contributions/undo", json={"uuid": batch}, headers=headers())
    assert ok(r)["undone"] == sorted([u1, u2])
    r = client.post("/api/contributions/restore", json={"uuid": batch}, headers=headers())
    assert ok(r)["restored"] == sorted([u1, u2])


def test_the_author_restores_only_what_she_undid(client, cams, build_id, pg_dsn):
    cam = cams[0]
    uid, _ = send(client, cam, build_id, "height", answer="first")
    r = client.post("/api/review/suivi/undo", json={"uuids": [uid]}, headers=headers("rvw"))
    assert ok(r)["undone"] == [uid]
    assert db_row(pg_dsn, uid, "undone_why") == ("team",)
    r = client.post("/api/contributions/restore", json={"uuid": uid}, headers=headers())
    assert (r.status_code, r.json()) == (409, {"error": "not_undone_by_you"})
    r = client.post("/api/review/suivi/restore", json={"uuids": [uid]}, headers=headers("rvw"))
    assert ok(r)["restored"] == [uid]
    hist = ok(sheet(client, cam.camera_id))["history"]
    assert [(h["what"], h.get("by_team")) for h in hist[:3]] == [
        ("restored", True), ("undone", True), ("height", None)]  # fmt: skip
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute(
            "SELECT array_agg(action ORDER BY seq) FROM admin_log").fetchone()[0] == [
            "revert", "restore"]  # fmt: skip
        assert conn.execute("SELECT array_agg(action::text ORDER BY seq), array_agg(why"
                            " ORDER BY seq) FROM contribution_events").fetchone() == (
            ["undo", "restore"], ["team", None])  # fmt: skip


def test_the_team_s_routes_are_the_team_s(client, cams, build_id):
    uid, _ = send(client, cams[0], build_id, "height", answer="first")
    for path, body in (("undo", {"uuids": [uid]}), ("restore", {"uuids": [uid]}),
                       ("removal", {"camera": cams[0].camera_id,
                                    "decision": "remove"})):  # fmt: skip
        r = client.post(f"/api/review/suivi/{path}", json=body, headers=headers("bob"))
        assert r.status_code in (401, 403), path
    r = client.post("/api/review/suivi/undo", json={"uuids": [uid], "why": "author"},
                    headers=headers("rvw"))  # fmt: skip
    assert r.status_code == 422


def test_an_added_camera_lives_from_its_add(client, cams, build_id, pg_dsn):
    base = cams[2]
    at = live.TO_LL.transform(base.x + 6, base.y - 6)
    uid, cid = add(client, build_id, at, name="Nouvelle")
    assert db_row(pg_dsn, uid)[0] == "published"
    body = ok(sheet(client, cid))
    assert body["added"] and body["name"] == "Nouvelle" and body["osm"] is False
    assert body["lines"]["position"]["changed"]
    assert body["bands"] == stored(pg_dsn, cid) and body["bands"] is not None
    hist = body["history"]
    assert hist[0]["what"] == "added" and hist[0]["value"]["name"] == "Nouvelle"
    assert body["participants"]["osm"] is False
    # Answered before any build: no « add_pending » any more.
    _, r = verify(client, live.Camera(**{**vars(base), "camera_id": cid}), build_id, who="bob")
    assert ok(r)["status"] == "published"
    feats = ok(client.get("/api/live", params={"bbox": bbox_around(*at)}))["features"]
    (f,) = [f for f in feats if f["properties"]["c"] == cid]
    assert f["properties"]["added"] and f["properties"]["name"] == "Nouvelle"
    # Who films, in the tiles' code: nobody said, so unknown.
    assert f["properties"]["o"] == "unk"
    # Undone, the camera is gone again.
    client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers())
    assert sheet(client, cid).status_code == 404 and drawn(client, cid, at) is None


def test_a_deletion_granted_removes_the_camera_and_refused_keeps_it(client, cams, build_id,
                                                                     pg_dsn):  # fmt: skip
    gone, kept = cams[0], cams[1]
    u1, _ = verify(client, gone, build_id, answer="not_found")
    u2, _ = send(client, gone, build_id, "remove", who="bob")
    u3, _ = send(client, kept, build_id, "remove")
    assert ok(sheet(client, gone.camera_id))["removed"] is False  # a request changes nothing
    r = client.post("/api/review/suivi/removal", json={"camera": gone.camera_id,
                    "decision": "remove"}, headers=headers("rvw"))  # fmt: skip
    assert sorted(ok(r)["decided"]) == sorted([u1, u2])
    r = sheet(client, gone.camera_id)
    assert (r.status_code, r.json()) == (410, {"error": "removed", "camera": gone.camera_id})
    hist = ok(client.get("/api/camera/history", params={"camera": gone.camera_id}))["history"]
    assert hist == []  # as of any camera off the map (tests/test_off_the_map_alike.py)
    feats = ok(client.get("/api/live", params={"bbox": bbox_around(*lonlat(gone))}))["features"]
    (f,) = [f for f in feats if f["properties"]["c"] == gone.camera_id]
    assert f["properties"]["removed"] and "bands" not in f["properties"]
    # Writing about a removed camera: 410.
    _, r = send(client, gone, build_id, "shape", answer="dome")
    assert r.status_code == 410
    r = client.post("/api/review/suivi/removal", json={"camera": kept.camera_id,
                    "decision": "keep"}, headers=headers("rev"))  # fmt: skip
    assert ok(r)["decided"] == [u3] and db_row(pg_dsn, u3)[0] == "rejected"
    body = ok(sheet(client, kept.camera_id))
    assert not body["removed"] and body["history"][0]["what"] == "kept"
    assert body["history"][0]["request"] is True
    with psycopg.connect(pg_dsn) as conn:  # why, for « changements »: none for one said gone
        whys = [
            d.get("why")
            for (d,) in conn.execute(
                "SELECT detail FROM admin_log WHERE action = 'removal' ORDER BY seq DESC LIMIT 2"
            )
        ]
    assert whys == ["wrong", None]
    r = client.post("/api/review/suivi/removal", json={"camera": kept.camera_id,
                    "decision": "keep"}, headers=headers("rev"))  # fmt: skip
    assert (r.status_code, r.json()) == (409, {"error": "no_request"})
    # The team undoes a granted deletion: the camera is back.
    r = client.post("/api/review/suivi/undo", json={"uuids": [u1, u2], "why": "alert"},
                    headers=headers("rvw"))  # fmt: skip
    assert ok(sheet(client, gone.camera_id))["removed"] is False


def test_the_history_names_only_who_signs(client, cams, build_id, pg_dsn):
    cam = cams[2]
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET history_pseudonym = true WHERE pseudonym = 'ana'")
    send(client, cam, build_id, "shape", answer="dome")
    send(client, cam, build_id, "height", who="bob", answer="upper")
    send(client, cam, build_id, "tilt", who="carla", answer="slight")
    body = ok(client.get("/api/camera/history", params={"camera": cam.camera_id}))
    assert [h.get("by") for h in body["history"][:3]] == [None, None, "ana"]
    assert body["participants"] == {"signed": ["ana"], "profiles": [],
                                    "anonymous": 2, "osm": True}  # fmt: skip
    # Never a name that did not sign, a uuid, nor a time of day.
    text = str(body["history"])
    assert "bob" not in text and "carla" not in text and "uuid" not in text
    assert not re.search(r"\d\d:\d\d|[0-9a-f]{8}-[0-9a-f]{4}", text)
    assert all(len(h.get("day", "2026-01-01")) == 10 for h in body["history"])


def test_the_routes_refuse_what_they_do_not_know(client):
    assert sheet(client, "n999999999999").status_code == 404
    assert sheet(client, "not an id").status_code == 422
    for bad in ("1,2,3", "2.2,48.8,2.1,48.9", "0,40,5,45", "a,b,c,d"):
        r = client.get("/api/live", params={"bbox": bad})
        assert (r.status_code, r.json()) == (422, {"error": "bbox"}), bad


def test_a_hidden_camera_is_never_shown(client, cams, build_id, pg_dsn):
    cam = cams[1]
    send(client, cam, build_id, "shape", answer="bullet")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO hidden_cameras (camera_id) VALUES (%s)", (cam.camera_id,))
    try:
        assert sheet(client, cam.camera_id).status_code == 410  # said gone, as one removed
        hist = ok(client.get("/api/camera/history", params={"camera": cam.camera_id}))
        assert hist["history"] == []
        feats = ok(client.get("/api/live", params={"bbox": bbox_around(*lonlat(cam))}))
        # The tiles draw it until the next build: only that it is gone, nothing of it.
        [p] = [f["properties"] for f in feats["features"] if f["properties"]["c"] == cam.camera_id]
        assert p["removed"] and not p["name"] and "bands" not in p
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("DELETE FROM hidden_cameras WHERE camera_id = %s", (cam.camera_id,))


# --- what the old client reads ----------------------------------------------------------------


def test_the_old_client_sees_published_as_accepted_and_undone_as_gone(client, near_wall,
                                                                       build_id):  # fmt: skip
    cam, to = near_wall
    um, _ = move(client, cam, build_id, to)
    lon, lat = lonlat(cam)
    params = {"bbox": bbox_around(lon, lat)}
    props = [f["properties"] for f in ok(client.get("/api/proposals", params=params))["features"]]
    assert [p["s"] for p in props if p["u"] == um] == ["published"]
    client.post("/api/contributions/undo", json={"uuid": um}, headers=headers())
    props = [f["properties"] for f in ok(client.get("/api/proposals", params=params))["features"]]
    assert um not in [p["u"] for p in props]
    # Withdrawing a published change: 409, as for any decided one.
    _, r = verify(client, cam, build_id, answer="present")
    r = client.post("/api/contributions/withdraw", json={"uuid": r.json()["uuid"]},
                    headers=headers())  # fmt: skip
    assert r.status_code == 409


# --- what leaves for the build --------------------------------------------------------------


def test_the_build_s_export_is_byte_identical_whatever_is_published_or_undone(
    client, cams, build_id, near_wall, pg_dsn, tmp_path, monkeypatch
):
    """db/export_contributions.sql is not touched by migration 028: published and undone rows
    never leave for the build (nor the hidden list changes), whatever their kind."""
    from test_contrib_export import _insert

    from lacarte import contrib, regions

    monkeypatch.setattr(regions, "CONTRIB_ROOT", tmp_path)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        cam0 = cams[0].camera_id
        _insert(conn, cam0, "verify", "validated", "2026-10-01", answer="present",
                decided_on="2026-10-02")  # fmt: skip
        _insert(conn, cam0, "move", "applied", "2026-10-01", decided_on="2026-10-02",
                x=cams[0].x + 1, y=cams[0].y)  # fmt: skip

    def exported():
        contrib.export(dsn=pg_dsn)
        region = regions.load("ci")
        return region.contrib_file.read_bytes(), region.hidden_file.read_bytes()

    before = exported()
    assert before[0]  # the legacy rows leave
    cam, to = near_wall
    sent = [
        send(client, cam, build_id, "shape", answer="ptz")[0],
        send(client, cam, build_id, "direction", direction=90)[0],
        send(client, cam, build_id, "operator", answer="business")[0],
        send(client, cam, build_id, "height", answer="upper")[0],
        send(client, cam, build_id, "tilt", answer="slight")[0],
        send(client, cam, build_id, "name", answer="Gertrude")[0],
        verify(client, cam, build_id)[0],
        move(client, cam, build_id, to)[0],
        add(client, build_id, live.TO_LL.transform(cam.x + 9, cam.y + 9), name="Neuve")[0],
    ]
    verify(client, cams[2], build_id, answer="not_found")
    send(client, cams[2], build_id, "remove", who="bob")
    ok(client.post("/api/review/suivi/removal", json={"camera": cams[2].camera_id,
                   "decision": "remove"}, headers=headers("rvw")))  # fmt: skip
    for uid in sent[::2]:
        ok(client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers()))
    ok(client.post("/api/review/suivi/undo", json={"uuids": sent[1::4]}, headers=headers("rvw")))
    ok(client.post("/api/review/suivi/restore", json={"uuids": sent[1:2]}, headers=headers("rvw")))
    with psycopg.connect(pg_dsn) as conn:
        statuses = {s for (s,) in conn.execute("SELECT DISTINCT status FROM contributions")}
    assert {"published", "undone"} <= statuses
    assert exported() == before


def test_a_granted_deletion_undone_puts_the_field_back(client, cams, build_id, near_wall,
                                                       pg_dsn):  # fmt: skip
    cam, to = near_wall
    move(client, cam, build_id, to)
    bands = stored(pg_dsn, cam.camera_id)
    assert bands is not None
    ur, _ = verify(client, cam, build_id, who="bob", answer="not_found")
    ok(client.post("/api/review/suivi/removal", json={"camera": cam.camera_id,
                   "decision": "remove"}, headers=headers("rvw")))  # fmt: skip
    assert drawn(client, cam.camera_id, lonlat(cam)) is None
    ok(client.post("/api/review/suivi/undo", json={"uuids": [ur]}, headers=headers("rvw")))
    assert stored(pg_dsn, cam.camera_id) == bands
    assert drawn(client, cam.camera_id, lonlat(cam)) == bands
    assert ok(sheet(client, cam.camera_id))["bands"] == bands
    # Published again, the camera is removed again and its field goes.
    ok(client.post("/api/review/suivi/restore", json={"uuids": [ur]}, headers=headers("rvw")))
    assert drawn(client, cam.camera_id, lonlat(cam)) is None
    assert sheet(client, cam.camera_id).status_code == 410


def test_the_old_read_routes_answer_on_live_rows(client, cams, build_id, near_wall, pg_dsn):
    """Every legacy read route on published, undone, pending and removed rows of each kind,
    and the four new journal actions: no 5xx (the rehearsal does it for the old API)."""
    cam, to = near_wall
    sent = [
        send(client, cam, build_id, "shape", answer="multidome", dome_count=3)[0],
        send(client, cam, build_id, "direction", direction=90)[0],
        send(client, cam, build_id, "operator", answer="household")[0],
        send(client, cam, build_id, "height", answer="upper")[0],
        send(client, cam, build_id, "tilt", answer="slight")[0],
        send(client, cam, build_id, "name", answer="Gertrude")[0],
        move(client, cam, build_id, to)[0],
    ]
    ua, added = add(client, build_id, live.TO_LL.transform(cam.x + 9, cam.y + 9), name="Neuve")
    verify(client, cams[1], build_id, answer="not_found")
    send(client, cams[2], build_id, "remove", who="bob")
    for uid in sent[::2]:
        ok(client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers()))
    ok(client.post("/api/review/suivi/undo", json={"uuids": sent[1:2]}, headers=headers("rvw")))
    ok(client.post("/api/review/suivi/restore", json={"uuids": sent[1:2]},
                   headers=headers("rvw")))  # fmt: skip
    ok(client.post("/api/review/suivi/removal", json={"camera": cams[2].camera_id,
                   "decision": "keep"}, headers=headers("rvw")))  # fmt: skip
    ok(client.post("/api/review/suivi/removal", json={"camera": cams[1].camera_id,
                   "decision": "remove"}, headers=headers("rvw")))  # fmt: skip
    ids = [cam.camera_id, added, cams[1].camera_id, cams[2].camera_id]
    lon, lat = lonlat(cam)
    me, team = headers(), headers("rev")
    reads = [
        ("/api/proposals", {"bbox": bbox_around(lon, lat, 0.01)}, {}),
        *[("/api/proposals", {"camera": c}, {}) for c in ids],
        *[("/api/history", {"camera": c}, {}) for c in ids],
        *[(p, {}, me) for p in ("/api/me", "/api/me/contributions", "/api/me/score",
                                 "/api/me/points", "/api/me/export", "/api/leaderboard")],
        *[("/api/review/contributions", {"camera": c}, team) for c in ids],
        *[(p, {}, team) for p in ("/api/review/contributions", "/api/review/log",
                                   "/api/review/accounts", "/api/review/hidden",
                                   "/api/review/me", "/api/review/stats")],
        ("/api/review/account", {"id": sessions.account_id("ana")}, team),
        *[(p, {"camera": c}, {}) for c in ids for p in ("/api/camera", "/api/camera/history")],
    ]  # fmt: skip
    answers = {}
    for path, params, hdrs in reads:
        r = client.get(path, params=params, headers=hdrs)
        answers[(path, str(params))] = r.status_code
        assert r.status_code < 500, (path, params, r.text)
    assert sessions.proved(client, "GET", "/api/review/export.csv").status_code == 200
    assert {s for (p, _), s in answers.items() if p.startswith(("/api/me", "/api/review"))} == {
        200}, answers  # fmt: skip


def test_the_living_layers_owner_codes_are_the_tiles():
    """state.OP_CODE copies the tiles' table (the API imports none of the build's libraries)."""
    from lacarte import camerafilters
    from lacarte.api import state

    assert state.OP_CODE == camerafilters.OP_CODE
