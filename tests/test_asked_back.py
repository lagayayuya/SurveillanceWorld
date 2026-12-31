"""A camera taken off at someone's request comes back only once a question was answered
(lacarte.api.hidden, « the rule »): whichever way it left the map, and whichever way anyone tries
to bring it back. And who had asked for its deletion before, contributor or team, learns nothing."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import re
import subprocess
from pathlib import Path

import psycopg
import pytest
import sessions
from sessions import headers
from test_accounts_db import apply as migrate_one
from test_accounts_db import at
from test_db import sql
from test_four_cases import ASKED, WRONG, everyone_sees, next_build, on_the_list, why
from test_suivi import around, build_id, cams, client, fresh, journal, log, ok, post, seed, send
from test_suivi_delete import cid, delete, drawn, nothing_hidden, opened, sheet

from lacarte.api import hidden

REQUEST = {"request": "remove"}


def asked_for(pg_dsn, cam, who="ana", payload=REQUEST) -> str:
    return seed(pg_dsn, "verify", cam, who=who, answer="not_found", status="pending",
                payload=payload)  # fmt: skip


def granted(client, cam):
    return ok(post(client, "removal", {"camera": cid(cam), "decision": "remove"}))


# --- how a camera leaves the map: (the camera, a camera that must stay off with it) -------------


def deleted(client, cams, pg_dsn):
    seed(pg_dsn, "shape", cams[0], answer="dome")
    ok(delete(client, cams[0]))
    return cid(cams[0])


def asked_as_wrong(client, cams, pg_dsn):
    asked_for(pg_dsn, cams[0])
    granted(client, cams[0])
    return cid(cams[0])


def said_gone(client, cams, pg_dsn):
    asked_for(pg_dsn, cams[0], payload={})
    asked_for(pg_dsn, cams[0], who="bob", payload={})
    granted(client, cams[0])
    return cid(cams[0])


def before_the_team_page(client, cams, pg_dsn):
    """A request granted by the review of before: one line of the journal per request."""
    uid = asked_for(pg_dsn, cams[0])
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET status = 'published', decided_on = current_date,"
                     " decided_by_id = %s WHERE uuid = %s",
                     (sessions.account_id("rvw", conn=conn), uid))  # fmt: skip
        conn.execute("INSERT INTO admin_log (actor, action, target, detail) VALUES"
                     " ('rvw', 'publish', %s, '{}')", (uid,))  # fmt: skip
    return cid(cams[0])


def add_undone(client, cams, pg_dsn):
    uid, cam = seed(pg_dsn, "add", who="bob", xy=around(cams[1], 60, 0))
    ok(post(client, "undo", {"uuids": [uid]}))
    return cam


def merged_then_deleted(client, cams, pg_dsn):
    a, b = (seed(pg_dsn, "add", who=w, xy=around(cams[1], 60 + d, 0))[1]
            for w, d in (("ana", 0), ("bob", 3)))  # fmt: skip
    seed(pg_dsn, "height", b, who="bob", answer="upper")
    ok(post(client, "merge", {"keep": a, "drop": b}))
    ok(delete(client, a))
    return a


def merged_twice_then_asked_for(client, cams, pg_dsn):
    a, b, c = (seed(pg_dsn, "add", who=w, xy=around(cams[1], 60 + d, 0))[1]
               for w, d in (("ana", 0), ("bob", 2), ("carla", 4)))  # fmt: skip
    ok(post(client, "merge", {"keep": b, "drop": c}))
    ok(post(client, "merge", {"keep": a, "drop": b}))
    asked_for(pg_dsn, a, who="carla")
    granted(client, a)
    return a


def dropped_by_a_merge(client, cams, pg_dsn):
    a, b = (seed(pg_dsn, "add", who=w, xy=around(cams[1], 60 + d, 0))[1]
            for w, d in (("ana", 0), ("bob", 3)))  # fmt: skip
    ok(post(client, "merge", {"keep": a, "drop": b}))
    return b


OFF = (deleted, asked_as_wrong, said_gone, before_the_team_page, add_undone, merged_then_deleted,
       merged_twice_then_asked_for, dropped_by_a_merge)  # fmt: skip


def shown(client, cams_) -> list[str]:
    """Those of these cameras anyone sees on the map or opens."""
    at = {c: sheet(client, c).status_code for c in cams_}
    return [c for c, code in at.items() if code == 200]


def rows(pg_dsn) -> list[tuple]:
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute(
            "SELECT c.uuid::text, c.camera_id, a.pseudonym, c.status, c.received_on::text"
            " FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id"
            " ORDER BY c.uuid").fetchall()  # fmt: skip


def every_way_back(client, pg_dsn):
    """Each thing the site lets someone do that could show a camera again, without the
    question: (what, do it). Read as they go: each finds what the one before left."""
    for uid, _, who, _, _ in rows(pg_dsn):
        for step in ("withdraw", "undo", "restore"):
            yield f"{who} {step}", lambda s=step, u=uid, w=who: client.post(
                f"/api/contributions/{s}", json={"uuid": u}, headers=headers(w))  # fmt: skip
        for step in ("undo", "restore"):
            yield f"the team {step}", lambda s=step, u=uid: post(client, s, {"uuids": [u]})
    for action in ("undo", "restore"):
        for e in journal(client)["entries"]:
            if e["type"] == "group":
                yield f"the group {action}", lambda e=e, a=action: post(
                    client, "group", {"key": e["key"], "action": a, "seen": e["seen"]})  # fmt: skip
    for camera in {r[1] for r in rows(pg_dsn)}:
        yield "keep", lambda c=camera: post(client, "removal", {"camera": c, "decision": "keep"})
        yield "wrong", lambda c=camera: post(client, "delete", {"cameras": [c]})
    for who in ("ana", "bob", "carla"):
        for body in ({"day": None}, {"day": rows(pg_dsn)[0][4]}):
            yield f"{who} swept", lambda b=body, w=who: post(
                client, "sweep", {"account": sessions.account_id(w), "seen": "9999.9999.99.99",
                                  **b}, "rev")  # fmt: skip
    # Reversed one by one, the latest first, those just made included.
    for seq in [ln[0] for ln in reversed(log(pg_dsn))]:
        yield f"t{seq} reversed", lambda s=seq: post(client, "reverse", {"seqs": [s]}, "rev")


@pytest.mark.parametrize("off", OFF, ids=lambda f: f.__name__)
def test_nothing_brings_it_back_without_the_question(off, client, cams, pg_dsn):
    cam = off(client, cams, pg_dsn)
    # It may be said, though the camera was already off the map, and by whichever way.
    assert ok(why(client, cam, ASKED)) == {"cameras": [cam], "why": ASKED}
    listed = on_the_list(pg_dsn)
    assert listed[cam] == ASKED and set(listed.values()) == {ASKED}
    done = set()
    for what, go in every_way_back(client, pg_dsn):
        r = go()
        assert r.status_code < 500, (what, r.text)
        if r.status_code == 200:
            done.add(what)
        assert shown(client, listed) == [], what
        assert on_the_list(pg_dsn).items() >= listed.items(), what
    assert {"ana swept", "bob swept", "the team restore"} <= done  # they did run
    assert any("reversed" in what for what in done)


@pytest.mark.parametrize("off", [f for f in OFF if f is not dropped_by_a_merge],
                         ids=lambda f: f.__name__)  # fmt: skip
def test_the_question_answered_brings_it_back(off, client, cams, pg_dsn, next_build):
    """From the line that took it off, on the list or on its sheet; and the build after."""
    cam = off(client, cams, pg_dsn)
    ok(why(client, cam, ASKED))
    [line] = [e for e in journal(client, "team")["entries"]
              if e.get("camera") == cam and e["action"] in ("hide", "removal")]  # fmt: skip
    assert (line["why"], line["undoable"], line["may_say"]) == (ASKED, True, True)
    assert opened(client, line["key"])["why"] == ASKED
    seqs = {"seqs": line["seqs"]}
    assert post(client, "reverse", seqs).json() == {"error": "asked"}
    done = ok(post(client, "reverse", {**seqs, "asked": True}))
    assert cam not in on_the_list(pg_dsn)
    if off is add_undone:  # nothing to show: « rétablir » its add is another gesture
        assert done["add_undone"] == 1
        uid = next(u for u, c, *_ in rows(pg_dsn) if c == cam)
        ok(post(client, "restore", {"uuids": [uid]}))
    assert shown(client, [cam]) == [cam]
    assert cam in next_build() or cam.startswith("c")
    assert sheet(client, cam).status_code == 200


def test_a_merge_undone_asks_for_the_one_it_dropped(client, cams, pg_dsn):
    """« Remettre » of the kept one leaves the other off: it has its own question, with the
    merge's line."""
    a = merged_then_deleted(client, cams, pg_dsn)
    ok(why(client, a, ASKED))
    [b] = set(on_the_list(pg_dsn)) - {a}
    team = {e["action"]: e for e in journal(client, "team")["entries"]}
    assert (team["merge"]["why"], team["merge"]["undoable"]) == (ASKED, True)
    ok(post(client, "reverse", {"seqs": team["hide"]["seqs"], "asked": True}))
    assert (shown(client, [a, b]), on_the_list(pg_dsn)) == ([a], {b: ASKED})
    undo = {"seqs": team["merge"]["seqs"]}
    assert post(client, "reverse", undo).json() == {"error": "asked"}
    ok(post(client, "reverse", {**undo, "asked": True}))
    assert shown(client, [a, b]) == [a, b] and on_the_list(pg_dsn) == {}


def test_said_of_the_one_a_merge_dropped_the_one_it_kept_asks_too(client, cams, pg_dsn):
    """The same camera, whichever of the two someone names: a chain of merges, its last one
    deleted, and any of them said."""
    a, b, c = (seed(pg_dsn, "add", who=w, xy=around(cams[1], 60 + d, 0))[1]
               for w, d in (("ana", 0), ("bob", 2), ("carla", 4)))  # fmt: skip
    ok(post(client, "merge", {"keep": b, "drop": c}))
    ok(post(client, "merge", {"keep": a, "drop": b}))
    # While the one kept is on the map, it stays there: that one is to be deleted.
    ok(why(client, c, ASKED))
    assert on_the_list(pg_dsn) == {b: ASKED, c: ASKED} and shown(client, [a]) == [a]
    ok(why(client, c, WRONG))
    line = {"seqs": [int(ok(delete(client, a))["gestures"][0][1:])]}
    ok(why(client, c, ASKED))
    assert on_the_list(pg_dsn) == dict.fromkeys((a, b, c), ASKED)
    assert post(client, "reverse", line).json() == {"error": "asked"}
    ok(why(client, b, WRONG))
    assert on_the_list(pg_dsn) == dict.fromkeys((a, b, c), WRONG)


def test_said_by_mistake_the_reason_goes_back(client, cams, pg_dsn):
    for cam, payload in ((cams[0], REQUEST), (cams[1], {})):
        asked_for(pg_dsn, cam, payload=payload)
        granted(client, cam)
        ok(why(client, cam, ASKED))
        ok(why(client, cam, WRONG))
        assert on_the_list(pg_dsn)[cid(cam)] == WRONG
        [line] = [e for e in journal(client, "team")["entries"] if e["camera"] == cid(cam)]
        assert (line["action"], line["why"], line["undoable"]) == ("removal", WRONG, True)
        ok(post(client, "reverse", {"seqs": line["seqs"]}))  # one click, as before
        assert shown(client, [cid(cam)]) == [cid(cam)]


def test_the_older_way_and_the_server_take_the_merged_ones_too(client, cams, pg_dsn):
    pairs = []
    for x in (60, 120):
        a, b = (seed(pg_dsn, "add", who=w, xy=around(cams[1], x + d, 0))[1]
                for w, d in (("ana", 0), ("bob", 3)))  # fmt: skip
        ok(post(client, "merge", {"keep": a, "drop": b}))
        pairs.append((a, b))
    ok(client.post("/api/review/hidden", json={"camera": pairs[0][0], "hide": True},
                   headers=headers("rev")))  # fmt: skip
    hidden.main(["--dsn", pg_dsn, "add", pairs[1][0]])
    assert on_the_list(pg_dsn) == dict.fromkeys([c for p in pairs for c in p], ASKED)


def test_shown_again_by_the_older_way_a_granted_request_waits_again(client, cams, pg_dsn):
    asked_for(pg_dsn, cams[0])
    granted(client, cams[0])
    ok(why(client, cams[0], ASKED))
    ok(client.post("/api/review/hidden", json={"camera": cid(cams[0]), "hide": False},
                   headers=headers("rev")))  # fmt: skip
    assert shown(client, [cid(cams[0])]) == [cid(cams[0])]


def test_one_door_out_of_the_list():
    """No other code takes a camera off the hidden list."""
    api = Path(hidden.__file__).parent
    found = {p.name: len(re.findall(r"DELETE\s+FROM\s+hidden_cameras", p.read_text()))
             for p in api.glob("*.py")}  # fmt: skip
    assert {p: n for p, n in found.items() if n} == {"hidden.py": 1}


# --- what who had asked for its deletion learns --------------------------------------------------


def test_who_had_asked_is_answered_alike_for_either_reason(client, cams, pg_dsn, small_board):
    """Her request granted, she takes it back: decided already, whatever the team's reason; and
    all she and anyone reads is the same."""
    uid = asked_for(pg_dsn, cams[0])
    granted(client, cams[0])
    ok(why(client, cams[0], ASKED))
    at_ = (cams[0].x, cams[0].y)

    def told():
        out = [client.post(f"/api/contributions/{step}", json={"uuid": uid}, headers=headers())
               for step in ("withdraw", "undo", "restore")]  # fmt: skip
        return [(r.status_code, r.json()) for r in out], everyone_sees(client, pg_dsn, cams[0], at_)

    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        sessions.account_id("bob", conn=conn)
        conn.execute("UPDATE accounts SET public = true WHERE pseudonym = 'bob'")
    asked = told()
    assert asked[0] == [(409, {"error": "not_pending"}), (409, {"error": "not_published"}),
                        (409, {"error": "not_undone_by_you"})]  # fmt: skip
    ok(why(client, cams[0], WRONG))
    assert told() == asked
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET public = false WHERE pseudonym = 'bob'")


@pytest.mark.parametrize("payload", (REQUEST, {}), ids=("wrong", "gone"))
def test_the_public_history_no_longer_says_who_asked(client, cams, pg_dsn, payload):
    """Neither while it is off the map, nor once it is back."""
    asked_for(pg_dsn, cams[0], payload=payload)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET history_pseudonym = true WHERE pseudonym = 'ana'")

    def said() -> str:
        return client.get("/api/camera/history", params={"camera": cid(cams[0])}).text

    try:
        seqs = {"seqs": [int(granted(client, cams[0])["gesture"][1:])]}
        for reason in (None, ASKED, WRONG, ASKED):
            if reason:
                ok(why(client, cams[0], reason))
            assert ok(client.get("/api/camera/history",
                                 params={"camera": cid(cams[0])}))["history"] == []  # fmt: skip
        ok(post(client, "reverse", {**seqs, "asked": True}))
        assert '"removed"' in said() and '"ana"' not in said()
        assert '"ana"' not in sheet(client, cams[0]).text
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE accounts SET history_pseudonym = false WHERE pseudonym = 'ana'")


def test_ones_own_file_says_neither_the_camera_nor_the_reason(client, cams, pg_dsn):
    """Who left the team keeps no trace of which camera someone asked to take off."""
    ok(delete(client, cams[0]))
    ok(why(client, cams[0], ASKED))
    asked_for(pg_dsn, cams[1])
    granted(client, cams[1])
    ok(why(client, cams[1], ASKED))
    mine = client.get("/api/me/export", headers=headers("rvw"))
    lines = {ln["action"]: ln for ln in ok(mine)["journal"]}
    assert {"hide", "why", "removal"} <= set(lines)
    for action in ("hide", "why", "removal"):
        assert set(lines[action]) == {"seq", "day", "actor", "action"}
    for word in (cid(cams[0]), cid(cams[1]), '"asked"', '"wrong"'):
        assert word not in mine.text


# --- what was listed before migration 038 -------------------------------------------------------

SUIVI = "('rvw', 'hide', '{c}', '{{\"known\": true, \"suivi\": true}}')"
OLDER = "('rev', 'hide', '{c}', '{{\"known\": true}}')"
SHOWN = "('rev', 'unhide', '{c}', '{{\"known\": true}}')"
REVERSED = (
    "('rvw', 'reverse', NULL, jsonb_build_object('of', jsonb_build_array("
    "(SELECT max(seq) FROM admin_log WHERE target = '{c}'))))"
)
PASTS = {
    "n1": ([], ASKED),  # by hand on the server
    "n2": ([OLDER], ASKED),
    "n3": ([SUIVI], WRONG),
    "n4": ([OLDER, SHOWN, SUIVI], WRONG),
    "n5": ([SUIVI, REVERSED, SUIVI], WRONG),
    "n6": ([SUIVI, REVERSED, OLDER], ASKED),
    "n7": ([SUIVI, REVERSED], ASKED),  # then by hand on the server
    "n8": ([SUIVI, SHOWN], ASKED),  # shown again by « Retraits », then by hand on the server
    # Asked for by the older way after the team had deleted it: that wrote nothing at all, so
    # this past reads as n3's. The list is read again by hand the day of the migration.
    "n9": ([SUIVI], WRONG),
}


def test_038_reads_what_was_listed_before_it(pg_dsn):
    """In doubt, `asked`: `wrong` only for what the team page deleted, and nothing undid since."""
    other = at(pg_dsn, "asked_038", "037")
    for cam, (lines, _) in PASTS.items():
        sql(other, f"INSERT INTO hidden_cameras (camera_id) VALUES ('{cam}')")
        for line in lines:
            sql(other, "INSERT INTO admin_log (actor, action, target, detail) VALUES "
                       + line.format(c=cam))  # fmt: skip
    migrate_one(other, "038_hidden_why")
    assert dict(sql(other, "SELECT camera_id, why FROM hidden_cameras")) == {
        cam: reason for cam, (_, reason) in PASTS.items()}  # fmt: skip
    # An API of before, back on this schema, says no reason: in doubt too.
    sql(other, "SET ROLE preview_api; INSERT INTO hidden_cameras (camera_id) VALUES ('n10')")
    assert sql(other, "SELECT why FROM hidden_cameras WHERE camera_id = 'n10'") == [[ASKED]]
    # The API's role: the reason, and nothing else of the line.
    as_api = "SET ROLE preview_api; UPDATE hidden_cameras SET {} WHERE false"
    sql(other, as_api.format("why = 'wrong'"))
    for refused in ("added_on = current_date", "applied_build = 'b'", "camera_id = 'n5'"):
        with pytest.raises(subprocess.CalledProcessError):
            sql(other, as_api.format(refused))


def test_the_page_reads_the_list_s_reason_not_the_journal_s(client, cams, pg_dsn):
    """They differ once the server's command has said it: nothing is journalled there."""
    ok(delete(client, cams[0]))
    hidden.main(["--dsn", pg_dsn, "add", cid(cams[0])])
    assert log(pg_dsn, "why") == []
    [line] = [e for e in journal(client, "team")["entries"] if e.get("camera") == cid(cams[0])]
    assert line["why"] == opened(client, line["key"])["why"] == ASKED
    assert post(client, "reverse", {"seqs": line["seqs"]}).json() == {"error": "asked"}
