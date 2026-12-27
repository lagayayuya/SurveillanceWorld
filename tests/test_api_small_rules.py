"""Small rules of the game and of the team (2026-12-26): a camera is put only where a commune
is (rules/participation.yaml place); who added a camera earns nothing answering « toujours
là ? » on it (rules/game.yaml points.own_add); a text the team refuses is read in no public
answer."""
# The fixtures of test_game_api, taken by their names.
# ruff: noqa: F811

import json
import uuid
import zlib

import psycopg
import shapely
from sessions import headers
from shapely import box
from test_api_app import TODAY
from test_game_api import (  # noqa: F401
    age,
    build_id,
    client,
    domes,
    fresh,
    give,
    ok,
    row,
    send,
    sheet,
)

from lacarte.api import gametables, live
from lacarte_jeu import rules

LAND = "75101"


def coast(d, conn, cam, west: float, east: float) -> None:
    """jeu/ with one commune alone, from cam.x + west to cam.x + east metres (500 m up and
    down): everything else is sea."""
    build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
    shape = box(cam.x + west, cam.y - 500, cam.x + east, cam.y + 500)
    blob = zlib.compress(shapely.to_wkb(shape))
    index = [[LAND, *(int(v) for v in shape.bounds), 0, len(blob)]]
    (d / "units.wkb").write_bytes(blob)
    (d / "cameras.json").write_text(json.dumps({
        "version": 1, "build_id": build, "crs": 2154, "rescue_m": 500.0, "communes": {},
        "names": {LAND: "Paris 1er Arrondissement"}, "parent_names": {},
        "index": index}))  # fmt: skip
    tables = json.loads((d / "tables.json").read_text())
    (d / "tables.json").write_text(json.dumps({**tables, "communes": {}}))
    gametables.forget()


def lonlat(cam, dx: float) -> dict:
    lon, lat = live.to_lonlat(cam.x + dx, cam.y)
    return {"lon": lon, "lat": lat, "placement": "free"}


def inland(pg_dsn, cam) -> int:
    """+1 when east of the camera stays inside the build's region, else -1."""
    with psycopg.connect(pg_dsn) as conn:
        w, e = conn.execute("SELECT ST_XMin(bounds), ST_XMax(bounds) FROM meta").fetchone()
    return 1 if live.to_lonlat(cam.x, cam.y)[0] < (w + e) / 2 else -1


def previews(client, cam, dx):
    """The three ways a new camera's place is asked about before and as it is sent."""
    at = lonlat(cam, dx)
    return [
        client.post("/api/preview", json={"add": True, **at}, headers=headers()),
        client.post("/api/modify/preview", json={"add": True, **at}, headers=headers()),
    ]


def add(client, cam, dx, build_id):
    body = {"kind": "add", "uuid": str(uuid.uuid4()), "build_id": build_id, "day": TODAY,
            "on_site": False, **lonlat(cam, dx)}  # fmt: skip
    return client.post("/api/contributions", json=body, headers=headers())


def refused(r):
    assert (r.status_code, r.json()) == (422, {"error": "outside_communes"}), r.text


# --- a camera only in a commune -------------------------------------------------------------


def test_a_new_camera_is_put_only_in_a_commune_or_just_off_its_outline(
    client, domes, build_id, pg_dsn
):
    cam = domes[0]
    s = inland(pg_dsn, cam)
    with psycopg.connect(pg_dsn) as conn:  # the commune ends 200 m towards s
        coast(client.jeu, conn, cam, *sorted((-600 * s, 200 * s)))
    # In the commune, and 80 m off its outline (a quay the generalised outline leaves out).
    for dx in (150 * s, 280 * s):
        for r in previews(client, cam, dx):
            ok(r)
        assert add(client, cam, dx, build_id).status_code == 200
    # 200 m off: at sea, abroad.
    for r in (*previews(client, cam, 400 * s), add(client, cam, 400 * s, build_id)):
        refused(r)


def test_a_camera_already_off_every_commune_is_moved_but_never_farther_out(
    client, domes, build_id, pg_dsn
):
    """A pier 300 m out (the build rescues up to 500 m): everything about it is still
    answered; it moves along or back, never farther out, move after move."""
    cam = domes[0]
    s = inland(pg_dsn, cam)
    with psycopg.connect(pg_dsn) as conn:
        coast(client.jeu, conn, cam, *sorted((-900 * s, -300 * s)))
    for who in ("ana", "bob"):
        give(pg_dsn, who, 300)  # the tier that moves another's camera
    preview = lambda dx: client.post(  # noqa: E731
        "/api/modify/preview", json={"camera": cam.camera_id, **lonlat(cam, dx)},
        headers=headers())  # fmt: skip
    ok(preview(-30 * s))  # towards land
    ok(preview(5 * s))  # a correction where it stands
    refused(preview(40 * s))
    refused(client.post("/api/preview", json={"camera": cam.camera_id, **lonlat(cam, 40 * s)},
                        headers=headers()))  # fmt: skip
    _, r = send(client, cam, build_id, "move", **lonlat(cam, 40 * s))
    refused(r)
    _, r = send(client, cam, build_id, "move", **lonlat(cam, 8 * s))
    ok(r)
    # From there, no farther again: the measure is the build's place, not the last move's.
    _, r = send(client, cam, build_id, "move", who="bob", **lonlat(cam, 16 * s))
    refused(r)
    ok(send(client, cam, build_id, "height", who="bob", answer="first")[1])


def test_without_the_builds_tables_no_place_is_refused(client, domes, build_id, pg_dsn):
    cam = domes[0]
    (client.jeu / "tables.json").unlink()
    gametables.forget()
    assert add(client, cam, 400 * inland(pg_dsn, cam), build_id).status_code == 200


# --- the add's author and « toujours là ? » ---------------------------------------------------


def test_who_added_a_camera_earns_nothing_answering_it_is_still_there(
    client, domes, build_id, pg_dsn
):
    """Neither announced nor paid, before and after another confirms it; what was paid
    before the rule stays."""
    near = lonlat(domes[0], 20)
    uid = str(uuid.uuid4())
    body = {"kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
            **near}  # fmt: skip
    ok(client.post("/api/contributions", json=body, headers=headers()))
    with psycopg.connect(pg_dsn) as conn:
        cam = live.camera(conn, domes[0].camera_id)
        [added] = conn.execute("SELECT camera_id FROM contributions WHERE uuid = %s",
                               (uid,)).fetchone()  # fmt: skip
    cam = type(cam)(**{**cam.__dict__, "camera_id": added})
    assert sheet(client, added, "ana")["points"]["still_there"] == 0
    confirmed, r = send(client, cam, build_id, "verify", who="bob", answer="present")
    assert ok(r)["game"]["points"] == 5
    age(pg_dsn, uid, 1)
    age(pg_dsn, confirmed, 1)
    assert sheet(client, added, "ana")["points"]["still_there"] == 0
    assert sheet(client, added, "cara")["points"]["still_there"] == 5
    mine, r = send(client, cam, build_id, "verify", answer="present")
    assert ok(r)["game"]["points"] == 0 and r.json()["game"]["lines"] == {}
    assert row(pg_dsn, mine)[0] == 0
    _, r = send(client, cam, build_id, "verify", answer="not_found")
    assert ok(r)["game"]["points"] == 0
    assert row(pg_dsn, confirmed)[0] == 5  # another's, untouched


def test_the_communes_things_to_do_ask_nobody_for_points_on_her_own_camera(
    client, domes, build_id, pg_dsn
):
    """« À faire ici »: a public camera nobody saw on site pays « toujours là ? » to anyone
    but the one who added it."""
    body = {"kind": "add", "uuid": str(uuid.uuid4()), "build_id": build_id, "day": TODAY,
            "on_site": False, **lonlat(domes[0], 20)}  # fmt: skip
    ok(client.post("/api/contributions", json=body, headers=headers()))
    added = "c" + body["uuid"].replace("-", "")[:12]
    with psycopg.connect(pg_dsn) as conn:
        cam = live.camera(conn, domes[0].camera_id)
    cam = type(cam)(**{**cam.__dict__, "camera_id": added})
    sent = [body["uuid"]]
    for kind, answer in (("operator", "public"), ("shape", "dome"), ("height", "first")):
        uid, r = send(client, cam, build_id, kind, answer=answer, on_site=False)
        ok(r)
        sent.append(uid)
    unit = sheet(client, added)["commune"]["code"]

    def todo(who):
        r = client.get("/api/area/cameras", params={"insee": unit},
                       headers=headers(who) if who else {})  # fmt: skip
        return ok(r)["todo"]["total"]

    # Just added: asked to nobody.
    just = todo(None)
    assert just == todo("bob") == todo("ana")
    for uid in sent:
        age(pg_dsn, uid, 180)
    # Half a year later, hers is one thing to do fewer for her alone.
    assert todo(None) == just + 1
    assert todo(None) == todo("bob") == todo("ana") + 1


def test_the_rule_says_both_what_is_announced_and_what_is_paid_on_her_own_camera(
    client, domes, build_id, pg_dsn, monkeypatch
):
    """rules/game.yaml points.own_add changed: the sheet, the things to do and the points paid
    follow it together."""
    monkeypatch.setitem(rules.game()["points"]["own_add"], "value", 3)
    body = {"kind": "add", "uuid": str(uuid.uuid4()), "build_id": build_id, "day": TODAY,
            "on_site": True, **lonlat(domes[0], 20)}  # fmt: skip
    ok(client.post("/api/contributions", json=body, headers=headers()))
    added = "c" + body["uuid"].replace("-", "")[:12]
    with psycopg.connect(pg_dsn) as conn:
        cam = live.camera(conn, domes[0].camera_id)
    cam = type(cam)(**{**cam.__dict__, "camera_id": added})
    assert sheet(client, added, "ana")["points"]["still_there"] == 3
    for kind, answer in (("operator", "public"), ("shape", "dome"), ("height", "first")):
        ok(send(client, cam, build_id, kind, answer=answer, on_site=False)[1])
    unit = sheet(client, added)["commune"]["code"]
    r = client.get("/api/area/cameras", params={"insee": unit}, headers=headers("ana"))
    assert {t["camera"]: t["points"] for t in ok(r)["todo"]["rows"]}.get(added, 3) == 3
    mine, r = send(client, cam, build_id, "verify", answer="present")
    assert ok(r)["game"]["points"] == 3 and r.json()["game"]["lines"] == {"still_there": 3}


# --- a text the team refuses ----------------------------------------------------------------


def public(client, cam: str, unit: str) -> str:
    """Every public answer that could write a camera's texts, as one string."""
    lon, lat = client.get("/api/camera", params={"camera": cam}).json()["lines"]["position"][
        "value"
    ]
    bbox = f"{lon - 0.002},{lat - 0.002},{lon + 0.002},{lat + 0.002}"
    with_ = [
        client.get("/api/camera", params={"camera": cam}),
        client.get("/api/camera/history", params={"camera": cam}),
        client.get("/api/area/cameras", params={"insee": unit}),
        client.get("/api/area/history", params={"insee": unit}),
        client.get("/api/search", params={"q": "Zébulon"}),
        client.get("/api/search", params={"q": "Lou Zéb"}),
        client.get("/api/proposals", params={"camera": cam}),
        client.get("/api/live", params={"bbox": bbox}),
    ]
    assert all(r.status_code == 200 for r in with_), [r.text for r in with_]
    # (the search says back what it was asked)
    return json.dumps(
        [{k: v for k, v in r.json().items() if k != "q"} for r in with_], ensure_ascii=False
    )


def test_an_adds_name_refused_from_its_change_is_read_nowhere_public(
    client, domes, build_id, pg_dsn
):
    """« Changements » says an add's name may be refused, the camera staying; once refused,
    no public answer writes it, the team's journal does."""
    uid = str(uuid.uuid4())
    body = {"kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
            "name": "Lou Zébulon", **lonlat(domes[0], 20)}  # fmt: skip
    ok(client.post("/api/contributions", json=body, headers=headers()))
    cam = "c" + uid.replace("-", "")[:12]
    unit = sheet(client, cam)["commune"]["code"]
    assert "Zébulon" in public(client, cam, unit)

    def team(path, **params):
        return ok(client.get(f"/api/review/suivi/{path}", params=params, headers=headers("rev")))

    def added():
        [entry] = [e for e in team("changes", what="adds")["entries"] if e["camera"] == cam]
        [info] = [i for i in team("change", key=entry["key"])["infos"] if i["what"] == "added"]
        return info

    assert added()["name"] == "Lou Zébulon" and added()["erasable"] is True
    ok(client.post("/api/review/suivi/name", json={"uuid": uid, "decision": "refuse"},
                   headers=headers("rev")))  # fmt: skip
    assert "Zébulon" not in public(client, cam, unit)
    assert "erasable" not in added()
    assert "Zébulon" in json.dumps(team("journal"), ensure_ascii=False)


def test_an_operator_typed_by_hand_is_published_nowhere(client, domes, build_id):
    """There is nothing to erase of it: a name that is in no list is kept for the team."""
    cam = domes[0]
    _, r = send(client, cam, build_id, "operator", answer="business",
                operator_proposed="Zébulon Gardiennage")  # fmt: skip
    ok(r)
    unit = sheet(client, cam.camera_id)["commune"]["code"]
    assert "Zébulon" not in public(client, cam.camera_id, unit)
