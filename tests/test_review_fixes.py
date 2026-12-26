"""Corrections after the D3 iPhone tests, over HTTP: the field of an add follows its answers
(sector, blind zone; an undone answer recomputes it)."""

import uuid

import psycopg
import pytest
import sessions
import shapely
from fastapi.testclient import TestClient
from pyproj import Transformer
from shapely.geometry import shape
from test_api_app import TODAY, headers

from lacarte import participation
from lacarte.api import app as api
from lacarte.api import live

TO_M = Transformer.from_crs("EPSG:4326", "EPSG:2154", always_xy=True)


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn):
    sessions.configure(pg_dsn)
    with TestClient(api.app) as c:
        yield c


@pytest.fixture(autouse=True)
def fresh(pg_dsn, client):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions CASCADE")
    api.limits.hits.clear()


@pytest.fixture(scope="module")
def build_id(pg_dsn, pg_loaded):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT build_id FROM meta").fetchone()[0]


# In the open, south of the fixture's add00001 facade: no building within the field's first
# metres, so the blind zone shows.
SPOT = live.to_lonlat(644329.8662116162, 6866484.319232392 - 12.0)


def send(client, build_id, kind, who="ana", **fields):
    uid = str(uuid.uuid4())
    body = {"kind": kind, "uuid": uid, "build_id": build_id, "day": TODAY,
            "duration_ms": 2000, "on_site": True, **fields}  # fmt: skip
    r = client.post("/api/contributions", json=body, headers=headers(who))
    assert r.status_code == 200, r.text
    return uid


def add_with_answers(client, build_id):
    add = send(client, build_id, "add", lon=SPOT[0], lat=SPOT[1], placement="free")
    cam = participation.added_id(add)
    ids = {
        "shape": send(client, build_id, "shape", camera=cam, answer="bullet"),
        "direction": send(client, build_id, "direction", camera=cam, direction=90),
        "height": send(client, build_id, "height", camera=cam, answer="upper"),
        "tilt": send(
            client,
            build_id,
            "tilt",
            camera=cam,
            answer="slight",
            aim_kind="fixed",
            aim_direction=90,
            aim_height="upper",
        ),  # fmt: skip
    }
    return add, cam, ids


def field(client, cam, who="ana"):
    r = client.get(f"/api/proposals?camera={cam}", headers=headers(who))
    assert r.status_code == 200, r.text
    feats = r.json()["features"]
    add = next(f for f in feats if f["properties"]["k"] == "add")
    lon, lat = add["geometry"]["coordinates"]
    x, y = TO_M.transform(lon, lat)
    geoms = [shapely.ops.transform(TO_M.transform, shape(f["geometry"]))
             for f in add["properties"]["bands"]["features"]]  # fmt: skip
    return shapely.Point(x, y), shapely.union_all(geoms)


def test_an_add_draws_the_field_its_answers_give(client, build_id):
    _, cam, ids = add_with_answers(client, build_id)
    origin, f = field(client, cam)
    # Aimed east (90 degrees): nothing filmed west of it; at 8 m, a little down: a blind zone.
    west = shapely.box(origin.x - 200, origin.y - 200, origin.x - 1, origin.y + 200)
    assert f.area > 0 and f.intersection(west).area < 0.01 * f.area
    assert f.distance(origin) > 3.0
    # The tilt undone by its author: no blind zone any more, still a sector.
    r = client.post("/api/contributions/undo", json={"uuid": ids["tilt"]},
                    headers=headers("ana"))  # fmt: skip
    assert r.status_code == 200, r.text
    origin, f = field(client, cam)
    assert f.distance(origin) < 1.0 and f.intersection(west).area < 0.01 * f.area
    # The direction undone by the team: the full circle of a camera without direction.
    r = client.post("/api/review/suivi/undo", json={"uuids": [ids["direction"]]},
                    headers=headers("rev"))  # fmt: skip
    assert r.status_code == 200, r.text
    origin, f = field(client, cam)
    assert f.intersection(west).area > 0.1 * f.area


def test_an_add_s_answers_come_with_its_camera_not_with_the_view(client, build_id):
    """Its sheet lists them from /api/proposals?camera=; the view's list, fetched on every
    pan of the map, does not read them (one query per pending add)."""
    _, cam, _ = add_with_answers(client, build_id)
    one = client.get(f"/api/proposals?camera={cam}", headers=headers("bob")).json()
    add = next(f["properties"] for f in one["features"] if f["properties"]["k"] == "add")
    assert add["ans"] == {"shape": "bullet", "direction": 90, "height": "upper", "tilt": "slight"}
    lon, lat = SPOT
    bbox = f"{lon - 0.001},{lat - 0.001},{lon + 0.001},{lat + 0.001}"
    view = client.get(f"/api/proposals?bbox={bbox}", headers=headers("bob")).json()
    seen = next(f["properties"] for f in view["features"] if f["properties"]["c"] == cam)
    assert seen["k"] == "add" and "ans" not in seen
    # An add nobody answered: read, nothing kept.
    other = live.to_lonlat(644329.8662116162 + 15.0, 6866484.319232392 - 12.0)
    bare = send(client, build_id, "add", lon=other[0], lat=other[1], placement="free")
    cam2 = participation.added_id(bare)
    one = client.get(f"/api/proposals?camera={cam2}", headers=headers("bob")).json()
    assert next(f["properties"] for f in one["features"])["ans"] == {}
