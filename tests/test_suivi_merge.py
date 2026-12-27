"""« Doublon », merged and undone (lacarte.api.merging): what the camera kept lacks is taken
from the other, its author's still, with its day and « sur place »; nobody is paid twice nor
loses what was taken; undone from « changements » it all comes back, whatever someone did to
either camera since. On the API's own role (production's grants). Fictitious accounts.

`test_merges_at_random…`: merges, undos and touches in any order on four cameras a few metres
apart; once everything is put back, the base is as it was. LACARTE_SESSIONS=<n>: n sessions."""

import json
import os
import random
import threading
import time
from collections import Counter
from datetime import date, timedelta

import psycopg
import pytest
import sessions
from sessions import headers
from test_names_withdrawn import fresh, go, world  # noqa: F401 — fixtures
from test_suivi import around, log, ok

from lacarte import participation
from lacarte.api import game, live, score, state

TODAY = date.today()
WHO = ("lea", "pixel", "joe")


def sent(go, cam, kind, who="lea", ago=0, **answer):  # noqa: F811
    """An answer sent by the API (its points, its « avant »), then as old as asked."""
    uid, _ = go.send(who, kind=kind, camera=getattr(cam, "camera_id", cam), **answer)
    if ago:
        age(go, uid, ago)
    return uid


def age(go, uid, days):  # noqa: F811
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET published_on = published_on - %s, received_on ="
                     " received_on - %s, day = day - %s WHERE uuid = %s",
                     (days, days, days, uid))  # fmt: skip


def added(go, dx, dy=0.0, who="lea", ago=0, i=0):  # noqa: F811
    """An add sent by the API near a camera of the build: (uuid, camera)."""
    from lacarte.api import live

    lon, lat = live.to_lonlat(*around(go.cams[i], dx, dy))
    uid, _ = go.send(who, kind="add", lon=lon, lat=lat, placement="free")
    if ago:
        age(go, uid, ago)
    return uid, "c" + uid.replace("-", "")[:12]


def rows(go, sql, *args):  # noqa: F811
    with psycopg.connect(go.dsn) as conn:
        return conn.execute(sql, args).fetchall()


def points(go, who):  # noqa: F811
    """What an account has: (counted, waiting to count)."""
    with psycopg.connect(go.dsn) as conn:
        items = score.earned(conn, TODAY, sessions.account_id(who))
        return tuple(sum(e.points for e in items if e.counted is c) for c in (True, False))


def lines(go, cam):  # noqa: F811
    st = go.effective(cam)
    return {k: (v["status"], v["value"]) for k, v in st["lines"].items()}


def history(go, cam):  # noqa: F811
    return ok(go.c.get("/api/camera/history",
                       params={"camera": getattr(cam, "camera_id", cam)}))["history"]  # fmt: skip


def merge(go, keep, drop, **body):  # noqa: F811
    ids = [getattr(c, "camera_id", c) for c in (keep, drop)]
    return go.team("merge", {"keep": ids[0], "drop": ids[1], **body})


@pytest.fixture
def pair(go):  # noqa: F811
    """A bare add of pixel's and lea's beside it: a dome, its height, its direction."""
    _, a = added(go, 40, 40, "pixel", ago=9)
    ub, b = added(go, 42, 40, "lea", ago=9)
    got = {
        "add": ub,
        "shape": sent(go, b, "shape", answer="bullet", ago=9),
        "height": sent(go, b, "height", answer="first", ago=3),
        "direction": sent(go, b, "direction", "joe", direction=90),
    }
    return a, b, got


def test_what_the_camera_kept_lacks_is_taken_in_its_authors_name(go, pair):  # noqa: F811
    a, b, got = pair
    sent(go, a, "height", "pixel", answer="upper")  # A has its own height: B's is not taken
    before = {w: points(go, w) for w in WHO}
    r = merge(go, a, b)
    assert r["taken"] == ["shape", "direction"]
    assert go.effective(b) is None
    now = lines(go, a)
    assert now["shape"] == ("surveyed", "fixed") and now["direction"] == ("surveyed", [90.0])
    assert now["height"] == HIGH
    kept = rows(
        go, "SELECT c.kind, a.pseudonym, c.on_site, c.day, c.published_on, c.merged_from::text"
        " FROM contributions c JOIN accounts a ON a.id = c.author_id"
        " WHERE c.camera_id = %s AND c.merged_from IS NOT NULL ORDER BY c.kind", a)  # fmt: skip
    assert [k[:4] for k in kept] == [("direction", "joe", True, TODAY),
                                     ("shape", "lea", True, TODAY - timedelta(days=9))]  # fmt: skip
    assert [k[5] for k in kept] == [got["direction"], got["shape"]]
    # The field is A's with B's answers, drawn at once.
    # B's, kept aside in case it comes back, is served by neither public route.
    lon, lat = live.to_lonlat(*go.effective(a)["lines"]["position"]["value"])
    box = f"{lon - 0.002},{lat - 0.002},{lon + 0.002},{lat + 0.002}"
    seen = {f["properties"]["c"]: "bands" in f["properties"]
            for f in ok(go.c.get("/api/live", params={"bbox": box}))["features"]}  # fmt: skip
    assert seen[a] and not seen.get(b, False)
    gone = go.c.get("/api/camera", params={"camera": b})
    assert gone.status_code == 404 and "bands" not in gone.json()
    # joe's direction still waits as it did; lea keeps her shape's points, counted already,
    # and loses her add's (this camera was found) and her height's (A had one).
    pts = dict(rows(go, "SELECT kind, points FROM contributions WHERE uuid = ANY(%s::uuid[])",
                    [got[k] for k in ("add", "shape", "height", "direction")]))  # fmt: skip
    assert points(go, "joe") == before["joe"]
    assert points(go, "pixel") == before["pixel"]
    assert points(go, "lea") == (before["lea"][0] - pts["add"], before["lea"][1] - pts["height"])


def test_both_histories_stay_true(go, pair):  # noqa: F811
    a, b, _ = pair
    told = history(go, a), history(go, b)
    merge(go, a, b)
    shape = [h for h in history(go, a) if h["what"] == "shape"]
    assert [(h["day"], h["by"], h["on_site"]) for h in shape] == [
        ((TODAY - timedelta(days=9)).isoformat(), "lea", True)]  # fmt: skip
    gone = history(go, b)
    assert gone[-len(told[1]):] == [{**h, "status": "undone"} if "status" in h else h
                                    for h in told[1]]  # fmt: skip
    assert {h["what"] for h in gone[: -len(told[1])]} == {"undone"}
    go.reverse("merge")
    assert history(go, a) == told[0]  # as if nothing had been taken
    back = [h for h in history(go, b) if h["what"] not in ("undone", "restored")]
    assert back == told[1]


def test_keep_a_alone_takes_nothing(go, pair):  # noqa: F811
    a, b, _ = pair
    before = lines(go, a)
    assert merge(go, a, b, answers=False)["taken"] == []
    assert lines(go, a) == before


def test_the_accounts_count_a_merge_once_and_their_map_says_it(go, pair):  # noqa: F811
    """What a merge took over was said once: no change more, none undone; on the account's
    map it is where it is now, and what left with the other camera is marked « merged »."""
    a, b, got = pair

    def read(path, **params):
        return ok(go.c.get(f"/api/review/suivi/{path}", params=params,
                                headers=headers("rev")))  # fmt: skip

    def account(who):
        [row] = [r for r in read("accounts")["active"]["accounts"] if r["pseudonym"] == who]
        return row["changes"], row["undone"], row["on_site"]

    before = account("lea"), account("joe")
    merge(go, a, b)
    assert (account("lea"), account("joe")) == before
    joe = next(r["id"] for r in read("accounts")["active"]["accounts"] if r["pseudonym"] == "joe")
    drawn = {f["properties"]["camera"]: f["properties"]["changes"]
             for f in read("map", account=joe)["features"]}  # fmt: skip
    assert [(c["kind"], c.get("merged", False)) for c in drawn[a]] == [("direction", False)]
    assert [(c["kind"], c.get("merged", False)) for c in drawn[b]] == [("direction", True)]


def test_a_camera_of_the_base_is_only_kept(go):  # noqa: F811
    cam = go.cams[0]
    _, b = added(go, 2, 2)
    sent(go, b, "operator", answer="public")
    empty = next(c for c in go.cams if go.effective(c)["lines"]["owner"]["status"] == "empty")
    go.team("merge", {"keep": b, "drop": cam.camera_id}, status=409)
    assert merge(go, empty, b)["taken"] == ["owner"]
    row = rows(go, "SELECT osm_type, osm_id IS NOT NULL, target FROM contributions"
                   " WHERE merged_from IS NOT NULL")  # fmt: skip
    assert row == [("n", True, None)]
    assert go.effective(empty)["lines"]["owner"]["value"] == "public"


def test_what_the_page_did_not_show_is_not_merged(go, pair):  # noqa: F811
    a, b, _ = pair
    go.team("merge", {"keep": a, "drop": b, "take": ["shape"]}, status=409)
    from lacarte.api import suivi

    with psycopg.connect(go.dsn) as conn:
        seen = suivi.mark_of(conn, a, b)
    sent(go, b, "operator", answer="public")
    go.team("merge", {"keep": a, "drop": b, "seen": seen}, status=409)
    assert go.effective(b) and not log(go.dsn, "merge")


def test_no_line_is_paid_twice_to_the_same_person(go):  # noqa: F811
    """lea surveyed the height of both, and A's was undone since: taken from B it pays once;
    and sent again on A, nothing more."""
    _, a = added(go, 40, 40, "pixel")
    _, b = added(go, 42, 40, "pixel")
    sent(go, b, "height", answer="first")
    before = points(go, "lea")
    merge(go, a, b)
    assert points(go, "lea") == before
    sent(go, a, "height", answer="upper")
    assert points(go, "lea") == before


def test_what_its_author_took_back_since_stays_so(go, pair):  # noqa: F811
    """She undid it on the camera kept: undoing the merge does not publish it again, hers
    alone does, and on the camera it was sent for."""
    a, b, got = pair
    merge(go, a, b)
    [(copy,)] = rows(go, "SELECT uuid::text FROM contributions WHERE merged_from = %s"
                         " AND kind = 'height'", got["height"])  # fmt: skip
    go.author("undo", copy)
    assert lines(go, a)["height"][0] == "assumed"
    go.reverse("merge")
    assert lines(go, b)["height"][0] == "assumed" and lines(go, b)["shape"][0] == "surveyed"
    go.author("restore", copy)
    assert lines(go, b)["height"][0] == "surveyed" and lines(go, a)["height"][0] == "assumed"


def test_what_someone_said_since_stays(go, pair):  # noqa: F811
    """Someone corrected the line on the camera kept, another asked for its deletion: the
    merge undone, theirs are left as they are, and the other camera is back whole."""
    a, b, _ = pair
    alone = lines(go, b)
    merge(go, a, b)
    sent(go, a, "height", "joe", answer="upper")
    high = lines(go, a)["height"]
    sent(go, a, "verify", "joe", answer="not_found")
    go.reverse("merge")
    assert lines(go, b) == alone
    assert lines(go, a)["height"] == high and lines(go, a)["shape"][0] in ("assumed", "empty")
    assert [i["camera"] for i in go.watched("removal")] == [a]


def test_a_line_put_back_alone_goes_where_it_belongs(go, pair):  # noqa: F811
    """« Rétablir » the height of the camera merged: it is on the camera kept already, and
    stays there once; with its add back, it goes with it."""
    a, b, got = pair
    merge(go, a, b)
    go.team("restore", {"uuids": [got["height"]]}, status=409)
    go.team("restore", {"uuids": [got["add"], got["height"]]})
    assert lines(go, b)["height"][0] == "surveyed" and lines(go, a)["height"][0] == "assumed"
    assert lines(go, a)["shape"][0] == "surveyed" and lines(go, b)["shape"][0] != "surveyed"
    go.reverse("merge")
    assert lines(go, b)["shape"][0] == "surveyed" and lines(go, a)["shape"][0] != "surveyed"


def test_an_account_gone_since_and_a_whole_sweep(go, pair):  # noqa: F811
    a, b, _ = pair
    merge(go, a, b)
    go.team("sweep", {"account": sessions.account_id("lea")}, who="rev")
    assert lines(go, a)["shape"][0] != "surveyed"  # what was taken goes with her changes
    assert lines(go, a)["direction"][0] == "surveyed"  # joe's stays


def test_put_back_between_two_merges_goes_home_with_the_second_undone(go, pair):  # noqa: F811
    """Taken by a first merge, home again, taken back by its author, then put back while the
    camera is merged once more: it is said on the camera kept, and goes home with the rest."""
    a, b, got = pair
    before = base(go, [a, b])
    for again in (False, True):
        merge(go, a, b)
        if again:
            go.author("restore", got["shape"], "lea")
            assert lines(go, a)["shape"][0] == "surveyed" and go.effective(b) is None
        go.reverse("merge")
        if not again:
            go.author("undo", got["shape"], "lea")
    assert base(go, [a, b]) == before


def test_a_line_sent_again_then_put_back_pays_once(go, pair):  # noqa: F811
    a, _, _ = pair
    first = sent(go, a, "height", "lea", answer="upper")
    once = sum(points(go, "lea"))
    go.author("undo", first, "lea")
    sent(go, a, "height", "lea", answer="upper")
    assert sum(points(go, "lea")) == once
    go.author("restore", first, "lea")
    assert sum(points(go, "lea")) == once


# --- what someone takes back, one place, two gestures at once -----------------------------------


def published(go, uid):  # noqa: F811
    """Where a change is said: the cameras of it and of its copies that are published."""
    return [c for (c,) in rows(go, "SELECT camera_id FROM contributions WHERE status = 'published'"
                                   " AND coalesce(merged_from, uuid) = %s", uid)]  # fmt: skip


@pytest.mark.parametrize("answers", [True, False], ids=["taken", "left behind"])
def test_taken_back_by_the_number_she_sent_it_is_taken_back_everywhere(go, pair, answers):  # noqa: F811
    """A page open since before the merge knows the number she sent alone: the information goes
    from the camera kept, does not come back with the merge undone, and is hers to put back."""
    a, b, got = pair
    merge(go, a, b, answers=answers)
    go.author("undo", got["height"])
    assert published(go, got["height"]) == [] and lines(go, a)["height"][0] == "assumed"
    go.author("undo", got["height"])  # asked twice: the same
    go.reverse("merge")
    assert published(go, got["height"]) == []
    assert lines(go, b)["height"][0] == "assumed" and lines(go, b)["shape"][0] == "surveyed"
    go.author("restore", got["height"])
    assert published(go, got["height"]) == [b]


def test_taken_back_then_put_back_by_the_number_she_sent(go, pair):  # noqa: F811
    a, b, got = pair
    merge(go, a, b)
    before = lines(go, a), points(go, "lea")
    go.author("undo", got["height"])
    go.author("restore", got["height"])
    assert published(go, got["height"]) == [a] and (lines(go, a), points(go, "lea")) == before


def test_her_word_is_the_last_whichever_number_she_used(go, pair):  # noqa: F811
    """The team's undo since is not hers to lift, by an older copy either."""
    a, b, got = pair
    merge(go, a, b)
    [(copy,)] = rows(go, "SELECT uuid::text FROM contributions WHERE merged_from = %s",
                     got["height"])  # fmt: skip
    go.author("undo", copy)
    go.reverse("merge")
    go.author("restore", copy)
    go.team("undo", {"uuids": [got["height"]]})
    for uid in (copy, got["height"]):
        go.author("restore", uid, status=409)


@pytest.mark.parametrize("taken", [True, False], ids=["taken back", "left"])
def test_an_account_deleted_since_leaves_no_name_on_either_camera(go, pair, taken):  # noqa: F811
    from lacarte.api import app as api

    a, b, got = pair
    merge(go, a, b)
    if taken:
        go.author("undo", got["height"])
    lea = sessions.account_id("lea")
    try:
        api.remove_self(lea)
        assert rows(go, "SELECT count(*) FROM contributions WHERE author_id = %s", lea) == [(0,)]
        go.reverse("merge")
        assert published(go, got["height"]) == ([] if taken else [b])
        assert "lea" not in json.dumps([history(go, a), history(go, b)])
        with psycopg.connect(go.dsn) as conn:
            assert not [e for e in score.earned(conn, TODAY) if e.account in (lea, None)]
    finally:
        sessions.forget()


@pytest.mark.parametrize("what", ["change", "add"])
def test_the_team_does_not_put_back_what_its_author_took_back(go, pair, what):  # noqa: F811
    a, b, got = pair
    uid = got["add" if what == "add" else "height"]
    go.author("undo", uid)
    go.team("restore", {"uuids": [uid]}, status=409)
    assert published(go, uid) == []
    # Asked with others: the others alone. And « défaire » of an older gesture neither.
    go.team("undo", {"uuids": [got["shape"]]})
    r = go.team("restore", {"uuids": [uid, got["shape"]]})
    assert r["restored"] == [got["shape"]]
    go.author("restore", uid)
    assert published(go, uid) == [b]


def test_an_older_gesture_undone_leaves_what_its_author_took_back(go, pair):  # noqa: F811
    _, _, got = pair
    go.team("undo", {"uuids": [got["height"], got["shape"]]})
    go.team("restore", {"uuids": [got["height"]]})
    go.author("undo", got["height"])
    go.reverse("revert")
    assert published(go, got["height"]) == [] and published(go, got["shape"]) != []


def test_one_information_put_back_from_two_places_is_in_one(go, pair):  # noqa: F811
    """Taken to one camera then to another, undone on each by the team: the journal's line of
    both undos reversed, or both asked for at once, publish it once and pay it once."""
    a, b, got = pair
    _, c = added(go, 44, 40, "pixel")
    uid = got["height"]
    total = sum(points(go, "lea"))

    def copy(cam):
        [(u,)] = rows(go, "SELECT uuid::text FROM contributions WHERE merged_from = %s"
                          " AND camera_id = %s", uid, cam)  # fmt: skip
        return u

    merge(go, a, b)
    go.team("undo", {"uuids": [copy(a)]})
    go.reverse("merge")
    go.team("restore", {"uuids": [uid]})
    merge(go, c, b)
    go.team("undo", {"uuids": [copy(c)]})
    go.reverse("revert")
    assert published(go, uid) == [c]
    assert sum(points(go, "lea")) <= total
    go.team("undo", {"uuids": [copy(c)]})
    go.team("restore", {"uuids": [copy(a), copy(c)]})
    assert published(go, uid) == [c]
    assert sum(points(go, "lea")) <= total


def test_the_base_refuses_one_information_in_two_places(go, pair):  # noqa: F811
    a, b, got = pair
    merge(go, a, b)
    with psycopg.connect(go.dsn) as conn, pytest.raises(psycopg.errors.UniqueViolation):
        conn.execute("UPDATE contributions SET status = 'published', undone_on = NULL,"
                     " undone_by_id = NULL, undone_why = NULL WHERE uuid = %s",
                     (got["height"],))  # fmt: skip


def test_the_base_refuses_a_copy_worth_more_than_its_row(go, pair):  # noqa: F811
    """The API's role writes a copy, never a better paid one."""
    a, b, got = pair
    merge(go, a, b)
    copied = ("INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day, on_site,"
              " answer, geom, payload, body_sha256, status, points, merged_from, osm_tags, target)"
              " SELECT gen_random_uuid(), kind, %(cam)s, build_id, author_id, day, on_site, answer,"
              " geom, '{}', 'x', 'published', points + %(more)s, uuid, '{}', (SELECT uuid FROM"
              " contributions WHERE camera_id = %(cam)s AND kind = 'add') FROM contributions"
              " WHERE uuid = %(uuid)s")  # fmt: skip
    [(copy,)] = rows(go, "SELECT uuid::text FROM contributions WHERE merged_from = %s",
                     got["height"])  # fmt: skip
    go.team("undo", {"uuids": [copy]})
    row = {"cam": a, "uuid": got["height"]}
    with psycopg.connect(go.dsn) as conn:
        conn.execute("SET ROLE preview_api")
        with conn.transaction(force_rollback=True):
            conn.execute(copied, {**row, "more": 0})
        with pytest.raises(psycopg.errors.InsufficientPrivilege, match="says what the undone one"):
            conn.execute(copied, {**row, "more": 1})


def waiting(go):  # noqa: F811
    """How many gestures wait for a camera another one holds."""
    return rows(go, "SELECT count(*) FROM pg_locks l JOIN pg_database d ON d.oid = l.database"
                    " WHERE l.locktype = 'advisory' AND NOT l.granted"
                    " AND d.datname = current_database()")[0][0]  # fmt: skip


def until(go, n, thread):  # noqa: F811
    for _ in range(600):
        if waiting(go) == n or not thread.is_alive():
            break
        time.sleep(0.05)
    return waiting(go) == n


LOCK = "SELECT pg_advisory_xact_lock(hashtext(%s))"


@pytest.mark.parametrize("side", ["keep", "drop"])
def test_a_merge_waits_for_a_gesture_on_either_camera(go, pair, side):  # noqa: F811
    """Something is said of one of the two while the merge is asked for: it waits, reads what
    was said, and refuses (the page did not show it)."""
    a, b, got = pair
    held = {"keep": a, "drop": b}[side]
    from lacarte.api import suivi

    with psycopg.connect(go.dsn) as conn:
        seen = suivi.mark_of(conn, a, b)
    said = []
    with psycopg.connect(go.dsn) as conn:
        conn.execute(LOCK, (held,))
        conn.execute("INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day,"
                     " on_site, answer, geom, payload, body_sha256, status, osm_tags, target)"
                     " SELECT gen_random_uuid(), 'tilt', camera_id, build_id, author_id, day, true,"
                     " 'slight', geom, '{}', 'x', 'published', '{}', uuid FROM contributions"
                     " WHERE camera_id = %s AND kind = 'add'", (held,))  # fmt: skip
        body = {"keep": a, "drop": b, "seen": seen}
        t = threading.Thread(target=lambda: said.append(go.c.post(
            "/api/review/suivi/merge", json=body, headers=headers("rvw")).status_code))  # fmt: skip
        t.start()
        assert until(go, 1, t), said
        conn.commit()
        t.join(60)
    assert said == [409] and go.effective(b) is not None


def test_gestures_take_a_familys_cameras_in_one_order(go, pair):  # noqa: F811
    """Two gestures at once on a camera and the one it was merged into: neither holds the one
    the other needs while it waits (a deadlock: 500)."""
    a, b, got = pair
    merge(go, a, b)
    [(copy,)] = rows(go, "SELECT uuid::text FROM contributions WHERE merged_from = %s",
                     got["height"])  # fmt: skip
    go.reverse("merge")
    first, last = sorted((a, b))
    # Asked by the row that stands on the camera that comes last.
    uid = {a: copy, b: got["height"]}[last]
    for path in ("undo", "restore"):
        said = []
        with psycopg.connect(go.dsn) as conn:
            conn.execute(LOCK, (first,))
            t = threading.Thread(target=lambda p=path, s=said: s.append(go.c.post(
                f"/api/contributions/{p}", json={"uuid": uid},
                headers=headers("lea")).status_code))  # fmt: skip
            t.start()
            assert until(go, 1, t), (path, said)
            [(free,)] = conn.execute("SELECT pg_try_advisory_xact_lock(hashtext(%s))",
                                     (last,)).fetchall()  # fmt: skip
            conn.commit()
            t.join(60)
        assert free and said == [200], path


# --- the names people wrote ---------------------------------------------------------------------


def names(go, cam):  # noqa: F811
    """A camera's names: the one it bears, each written one's state, those to decide on."""
    from lacarte.api import written

    with psycopg.connect(go.dsn) as conn:
        texts = written.of(conn, cam)
        st = state.effective(conn, cam)
    return (st and st["name"]["value"], [(ln.text, ln.status, ln.waits, texts.refused(ln.text))
                                         for ln in texts.lines],
            sorted(i["facts"]["name"] for i in go.watched() if i["camera"] == cam))  # fmt: skip


def held(go, cam, text):  # noqa: F811
    uid, sent = go.rename(cam, text, who="pixel")
    assert sent["status"] == "held"
    return uid


def test_every_written_name_comes_back_as_it_was(go):  # noqa: F811
    """Replaced, refused before, in force, waiting: a merge undone puts each back as it was,
    and asks nobody anything."""
    _, a = added(go, 40, 40, "pixel")
    _, b = go.add("Zorblax Tututu", dx=42)
    refused = go.named(b, "Pierre Durand", who="joe")
    go.team("name", {"uuid": refused, "decision": "refuse"})
    go.named(b, "Vieux Nom")
    go.named(b, "Gribouille")
    held(go, b, "Marie Dupont")
    before, told = names(go, b), [h for h in history(go, b)]
    assert before[0] == "Gribouille" and before[2] == ["Marie Dupont"]
    merge(go, a, b)
    assert go.effective(b) is None
    r = go.reverse("merge")
    assert names(go, b) == before and "waiting" not in r
    back = [h for h in history(go, b) if h["what"] not in ("undone", "restored")]
    assert back == [h for h in told if h["what"] not in ("undone", "restored")]


def test_the_name_given_with_the_add_comes_back_with_it(go):  # noqa: F811
    _, a = added(go, 40, 40, "pixel")
    _, b = go.add("Marie Dupont", dx=42)
    before = names(go, b)
    assert before[0] == "Marie Dupont"
    for _ in range(2):  # merged and undone twice
        merge(go, a, b)
        go.reverse("merge")
        assert names(go, b) == before


def test_a_name_refused_before_the_merge_stays_refused(go):  # noqa: F811
    """A line of the refused text still stands (sent by another): hidden before, hidden after,
    and a merge undone is no way round « publier »."""
    _, a = added(go, 40, 40, "pixel")
    _, b = added(go, 42, 40, "pixel")
    first = go.named(b, "Marie Dupont")
    go.named(b, "Marie Dupont", who="joe")
    go.team("name", {"uuid": first, "decision": "refuse"})
    before = names(go, b)
    assert before[0] != "Marie Dupont"
    merge(go, a, b)
    go.reverse("merge")
    assert names(go, b) == before


def test_a_name_refused_since_the_merge_is_to_decide(go):  # noqa: F811
    """The team refused that text while the camera was merged: it does not come back alone."""
    _, a = added(go, 40, 40, "pixel")
    _, b = added(go, 42, 40, "pixel")
    go.named(b, "Marie Dupont")
    merge(go, a, b)
    add = rows(go, "SELECT uuid::text FROM contributions WHERE camera_id = %s AND kind = 'add'",
               b)[0][0]  # fmt: skip
    go.team("restore", {"uuids": [add]})
    uid = held(go, b, "Marie Dupont")
    go.team("name", {"uuid": uid, "decision": "refuse"})
    go.reverse("merge")
    shown, _, waits = names(go, b)
    assert shown != "Marie Dupont" and waits == ["Marie Dupont"]


def test_a_name_taken_back_by_its_author_since_stays_so(go):  # noqa: F811
    _, a = added(go, 40, 40, "pixel")
    _, b = added(go, 42, 40, "pixel")
    uid = go.named(b, "Zorblax Tututu")
    merge(go, a, b)
    go.author("undo", uid)
    go.reverse("merge")
    shown, _, waits = names(go, b)
    assert shown != "Zorblax Tututu" and waits == []
    go.author("restore", uid)
    assert names(go, b)[0] == "Zorblax Tututu"


# --- at random -------------------------------------------------------------------------------

HIGH = ("surveyed", float(participation.questions()["height"]["classes"]["upper"]))
ANSWERS = [("shape", {"answer": "bullet"}), ("shape", {"answer": "dome"}),
           ("height", {"answer": "first"}), ("height", {"answer": "upper"}),
           ("operator", {"answer": "public"}), ("operator", {"answer": "business"}),
           ("tilt", {"answer": "slight"}), ("direction", {"direction": 90}),
           ("direction", {"direction": 200}), ("verify", {"answer": "present"}),
           ("verify", {"answer": "not_found"})]  # fmt: skip


def base(go, cams):  # noqa: F811
    """The base as people have it: each camera's state (and whose changes say it), its field,
    everyone's points, the requests that wait."""
    with psycopg.connect(go.dsn) as conn:
        states = state.effective_many(conn, cams)
        return {
            "states": json.loads(json.dumps(states, sort_keys=True)),
            "fields": dict(conn.execute("SELECT camera_id, md5(bands::text) FROM live_fields")),
            "points": {w: points(go, w) for w in WHO},
            "published": sorted(u for (u,) in conn.execute(
                "SELECT uuid::text FROM contributions WHERE status = 'published'")),
            "waiting": sorted(u for (u,) in conn.execute(
                "SELECT uuid::text FROM contributions WHERE status = 'pending'")),
        }  # fmt: skip


def one_place(go):  # noqa: F811
    """Of a change and its copies one at most is published; nobody is paid twice for a line
    of a camera."""
    assert rows(go, "SELECT coalesce(merged_from, uuid) FROM contributions"
                    " WHERE status = 'published' GROUP BY 1 HAVING count(*) > 1") == []  # fmt: skip
    best = {(a, c): n for a, c, n in rows(
        go, "SELECT author_id::text, camera_id, sum(n) FROM (SELECT author_id, camera_id, key,"
        " max(value::int) AS n FROM contributions, jsonb_each_text(payload->'game'->'lines')"
        " WHERE status IN ('published', 'pending') AND points > 0 GROUP BY 1, 2, 3) l"
        " GROUP BY 1, 2")}  # fmt: skip
    with psycopg.connect(go.dsn) as conn:
        got = Counter()
        for e in score.earned(conn, TODAY):
            got[(e.account, e.camera)] += e.points
    assert all(n <= best[k] for k, n in got.items()), (got, best)


def play(go, rnd, steps):  # noqa: F811
    cams = [go.cams[0].camera_id]
    for dx in (2, 4, 6):
        cams.append(added(go, dx, 1, rnd.choice(WHO), ago=rnd.choice((0, 3, 9)))[1])
    for _ in range(rnd.randrange(4, 12)):
        kind, answer = rnd.choice(ANSWERS)
        sent(go, rnd.choice(cams), kind, rnd.choice(WHO), rnd.choice((0, 3, 9)), **answer)
    for text in ("Zorblax Tututu", "Vieux Nom", "Gribouille"):
        go.named(rnd.choice(cams), text, who=rnd.choice(WHO))
    start = base(go, cams)
    merges, undone, told = [], [], []

    def reverse(seq):
        told.append(("reverse", seq))
        go.c.post("/api/review/suivi/reverse", json={"seqs": [seq]},
                  headers=sessions.headers("rvw"))  # fmt: skip

    for _ in range(steps):
        from lacarte.api import app as api

        api.limits.hits.clear()
        what = rnd.choice(("merge", "merge", "reverse", "touch", "take_back", "put_back"))
        there = [c for c in cams if go.effective(c) and not go.effective(c)["removed"]]
        if what == "merge" and len(there) > 1:
            keep, drop = rnd.sample(there, 2)
            if drop != cams[0]:
                before = {w: sum(points(go, w)) for w in WHO}
                r = merge(go, keep, drop, answers=rnd.random() < 0.8)
                told.append((what, keep, drop, r["taken"]))
                merges.append(log(go.dsn, "merge")[-1][0])
                assert all(sum(points(go, w)) <= before[w] for w in WHO), told
        elif what == "reverse" and merges:
            reverse(merges.pop(rnd.randrange(len(merges))))
        elif what == "touch" and there:
            kind, answer = rnd.choice(ANSWERS[:-2])
            who, cam = rnd.choice(WHO), rnd.choice(there)
            uid = sent(go, cam, kind, who, **answer)
            go.author("undo", uid, who)
            told.append((what, cam, kind, who))
        elif what == "take_back":
            # By its number, or the one she sent (a page open since before the merge).
            hers = rows(go, "SELECT c.uuid::text, a.pseudonym, coalesce(c.merged_from,"
                            " c.uuid)::text FROM contributions c"
                            " JOIN accounts a ON a.id = c.author_id WHERE c.status = 'published'"
                            " AND c.kind <> 'add' ORDER BY c.published_seq")  # fmt: skip
            if hers:
                uid, who, first = rnd.choice(hers)
                uid = rnd.choice((uid, first))
                go.author("undo", uid, who)
                assert published(go, first) == [], told
                undone.append((uid, who))
                told.append((what, uid, who))
        elif what == "put_back" and undone:
            uid, who = undone.pop(rnd.randrange(len(undone)))
            go.c.post("/api/contributions/restore", json={"uuid": uid},
                      headers=sessions.headers(who))  # fmt: skip
            told.append((what, uid, who))
        one_place(go)
    # Everything put back, in any order.
    ends = [("reverse", s) for s in merges] + [("restore", u) for u in undone]
    rnd.shuffle(ends)
    for step, arg in ends:
        api.limits.hits.clear()
        if step == "reverse":
            reverse(arg)
        else:
            go.c.post("/api/contributions/restore", json={"uuid": arg[0]},
                      headers=sessions.headers(arg[1]))  # fmt: skip
            told.append(("put_back", *arg))
        one_place(go)
    return start, base(go, cams), told


@pytest.mark.parametrize("n", range(int(os.environ.get("LACARTE_SESSIONS", "12"))))
def test_merges_at_random_come_back_to_the_same_base(go, n, monkeypatch):  # noqa: F811
    monkeypatch.setattr(game, "allows", lambda conn, account_id, right: True)
    rnd = random.Random(31_000 + n)
    start, end, told = play(go, rnd, 14)
    assert end == start, "\n".join(map(str, told))
