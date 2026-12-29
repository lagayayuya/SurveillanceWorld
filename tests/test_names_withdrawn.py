"""A written name the team refused or withdrew, or its author undid, is public nowhere, and
comes back on the map by one gesture only, « laisser » in « à regarder ». Every path of the
team page that could publish it again (PATHS), and every public answer that could write it
(`public_answers`: the camera, its history, the living layer, the commune's list and history,
the search, a profile, the old read routes), read signed out and with an ordinary account. And
what waits for the team (a deletion asked for, a name held) is said to its author alone. On
the API's own role (production's grants). Fictitious accounts and names."""

import json
import uuid
from datetime import date

import psycopg
import pytest
import sessions
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo
from sessions import headers
from test_api_areas import UNITS, write_tables
from test_db import other_database, sql
from test_suivi import around, log, ok, seed, shown_now, statuses

from lacarte import db, participation
from lacarte.api import app as api
from lacarte.api import game, gametables, live, state
from lacarte_jeu import names as jeu_names

TODAY = date.today().isoformat()
NAME = "Marie Dupont"  # flagged by the names' rule: perhaps a person's
OTHER = "Kevin Martin"
PLAIN = "Zorblax Tututu"  # written, and nothing the rule flags
assert jeu_names.maybe_person(NAME) and jeu_names.maybe_person(OTHER)
assert not jeu_names.maybe_person(PLAIN)


@pytest.fixture(scope="module")
def world(pg_dsn, pg_loaded, tmp_path_factory):
    """(client, the owner's DSN, cameras 50 m apart, the build): the API as `preview_api`."""
    _, out = pg_loaded
    sql(pg_dsn, "DROP DATABASE IF EXISTS names_role")
    sql(pg_dsn, "CREATE DATABASE names_role")
    owner = other_database(pg_dsn, "names_role")
    sql(owner, "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api')"
               " THEN CREATE ROLE preview_api; END IF; END $$")  # fmt: skip
    sql(owner, "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO preview_api")
    db.migrate(owner)
    db.load(out, owner)
    sessions.configure(owner)
    sessions.forget()
    api.settings.dsn = make_conninfo(owner, options="-c role=preview_api")
    d = tmp_path_factory.mktemp("jeu") / "jeu"
    before = list(gametables.DIRS)
    gametables.DIRS[:] = [d]
    with psycopg.connect(owner) as conn:
        write_tables(d, conn)
        ids = [r[0] for r in conn.execute(
            "SELECT camera_id FROM cameras WHERE NOT indoor AND osm_type IS NOT NULL"
            " AND kind IN ('fixed', 'dome') ORDER BY camera_id")]  # fmt: skip
        picked = []
        for i in ids:
            cam = live.camera(conn, i)
            if all((cam.x - p.x) ** 2 + (cam.y - p.y) ** 2 > 50**2 for p in picked):
                picked.append(cam)
        build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
    with TestClient(api.app) as c:
        yield c, owner, picked[:4], build
    gametables.DIRS[:] = before
    gametables.forget()
    sessions.configure(pg_dsn)
    sessions.forget()


@pytest.fixture(autouse=True)
def fresh(world, monkeypatch):
    _, owner, _, _ = world
    monkeypatch.setattr(game, "allows", lambda conn, account_id, right: True)
    for who in ("lea", "pixel", "joe"):
        sessions.account_id(who)
    with psycopg.connect(owner, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions, live_fields, admin_log, suivi_dismissals CASCADE")
        conn.execute("UPDATE site_thresholds SET value = CASE key WHEN 'names_hold' THEN 1"
                     " ELSE 3 END WHERE key IN ('names_hold', 'disagreement_changes')")  # fmt: skip
        conn.execute("UPDATE accounts SET daily_limit = NULL, public = true,"
                     " history_pseudonym = true, disabled = false")  # fmt: skip
    api.limits.hits.clear()


class Go:
    """The gestures of a test, on its world."""

    def __init__(self, world):
        self.c, self.dsn, self.cams, self.build = world

    def team(self, path, body, who="rvw", status=200):
        r = sessions.proved(self.c, "POST", f"/api/review/suivi/{path}", who,
                            json=shown_now(path, body))  # fmt: skip
        assert r.status_code == status, (path, r.text)
        return r.json()

    def reverse(self, action, who="rvw"):
        """« Défaire » the last gesture of this action, all its lines."""
        entry = next(e for e in self.journal("team", who) if e["action"] == action)
        return self.team("reverse", {"seqs": entry["seqs"]}, who)

    def journal(self, which="all", who="rvw"):
        return ok(self.c.get("/api/review/suivi/journal", params={"filter": which},
                             headers=headers(who)))["entries"]  # fmt: skip

    def watched(self, kind="name", who="rvw"):
        got = ok(self.c.get("/api/review/suivi/watch", headers=headers(who)))["items"]
        return [i for i in got if i["type"] == kind]

    def author(self, path, uid, who="lea", status=200):
        r = self.c.post(f"/api/contributions/{path}", json={"uuid": uid}, headers=headers(who))
        assert r.status_code == status, r.text

    def send(self, who="lea", uid=None, status=200, **body):
        uid = uid or str(uuid.uuid4())
        r = self.c.post("/api/contributions", headers=headers(who), json={
            "uuid": uid, "build_id": self.build, "day": TODAY, "on_site": True,
            **body})  # fmt: skip
        assert r.status_code == status, r.text
        return uid, r.json()

    def rename(self, cam, text, who="lea"):
        """A rename through the API, after a change of its author's on the camera."""
        seed(self.dsn, "shape", cam, who=who, answer="dome")
        return self.send(who, kind="name", camera=getattr(cam, "camera_id", cam), answer=text)

    def named(self, cam, text, who="lea"):
        """A name in force, whatever the rule says of it (kept once, or the switch off)."""
        return seed(self.dsn, "name", cam, who=who, answer=text)

    def add(self, text, who="lea", i=0, dx=40.0):
        """An add with its written name in its own payload: (uuid, camera)."""
        return seed(self.dsn, "add", who=who, xy=around(self.cams[i], dx, 40), name=text)

    def effective(self, cam):
        with psycopg.connect(self.dsn) as conn:
            return state.effective(conn, getattr(cam, "camera_id", cam))


@pytest.fixture
def go(world):
    return Go(world)


def public_answers(go, cam, who=None) -> dict[str, str]:
    """Every public answer that may write a name of this camera's, as `who` reads it."""
    cam = getattr(cam, "camera_id", cam)
    h = headers(who) if who else {}
    with psycopg.connect(go.dsn) as conn:
        x, y = conn.execute(
            "SELECT ST_X(geom), ST_Y(geom) FROM (SELECT geom, 0 AS o FROM cameras WHERE"
            " camera_id = %(c)s UNION ALL SELECT geom, 1 FROM contributions WHERE camera_id ="
            " %(c)s AND kind = 'add') g ORDER BY o LIMIT 1", {"c": cam}).fetchone()  # fmt: skip
    lon, lat = live.to_lonlat(x, y)
    bbox = f"{lon - 0.002},{lat - 0.002},{lon + 0.002},{lat + 0.002}"
    asked = [("/api/camera", {"camera": cam}), ("/api/camera/history", {"camera": cam}),
             ("/api/live", {"bbox": bbox}), ("/api/history", {"camera": cam}),
             ("/api/proposals", {"camera": cam}), ("/api/proposals", {"bbox": bbox}),
             ("/api/classement", {})]  # fmt: skip
    asked += [("/api/search", {"q": q}) for q in (NAME, OTHER, PLAIN)]
    for code in UNITS:
        asked += [("/api/area/history", {"insee": code}), ("/api/area/cameras", {"insee": code}),
                  ("/api/area/kept", {"insee": code}),
                  ("/api/area/shown", {"insee": code, "bbox": bbox})]  # fmt: skip
    asked += [("/api/profile", {"pseudonym": p}) for p in ("lea", "pixel")]
    if who:
        asked += [("/api/me/dashboard", {})]
    out = {}
    for path, params in asked:
        r = go.c.get(path, params=params, headers=h)
        assert r.status_code in (200, 404, 410), (path, r.text)
        said = r.json()
        if path == "/api/search":
            del said["q"]  # what was asked, echoed
        out[f"{path} {params}"] = json.dumps(said, ensure_ascii=False)
    return out


def assert_public_nowhere(go, cam, text):
    for who in (None, "joe"):
        for path, body in public_answers(go, cam, who).items():
            assert text not in body, (who, path)


def assert_public(go, cam, text):
    assert text in public_answers(go, cam)[f"/api/camera {{'camera': '{cam}'}}"]


def test_a_kept_copy_is_told_the_names_in_force_and_nothing_of_a_refusal(go):
    """A device that kept a commune asks what is still shown: the names people wrote that are in
    force, each beside the drawn one, which the copy goes back to when it is there no longer.
    Refused, it is as if nobody had written it."""
    cam, other = go.cams[0].camera_id, go.cams[1].camera_id

    def told(**known):
        x, y = live.to_lonlat(go.cams[0].x, go.cams[0].y)
        return ok(go.c.get("/api/area/shown", params={
            "insee": next(iter(UNITS)), "bbox": f"{x - 0.01},{y - 0.01},{x + 0.01},{y + 0.01}",
            **known}))  # fmt: skip

    def drawn(c):
        return ok(go.c.get("/api/camera", params={"camera": c}))["name"]

    before, plain = told(), drawn(cam)
    assert before["names"] == {} and set(before["marks"]) == set(before["cameras"])
    written = [go.named(other, OTHER), go.named(cam, PLAIN)]
    now = told()
    assert now["names"][cam] == [PLAIN, plain] and now["named"] != before["named"]
    assert now["marks"] == before["marks"], "the cameras are the same"
    # Known already: not said again.
    assert "names" not in told(known=f"n:{now['named']}")
    assert told(known=f"n:{before['named']}")["names"] == now["names"]
    for uid in written:
        go.team("name", {"uuid": uid, "decision": "refuse"})
    assert drawn(cam) == plain
    assert told() == before, "as before anybody wrote one"


# --- every path that could publish a refused or withdrawn name again --------------------------
# Each makes a written name, refuses or withdraws it, then puts that gesture back; returns
# (the camera, the name, how many names must wait).


def refused_rename(go):
    uid = go.named(go.cams[0], NAME)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.reverse("name")
    return go.cams[0].camera_id, NAME


def refused_held_rename(go):
    uid, sent = go.rename(go.cams[0], NAME)
    assert sent["status"] == "held"
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.reverse("name")
    return go.cams[0].camera_id, NAME


def refused_add_name(go):
    uid, cam = go.add(NAME)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.reverse("name")
    return cam, NAME


def refused_held_add_name(go):
    lon, lat = live.to_lonlat(*around(go.cams[0], 40, 40))
    uid, sent = go.send(kind="add", lon=lon, lat=lat, placement="free", name=NAME)
    assert sent["name_held"]
    [n] = go.watched()
    go.team("name", {"uuid": n["uuid"], "decision": "refuse"})
    go.reverse("name")
    return participation.added_id(uid), NAME


def kept_held_rename(go):
    uid, _ = go.rename(go.cams[0], NAME)
    go.team("name", {"uuid": uid, "decision": "keep"})
    assert_public(go, go.cams[0].camera_id, NAME)
    go.reverse("name")
    return go.cams[0].camera_id, NAME


def undone_then_reversed(go):
    uid = go.named(go.cams[0], PLAIN)
    go.team("undo", {"uuids": [uid]})
    go.reverse("revert")
    return go.cams[0].camera_id, PLAIN


def undone_then_restored(go):
    uid = go.named(go.cams[0], PLAIN)
    go.team("undo", {"uuids": [uid]})
    go.team("restore", {"uuids": [uid]})
    return go.cams[0].camera_id, PLAIN


def group_restored(go):
    for _ in range(3):
        go.named(go.cams[0], PLAIN)
    [g] = [e for e in go.journal("changes") if e["type"] == "group"]
    go.team("group", {"key": g["key"], "action": "undo"})
    go.team("group", {"key": g["key"], "action": "restore"})
    return go.cams[0].camera_id, PLAIN


def group_undone_then_reversed(go):
    for _ in range(3):
        go.named(go.cams[0], PLAIN)
    [g] = [e for e in go.journal("changes") if e["type"] == "group"]
    go.team("group", {"key": g["key"], "action": "undo"})
    go.reverse("revert")
    return go.cams[0].camera_id, PLAIN


def day_swept_then_reversed(go):
    go.named(go.cams[0], PLAIN)
    go.team("sweep", {"account": sessions.account_id("lea"), "day": TODAY})
    go.reverse("sweep")
    return go.cams[0].camera_id, PLAIN


def account_swept_then_reversed(go):
    go.named(go.cams[0], PLAIN)
    go.team("sweep", {"account": sessions.account_id("lea")}, who="rev")
    go.reverse("sweep", who="rev")
    return go.cams[0].camera_id, PLAIN


def settled_then_reversed(go):
    go.named(go.cams[0], PLAIN)
    keep = go.named(go.cams[0], "Méduse Patiente", who="pixel")
    go.team("settle", {"camera": go.cams[0].camera_id, "line": "name", "keep": keep})
    go.reverse("settle")
    return go.cams[0].camera_id, PLAIN


def withdrawn_merged_then_reversed(go):
    """A merge undone puts a name back as it was (tests/test_suivi_merge.py): withdrawn."""
    uid, cam = go.add(None)
    name = go.named(cam, PLAIN, who="pixel")
    go.team("undo", {"uuids": [name]})
    go.team("merge", {"keep": go.cams[0].camera_id, "drop": cam})
    go.reverse("merge")
    go.team("restore", {"uuids": [name]})
    return cam, PLAIN


def merged_then_put_back_alone(go):
    """« Rétablir » is not « défaire »: the add asked for by itself comes without its name."""
    uid, cam = go.add(NAME)
    go.team("merge", {"keep": go.cams[0].camera_id, "drop": cam})
    go.team("restore", {"uuids": [uid]})
    return cam, NAME


def add_undone_then_restored(go):
    uid, cam = go.add(NAME)
    go.team("undo", {"uuids": [uid]})
    go.team("restore", {"uuids": [uid]})
    return cam, NAME


def add_undone_then_reversed(go):
    uid, cam = go.add(NAME)
    go.team("undo", {"uuids": [uid]})
    go.reverse("revert")
    return cam, NAME


def adds_group_restored(go):
    cam = [go.add(NAME, dx=40.0 + 9 * i)[1] for i in range(3)][0]
    [g] = [e for e in go.journal("adds") if e["type"] == "group"]
    go.team("group", {"key": g["key"], "action": "undo"})
    go.team("group", {"key": g["key"], "action": "restore"})
    return cam, NAME


def add_swept_then_reversed(go):
    _, cam = go.add(NAME)
    go.team("sweep", {"account": sessions.account_id("lea"), "day": TODAY})
    go.reverse("sweep")
    return cam, NAME


def refused_add_name_then_add_undone_and_restored(go):
    uid, cam = go.add(NAME)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.team("undo", {"uuids": [uid]})
    go.team("restore", {"uuids": [uid]})
    go.reverse("name")
    return cam, NAME


PATHS = [refused_rename, refused_held_rename, refused_add_name, refused_held_add_name,
         kept_held_rename, undone_then_reversed, undone_then_restored,
         group_restored, group_undone_then_reversed,
         day_swept_then_reversed, account_swept_then_reversed, settled_then_reversed,
         withdrawn_merged_then_reversed, merged_then_put_back_alone, add_undone_then_restored,
         add_undone_then_reversed,
         adds_group_restored, add_swept_then_reversed,
         refused_add_name_then_add_undone_and_restored]  # fmt: skip


@pytest.mark.parametrize("path", PATHS, ids=lambda f: f.__name__)
def test_a_withdrawn_name_put_back_waits_for_a_decision(go, path):
    cam, text = path(go)
    assert go.effective(cam) is not None  # the camera itself is on the map
    assert_public_nowhere(go, cam, text)
    waiting = [i for i in go.watched() if i["camera"] == cam]
    assert waiting and all(i["group"] == "request" and i["facts"]["held"] for i in waiting)
    assert {i["facts"]["name"] for i in waiting} == {text}
    # « Laisser », and only it, puts the name on the map.
    go.team("name", {"uuid": waiting[0]["uuid"], "decision": "keep"})
    assert_public(go, cam, text)


@pytest.mark.parametrize("path", PATHS, ids=lambda f: f.__name__)
def test_a_name_that_waits_again_is_refused_for_good(go, path):
    cam, text = path(go)
    for i in [i for i in go.watched() if i["camera"] == cam]:
        go.team("name", {"uuid": i["uuid"], "decision": "refuse"})
    assert [i for i in go.watched() if i["camera"] == cam] == []
    assert_public_nowhere(go, cam, text)


def test_a_name_its_author_took_back_is_hers_to_put_back(go):
    """Alone or with her add: the team's « rétablir » is refused, nothing waits."""
    alone = go.named(go.cams[0], PLAIN)
    add, cam = go.add(NAME)
    for uid in (alone, add):
        go.author("undo", uid)
        go.team("restore", {"uuids": [uid]}, status=409)
    assert go.watched() == [] and go.effective(cam) is None
    assert_public_nowhere(go, go.cams[0].camera_id, PLAIN)
    go.author("restore", add)
    assert_public(go, cam, NAME)


# --- a name undone is written nowhere in public -----------------------------------------------


def undone_by_its_author(go):
    uid = go.named(go.cams[0], PLAIN)
    go.author("undo", uid)
    return go.cams[0].camera_id, PLAIN


def undone_by_the_team(go):
    uid = go.named(go.cams[0], NAME)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    return go.cams[0].camera_id, NAME


def renamed_since_then_undone(go):
    """« Marie Dupont → Méduse Patiente »: the later change's « avant »."""
    uid = go.named(go.cams[0], NAME)
    go.rename(go.cams[0], "Méduse Patiente", who="pixel")
    go.team("undo", {"uuids": [uid]})
    return go.cams[0].camera_id, NAME


def an_adds_name_refused(go):
    uid, cam = go.add(NAME)
    go.rename(cam, "Méduse Patiente", who="pixel")
    go.team("undo", {"uuids": [uid]})
    go.author("undo", uid)
    return cam, NAME


def an_adds_name_refused_the_add_standing(go):
    uid, cam = go.add(NAME)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    return cam, NAME


def an_add_its_author_undid(go):
    uid, cam = go.add(PLAIN)
    go.author("undo", uid)
    return cam, PLAIN


def undone_and_restored_twice(go):
    uid = go.named(go.cams[0], PLAIN)
    for _ in range(2):
        go.author("undo", uid)
        go.author("restore", uid)
    go.author("undo", uid)
    return go.cams[0].camera_id, PLAIN


WITHDRAWN = [undone_by_its_author, undone_by_the_team, renamed_since_then_undone,
             an_adds_name_refused, an_adds_name_refused_the_add_standing,
             an_add_its_author_undid, undone_and_restored_twice]  # fmt: skip


@pytest.mark.parametrize("way", WITHDRAWN, ids=lambda f: f.__name__)
def test_an_undone_name_is_written_nowhere_in_public(go, way):
    cam, text = way(go)
    assert_public_nowhere(go, cam, text)
    # The history keeps the event, without its text, but of an add undone, no longer on the map
    # (tests/test_off_the_map_alike.py); the team still reads it.
    got = ok(go.c.get("/api/camera/history", params={"camera": cam}))["history"]
    if way in (an_adds_name_refused, an_add_its_author_undid):
        assert got == []
    else:
        assert any(e.get("withdrawn") or e.get("prior_withdrawn") for e in got), got
    assert any(text in (e.get("value"), e.get("name"), e.get("prior")) for e in go.journal())


WRITES = ("/api/camera ", "/api/camera/history", "/api/live", "/api/area/history",
          "/api/area/cameras", "/api/search", "/api/profile")  # fmt: skip


def test_every_public_answer_writes_a_name_in_force_then_none(go):
    """The answers the tests above read are those that write a camera's name: each says it
    while it is in force, none once it is refused, nor put back to decide."""

    def writing(who=None):
        got = public_answers(go, cam, who)
        return {w for w in WRITES if any(k.startswith(w) and NAME in v for k, v in got.items())}

    uid, cam = go.add(NAME)
    seed(go.dsn, "shape", cam, who="pixel", answer="dome")
    assert writing() == set(WRITES)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    assert writing() == set() == writing("joe")
    go.reverse("name")
    assert writing() == set() == writing("joe")
    [n] = go.watched()
    go.team("name", {"uuid": n["uuid"], "decision": "keep"})
    assert writing() == set(WRITES)


def test_the_later_change_says_that_the_name_before_it_was_withdrawn(go):
    cam, _ = renamed_since_then_undone(go)
    for path, params in (("/api/camera/history", {"camera": cam}),
                         *(("/api/area/history", {"insee": c}) for c in UNITS)):  # fmt: skip
        body = ok(go.c.get(path, params=params))
        for e in body["history"]:
            if e["what"] == "named" and e["status"] == "published":
                assert (e["value"], e["prior"], e["prior_withdrawn"]) == (
                    "Méduse Patiente", None, True)  # fmt: skip
            if e["what"] == "named" and e["status"] == "undone":
                assert e["value"] is None and e["withdrawn"] is True
    # A drawn name replaced is nobody's writing: still said.
    go.rename(go.cams[1], "Méduse Patiente")
    h = ok(go.c.get("/api/camera/history", params={"camera": go.cams[1].camera_id}))["history"]
    [e] = [e for e in h if e["what"] == "named"]
    assert e["prior"] and "prior_withdrawn" not in e and "withdrawn" not in e


def test_a_name_its_author_withdrew_is_out_of_the_teams_hands(go):
    """« Annuler » on a name that waits: the team can no longer publish it, nor she."""
    uid, sent = go.rename(go.cams[0], NAME)
    assert sent["status"] == "held" and go.watched()
    go.author("undo", uid)
    assert go.watched() == []
    go.team("name", {"uuid": uid, "decision": "keep"}, status=409)
    go.author("restore", uid, status=409)
    _, again = go.send(uid=uid, kind="name", camera=go.cams[0].camera_id, answer=NAME)
    assert again["status"] == "undone"
    assert_public_nowhere(go, go.cams[0].camera_id, NAME)


def taken_up(go, uid):
    """What the team's « rétablir » did of a name its author had undone, until 2026-12-26 (it
    leaves it now): put back to decide. Such rows are in the base."""
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO contribution_events (uuid, action, by_team, why)"
                     " VALUES (%s, 'undo', false, 'alert')", (uid,))  # fmt: skip


def test_its_author_cannot_publish_again_what_the_team_took_up(go):
    """Undone by its author, put back to decide by the team: hers no more, waiting then
    refused (the row keeps « why author »)."""
    uid = go.named(go.cams[0], PLAIN)
    go.author("undo", uid)
    taken_up(go, uid)
    go.author("restore", uid, status=409)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.author("restore", uid, status=409)
    assert_public_nowhere(go, go.cams[0].camera_id, PLAIN)


def test_the_same_name_sent_again_after_a_refusal_waits(go):
    """The rule flags nothing in it, the team refused it here: sent again on this camera, by
    anyone, whatever its case, it waits; elsewhere it is an ordinary name."""
    uid, _ = go.rename(go.cams[0], PLAIN)
    go.team("undo", {"uuids": [uid]})
    for who, text in (("lea", PLAIN), ("pixel", PLAIN.upper())):
        _, sent = go.rename(go.cams[0], text, who=who)
        assert sent["status"] == "held", (who, sent)
        assert_public_nowhere(go, go.cams[0].camera_id, text)
    # Even with « noms » off: this one the team has read.
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = 0 WHERE key = 'names_hold'")
    assert go.rename(go.cams[0], PLAIN, who="cara")[1]["status"] == "held"
    assert go.rename(go.cams[1], PLAIN)[1]["status"] == "published"


def test_a_refused_name_is_known_with_two_letters_for_one(go):
    """« Le Bœuf » refused, « Le Boeuf » is the same name: œ is written oe on most keyboards."""
    uid, _ = go.rename(go.cams[0], "Le Bœuf")
    go.team("undo", {"uuids": [uid]})
    assert go.rename(go.cams[0], "LE BOEUF", who="pixel")[1]["status"] == "held"


def test_a_name_kept_does_not_cover_a_later_one(go):
    """An add's name put back to decide, then kept: the add's name, older than a rename made
    since, which stays the camera's."""
    uid, cam = go.add(NAME)
    go.rename(cam, "Méduse Patiente", who="pixel")
    go.team("undo", {"uuids": [uid]})
    go.team("restore", {"uuids": [uid]})
    [n] = go.watched()
    go.team("name", {"uuid": n["uuid"], "decision": "keep"})
    assert go.effective(cam)["name"]["value"] == "Méduse Patiente"
    assert go.watched() == []


def test_a_name_whose_camera_is_undone_waits_with_it(go):
    uid, cam = go.add(None)
    go.rename(cam, NAME, who="pixel")
    assert [i["camera"] for i in go.watched()] == [cam]
    go.team("undo", {"uuids": [uid]})
    assert go.watched() == []  # nothing to decide of a camera that is not there
    go.team("restore", {"uuids": [uid]})
    assert [i["camera"] for i in go.watched()] == [cam]


def test_the_name_of_a_deleted_accounts_add_does_not_come_back(go):
    """Nothing can hold it for a decision (a row has an author): withdrawn with its add, it is
    off for good, and the journal said so before; a rename made since stays."""
    uid, cam = go.add(NAME, who="parti")
    other, kept = go.add(OTHER, who="parti", i=1)
    go.rename(cam, "Méduse Patiente", who="pixel")
    r = sessions.proved(
        go.c,
        "POST",
        "/api/review/account/delete",
        json={"id": sessions.account_id("parti"), "pseudonym": "parti"},
    )
    assert r.status_code == 204, r.text
    sessions.forget()
    go.team("undo", {"uuids": [uid]})
    [entry] = [e for e in go.journal("adds") if e.get("uuid") == uid]
    assert entry["restore"] == {"off": {}, "on": {"add": 1}, "wait": {}, "lost": {"name": 1},
                                "n": 1}  # fmt: skip
    go.team("restore", {"uuids": [uid]})
    assert_public_nowhere(go, cam, NAME)
    assert go.effective(cam)["name"]["value"] == "Méduse Patiente"
    # Refused while the add stands: its drawn name, for good.
    assert [i["camera"] for i in go.watched()] == [kept]
    go.team("name", {"uuid": other, "decision": "refuse"})
    assert_public_nowhere(go, kept, OTHER)
    assert go.effective(kept)["name"]["value"] in state.drawn_names(kept)
    [line] = [e for e in go.journal("team") if e["action"] == "name"]
    assert line["undoable"] is False and go.watched() == []


def test_the_reversal_says_how_many_names_wait(go):
    uid = go.named(go.cams[0], PLAIN)
    add, _ = go.add(NAME)
    go.team("undo", {"uuids": [uid, add]})
    r = go.reverse("revert")
    assert r["restored"] == 1 and r["waiting"] == 2  # the add; its name and the other
    assert statuses(go.dsn, [uid, add]) == {uid: "undone", add: "published"}
    assert log(go.dsn, "reverse")[-1][3]["waiting"] == 2


# --- the team refuses a text on a camera, not a row -------------------------------------------
# The review of 2026-12-23 (R31, R34, R35): the same text through another line, another person,
# another gesture.

SPELT = ("Zorblax Tututu", "ZORBLAX-TUTUTU", "Zòrblax  Tututu")  # one text, three ways


def last(go, cam, text):
    """« Défaire » the latest line of this name still published; its uuid."""
    with psycopg.connect(go.dsn) as conn:
        (uid,) = conn.execute(
            "SELECT uuid::text FROM contributions WHERE camera_id = %s AND kind = 'name'"
            " AND answer = %s AND status = 'published' ORDER BY published_seq DESC LIMIT 1",
            (cam, text)).fetchone()  # fmt: skip
    go.team("undo", {"uuids": [uid]})
    return uid


def nobody_reads(go, cam, *texts):
    for text in texts:
        assert_public_nowhere(go, cam, text)


@pytest.mark.parametrize("kept_once", [False, True], ids=["written twice", "the first kept"])
def test_a_name_two_people_wrote_is_withdrawn_once(go, kept_once):
    """R31 A: two people write the same name, the team undoes the last line: the camera bears it
    no more, and the question said how often it was written."""
    cam = go.cams[0].camera_id
    if kept_once:
        uid, sent = go.rename(cam, NAME)
        assert sent["status"] == "held"
        go.team("name", {"uuid": uid, "decision": "keep"})
    else:
        go.named(cam, NAME)
    go.named(cam, NAME, who="pixel")
    asked = {e.get("uuid"): e.get("undo") for e in go.journal("changes")}[last(go, cam, NAME)]
    assert (asked["off"], asked["times"], asked["n"]) == ({"name": 1}, 2, 1)
    assert go.effective(cam)["name"]["value"] in state.drawn_names(cam)
    nobody_reads(go, cam, NAME)
    assert go.watched() == []
    # The line still in force offers no « annuler » that would do nothing, but the way back.
    [mine] = [x for x in go.journal("changes") if x.get("value") == NAME
              and x["account"]["pseudonym"] == "lea"]  # fmt: skip
    assert mine["status"] == "undone" and mine["restore"]["wait"] == {"name": 1}


def test_a_name_written_again_does_not_come_back_through_the_first_line(go):
    """R31 B: one person writes X, then Y, then X again. X refused is read nowhere; Y undone,
    X stays off; « laisser » alone gives it back, to every line that says it."""
    cam = go.cams[0].camera_id
    go.rename(cam, PLAIN)
    go.rename(cam, "Méduse Patiente")
    go.rename(cam, PLAIN)
    refused = last(go, cam, PLAIN)
    assert go.effective(cam)["name"]["value"] == "Méduse Patiente"  # a different name: it stays
    nobody_reads(go, cam, PLAIN)
    last(go, cam, "Méduse Patiente")
    nobody_reads(go, cam, PLAIN, "Méduse Patiente")
    for who, text in (("pixel", SPELT[1]), ("lea", SPELT[2])):
        assert go.rename(cam, text, who=who)[1]["status"] == "held", (who, text)
        nobody_reads(go, cam, PLAIN, text)
    # One text, one thing to decide, whoever sent it and however it is written.
    [n] = go.watched()
    assert n["facts"]["times"] == 3 and n["facts"]["shown"] is None
    go.team("name", {"uuid": n["uuid"], "decision": "keep"})
    assert go.watched() == [] and statuses(go.dsn, [refused]) == {refused: "undone"}
    got = ok(go.c.get("/api/camera/history", params={"camera": cam}))["history"]
    assert {e["value"] for e in got if e["what"] == "named" and e["status"] == "published"} == {
        PLAIN, *(game.checked_name(t) for t in SPELT[1:])}  # fmt: skip


def test_refusing_a_name_that_waits_withdraws_the_one_in_force(go):
    """Kept once, written again and held, then refused: the refusal is the text's. « Défaire »:
    to decide on again, still read nowhere; « laisser »: in force through both lines."""
    cam = go.cams[0].camera_id
    uid, _ = go.rename(cam, NAME)
    go.team("name", {"uuid": uid, "decision": "keep"})
    assert go.rename(cam, NAME, who="pixel")[1]["status"] == "held"
    assert_public(go, cam, NAME)  # sent again, it hides nothing before the team decides
    [n] = go.watched()
    assert (n["facts"]["times"], n["facts"]["shown"]) == (2, "name")
    go.team("name", {"uuid": n["uuid"], "decision": "refuse"})
    nobody_reads(go, cam, NAME)
    go.reverse("name")
    nobody_reads(go, cam, NAME)
    [n] = go.watched()
    go.team("name", {"uuid": n["uuid"], "decision": "keep"})
    assert_public(go, cam, NAME)


def test_an_author_does_not_decide_of_a_name_the_team_refused(go):
    """R34: undone by her, put back, refused, the refusal undone, undone again by her: her
    « rétablir » is refused, as is another line of hers with the same text."""
    cam = go.cams[0].camera_id
    uid, _ = go.rename(cam, PLAIN)
    other, _ = go.rename(cam, PLAIN)
    for u in (uid, other):
        go.author("undo", u)
    taken_up(go, uid)
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.reverse("name")
    go.author("undo", uid)
    for u in (uid, other):
        go.author("restore", u, status=409)
        nobody_reads(go, cam, PLAIN)


def test_a_deleted_accounts_refused_name_is_refused_to_others(go):
    """R35: the name an add was sent with, its author's account gone, refused: sent again by
    anyone it waits, and « laisser » gives it back."""
    uid, cam = go.add(NAME, who="parti")
    r = sessions.proved(
        go.c,
        "POST",
        "/api/review/account/delete",
        json={"id": sessions.account_id("parti"), "pseudonym": "parti"},
    )
    assert r.status_code == 204, r.text
    sessions.forget()
    go.team("name", {"uuid": uid, "decision": "refuse"})
    nobody_reads(go, cam, NAME)
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = 0 WHERE key = 'names_hold'")
    for who in ("pixel", "lea"):
        assert go.rename(cam, NAME.upper(), who=who)[1]["status"] == "held"
        nobody_reads(go, cam, NAME, NAME.upper())
    [n] = go.watched()
    go.team("name", {"uuid": n["uuid"], "decision": "keep"})
    assert_public(go, cam, game.checked_name(NAME.upper()))


def test_a_refused_name_is_no_side_of_a_disagreement(go):
    """Two texts in force through three lines, one refused: nothing to settle, though a line
    of it is still published, and it cannot be the one kept."""
    cam = go.cams[0].camera_id
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = 2 WHERE key = 'disagreement_changes'")
    first = go.named(cam, PLAIN)
    go.named(cam, "Méduse Patiente", who="pixel")
    go.named(cam, PLAIN, who="joe")
    assert len(go.watched("disagreement")) == 1
    last(go, cam, PLAIN)
    assert go.watched("disagreement") == []
    assert statuses(go.dsn, [first]) == {first: "published"}
    go.team("settle", {"camera": cam, "line": "name", "keep": first}, status=409)


# --- an operator's name typed by hand (`operator_proposed`) ------------------------------------
# It may be a person's: public (`operator_name`) only while the review's « accepter tel quel »
# stands, on the old queue's rows alone; nothing the team page or its author does publishes it.


def typed_operator(go, cam, status, choice=None):
    uid = seed(go.dsn, "operator", cam, who="lea", status=status, answer="business")
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET operator_proposed = %s, operator_choice = %s,"
                     " operator_name = %s WHERE uuid = %s",
                     (NAME, choice, NAME if choice else None, uid))  # fmt: skip
    return uid


def accepted_operator(go, cam):
    return typed_operator(go, cam, "validated", "proposed")


def operator_name(go, uid):
    with psycopg.connect(go.dsn) as conn:
        return conn.execute("SELECT operator_name FROM contributions WHERE uuid = %s",
                            (uid,)).fetchone()[0]  # fmt: skip


def owner_entries(go, cam):
    got = ok(go.c.get("/api/camera/history", params={"camera": cam}))["history"]
    return [e for e in got if e["what"] == "operator"]


def its_author_undoes_and_restores(go, uid):
    go.author("undo", uid)
    go.author("restore", uid)


def the_team_undoes_and_restores(go, uid):
    go.team("undo", {"uuids": [uid]})
    go.team("restore", {"uuids": [uid]})


def the_team_undoes_then_reverses(go, uid):
    go.team("undo", {"uuids": [uid]})
    go.reverse("revert")


def its_day_swept_then_reversed(go, uid):
    go.team("sweep", {"account": sessions.account_id("lea"), "day": TODAY})
    go.reverse("sweep")


def its_group_undone_then_restored(go, uid):
    for _ in range(2):
        typed_operator(go, go.cams[0], status="published")
    [g] = [e for e in go.journal("changes") if e["type"] == "group"]
    go.team("group", {"key": g["key"], "action": "undo"})
    go.team("group", {"key": g["key"], "action": "restore"})


BACK = [its_author_undoes_and_restores, the_team_undoes_and_restores,
        the_team_undoes_then_reverses, its_day_swept_then_reversed,
        its_group_undone_then_restored]  # fmt: skip


@pytest.mark.parametrize("back", BACK, ids=lambda f: f.__name__)
def test_a_typed_operator_is_published_without_its_name_and_comes_back_without(go, back):
    cam = go.cams[0].camera_id
    uid, answer = go.send(kind="operator", camera=cam, answer="business",
                          operator_proposed=NAME)  # fmt: skip
    assert answer["status"] == "published"
    assert_public_nowhere(go, cam, NAME)
    back(go, uid)
    assert statuses(go.dsn, [uid]) == {uid: "published"} and operator_name(go, uid) is None
    assert_public_nowhere(go, cam, NAME)
    # The answer itself stands, and is told: a business, no name.
    assert go.effective(cam)["lines"]["owner"]["value"] == "private_outdoor"
    assert {(e["value"]["class"], e["value"]["name"]) for e in owner_entries(go, cam)} == {
        ("private_outdoor", None)}  # fmt: skip


def test_an_operator_the_old_review_accepted_stays_told_and_no_gesture_reaches_it(go):
    """An answer accepted before publishing without review: its history still writes the name
    chosen then, nothing of the lifecycle undoes it, and what is said since keeps the class
    it replaced, never the name."""
    cam = go.cams[0].camera_id
    uid = accepted_operator(go, cam)
    assert owner_entries(go, cam)[0]["value"]["name"] == NAME
    go.team("undo", {"uuids": [uid]}, status=409)
    go.author("undo", uid, status=409)
    go.send("pixel", kind="operator", camera=cam, answer="public")
    since = owner_entries(go, cam)[0]
    assert since["value"]["class"] == "public" and isinstance(since["prior"], str | None)


def test_the_areas_history_says_an_operator_by_its_class_only(go):
    accepted_operator(go, go.cams[0].camera_id)
    said = [e for code in UNITS
            for e in ok(go.c.get("/api/area/history", params={"insee": code}))["history"]
            if e["what"] == "operator"]  # fmt: skip
    assert said and {e["value"] for e in said} == {"private_outdoor"}


def test_an_operator_of_the_known_list_stays_written(go):
    """Nobody's writing: chosen in the list, undone, the history still names it."""
    cam = go.cams[0].camera_id
    listed = next(e["name"] for e in participation.all_operators() if e["class"] == "business")
    uid, _ = go.send(kind="operator", camera=cam, answer="business", operator_name=listed)
    go.team("undo", {"uuids": [uid]})
    assert {e["value"]["name"] for e in owner_entries(go, cam)} == {listed}
    go.team("restore", {"uuids": [uid]})
    assert go.effective(cam)["lines"]["owner"]["name"] == listed


# --- what its author asked of the team, and that waits -----------------------------------------


def not_found(go, cam, who="lea"):
    return go.send(who, kind="verify", camera=cam.camera_id, answer="not_found")[0]


def sheet_of(go, cam, who="lea", status=200):
    r = go.c.get("/api/camera", params={"camera": cam.camera_id}, headers=headers(who))
    assert r.status_code == status, r.text
    return r.json()


def asked(go, cam, who="lea"):
    return [(a["what"], a["uuid"]) for a in sheet_of(go, cam, who)["asked"]]


def test_what_waits_for_the_team_is_said_to_its_author_alone(go):
    """Every public answer is the same, to a visitor and to another account, before a deletion
    is asked for or a name held, while they wait, and once they are taken back."""
    cam = go.cams[0]
    seed(go.dsn, "shape", cam, who="lea", answer="dome")
    readers = (None, "joe")
    before = {who: public_answers(go, cam, who) for who in readers}
    uid = not_found(go, cam)
    name, sent = go.send(kind="name", camera=cam.camera_id, answer=NAME)
    assert sent["status"] == "held"
    assert asked(go, cam) == [("name", name), ("removal", uid)]
    assert sheet_of(go, cam)["asked"][0]["name"] == NAME
    for who in readers:
        assert public_answers(go, cam, who) == before[who], who
    assert ok(go.c.get("/api/camera", params={"camera": cam.camera_id}))["asked"] == []
    assert asked(go, cam, "joe") == []
    # Another account asks for it too: each reads her own request.
    other = not_found(go, cam, "joe")
    assert asked(go, cam, "joe") == [("removal", other)]
    assert ("removal", uid) in asked(go, cam) and ("removal", other) not in asked(go, cam)
    go.author("withdraw", other, who="joe")
    for u in (uid, name):
        go.author("withdraw", u, who="joe", status=404)
        go.author("withdraw", u)
    assert asked(go, cam) == [] and go.watched() == [] and go.watched("removal") == []
    for who in readers:
        assert public_answers(go, cam, who) == before[who], who


def test_a_deletion_asked_for_is_not_a_point_that_waits_for_a_confirmation(go):
    """« en attente de confirmation (i) … ou au bout de 7 jours » was said of it: the team
    decides, on no day. The box keeps what a confirmation counts."""
    cam = go.cams[0]
    uid = not_found(go, cam)
    got = sheet_of(go, cam)
    assert got["pending_points"] is None and [a["uuid"] for a in got["asked"]] == [uid]
    shape, _ = go.send(kind="shape", camera=cam.camera_id, answer="ptz")
    got = sheet_of(go, cam)
    assert got["pending_points"]["uuids"] == [shape]
    assert got["pending_points"]["waits"] == ["confirmation"]


@pytest.mark.parametrize("grant", [True, False], ids=["granted", "refused"])
def test_a_deletion_the_team_decided_is_no_longer_taken_back_as_a_request(go, grant):
    """« annuler » of a page left open: what the team decided stands, the sheet says it."""
    cam = go.cams[0]
    uid = not_found(go, cam)
    go.team("removal", {"camera": cam.camera_id, "decision": "remove" if grant else "keep"})
    go.author("withdraw", uid, status=409)
    if grant:
        sheet_of(go, cam, status=410)
        return
    assert asked(go, cam) == []
    # Refused, she may say again that it is gone: a request of its own.
    assert asked(go, cam) != [("removal", again := not_found(go, cam))]
    assert asked(go, cam) == [("removal", again)]


def test_a_request_put_back_waits_again_for_its_author_too(go):
    cam = go.cams[0]
    uid = not_found(go, cam)
    go.team("removal", {"camera": cam.camera_id, "decision": "remove"})
    go.reverse("removal")
    assert statuses(go.dsn, [uid]) == {uid: "undone"}
    assert asked(go, cam) == [("removal", uid)]
    go.author("withdraw", uid)
    assert asked(go, cam) == [] and go.watched("removal") == []
    assert sheet_of(go, cam)["camera"] == cam.camera_id


@pytest.mark.parametrize("keep", [True, False], ids=["kept", "refused"])
def test_a_name_the_team_decided_is_no_longer_taken_back_as_a_request(go, keep):
    cam = go.cams[0]
    uid, sent = go.rename(cam, NAME)
    assert sent["status"] == "held" and asked(go, cam) == [("name", uid)]
    go.team("name", {"uuid": uid, "decision": "keep" if keep else "refuse"})
    go.author("withdraw", uid, status=409)
    got = sheet_of(go, cam)
    assert got["asked"] == [] and (got["name"] == NAME) is keep


def test_the_authors_list_says_what_waits(go):
    """GET /api/me/contributions: a name held is an undone row that waits; taken back, it
    waits no more."""
    cam = go.cams[0]
    shape, _ = go.send(kind="shape", camera=cam.camera_id, answer="ptz")
    uid, sent = go.send(kind="name", camera=cam.camera_id, answer=NAME)
    assert sent["status"] == "held"

    def listed():
        rows = ok(go.c.get("/api/me/contributions", headers=headers("lea")))["contributions"]
        return {c["uuid"]: (c["status"], c["waits"]) for c in rows}

    assert listed() == {shape: ("published", False), uid: ("undone", True)}
    go.author("withdraw", uid)
    assert listed() == {shape: ("published", False), uid: ("undone", False)}


@pytest.mark.parametrize("what", ["name", "removal"])
def test_a_request_taken_back_twice_says_the_same(go, what):
    """The sheet open in two tabs: the second « annuler » said « l'équipe a déjà décidé »."""
    cam = go.cams[0]
    uid = go.rename(cam, NAME)[0] if what == "name" else not_found(go, cam)
    for _ in range(2):
        go.author("withdraw", uid)
    go.author("withdraw", uid, who="joe", status=404)
    assert asked(go, cam) == []
