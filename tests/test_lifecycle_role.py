"""The lifecycle's every write as production makes it: the API connected as its role
(preview_api, not the tables' owner), so that migration 028's guard and grants judge each
one — the other API tests connect as the owner, whom the guard lets do anything."""

import uuid
from datetime import date

import psycopg
import pytest
import sessions
from conftest import validation
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo
from sessions import headers
from test_db import other_database, sql

from lacarte import db, participation
from lacarte.api import app as api
from lacarte.api import live

TODAY = date.today().isoformat()


@pytest.fixture(scope="module")
def as_role(live_mode, pg_dsn, pg_loaded):
    """A database set up as bootstrap.sh sets production's, and the API on it as its role."""
    _, out = pg_loaded
    sql(pg_dsn, "DROP DATABASE IF EXISTS lifecycle_role")
    sql(pg_dsn, "CREATE DATABASE lifecycle_role")
    owner = other_database(pg_dsn, "lifecycle_role")
    sql(owner, "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api')"
               " THEN CREATE ROLE preview_api; END IF; END $$")  # fmt: skip
    sql(owner, "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO preview_api")
    db.migrate(owner)
    db.load(out, owner)
    sessions.configure(owner)  # accounts and sessions written as the owner, as the CLI does
    api.settings.dsn = make_conninfo(owner, options="-c role=preview_api")
    with TestClient(api.app) as c:
        with psycopg.connect(owner) as conn:
            ids = [r[0] for r in conn.execute(
                "SELECT camera_id FROM cameras k WHERE NOT indoor AND osm_type IS NOT NULL"
                " AND kind IN ('fixed', 'dome') AND EXISTS (SELECT FROM buildings b"
                " WHERE ST_DWithin(b.geom, k.geom, 20)) ORDER BY camera_id LIMIT 2")]  # fmt: skip
            cams = [live.camera(conn, i) for i in ids]
            build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
        yield c, owner, cams, build
    sessions.configure(pg_dsn)


@pytest.fixture(autouse=True)
def every_right(monkeypatch):
    """The lifecycle's writes whatever the tier (the tiers with real scores, and the game's
    own writes as the role: tests/test_game_api.py)."""
    from lacarte.api import game

    monkeypatch.setattr(game, "allows", lambda conn, account_id, right: True)


def post(c, build, who="ana", **body):
    uid = str(uuid.uuid4())
    r = c.post("/api/contributions", headers=headers(who), json={
        "uuid": uid, "build_id": build, "day": TODAY, "on_site": True, **body})  # fmt: skip
    assert r.status_code == 200, r.text
    return uid, r.json()["status"]


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def test_every_transition_passes_the_guard_as_the_api_role(as_role):
    c, owner, (cam, other), build = as_role
    with psycopg.connect(owner) as conn:
        assert conn.execute("SELECT current_user").fetchone()[0] != "preview_api"
    with api.pool.connection() as conn:
        assert conn.execute("SELECT current_user").fetchone()[0] == "preview_api"
    # Received: published, and a deletion pending.
    us, s = post(c, build, kind="shape", camera=cam.camera_id, answer="ptz")
    assert s == "published"
    lon, lat = live.to_lonlat(cam.x + 3, cam.y)
    um, s = post(c, build, kind="move", camera=cam.camera_id, placement="free", lon=lon, lat=lat)
    assert s == "published"
    un, s = post(c, build, kind="name", camera=cam.camera_id, answer="Gertrude")
    assert s == "published"
    lon, lat = live.to_lonlat(cam.x, cam.y + 9)
    ua, s = post(c, build, kind="add", lon=lon, lat=lat, placement="free", name="Neuve")
    assert s == "published"
    ur, s = post(c, build, who="bob", kind="remove", camera=other.camera_id)
    assert s == "pending"
    # The author undoes and publishes again; the team undoes, she cannot restore it.
    assert ok(c.post("/api/contributions/undo", json={"uuid": um}, headers=headers()))["undone"]
    assert ok(c.post("/api/contributions/restore", json={"uuid": um}, headers=headers()))
    assert ok(c.post("/api/review/suivi/undo", json={"uuids": [us, un]},
                     headers=headers("rvw")))["undone"] == sorted([us, un])  # fmt: skip
    r = c.post("/api/contributions/restore", json={"uuid": us}, headers=headers())
    assert r.status_code == 409
    assert ok(c.post("/api/review/suivi/restore", json={"uuids": [us]},
                     headers=headers("rev")))["restored"] == [us]  # fmt: skip
    # The old queue's pending row, and a deletion, decided.
    with validation("review"):
        up, s = post(c, build, kind="height", camera=other.camera_id, answer="first")
    assert s == "pending"
    assert ok(c.post("/api/review/suivi/pending", json={"uuid": up, "decision": "publish"},
                     headers=headers("rvw")))["decided"] == [up]  # fmt: skip
    assert ok(c.post("/api/review/suivi/removal", json={"camera": other.camera_id,
              "decision": "grant"}, headers=headers("rvw")))["decided"] == [ur]  # fmt: skip
    assert c.get("/api/camera", params={"camera": other.camera_id}).status_code == 410
    assert ok(c.get("/api/camera", params={"camera": participation.added_id(ua)}))["added"]
    with psycopg.connect(owner) as conn:
        statuses = dict(conn.execute("SELECT uuid::text, status FROM contributions").fetchall())
        assert statuses == {us: "published", um: "published", un: "undone", ua: "published",
                            ur: "published", up: "published"}  # fmt: skip
        assert conn.execute("SELECT count(*) FROM contribution_events").fetchone()[0] == 5
        assert conn.execute("SELECT count(*) FROM live_fields").fetchone()[0] >= 2


def test_a_held_name_is_received_undone_as_the_api_role(as_role):
    """Migration 029: the role inserts a held name (undone, why alert, by no one); the
    team keeps one (restored) and refuses the other (an event); a hand-made undone row
    without the hold's marks is still refused."""
    from lacarte.api import game

    c, owner, (cam, _), build = as_role
    post(c, build, kind="height", camera=cam.camera_id, answer="first")
    uh, s = post(c, build, kind="name", camera=cam.camera_id, answer="Jean Dupont")
    assert s == "held"
    lon, lat = live.to_lonlat(cam.x + 5, cam.y + 9)
    ua, s = post(c, build, kind="add", lon=lon, lat=lat, placement="free", name="Marie Coupole")
    assert s == "published"
    added = participation.added_id(ua)
    with api.pool.connection() as conn, conn.transaction():
        (ub,) = conn.execute("SELECT uuid::text FROM contributions WHERE kind = 'name'"
                             " AND camera_id = %s", (added,)).fetchone()  # fmt: skip
        rev = sessions.account_id("rev")
        assert game.decide_held(conn, rev, uh, keep=True) == cam.camera_id
        assert game.decide_held(conn, rev, ub, keep=False) == added
    with api.pool.connection() as conn, pytest.raises(psycopg.errors.InsufficientPrivilege):
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day,"
            " answer, geom, payload, body_sha256, osm_tags, status, undone_on, undone_why,"
            " target) VALUES (gen_random_uuid(), 'name', %s, 'b',"
            " (SELECT min(id::text)::uuid FROM accounts), current_date, 'X',"
            " ST_SetSRID(ST_MakePoint(0, 0), 2154), '{}', 'x', '{}', 'undone',"
            " current_date, 'alert', %s)", (added, ua))  # fmt: skip
    with psycopg.connect(owner) as conn:
        got = dict(conn.execute("SELECT uuid::text, status FROM contributions"
                                " WHERE uuid IN (%s, %s)", (uh, ub)).fetchall())  # fmt: skip
        assert got == {uh: "published", ub: "undone"}
