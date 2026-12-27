"""« toujours là ? » put or not (rules/game.yaml `asked_again`, lacarte.api.asked): to nobody for
180 days after an add, a change or a confirmation, OpenStreetMap's edit included; « vous la voyez
aussi ? » to the others while points wait; never a hint of whose change it is."""
# The fixtures of test_game_api, taken by their names.
# ruff: noqa: F811

import uuid
from datetime import date, timedelta

import psycopg
import pytest
import sessions
from sessions import headers
from test_api_app import TODAY
from test_api_small_rules import lonlat
from test_game_api import (  # noqa: F401
    age,
    build_id,
    client,
    domes,
    fresh,
    ok,
    row,
    send,
    sheet,
)

from lacarte.api import asked, live
from lacarte_jeu import rules

DAYS = rules.game()["asked_again"]["days"]


@pytest.fixture(autouse=True)
def edited_long_ago(pg_dsn, client):
    """The build's cameras as OpenStreetMap left them well over the rule's days ago."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        was = conn.execute("SELECT camera_id, osm_timestamp FROM cameras").fetchall()
        conn.execute("UPDATE cameras SET osm_timestamp = osm_timestamp - interval '10 years'")
        yield
        for cam, at in was:
            conn.execute("UPDATE cameras SET osm_timestamp = %s WHERE camera_id = %s", (at, cam))


def still(client, cam, *readers):
    return [sheet(client, cam, who)["still"] for who in readers]


def added(client, pg_dsn, near, build_id, who="ana"):
    """A camera `who` adds beside `near`: its uuid, and it as the tests send about it."""
    uid = str(uuid.uuid4())
    body = {"kind": "add", "uuid": uid, "build_id": build_id, "day": TODAY, "on_site": True,
            **lonlat(near, 20)}  # fmt: skip
    ok(client.post("/api/contributions", json=body, headers=headers(who)))
    with psycopg.connect(pg_dsn) as conn:
        cam = live.camera(conn, near.camera_id)
    return uid, type(cam)(**{**cam.__dict__, "camera_id": "c" + uid.replace("-", "")[:12]})


def test_the_rule_is_180_days():
    assert DAYS == 180


def test_a_camera_nobody_touched_is_asked_to_all(client, domes, pg_dsn):
    cam = domes[0].camera_id
    assert still(client, cam, None, "ana") == ["still", "still"]
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        edit = "UPDATE cameras SET osm_timestamp = %s WHERE camera_id = %s"
        conn.execute(edit, (date.today() - timedelta(days=DAYS - 1), cam))
        assert still(client, cam, None, "ana") == [None, None]
        conn.execute(edit, (date.today() - timedelta(days=DAYS), cam))
        assert still(client, cam, None, "ana") == ["still", "still"]


def test_after_an_add_the_others_are_asked_to_confirm_it_and_its_author_nothing(
    client, domes, build_id, pg_dsn
):
    uid, cam = added(client, pg_dsn, domes[0], build_id)
    assert still(client, cam.camera_id, "ana", "bob", None) == [None, "also", "also"]
    # Bob confirms: nothing waits any more, nobody is asked, and Ana's points count.
    seen, r = send(client, cam, build_id, "verify", who="bob", answer="present")
    assert ok(r)["game"]["points"] == 5
    assert sheet(client, cam.camera_id, "ana")["pending_points"] is None
    assert still(client, cam.camera_id, "ana", "bob", "cara", None) == [None] * 4
    # Taken back, it is as if he had not said it.
    ok(client.post("/api/contributions/undo", json={"uuid": seen}, headers=headers("bob")))
    assert still(client, cam.camera_id, "ana", "bob") == [None, "also"]


def test_the_points_counted_the_question_is_put_to_nobody_until_the_rule_s_days(
    client, domes, build_id, pg_dsn
):
    uid, cam = added(client, pg_dsn, domes[0], build_id)
    age(pg_dsn, uid, 6)
    assert still(client, cam.camera_id, "ana", "bob") == [None, "also"]
    age(pg_dsn, uid, 1)
    assert still(client, cam.camera_id, "ana", "bob") == [None, None]
    age(pg_dsn, uid, DAYS - 8)
    assert still(client, cam.camera_id, "ana", "bob") == [None, None]
    age(pg_dsn, uid, 1)
    assert still(client, cam.camera_id, "bob", None) == ["still", "still"]


def test_a_change_waits_for_the_others_its_author_is_not_asked(client, domes, build_id, pg_dsn):
    cam = domes[1]
    uid, r = send(client, cam, build_id, "height", answer="first")
    ok(r)
    assert still(client, cam.camera_id, "ana", "bob") == [None, "also"]
    # Undone, the camera is what it was before: asked again.
    ok(client.post("/api/contributions/undo", json={"uuid": uid}, headers=headers()))
    assert still(client, cam.camera_id, "ana", "bob") == ["still", "still"]


def test_an_answer_given_while_the_question_is_not_put_is_still_taken_and_paid(
    client, domes, build_id, pg_dsn
):
    cam = domes[2]
    first, r = send(client, cam, build_id, "verify", who="bob", answer="present")
    assert ok(r)["game"]["points"] == 5
    assert still(client, cam.camera_id, "ana", "bob", None) == [None, None, None]
    _, r = send(client, cam, build_id, "verify", answer="present")
    assert ok(r)["game"]["points"] == 5
    assert row(pg_dsn, first)[0] == 5


def test_a_deletion_asked_for_is_not_betrayed(client, domes, build_id):
    """« non » waits for the team, said to its author alone: the others' question does not move."""
    cam = domes[3]
    before = still(client, cam.camera_id, "bob", None)
    _, r = send(client, cam, build_id, "verify", answer="not_found")
    ok(r)
    assert still(client, cam.camera_id, "bob", None) == before == ["still", "still"]


def test_the_question_says_nothing_of_whose_account_it_is(client, domes, build_id, pg_dsn):
    """Private, public or signed, an author's change asks the others the same thing; a test
    account's, in no history, asks nothing more."""
    said = []
    for public, signs in ((False, False), (True, False), (True, True)):
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("TRUNCATE contributions, live_fields CASCADE")
            conn.execute("UPDATE accounts SET public = %s, history_pseudonym = %s WHERE id = %s",
                         (public, signs, sessions.account_id("ana", pg_dsn)))  # fmt: skip
        _, cam = added(client, pg_dsn, domes[0], build_id)
        said.append(still(client, cam.camera_id, "bob", None))
    assert said == [["also", "also"]] * 3


def test_an_account_deleted_asks_what_a_private_one_does(client, domes, build_id, pg_dsn):
    """An add without its author any more reads as an anonymous one: asked about for the days its
    points would wait, confirmed by someone, then nothing until the rule's days."""
    said = {}
    for deleted in (False, True):
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("TRUNCATE contributions, live_fields CASCADE")
        uid, cam = added(client, pg_dsn, domes[0], build_id)
        if deleted:
            with psycopg.connect(pg_dsn, autocommit=True) as conn:
                conn.execute("UPDATE contributions SET author_id = NULL WHERE uuid = %s", (uid,))
        said[deleted] = [still(client, cam.camera_id, "bob", None)]
        for days in (6, 1, DAYS - 7):
            age(pg_dsn, uid, days)
            said[deleted].append(still(client, cam.camera_id, "bob", None))
    assert said[True] == said[False]
    assert said[True] == [["also"] * 2, ["also"] * 2, [None] * 2, ["still"] * 2]


def test_an_account_deleted_its_add_is_confirmed_as_any(client, domes, build_id, pg_dsn):
    """By an account deleted since, too: two people nobody can tell from one."""
    for gone in (["ana"], ["ana", "bob"]):
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("TRUNCATE contributions, live_fields CASCADE")
        _, cam = added(client, pg_dsn, domes[0], build_id)
        ok(send(client, cam, build_id, "verify", who="bob", answer="present")[1])
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE contributions c SET author_id = NULL FROM accounts a"
                         " WHERE a.id = c.author_id AND a.pseudonym = ANY(%s)",
                         (gone,))  # fmt: skip
        assert still(client, cam.camera_id, "lea", None) == [None, None]


def test_the_list_for_things_to_do_near(client, domes, build_id, pg_dsn):
    def listed():
        return ok(client.get("/api/cameras/recent", headers=headers("bob")))["cameras"]

    assert listed() == []
    uid, cam = added(client, pg_dsn, domes[0], build_id)
    ok(send(client, domes[1], build_id, "verify", who="bob", answer="present")[1])
    ok(send(client, domes[2], build_id, "verify", who="bob", answer="not_found")[1])
    assert listed() == sorted([cam.camera_id, domes[1].camera_id])
    age(pg_dsn, uid, DAYS)
    assert listed() == [domes[1].camera_id]
    with psycopg.connect(pg_dsn) as conn:
        assert asked.recent(conn, [domes[1].camera_id, domes[2].camera_id]) == {domes[1].camera_id}
