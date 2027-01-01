"""« LAPI », the plate reader, among the shapes (questions@7, migration 043): answered on a camera,
stored, applied by the build with its own optics, and written as OpenStreetMap documents it."""

import json
import subprocess
import uuid

import psycopg
import pytest
from sessions import headers
from test_multidome_api import build_id, cam, client, fresh, shape, stored  # noqa: F401

from lacarte import apply, participation, regions, tiles
from lacarte import normalize as n
from lacarte.api import publish
from lacarte_jeu import rules

DOME = {"man_made": "surveillance", "camera:type": "dome"}


def test_the_api_takes_it_and_the_database_keeps_it(client, cam, build_id, pg_dsn):  # noqa: F811
    uid, r = shape(client, cam, build_id, answer="lapi")
    assert r.status_code == 200, r.text
    assert stored(pg_dsn, uid) == ("lapi", None)
    assert shape(client, cam, build_id, answer="lapi", dome_count=2)[1].status_code == 422
    assert shape(client, cam, build_id, answer="alpr")[1].status_code == 422  # the model's word


def test_the_database_still_refuses_a_shape_it_does_not_know(pg_dsn, cam, client):  # noqa: F811
    with psycopg.connect(pg_dsn) as conn, pytest.raises(psycopg.errors.CheckViolation):
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day, answer,"
            " geom, payload, body_sha256) SELECT %s, 'shape', %s, 'b', id, current_date, 'radar',"
            " ST_SetSRID(ST_MakePoint(0, 0), 2154), '{}', 'x' FROM accounts LIMIT 1",
            (str(uuid.uuid4()), cam.camera_id),
        )


def test_its_field_is_previewed_as_a_plate_reader_s(client, cam, build_id):  # noqa: F811
    """The shape just answered, before it is sent: its own field, narrower than a dome's."""

    def preview(kind):
        r = client.post("/api/preview", headers=headers("ana"), json={
            "camera": cam.camera_id, "direction": 90, "kind": kind})  # fmt: skip
        assert r.status_code == 200, r.text
        return r.json()

    assert preview("alpr") != preview("dome")


def test_the_build_applies_it():
    c = apply.Contribution("00000000-0000-4000-8000-000000000001", "shape", "n1", 1, "2026-12", 1,
                           answer="lapi", tags=dict(DOME))  # fmt: skip
    outcome, states = apply.settle([c], {"n1": apply.Osm(1, dict(DOME), (0.0, 0.0), "dome")})
    assert outcome[c.uuid]["result"] == "applied" and states["n1"].kind == "alpr"
    row, caps = n.normalize_row(
        "n1", 1, None, json.dumps(DOME), apply.overrides(states["n1"], DOME)
    )
    assert (row["kind"], row["kind_certainty"], row["cap_plate_reading"]) == (
        "alpr", n.ESTIMATED, True)  # fmt: skip
    said = {c.name: c.source for c in caps}
    assert said["plate_reading"] == "contribution"  # not the tag: there is none
    tagged = {"surveillance:type": "ALPR"}
    _, caps = n.normalize_row("n1", 1, None, json.dumps(tagged))
    assert {c.name: c.source for c in caps}["plate_reading"] == "osm:surveillance:type"


def test_the_phone_offers_it_and_the_badge_counts_it():
    assert tiles.questions_rules()["shape_kinds"]["lapi"] == "alpr"
    assert "alpr" in rules.browser_rules()["cameraphile_shapes"]


def test_what_openstreetmap_would_receive():
    """Key:surveillance:type documents ALPR; on a node we create it takes the place of `camera`."""
    answers = publish.rules()["answers"]
    assert answers["shape"]["lapi"] == {"surveillance:type": "ALPR"}
    assert participation.questions()["osm"]["shape"]["lapi"] == {"surveillance:type": "ALPR"}
    assert publish.says_something("shape", "lapi", None, None)
    created = {**publish.rules()["add_tags"]["tags"], **answers["shape"]["lapi"]}
    assert created == {"man_made": "surveillance", "surveillance:type": "ALPR",
                       "surveillance": "outdoor"}  # fmt: skip
    # the kind it reads back
    assert n.classify_kind(created)[0] == "alpr"


def aside(pg_dsn, script):
    path = regions.ROOT / "db" / script
    subprocess.run(["psql", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", pg_dsn, "-1", "-f",
                    str(path)], check=True, capture_output=True)  # fmt: skip


def test_a_rollback_sets_it_aside_and_the_next_deploy_puts_it_back(client, cam, build_id, pg_dsn):  # noqa: F811, E501
    """An API from before has no such shape: whatever the row's status, it says « je ne sais pas »
    meanwhile, and nothing else of it moves (db/answers_aside.sql, db/answers_back.sql)."""
    uid, r = shape(client, cam, build_id, answer="lapi")
    other, _ = shape(client, cam, build_id, who="ben", answer="dome")
    assert r.status_code == 200, r.text
    rows = "SELECT uuid::text, to_jsonb(c) - 'answer', answer FROM contributions c ORDER BY uuid"

    def read():
        with psycopg.connect(pg_dsn) as conn:
            return {u: (rest, answer) for u, rest, answer in conn.execute(rows)}

    before = read()
    aside(pg_dsn, "answers_back.sql")  # a deploy without a rollback before it
    assert read() == before
    aside(pg_dsn, "answers_aside.sql")
    aside(pg_dsn, "answers_aside.sql")  # twice: the note stays
    then = read()
    assert then[uid] == (before[uid][0], "unknown") and then[other] == before[other]
    aside(pg_dsn, "answers_back.sql")
    assert read() == before
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT to_regclass('answers_aside')").fetchone() == (None,)
        assert conn.execute("SELECT tgenabled FROM pg_trigger WHERE tgname = 'contributions_guard'"
                            ).fetchone() == ("O",)  # fmt: skip
