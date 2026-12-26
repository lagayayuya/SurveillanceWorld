"""« Doublon », merged and undone (lacarte.api.merging): what the camera kept lacks is taken
from the other, its author's still, with its day and « sur place »; nobody is paid twice nor
loses what was taken; undone from « changements » it all comes back, whatever someone did to
either camera since. On the API's own role (production's grants). Fictitious accounts.

`test_merges_at_random…`: merges, undos and touches in any order on four cameras a few metres
apart; once everything is put back, the base is as it was. LACARTE_SESSIONS=<n>: n sessions."""

import json
import os
import random
from collections import Counter
from datetime import date, timedelta

import psycopg
import pytest
import sessions
from sessions import headers
from test_names_withdrawn import fresh, go, world  # noqa: F401 — fixtures
from test_suivi import around, log, ok

from lacarte import participation
from lacarte.api import game, score, state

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
    assert rows(go, "SELECT count(*) FROM live_fields WHERE camera_id = ANY(%s)", [a, b]) == [(1,)]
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
        [row] = [r for r in read("accounts")["accounts"] if r["pseudonym"] == who]
        return row["changes"], row["undone"], row["on_site"]

    before = account("lea"), account("joe")
    merge(go, a, b)
    assert (account("lea"), account("joe")) == before
    joe = next(r["id"] for r in read("accounts")["accounts"] if r["pseudonym"] == "joe")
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
            hers = rows(go, "SELECT c.uuid::text, a.pseudonym FROM contributions c"
                            " JOIN accounts a ON a.id = c.author_id WHERE c.status = 'published'"
                            " AND c.kind <> 'add' ORDER BY c.published_seq")  # fmt: skip
            if hers:
                uid, who = rnd.choice(hers)
                go.author("undo", uid, who)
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
