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
