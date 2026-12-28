"""« Supprimer la caméra » and « remettre la caméra » on the team page (lacarte.api.suivi):
whatever the camera comes from, it leaves everything the site shows at once and comes back with
all it bore, the database row for row as before; its deletion is one line of the journal."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import uuid
from datetime import timedelta

import psycopg
import pytest
import sessions
from sessions import headers
from test_suivi import (
    TODAY,
    acc,
    around,
    build_id,
    cams,
    client,
    fresh,
    items,
    log,
    ok,
    post,
    seed,
    send,
)

from lacarte.api import live, score, state

# What a gesture may add to and nothing else changes: its own line, who looked at what.
OWN = {"admin_log", "suivi_marks", "suivi_looked", "sessions", "site_counters_hour"}


@pytest.fixture(autouse=True)
def nothing_hidden(pg_dsn):
    yield
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM hidden_cameras")


def database(pg_dsn) -> dict[str, list]:
    """Every row of every table a gesture could touch, as text."""
    with psycopg.connect(pg_dsn) as conn:
        tables = [t for (t,) in conn.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY 1")]  # fmt: skip
        big = {"spatial_ref_sys", "buildings", "streets", "cameras"}
        return {t: sorted(r[0] for r in conn.execute(f'SELECT t::text FROM "{t}" t'))
                for t in tables if t not in OWN | big}  # fmt: skip


def cid(cam) -> str:
    return getattr(cam, "camera_id", cam)


def delete(client, *cams, who="rvw"):
    return post(client, "delete", {"cameras": [cid(c) for c in cams]}, who)


def give_back(client, done, who="rvw"):
    return post(client, "reverse", {"seqs": [int(g[1:]) for g in done["gestures"]]}, who)


def sheet(client, cam, who=None):
    return client.get("/api/camera", params={"camera": cid(cam)},
                      headers=headers(who) if who else None)  # fmt: skip


def drawn(client, at) -> dict[str, dict]:
    lon, lat = live.to_lonlat(*at)
    box = f"{lon - 0.004},{lat - 0.003},{lon + 0.004},{lat + 0.003}"
    fc = ok(client.get("/api/live", params={"bbox": box}))
    return {f["properties"]["c"]: f["properties"] for f in fc["features"]}


def opened(client, key, who="rvw"):
    return ok(client.get("/api/review/suivi/change", params={"key": key}, headers=headers(who)))


# --- one of each origin: (its camera(s), where it stands) ------------------------------------


def from_osm(client, cams, pg_dsn):
    seed(pg_dsn, "shape", cams[0], answer="dome")
    seed(pg_dsn, "name", cams[0], who="bob", answer="Vieille Branche")
    return [cams[0]], (cams[0].x, cams[0].y)


def untouched(client, cams, pg_dsn):
    return [cams[3]], (cams[3].x, cams[3].y)


def added(client, cams, pg_dsn):
    xy = around(cams[1], 60, 0)
    _, cam = seed(pg_dsn, "add", who="bob", xy=xy, name="Vieille Branche")
    seed(pg_dsn, "shape", cam, who="ana", answer="dome")
    seed(pg_dsn, "verify", cam, who="carla", answer="present")
    return [cam], xy


def duplicate(client, cams, pg_dsn):
    xy = around(cams[1], 60, 0)
    pair = [seed(pg_dsn, "add", who=w, xy=around(cams[1], 60 + d, 0))[1]
            for w, d in (("ana", 0), ("bob", 3))]  # fmt: skip
    assert [i["type"] for i in items(client, "duplicate")] == ["duplicate"]
    return pair, xy


def merged(client, cams, pg_dsn):
    [a, b], xy = duplicate(client, cams, pg_dsn)
    seed(pg_dsn, "height", b, who="bob", answer="upper")
    assert ok(post(client, "merge", {"keep": a, "drop": b}))["taken"] == ["height"]
    return [a], xy


def settled(client, cams, pg_dsn):
    """A disagreement decided already: what was set aside stays set aside once back."""
    said = (("ana", "dome"), ("bob", "bullet"), ("carla", "dome"), ("bob", "ptz"))
    us = [seed(pg_dsn, "shape", cams[2], who=w, answer=a) for w, a in said]
    ok(post(client, "settle", {"camera": cams[2].camera_id, "line": "shape", "keep": us[0]}))
    return [cams[2]], (cams[2].x, cams[2].y)


def held_name(client, cams, pg_dsn):
    seed(pg_dsn, "name", cams[2], who="bob", answer="Jean Dupont", status="undone",
         payload={"held": True, "name_alert": True})  # fmt: skip
    return [cams[2]], (cams[2].x, cams[2].y)


def of_a_burst(client, cams, pg_dsn):
    acc("nox", TODAY)
    made = [seed(pg_dsn, "add", who="nox", xy=around(cams[0], 40 + 9 * i, 40))[1]
            for i in range(45)]  # fmt: skip
    assert items(client, "burst")
    return [made[7]], around(cams[0], 40 + 9 * 7, 40)


ORIGINS = [from_osm, untouched, added, duplicate, merged, settled, held_name, of_a_burst]


@pytest.mark.parametrize("origin", ORIGINS, ids=lambda f: f.__name__)
def test_a_camera_leaves_and_comes_back_whole(client, cams, pg_dsn, origin):
    gone, at = origin(client, cams, pg_dsn)
    ids = [cid(c) for c in gone]
    base = {c.camera_id for c in cams}
    acc("rvw")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:  # as the routes that sent them did
        state.store_fields(conn, ids)
    before, on_map = database(pg_dsn), drawn(client, at)
    read = {c: ok(sheet(client, c)) for c in ids}

    done = ok(delete(client, *gone))
    assert done["cameras"] == sorted(ids) and len(done["gestures"]) == len(ids)
    now = drawn(client, at)
    for c in ids:
        r = sheet(client, c)
        assert (r.status_code, r.json()["error"]) == (410, "removed")
        # The tiles still draw one of the build: the living layer masks it.
        assert now[c]["removed"] if c in base else c not in now, c
        assert now.get(c, {}).get("name") is None
    # Its deletion is a line of « changements », with all it bore.
    e = opened(client, done["gestures"][0])
    assert (e["action"], e["you"], e["undoable"]) == ("hide", True, True)
    assert e["view"]["hidden"] and e["view"]["name"] == read[e["camera"]]["name"]
    assert e["view"]["surveyed"] == read[e["camera"]]["surveyed"]
    assert e["arrived"]["osm"] == (e["camera"] in base)
    # Nothing but the list of the deleted cameras moved.
    after = database(pg_dsn)
    assert {t for t in after if after[t] != before[t]} == {"hidden_cameras"}
    # Deleted once: twice says so, and writes nothing.
    assert delete(client, *gone).status_code == 409
    assert len(log(pg_dsn, "hide")) == len(ids)

    ok(give_back(client, done))
    assert database(pg_dsn) == before
    assert drawn(client, at) == on_map
    assert {c: ok(sheet(client, c)) for c in ids} == read
    e = opened(client, done["gestures"][0])
    assert e["reversed"] and not e["undoable"] and not e["view"]["hidden"]
    assert give_back(client, done).status_code == 409


def test_it_leaves_the_counts_and_the_lists(client, cams, pg_dsn):
    _, cam = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 60, 0))
    for c in (cams[0].camera_id, cam):
        seed(pg_dsn, "shape", c, who="ana", answer="dome")

    def hers():
        got = ok(client.get("/api/me/dashboard", headers=headers("ana")))
        return got["cameras"]

    assert hers() == 2
    done = ok(delete(client, cams[0], cam))
    assert hers() == 0
    ok(give_back(client, done))
    assert hers() == 2


def test_what_waits_for_the_team_leaves_with_the_camera_and_comes_back(client, cams, pg_dsn):
    seed(pg_dsn, "verify", cams[0], who="bob", answer="not_found", status="pending",
         payload={"request": "remove"})  # fmt: skip
    [asked] = items(client, "removal")
    done = ok(delete(client, cams[0]))
    assert items(client) == []
    ok(give_back(client, done))
    assert items(client, "removal") == [asked]


def test_a_send_after_the_deletion_is_refused_and_kept_by_its_sender(client, cams, build_id,
                                                                      pg_dsn):  # fmt: skip
    """410 `removed`, as for a camera confirmed gone: the phone keeps the refusal and what was
    said of it (web/src/participate/queue.ts), sends it again once the camera is back."""
    _, cam = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 60, 0))
    done = ok(delete(client, cams[0], cam))
    for c in (cams[0].camera_id, cam):
        r = client.post("/api/contributions", headers=headers("ana"), json={
            "uuid": str(uuid.uuid4()), "kind": "shape", "camera": c, "answer": "dome",
            "build_id": build_id, "day": TODAY.isoformat(), "on_site": True})  # fmt: skip
        assert (r.status_code, r.json()) == (410, {"error": "removed"})
    ok(give_back(client, done))
    for c in (cams[0].camera_id, cam):
        got = send(client, build_id, "ana", kind="shape", camera=c, answer="dome")
        assert got["status"] == "published"


def test_an_undo_meanwhile_is_kept(client, cams, pg_dsn):
    """Its author, or the team, changes something while it is off the map: it comes back so."""
    u = seed(pg_dsn, "shape", cams[0], who="ana", answer="ptz")
    done = ok(delete(client, cams[0]))
    ok(client.post("/api/contributions/undo", json={"uuid": u}, headers=headers("ana")))
    ok(give_back(client, done))
    assert ok(sheet(client, cams[0]))["lines"]["shape"]["value"] != "ptz"


def test_the_points_wait_while_it_is_off_the_map(client, cams, pg_dsn):
    """Points already counted stay; those that wait go on waiting, and count when they would
    have once the camera is back."""
    old, cam_old = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 60, 0),
                        day=TODAY - timedelta(days=30))  # fmt: skip
    new, cam_new = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 90, 0),
                        day=TODAY - timedelta(days=2))  # fmt: skip
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET points = 10")
    later = TODAY + timedelta(days=30)

    def judged(day):
        with psycopg.connect(pg_dsn) as conn:
            return {e.uuid: (e.counted, e.waits, e.day) for e in score.earned(conn, day)}

    was = judged(TODAY), judged(later)
    assert was[0][old][0] and not was[0][new][0] and was[1][new][0]
    done = ok(delete(client, cam_old, cam_new))
    assert judged(TODAY)[old] == was[0][old]
    assert judged(later)[new] == (False, "contest", None)
    ok(give_back(client, done))
    assert (judged(TODAY), judged(later)) == was


def test_the_points_counted_that_day_stay(client, cams, pg_dsn):
    """Counted on the 7th day; deleted that same day, they stay (DECISIONS 2026-12-27)."""
    seventh, cam = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 60, 0),
                        day=TODAY - timedelta(days=7))  # fmt: skip
    sixth, other = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 90, 0),
                        day=TODAY - timedelta(days=6))  # fmt: skip
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET points = 10")

    def counted(day):
        with psycopg.connect(pg_dsn) as conn:
            return {e.uuid for e in score.earned(conn, day) if e.counted}

    assert counted(TODAY) == {seventh}
    done = ok(delete(client, cam, other))
    assert counted(TODAY) == counted(TODAY + timedelta(days=30)) == {seventh}
    ok(give_back(client, done))
    assert counted(TODAY + timedelta(days=1)) == {seventh, sixth}


# --- put back, and yet not on the map ---------------------------------------------------------


def left_out(pg_dsn, camera: str):
    """What a build does of a hidden camera, once loaded (db/settle_hidden.sql): it is left
    out, and the list says by which. Its row, to put back after the test."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS left_out (LIKE cameras)")
        conn.execute("INSERT INTO left_out SELECT * FROM cameras WHERE camera_id = %s", (camera,))
        conn.execute("DELETE FROM cameras WHERE camera_id = %s", (camera,))
        conn.execute("UPDATE hidden_cameras SET applied_build = (SELECT build_id FROM meta)"
                     " WHERE camera_id = %s", (camera,))  # fmt: skip


@pytest.fixture
def built_again(pg_dsn):
    yield
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO cameras SELECT * FROM left_out")
        conn.execute("DROP TABLE left_out")


@pytest.mark.parametrize("named", [False, True])
def test_left_out_by_a_build(client, cams, pg_dsn, built_again, named):
    """Its sheet still says its name and what it bore: kept on its line when it was deleted,
    public words only. The gesture does not say that it is on the map: it is not."""
    cam = cams[0].camera_id
    if named:
        seed(pg_dsn, "name", cams[0], who="bob", answer="Vieille Branche")
    was = ok(sheet(client, cam))
    place = opened(client, ok(delete(client, cams[0]))["gestures"][0])["label"]
    [seq] = [s[0] for s in log(pg_dsn, "hide")][-1:]
    left_out(pg_dsn, cam)

    e = opened(client, f"t{seq}")
    assert e["view"] is None and e["undoable"] and e["next_data"]
    assert e["bore"] == {"name": was["name"], "kind": was["kind"],
                         "owner": was["lines"]["owner"]["value"]}  # fmt: skip
    assert (e["label"]["street"], e["label"]["commune"]) == (place["street"], place["commune"])
    [line] = ok(client.get("/api/review/suivi/changes", params={"what": "team"},
                           headers=headers("rvw")))["entries"]  # fmt: skip
    assert line["name"] == was["name"] and "bore" not in line["detail"]
    # A name someone wrote is never copied to the journal: the row that says it is.
    with psycopg.connect(pg_dsn) as conn:
        kept = conn.execute("SELECT detail::text FROM admin_log WHERE seq = %s",
                            (seq,)).fetchone()[0]  # fmt: skip
    assert ("Vieille Branche" in kept) is False and (was["name"] in kept) is not named

    back = ok(post(client, "reverse", {"seqs": [seq]}))
    assert back["next_data"] == 1 and "cameras" not in back
    with psycopg.connect(pg_dsn) as conn:
        assert not conn.execute("SELECT 1 FROM hidden_cameras").fetchall()
    e = opened(client, f"t{seq}")
    assert e["reversed"] and not e["undoable"] and e["next_data"]


def test_a_name_refused_since_is_not_said_again(client, cams, pg_dsn, built_again):
    u = seed(pg_dsn, "name", cams[0], who="bob", answer="Vilain Machin")
    [g] = ok(delete(client, cams[0]))["gestures"]
    left_out(pg_dsn, cams[0].camera_id)
    assert opened(client, g)["bore"]["name"] == "Vilain Machin"
    ok(post(client, "name", {"uuid": u, "decision": "refuse"}))
    assert opened(client, g)["bore"]["name"] is None


def test_put_back_when_its_add_was_undone_meanwhile(client, cams, pg_dsn):
    """Its author took the add back while it was deleted: no camera to put back."""
    u, cam = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 60, 0))
    done = ok(delete(client, cam, cams[0]))
    ok(client.post("/api/contributions/undo", json={"uuid": u}, headers=headers("bob")))
    back = ok(give_back(client, done))
    assert (back["cameras"], back["add_undone"]) == (1, 1)
    assert sheet(client, cam).status_code == 404
    ok(client.post("/api/contributions/restore", json={"uuid": u}, headers=headers("bob")))
    assert sheet(client, cam).status_code == 200


def test_who_may(client, cams, pg_dsn):
    """Any reviewer, without the password: one click takes it back. What an administrator hid
    on /revue (« Retraits »: someone asked) stays hers to show again."""
    assert delete(client, cams[0], who="ana").status_code == 401
    assert delete(client, "n999999999999").status_code == 404
    assert post(client, "delete", {"cameras": ["not an id"]}).status_code == 422
    sessions.mark("rvw", reauth=False)
    done = ok(delete(client, cams[0]))
    ok(give_back(client, done))
    ok(client.post("/api/review/hidden", json={"camera": cams[0].camera_id, "hide": True},
                   headers=headers("rev")))  # fmt: skip
    [last] = log(pg_dsn, "hide")[-1:]
    # Hers: her password, then the question.
    assert opened(client, f"t{last[0]}")["undoable"] is False
    assert opened(client, f"t{last[0]}", "rev")["undoable"] is True
    back = {"seqs": [last[0]], "asked": True}
    sessions.mark("rev", reauth=False)
    for who, error in (("rvw", "admin"), ("rev", "reauth")):
        r = post(client, "reverse", back, who)
        assert (r.status_code, r.json()["error"]) == (403, error)
    sessions.mark("rev", reauth=True)
    assert post(client, "reverse", {"seqs": [last[0]]}, "rev").json()["error"] == "asked"
    # Nor through an older deletion of the same camera, shown again meanwhile.
    ok(client.post("/api/review/hidden", json={"camera": cams[0].camera_id, "hide": False},
                   headers=headers("rev")))  # fmt: skip
    first = ok(delete(client, cams[0]))
    for hide in (False, True):
        ok(client.post("/api/review/hidden", json={"camera": cams[0].camera_id, "hide": hide},
                       headers=headers("rev")))  # fmt: skip
    assert give_back(client, first).status_code == 409


def test_a_change_of_a_deleted_camera_says_so(client, cams, pg_dsn):
    """The sheets of what was said of it stay, and offer to put it back."""
    seed(pg_dsn, "shape", cams[0], who="ana", answer="dome")
    [e] = [e for e in ok(client.get("/api/review/suivi/changes",
                                    headers=headers("rvw")))["entries"]]  # fmt: skip
    assert opened(client, e["key"])["deleted"] is None
    done = ok(delete(client, cams[0]))
    got = opened(client, e["key"])
    assert got["deleted"] == {"gesture": done["gestures"][0], "why": "wrong",
                              "seq": int(done["gestures"][0][1:])}  # fmt: skip
    assert got["after"] and got["gone"] is False


def test_a_request_granted_reads_as_a_deletion(client, cams, pg_dsn):
    """« Suppression demandée », granted: the same sheet as « supprimer la caméra », and the
    camera's name on its line."""
    name = ok(sheet(client, cams[0]))["name"]
    seed(pg_dsn, "verify", cams[0], who="bob", answer="not_found", status="pending",
         payload={"request": "remove"})  # fmt: skip
    asked = ok(post(client, "removal", {"camera": cams[0].camera_id, "decision": "remove"}))
    hidden = ok(delete(client, cams[1]))
    e = opened(client, asked["gesture"])
    assert e["view"]["name"] == name and not e["view"]["removed"] and e["view"]["bands"]
    assert e["arrived"] == {"osm": True, "by": None}
    [a, b] = ok(client.get("/api/review/suivi/changes", params={"what": "team"},
                           headers=headers("rvw")))["entries"]  # fmt: skip
    assert (a["key"], b["key"]) == (hidden["gesture"], asked["gesture"])
    assert b["name"] == name and a["name"]
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert ok(sheet(client, cams[0]))["name"] == name and items(client, "removal")
