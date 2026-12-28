"""« À trancher » and « changements », opened (lacarte.api.tranche, lacarte.api.changes): each
camera with the public map's own field, before and after, A and B, one by opinion; the list of
what appeared, its filters and its pages; since a member's last visit. Fictitious accounts."""

import json
from datetime import timedelta

import psycopg
import pytest
from psycopg.types.json import Jsonb
from sessions import headers
from test_game_api import write_tables

# Rows written by the owner, on the living layer.
from test_suivi import (  # noqa: F401
    TODAY,
    acc,
    around,
    build_id,
    cams,
    client,
    effective,
    fresh,
    items,
    ok,
    post,
    seed,
    send,
    statuses,
    threshold,
)

from lacarte.api import app as api
from lacarte.api import changes, game, gametables, live, state, views

YESTERDAY = TODAY - timedelta(days=1)


@pytest.fixture(autouse=True)
def unmarked(pg_dsn, fresh):  # noqa: F811
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE suivi_marks, suivi_looked")


def get(client, path, who="rvw", status=200, **params):  # noqa: F811
    r = client.get(f"/api/review/suivi/{path}", params=params, headers=headers(who))
    assert r.status_code == status, r.text
    return r.json()


def opened(client, kind):  # noqa: F811
    [i] = items(client, kind)
    assert "bands" not in str(i)  # the list carries no field
    return get(client, "item", key=i["key"])["sheet"]


def public_bands(client, cam):  # noqa: F811
    """The field the public sheet gives, as receiving a change stores it."""
    with api.pool.connection() as conn:
        state.store_field(conn, cam)
    return ok(client.get("/api/camera", params={"camera": cam}))["bands"]


def told(pg_dsn, uid, value, status="surveyed"):
    """What the camera said before this change, as receiving it writes it."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET prior = %s WHERE uuid = %s",
                     (Jsonb({"value": value, "status": status}), uid))  # fmt: skip


# --- « à trancher » ----------------------------------------------------------------------------


def test_a_duplicates_sheet_compares_both_and_says_what_would_be_taken(client, cams, pg_dsn):  # noqa: F811
    _, a = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 30, 30))
    _, b = seed(pg_dsn, "add", who="bob", xy=around(cams[0], 32, 30), on_site=False)
    seed(pg_dsn, "shape", a, who="ana", answer="dome")
    seed(pg_dsn, "shape", b, who="bob", answer="bullet")
    seed(pg_dsn, "height", b, who="cara", answer="upper", day=YESTERDAY)
    s = opened(client, "duplicate")
    sides = {x["camera"]: x for x in s["sides"]}
    assert [x["side"] for x in s["sides"]] == ["a", "b"] and set(sides) == {a, b}
    assert s["differ"] == ["shape", "height"]
    assert s["alike"] == ["owner", "direction", "tilt"]  # nobody said: the same nothing
    height = sides[b]["lines"]["height"]
    assert height["said"]["account"]["pseudonym"] == "cara"
    assert (height["said"]["day"], height["said"]["on_site"]) == (YESTERDAY.isoformat(), True)
    assert sides[b]["arrived"]["account"]["pseudonym"] == "bob"
    assert sides[b]["arrived"]["on_site"] is False
    for c in (a, b):
        assert sides[c]["bands"] == public_bands(client, c)
        assert sides[c]["at"] == pytest.approx(list(live.to_lonlat(
            *effective(pg_dsn, c)["lines"]["position"]["value"])))  # fmt: skip
    keep = {k["keep"]: k for k in s["keep"]}
    assert keep[a]["allowed"] and keep[a]["take"] == ["height"] and keep[b]["take"] == []
    # What the page showed is what the gesture checks: a change since is refused.
    seed(pg_dsn, "tilt", b, who="cara", answer="slight")
    body = {"keep": a, "drop": b, "seen": keep[a]["seen"]}
    assert post(client, "merge", body).status_code == 409


def test_a_camera_of_the_base_is_never_the_one_dropped(client, cams, pg_dsn):  # noqa: F811
    base = cams[0].camera_id
    _, b = seed(pg_dsn, "add", who="bob", xy=around(cams[0], 0, 0))  # 0 m
    seed(pg_dsn, "direction", b, who="bob", deg=90)
    [i] = items(client, "duplicate")
    assert i["facts"]["m"] == 0
    keep = {k["keep"]: k for k in opened(client, "duplicate")["keep"]}
    assert (keep[b]["allowed"], keep[b]["why_not"]) == (False, "from_the_base")
    assert keep[base]["allowed"]
    assert post(client, "merge", {"keep": b, "drop": base}).status_code == 409


def test_a_removals_sheet_says_who_and_what_it_bears(client, cams, pg_dsn):  # noqa: F811
    cam = cams[0]
    seed(pg_dsn, "shape", cam, who="ana", answer="dome", day=YESTERDAY, on_site=False)
    seed(pg_dsn, "verify", cam, who="ana", answer="present", day=YESTERDAY)
    seed(pg_dsn, "name", cam, who="bob", answer="Gertrude")
    seed(pg_dsn, "verify", cam, who="cara", status="pending", answer="not_found")
    s = opened(client, "removal")
    assert [(g["account"]["pseudonym"], g["on_site"], g["explicit"]) for g in s["gone"]] == [
        ("cara", True, False)]  # fmt: skip
    # Once each, on site when she was there once.
    assert [(g["account"]["pseudonym"], g["on_site"]) for g in s["saw"]] == [("ana", True)]
    assert s["osm"]["month"] and s["view"]["bands"] == public_bands(client, cam.camera_id)
    assert s["view"]["name"] == "Gertrude"
    assert s["named_by"]["account"]["pseudonym"] == "bob"


def test_a_removal_undone_gives_its_witness_her_day_back(client, cams, pg_dsn):  # noqa: F811
    cam = cams[0].camera_id
    seed(pg_dsn, "verify", cams[0], who="cara", status="pending", answer="not_found", day=YESTERDAY)
    said = opened(client, "removal")["gone"]
    assert said[0]["day"] == YESTERDAY.isoformat()
    r = ok(post(client, "removal", {"camera": cam, "decision": "remove"}))
    ok(post(client, "reverse", {"seqs": [int(r["gesture"][1:])]}))
    assert opened(client, "removal")["gone"] == said


def test_a_disagreement_gives_one_field_by_opinion_and_the_bases(client, cams, pg_dsn):  # noqa: F811
    threshold(pg_dsn, "disagreement_changes", 3)
    cam = cams[0].camera_id
    with psycopg.connect(pg_dsn) as conn:
        before = views.states(conn, {"x": {"camera": cam}})["x"]
        field = views.field(conn, before)
    ws = [seed(pg_dsn, "direction", cam, who=w, deg=d)
          for w, d in (("ana", 10), ("bob", 190), ("cara", 10))]  # fmt: skip
    s = opened(client, "disagreement")
    people = [o for o in s["opinions"] if o["source"] == "people"]
    assert [(o["value"], [x["account"]["pseudonym"] for x in o["said"]]) for o in people] == [
        ([10.0], ["ana", "cara"]), ([190.0], ["bob"])]  # fmt: skip
    assert [o["current"] for o in people] == [True, False]
    assert people[0]["view"]["bands"] == public_bands(client, cam)
    assert people[0]["view"]["bands"] != people[1]["view"]["bands"]
    # OpenStreetMap's, when it says something of the line, is an opinion one can keep.
    base = [o for o in s["opinions"] if o["source"] == "osm"]
    assert bool(base) == (before["lines"]["direction"]["status"] == state.SURVEYED)
    ok(post(client, "settle", {"camera": cam, "line": "direction", "keep": "base"}))
    assert set(statuses(pg_dsn, ws).values()) == {"undone"}
    with psycopg.connect(pg_dsn) as conn:
        assert views.field(conn, views.states(conn, {"x": {"camera": cam}})["x"]) == field


def test_a_bursts_sheet_counts_its_cameras_streets_and_undone(client, cams, pg_dsn):  # noqa: F811
    threshold(pg_dsn, "burst_per_day", 3)
    acc("nox", TODAY)
    for i in range(5):
        seed(pg_dsn, "add", who="nox", xy=around(cams[0], 20 + 9 * i, 20), on_site=i == 0)
    seed(pg_dsn, "add", who="nox", xy=around(cams[0], 90, 20), status="undone")
    s = opened(client, "burst")
    assert (s["cameras"], len(s["points"]), s["undone"]) == (6, 6, 1)
    assert sum(p["on_site"] for p in s["points"]) == 2  # the undone one was on site too
    assert [p["undone"] for p in s["points"]].count(True) == 1
    st = s["streets"]
    assert sum(x["n"] for x in st["first"]) + st["others"] + st["none"] == 6
    assert len(st["first"]) <= 3


def test_a_held_names_sheet_says_todays_and_why(client, cams, pg_dsn, build_id, monkeypatch):  # noqa: F811
    monkeypatch.setattr(game, "allows", lambda conn, account_id, right: True)
    cam = cams[1].camera_id
    seed(pg_dsn, "shape", cam, who="ana", answer="dome")  # a name is given with a change
    sent = send(client, build_id, "ana", kind="name", camera=cam, answer="Jean Dupont")
    assert sent["status"] == "held"
    s = opened(client, "name")
    assert s["today"]["drawn"] and s["today"]["name"] and s["today"]["name"] != "Jean Dupont"
    assert s["proposed"]["name"] == "Jean Dupont" and s["why"] == ["person"]
    assert s["proposed"]["said"]["account"]["pseudonym"] == "ana"


def test_an_item_dealt_with_is_gone_and_a_sheet_is_the_teams(client, cams, pg_dsn):  # noqa: F811
    seed(pg_dsn, "verify", cams[0], who="cara", status="pending", answer="not_found")
    [i] = items(client, "removal")
    assert client.get("/api/review/suivi/item", params={"key": i["key"]},
                      headers=headers("ana")).status_code in (401, 403)  # fmt: skip
    ok(post(client, "removal", {"camera": cams[0].camera_id, "decision": "keep"}))
    get(client, "item", status=404, key=i["key"])
    get(client, "item", status=422, key="queue:x")


# --- « changements » ---------------------------------------------------------------------------


def test_one_line_by_person_camera_and_day_says_add_change_confirm(client, cams, pg_dsn):  # noqa: F811
    cam = cams[0]
    us = [seed(pg_dsn, "shape", cam, answer="dome"), seed(pg_dsn, "height", cam, answer="upper"),
          seed(pg_dsn, "tilt", cam, answer="slight")]  # fmt: skip
    told(pg_dsn, us[0], "fixed")
    told(pg_dsn, us[1], state.change_value("height", "upper", None, None, None, None)[1])
    told(pg_dsn, us[2], None, "empty")
    seed(pg_dsn, "shape", cam, who="bob", answer="dome")
    seed(pg_dsn, "shape", cams[1], answer="dome", day=YESTERDAY)
    got = get(client, "changes")
    assert got["total"] == 3 and "bands" not in str(got)
    by = {(e["account"]["pseudonym"], e["camera"], e["day"]): e for e in got["entries"]}
    e = by[("ana", cam.camera_id, TODAY.isoformat())]
    assert [(i["line"], i["what"]) for i in e["infos"]] == [
        ("shape", "change"), ("height", "confirm"), ("tilt", "add")]  # fmt: skip
    assert e["infos"][0]["before"] == "fixed" and e["what"] == "edit" and e["standing"] == 3
    assert got["entries"][-1]["day"] == YESTERDAY.isoformat()  # the newest first
    # Its sheet: before and after, the public map's own field; what did not change.
    s = get(client, "change", key=e["key"])
    assert s["unchanged"] == ["position", "owner", "direction"]
    assert s["before"]["bands"] != s["after"]["bands"]
    assert sorted(s["undo"]["uuids"]) == sorted(us) and s["restore"]["uuids"] == []
    # One undone, then all: what may be put back.
    ok(post(client, "undo", {"uuids": us[:1]}))
    s = get(client, "change", key=e["key"])
    assert s["restore"]["uuids"] == us[:1] and s["standing"] == 2
    ok(post(client, "undo", {"uuids": s["undo"]["uuids"]}))
    s = get(client, "change", key=e["key"])
    assert sorted(s["restore"]["uuids"]) == sorted(us) and s["undo"]["uuids"] == []
    ok(post(client, "restore", {"uuids": s["restore"]["uuids"]}))
    assert get(client, "change", key=e["key"])["standing"] == 3


def test_a_sheet_says_what_is_in_force_and_what_someone_changed_since(client, cams, pg_dsn):  # noqa: F811
    cam = cams[0]
    u = seed(pg_dsn, "shape", cam, answer="bullet" if cam.kind == "dome" else "dome")
    [e] = get(client, "changes")["entries"]
    s = get(client, "change", key=e["key"])
    assert s["now"] is None and not s["since"]
    ok(post(client, "undo", {"uuids": [u]}))
    s = get(client, "change", key=e["key"])
    assert not s["since"]  # undone, not changed again
    assert s["now"]["bands"] == s["before"]["bands"] != s["after"]["bands"]
    seed(pg_dsn, "height", cam, who="bob", answer="upper")
    assert get(client, "change", key=e["key"])["since"]


def test_an_adds_sheet_gives_the_nearest_camera_and_no_before(client, cams, pg_dsn):  # noqa: F811
    uid, cam = seed(pg_dsn, "add", xy=around(cams[0], 0, 12), name="Neuve")
    seed(pg_dsn, "direction", cam, deg=45)
    [e] = get(client, "changes", what="adds")["entries"]
    assert e["what"] == "add" and e["name"] == "Neuve" and len(e["infos"]) == 2
    s = get(client, "change", key=e["key"])
    assert s["before"] is None and s["after"]["bands"] == public_bands(client, cam)
    assert s["nearest"]["camera"] and s["nearest"]["m"] <= 12
    # Undone, it is still drawn: one sees what putting it back would do.
    ok(post(client, "undo", {"uuids": [uid]}))
    s = get(client, "change", key=e["key"])
    assert s["gone"] and s["after"]["bands"]["features"]


def every(client, **params):  # noqa: F811
    out, cursor = [], None
    while True:
        got = get(client, "changes", **params, **({"cursor": cursor} if cursor else {}))
        out += got["entries"]
        if (cursor := got["next"]) is None:
            return out, got["total"]


def test_pages_hold_with_a_burst_and_something_sent_meanwhile(client, cams, pg_dsn):  # noqa: F811
    acc("nox", TODAY)
    for i in range(400):
        seed(pg_dsn, "add", who="nox", xy=around(cams[i % 4], 10 + i, 20), on_site=False,
             day=YESTERDAY if i < 140 else TODAY)  # fmt: skip
    seed(pg_dsn, "shape", cams[0], who="ana", answer="dome")
    first = get(client, "changes")
    seed(pg_dsn, "shape", cams[1], who="bob", answer="dome")  # while she reads
    rest = get(client, "changes", cursor=first["next"])
    assert len(first["entries"]) == len(rest["entries"]) == changes.PAGE
    keys = [e["key"] for e in first["entries"] + rest["entries"]]
    assert len(set(keys)) == len(keys)
    entries, total = every(client)
    assert len(entries) == total == 402
    assert [e["day"] for e in entries] == sorted((e["day"] for e in entries), reverse=True)
    nox = acc("nox", TODAY)
    entries, total = every(client, account=nox, what="adds")
    assert len(entries) == total == 400
    get(client, "changes", status=422, cursor="nonsense")


def test_the_page_after_a_gesture_of_five_hundred(client, cams, pg_dsn, monkeypatch):  # noqa: F811
    """A line of the team holds as many gestures as one tap made: the page after it opens."""
    uuids = [seed(pg_dsn, "shape", cams[i % 4], who="ana", answer="dome") for i in range(500)]
    ok(post(client, "undo", {"uuids": uuids}, "rev"))
    monkeypatch.setattr(changes, "PAGE", 1)
    [line] = [e for e in every(client)[0] if e["type"] == "team"]
    assert line["n"] == 500 and len(line["key"]) <= 120  # what `seen` and `change` take
    for what in ("all", "team"):
        cursor, got = None, []
        while cursor is not None or not got:
            page = get(client, "changes", what=what, **({"cursor": cursor} if cursor else {}))
            got += page["entries"]
            cursor = page["next"]
            assert len(cursor or "") < 200
        assert len({e["key"] for e in got}) == len(got) == (5 if what == "all" else 1)
    opened = {"lines": [{"key": line["key"], "number": 0}]}
    assert ok(post(client, "seen", opened))["gestures"] == 0
    assert get(client, "change", key=line["key"])["n"] == 500


@pytest.mark.parametrize("cursor", ['["2026-12-26",0,1e999,""]', '["2026-12-26",0,NaN,""]',
                                    '["2026-12-26",0,1,"\\u0000"]', '["2026-12-26",0]', "[]",
                                    "1", '["0000-01-01",0,1,""]'])  # fmt: skip
def test_a_cursor_that_is_none_is_refused(client, cursor):  # noqa: F811
    get(client, "changes", status=422, cursor=cursor)


def test_a_number_beyond_any_is_refused(client, cams, pg_dsn):  # noqa: F811
    seed(pg_dsn, "shape", cams[0], answer="dome")
    [line] = get(client, "changes")["entries"]
    for n in (10**30, 2**63):
        r = post(client, "seen", {"lines": [{"key": line["key"], "number": n}]})
        assert r.status_code == 422, r.text
    ok(post(client, "seen", {"mark": f"{10**17}.{10**17}"}))
    for mark in (f"{10**30}.1", "1.-1", "1", "1_0.1", "x.y"):
        assert post(client, "seen", {"mark": mark}).status_code == 422, mark
    # Nor does a line looked at hide what is said of it later.
    seed(pg_dsn, "shape", cams[1], answer="dome")
    line = get(client, "changes", part="new")["entries"][0]
    ok(post(client, "seen", {"lines": [{"key": line["key"], "number": 2**63 - 1}]}))
    assert get(client, "summary")["new"]["changes"] == 0
    seed(pg_dsn, "tilt", cams[1], answer="slight")
    assert get(client, "summary")["new"]["changes"] == 1


def test_a_deleted_accounts_number_stays_in_no_mark(client, cams, pg_dsn):  # noqa: F811
    """What she looked at says nothing any more of an account since deleted: its changes are
    nobody's, and nothing links them."""
    gone = acc("gone", TODAY)
    for cam in cams[:2]:
        seed(pg_dsn, "shape", cam, who="gone", answer="dome")
    lines = [{"key": e["key"], "number": e["number"]} for e in get(client, "changes")["entries"]]
    assert ok(post(client, "seen", {"lines": lines}))["changes"] == 0
    api.remove_self(gone)
    with psycopg.connect(pg_dsn) as conn:
        assert gone not in str(conn.execute("SELECT * FROM suivi_looked").fetchall())
    # The page she had open still names it: nothing is written, nothing breaks.
    ok(post(client, "seen", {"lines": lines}))
    with psycopg.connect(pg_dsn) as conn:
        assert gone not in str(conn.execute("SELECT * FROM suivi_looked").fetchall())
    # Nobody's lines are looked at as any other.
    lines = [{"key": e["key"], "number": e["number"]} for e in get(client, "changes")["entries"]]
    assert all(ln["key"].startswith("change:-:") for ln in lines)
    assert ok(post(client, "seen", {"lines": lines}))["changes"] == 0


@pytest.fixture
def placed(pg_dsn, tmp_path):
    """The build's game tables: its cameras in three units from west to east."""
    before = list(gametables.DIRS)
    gametables.DIRS[:] = [tmp_path / "jeu"]
    with psycopg.connect(pg_dsn) as conn:
        write_tables(tmp_path / "jeu", conn)
    yield
    gametables.DIRS[:] = before
    gametables.forget()


def test_the_filters_by_place_and_by_kind(client, cams, pg_dsn, placed):  # noqa: F811
    seed(pg_dsn, "shape", cams[0], answer="dome")
    seed(pg_dsn, "verify", cams[1], answer="not_found")
    assert [e["what"] for e in get(client, "changes", what="removals")["entries"]] == ["removal"]
    assert [e["what"] for e in get(client, "changes", what="edits")["entries"]] == ["edit"]
    where = get(client, "areas")
    code = where["departements"][0]["code"]
    assert sum(d["n"] for d in where["departements"]) == 2
    assert get(client, "changes", area=code)["total"] == where["departements"][0]["n"]
    town = where["communes"][0]
    assert town["name"] and get(client, "changes", area=town["code"])["total"] == town["n"]
    assert get(client, "changes", area="2A")["total"] == 0
    [p] = where["people"]
    assert p["n"] == 2 and get(client, "changes", account=p["id"])["total"] == 2


def test_a_cameras_place_is_read_once(client, cams, pg_dsn, placed, monkeypatch):  # noqa: F811
    seed(pg_dsn, "shape", cams[0], answer="dome")
    for i in range(3):
        seed(pg_dsn, "add", who="ana", xy=around(cams[0], 10 + i, 20))
    asked = []
    place = gametables.Tables.place
    monkeypatch.setattr(gametables.Tables, "place",
                        lambda self, x, y: asked.append(x) or place(self, x, y))  # fmt: skip
    first = get(client, "areas")
    n = len(asked)
    assert n <= 3 and get(client, "areas") == first
    get(client, "changes", area=first["departements"][0]["code"])
    assert len(asked) == n
    # A camera added since is placed too.
    seed(pg_dsn, "add", who="ana", xy=around(cams[0], 15, 20))
    more = get(client, "areas")
    assert sum(d["n"] for d in more["departements"]) == 5 and len(asked) <= n + 1


def test_restore_is_offered_for_nothing_its_author_took_back(client, cams, pg_dsn):  # noqa: F811
    """« Rétablir » leaves out what she undid herself (`own`), and says how many."""
    hers = seed(pg_dsn, "shape", cams[0], who="ana", answer="dome")
    theirs = seed(pg_dsn, "height", cams[0], who="ana", answer="upper")
    ok(client.post("/api/contributions/undo", json={"uuid": hers}, headers=headers("ana")))
    ok(post(client, "undo", {"uuids": [theirs]}))
    [line] = [e for e in get(client, "changes")["entries"] if e["type"] == "change"]
    offered = get(client, "change", key=line["key"])["restore"]
    assert offered["uuids"] == [theirs] and offered["own"] == 1


def test_a_teams_gesture_is_listed_with_what_reversing_it_does(client, cams, pg_dsn):  # noqa: F811
    u = seed(pg_dsn, "shape", cams[0], answer="dome")
    ok(post(client, "undo", {"uuids": [u]}))
    got = get(client, "changes", what="team")
    [e] = got["entries"]
    assert got["total"] == 1 and got["next"] is None
    assert e["type"] == "team" and e["action"] == "revert" and e["undoable"] and e["you"]
    s = get(client, "change", key=f"t{e['seqs'][0]}")
    assert s["seqs"] == e["seqs"] and s["undoable"] and s["points"] == []
    assert s["view"]["camera"] == cams[0].camera_id and s["view"]["bands"]["features"]
    get(client, "change", key="t999999", status=404)
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert get(client, "changes", what="edits")["entries"][0]["standing"] == 1


def test_a_merges_line_opens_on_both_cameras(client, cams, pg_dsn):  # noqa: F811
    seed(pg_dsn, "add", who="ana", xy=around(cams[0], 30, 30))
    seed(pg_dsn, "add", who="bob", xy=around(cams[0], 32, 30))
    keep = opened(client, "duplicate")["keep"][0]
    ok(post(client, "merge", {k: keep[k] for k in ("keep", "drop", "take", "seen")}))
    [e] = get(client, "changes", what="team")["entries"]
    s = get(client, "change", key=f"t{e['seqs'][0]}")
    assert s["view"]["camera"] == keep["keep"] and s["dropped"]["camera"] == keep["drop"]
    assert s["undoable"] and s["points"] == []


def test_a_merge_says_the_name_that_changes_both_ways(client, cams, pg_dsn):  # noqa: F811
    _, a = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 30, 30))
    _, b = seed(pg_dsn, "add", who="bob", xy=around(cams[0], 32, 30))
    seed(pg_dsn, "shape", b, who="bob", answer="dome")
    seed(pg_dsn, "height", b, who="bob", answer="upper")
    name = effective(pg_dsn, a)["name"]["value"]
    keep = {k["keep"]: k for k in opened(client, "duplicate")["keep"]}
    assert keep[a]["take"] == ["shape", "height"] and keep[b]["renamed"] is None
    r = ok(post(client, "merge", {k: keep[a][k] for k in ("keep", "drop", "take", "seen")}))
    assert effective(pg_dsn, a)["name"]["value"] == keep[a]["renamed"] != name
    s = get(client, "change", key=r["gesture"])
    assert s["leaves"] == {"lines": ["shape", "height"], "renamed": name}


def test_a_gesture_on_several_cameras_gives_their_points(client, cams, pg_dsn):  # noqa: F811
    seed(pg_dsn, "shape", cams[0], answer="dome")
    seed(pg_dsn, "shape", cams[1], answer="dome")
    who = get(client, "areas")["people"][0]["id"]
    ok(post(client, "sweep", {"account": who, "day": TODAY.isoformat()}))
    [e] = get(client, "changes", what="team")["entries"]
    s = get(client, "change", key=f"t{e['seqs'][0]}")
    assert s["view"] is None
    assert {p["camera"] for p in s["points"]} == {c.camera_id for c in cams[:2]}


# --- « depuis votre passage » ------------------------------------------------------------------


def test_each_member_has_her_mark_and_opening_erases_nothing(client, cams, pg_dsn):  # noqa: F811
    old = TODAY - timedelta(days=5)
    seed(pg_dsn, "shape", cams[0], answer="dome", day=old)
    seed(pg_dsn, "shape", cams[1], answer="dome", day=YESTERDAY)
    seed(pg_dsn, "shape", cams[2], answer="dome")
    for who in ("rvw", "rev"):  # what came before yesterday is seen at the first visit
        got = get(client, "changes", who)
        assert got["new"]["changes"] == 2 and [e["new"] for e in got["entries"]] == [
            True, True, False]  # fmt: skip
    assert get(client, "changes")["new"]["changes"] == 2  # opened again: still new
    # One line looked at: hers alone.
    line = get(client, "changes")["entries"][0]
    n = ok(post(client, "seen", {"lines": [{"key": line["key"], "number": line["number"]}]}))
    assert n["changes"] == 1
    assert [e["camera"] for e in get(client, "changes", part="new")["entries"]] == [
        cams[1].camera_id]  # fmt: skip
    assert get(client, "changes", part="seen")["total"] == 2
    assert get(client, "changes", "rev")["new"]["changes"] == 2
    # More said on that line the same day: new again.
    seed(pg_dsn, "height", cams[2], answer="upper")
    assert get(client, "changes")["new"]["changes"] == 2
    # Everything a page showed, not what came since.
    mark = get(client, "changes")["mark"]
    seed(pg_dsn, "shape", cams[3], answer="dome")
    assert ok(post(client, "seen", {"mark": mark}))["changes"] == 1
    assert get(client, "summary")["new"]["changes"] == 1
    assert get(client, "summary", "rev")["new"]["changes"] == 3
    # Never past what exists, never back.
    ok(post(client, "seen", {"mark": "99999999.99999999"}))
    seed(pg_dsn, "tilt", cams[3], answer="slight")
    ok(post(client, "seen", {"mark": "0.0"}))
    assert get(client, "summary")["new"]["changes"] == 1


def test_the_others_gestures_are_new_her_own_never(client, cams, pg_dsn):  # noqa: F811
    u = seed(pg_dsn, "shape", cams[0], answer="dome")
    for who in ("rvw", "rev"):
        get(client, "changes", who)
    ok(post(client, "undo", {"uuids": [u]}, "rev"))
    assert get(client, "summary")["new"]["gestures"] == 1
    assert get(client, "summary", "rev")["new"]["gestures"] == 0
    # Opened: no longer new to her; one more gesture on that line makes it new again.
    [line] = get(client, "changes", part="new", what="team")["entries"]
    seen = {"lines": [{"key": f"t{line['seqs'][-1]}", "number": 0}]}
    assert ok(post(client, "seen", seen))["gestures"] == 0
    assert get(client, "changes", part="new", what="team")["total"] == 0
    got = get(client, "changes", part="seen")
    assert got["gestures"] == 1 and got["total"] == 0 and not got["entries"][0]["new"]
    ok(post(client, "undo", {"uuids": [seed(pg_dsn, "shape", cams[1], answer="dome")]}, "rev"))
    assert get(client, "summary")["new"]["gestures"] == 1


def test_the_marks_keep_no_date(pg_dsn):
    with psycopg.connect(pg_dsn) as conn:
        kinds = {t for (t,) in conn.execute(
            "SELECT data_type FROM information_schema.columns"
            " WHERE table_name IN ('suivi_marks', 'suivi_looked')")}  # fmt: skip
    assert kinds <= {"uuid", "bigint", "text"}


def test_nothing_offers_openstreetmap_while_nothing_leaves(client):  # noqa: F811
    assert get(client, "summary")["osm"] == {"sending": False}
    assert ok(client.get("/api/config"))["osm_sending"] is False
    assert ok(client.get("/api/me", headers=headers("ana")))["osm_sending"] is False


def test_what_was_only_assumed_is_an_add_even_said_the_same(client, cams, pg_dsn):  # noqa: F811
    """A height assumed at 7 m and surveyed at 7 m: someone went to see, it is an « ajout »."""
    seven = state.change_value("height", "upper", None, None, None, None)[1]
    for cam, was, what in ((cams[0], "assumed", "add"), (cams[1], "surveyed", "confirm")):
        uid = seed(pg_dsn, "height", cam, answer="upper")
        told(pg_dsn, uid, seven, was)
        [e] = [e for e in get(client, "changes")["entries"] if e["camera"] == cam.camera_id]
        assert [i["what"] for i in e["infos"]] == [what]


def test_an_account_says_if_its_profile_is_public_to_the_team_alone(client, cams, pg_dsn):  # noqa: F811
    cam = cams[0]
    seed(pg_dsn, "shape", cam, who="ana", answer="dome")
    seed(pg_dsn, "shape", cam, who="bob", answer="bullet", on_site=False)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET public = (pseudonym = 'ana')"
                     " WHERE pseudonym IN ('ana', 'bob')")  # fmt: skip
    got = get(client, "accounts", who="rev")
    rows = {a["pseudonym"]: a for a in got["active"]["accounts"] + got["others"]["accounts"]}
    assert (rows["ana"]["public"], rows["bob"]["public"]) == (True, False)
    assert get(client, "account", who="rev", id=rows["bob"]["id"])["public"] is False
    for e in get(client, "changes")["entries"]:
        assert e["account"]["public"] is (e["account"]["pseudonym"] == "ana")
    # Outside the team: no route of the screen, and no word of bob on the camera.
    for path in ("accounts", "changes", "watch", "summary", "areas"):
        get(client, path, who="ana", status=401)
        assert client.get(f"/api/review/suivi/{path}").status_code == 401
    for path in ("/api/camera", "/api/camera/history", "/api/proposals"):
        r = client.get(path, params={"camera": cam.camera_id})
        assert "bob" not in r.text and rows["bob"]["id"] not in r.text, path


@pytest.mark.parametrize("kind", ["lpr", "indoor", "bare", "dome"])
def test_every_kind_of_camera_is_drawn(client, pg_dsn, kind):  # noqa: F811
    """An LPR, an indoor one, one with no direction, one never touched: each has its point,
    and its field or why there is none."""
    bare = "NOT indoor AND NOT tags ? 'camera:direction' AND NOT tags ? 'direction'"
    where = {"lpr": "tags->>'surveillance:type' = 'ALPR'", "indoor": "indoor", "bare": bare,
             "dome": "kind = 'dome' AND NOT indoor"}[kind]  # fmt: skip
    with psycopg.connect(pg_dsn) as conn:
        row = conn.execute(f"SELECT camera_id FROM cameras WHERE {where}"
                           " ORDER BY camera_id LIMIT 1").fetchone()  # fmt: skip
        if row is None:
            pytest.skip(f"no {kind} in the fixture")
        v = views.view(conn, views.states(conn, {"x": {"camera": row[0]}})["x"])
    assert len(v["at"]) == 2 and v["kind"]
    if kind == "indoor":
        assert (v["bands"], v["no_field"]) == (None, "indoor")
    else:
        assert v["no_field"] is None and v["bands"]["features"]
        with psycopg.connect(pg_dsn) as conn:  # the build's own computation
            own = state.field_bands(conn, live.camera(conn, row[0]))
        assert v["bands"] == json.loads(json.dumps(own))


def test_one_line_opened_reads_its_own_cameras_only(client, cams, pg_dsn, monkeypatch):  # noqa: F811
    """A duplicate opened among others: the state and the place of its two cameras, never
    of every pair that waits."""
    _, a = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 30, 30))
    _, b = seed(pg_dsn, "add", who="bob", xy=around(cams[0], 32, 30))
    _, c = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 30, 60))
    _, d = seed(pg_dsn, "add", who="bob", xy=around(cams[0], 32, 60))
    listed = {tuple(i["cameras"]): i for i in items(client, "duplicate")}
    assert {tuple(sorted((a, b))), tuple(sorted((c, d)))} <= set(listed)
    read = set()
    many, labels = state.effective_many, api.labels
    monkeypatch.setattr(state, "effective_many",
                        lambda conn, ids: read.update(ids) or many(conn, ids))  # fmt: skip
    monkeypatch.setattr(api, "labels", lambda conn, ids: read.update(ids) or labels(conn, ids))
    i = listed[tuple(sorted((a, b)))]
    got = get(client, "item", key=i["key"])
    got.pop("sheet")
    assert got == i
    assert read == {a, b}
