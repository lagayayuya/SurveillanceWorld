"""The journal's lines from before the review ended (2026-12-26), written as that code wrote
them, opened and reversed today: each is put back right, or is not reversible and says so.
Never does a row wait where no one sees it: only a deletion request and a name have a place in
« à trancher ». Fictitious accounts."""

import psycopg
import pytest
from sessions import account_id, headers
from test_game_api import write_tables  # noqa: F401 — a fixture of `client`

# Rows written by the owner, on the living layer.
from test_suivi import (  # noqa: F401
    acc,
    around,
    build_id,
    cams,
    client,
    effective,
    fresh,
    items,
    log,
    ok,
    post,
    seed,
    statuses,
)

from lacarte.api import app as api
from lacarte.api import game, lifecycle

WAITING = (
    f"SELECT c.uuid::text, c.camera_id, c.kind FROM contributions c WHERE c.status = 'pending'"
    f" OR (c.status = 'undone' AND coalesce({game.written.LAST_WAITS}, false))"
)


class Reviewer:
    def __init__(self, conn) -> None:
        self.id, self.pseudonym = account_id("rvw", conn=conn), "rvw"


def queue(rows, to):
    """« Ancienne file » and its removals, as that code decided them: the pending rows
    `published` or `rejected`, one line of the journal each."""
    with api.pool.connection() as conn, conn.transaction():
        who = Reviewer(conn)
        found = conn.execute("SELECT uuid::text, camera_id, kind FROM contributions"
                             " WHERE uuid = ANY(%s::uuid[])", (rows,)).fetchall()  # fmt: skip
        done = lifecycle.decide_pending(conn, who.id, found, to)
        assert sorted(done) == sorted(rows)
        api.journal_decisions(conn, who, "publish" if to == "published" else "refuse",
                              dict.fromkeys(done, "pending"), to)  # fmt: skip


def line(action, detail, account=None):
    with api.pool.connection() as conn, conn.transaction():
        api.journal(conn, Reviewer(conn), action, account=account, detail=detail)


def team(client):  # noqa: F811
    r = client.get("/api/review/suivi/changes", params={"what": "team"}, headers=headers("rvw"))
    return ok(r)["entries"]


def unseen(client, pg_dsn):  # noqa: F811
    """What waits and « à trancher » does not hold."""
    with psycopg.connect(pg_dsn) as conn:
        rows = conn.execute(WAITING).fetchall()
    asked = {i["camera"] for i in items(client, "removal")}
    names = {i["uuid"] for i in items(client, "name")}
    return [r for r in rows if not (r[2] == "name" and r[0] in names)
            and not (r[2] == "verify" and r[1] in asked)]  # fmt: skip


@pytest.mark.parametrize("to", ["published", "rejected"])
@pytest.mark.parametrize("kind", ["shape", "add", "verify"])
def test_a_decision_of_the_old_queue_is_read_and_not_reversed(client, cams, pg_dsn, kind, to):  # noqa: F811
    cam, answer = cams[0], {"shape": "dome", "verify": "present"}.get(kind)
    if kind == "add":
        uid, where = seed(pg_dsn, "add", who="ana", status="pending", xy=around(cam, 40, 0))
    else:
        uid, where = seed(pg_dsn, kind, cam, status="pending", answer=answer), cam.camera_id
    queue([uid], to)
    before = effective(pg_dsn, where)
    [e] = team(client)
    assert e["action"] == ("publish" if to == "published" else "refuse")
    assert e["undoable"] is False and e["reversed"] is False
    sheet = ok(client.get("/api/review/suivi/change", params={"key": e["key"].split("-")[0]},
                          headers=headers("rvw")))  # fmt: skip
    assert sheet["undoable"] is False
    r = post(client, "reverse", {"seqs": e["seqs"]})
    assert (r.status_code, r.json()["error"]) == (409, "not_reversible")
    assert statuses(pg_dsn, [uid]) == {uid: to}
    assert effective(pg_dsn, where) == before
    if to == "published":  # it is undone as any change is, and comes back
        ok(post(client, "undo", {"uuids": [uid]}))
        ok(post(client, "restore", {"uuids": [uid]}))
        assert effective(pg_dsn, where) == before
    assert unseen(client, pg_dsn) == []


@pytest.mark.parametrize("to", ["published", "rejected"])
def test_a_deletion_request_goes_back_to_decide(client, cams, pg_dsn, to):  # noqa: F811
    cam = cams[0]
    before = effective(pg_dsn, cam.camera_id)
    queue([seed(pg_dsn, "verify", cam, status="pending", answer="not_found")], to)
    assert items(client, "removal") == []
    [e] = team(client)
    assert e["undoable"] is True
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    [i] = items(client, "removal")
    assert i["camera"] == cam.camera_id and effective(pg_dsn, cam.camera_id) == before
    assert unseen(client, pg_dsn) == []


@pytest.mark.parametrize("decision", ["keep", "refuse"])
def test_a_name_goes_back_to_decide(client, cams, pg_dsn, decision):  # noqa: F811
    uid = seed(pg_dsn, "name", cams[0], answer="Jean Dupont")
    ok(post(client, "name", {"uuid": uid, "decision": "refuse"}))
    if decision == "keep":  # one that waits, kept
        ok(post(client, "reverse", {"seqs": team(client)[0]["seqs"]}))
        ok(post(client, "name", {"uuid": uid, "decision": "keep"}))
    e = next(e for e in team(client) if e["action"] == "name" and not e["reversed"])
    assert e["undoable"] is True
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert [i["uuid"] for i in items(client, "name")] == [uid]
    assert unseen(client, pg_dsn) == []


def test_one_day_of_both_is_two_lines(client, cams, pg_dsn):  # noqa: F811
    shape = seed(pg_dsn, "shape", cams[0], status="pending", answer="dome")
    asked = seed(pg_dsn, "verify", cams[1], status="pending", answer="not_found")
    queue([shape], "published")
    queue([asked], "published")
    by = {e["undoable"]: e for e in team(client)}
    assert set(by) == {True, False}
    # Both asked together: refused whole, nothing half done.
    r = post(client, "reverse", {"seqs": by[True]["seqs"] + by[False]["seqs"]})
    assert (r.status_code, r.json()["error"]) == (409, "not_reversible")
    ok(post(client, "reverse", {"seqs": by[True]["seqs"]}))
    assert statuses(pg_dsn, [shape]) == {shape: "published"}
    assert [i["camera"] for i in items(client, "removal")] == [cams[1].camera_id]


def test_an_old_merge_comes_back_and_leaves_what_it_refused(client, cams, pg_dsn):  # noqa: F811
    """Its line had no `carried`; the pending rows it refused were the old queue's too."""
    add, cam = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 3, 0))
    shape = seed(pg_dsn, "shape", cam, who="bob", answer="dome")
    old = seed(pg_dsn, "height", cam, who="bob", status="pending", answer="upper")
    asked = seed(pg_dsn, "verify", cam, who="cara", status="pending", answer="not_found")
    before = effective(pg_dsn, cam)
    with api.pool.connection() as conn, conn.transaction():
        who = Reviewer(conn)
        undone = sorted(lifecycle.undo(conn, who.id, [add, shape], "alert"))
        rows = [(old, cam, "height"), (asked, cam, "verify")]
        refused = lifecycle.decide_pending(conn, who.id, rows, "rejected")
        api.journal(conn, who, "merge", detail={
            "camera": cams[0].camera_id, "kept": cams[0].camera_id, "dropped": cam,
            "undone": undone, "refused": refused})  # fmt: skip
    [e] = team(client)
    assert e["undoable"] is True
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert effective(pg_dsn, cam) == before
    assert statuses(pg_dsn, [old, asked]) == {old: "rejected", asked: "pending"}
    assert unseen(client, pg_dsn) == []


@pytest.mark.parametrize("action", ["sweep", "settle", "revert"])
def test_what_an_old_gesture_undid_is_published_again(client, cams, pg_dsn, action):  # noqa: F811
    cam = cams[0]
    uids = [seed(pg_dsn, "shape", cam, who="ana", answer="dome"),
            seed(pg_dsn, "height", cam, who="ana", answer="upper")]  # fmt: skip
    before = effective(pg_dsn, cam.camera_id)
    with api.pool.connection() as conn, conn.transaction():
        who = Reviewer(conn)
        why = {"sweep": "account_sweep", "settle": "alert"}.get(action, "team")
        done = sorted(lifecycle.undo(conn, who.id, uids, why))
        if action == "revert":
            api.journal_decisions(conn, who, "revert", dict.fromkeys(done, "published"), "undone")
        elif action == "sweep":
            api.journal(conn, who, "sweep", account=acc("ana"), name="ana", detail={
                "day": "2026-12-20", "undone": done, "kept": 0})  # fmt: skip
        else:
            api.journal(conn, who, "settle", detail={"camera": cam.camera_id, "line": "shape",
                                                     "kept": uids[1], "undone": done})  # fmt: skip
    [e] = team(client)
    assert e["undoable"] is True
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert effective(pg_dsn, cam.camera_id) == before
    assert unseen(client, pg_dsn) == []


def test_an_old_restore_is_undone_again(client, cams, pg_dsn):  # noqa: F811
    uid = seed(pg_dsn, "shape", cams[0], answer="dome")
    with api.pool.connection() as conn, conn.transaction():
        who = Reviewer(conn)
        lifecycle.undo(conn, who.id, [uid], "team")
        lifecycle.restore(conn, who.id, [uid], by_team=True)
        api.journal_decisions(conn, who, "restore", {uid: "undone"}, "published")
    [e] = team(client)
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert statuses(pg_dsn, [uid]) == {uid: "undone"}
    assert unseen(client, pg_dsn) == []


@pytest.mark.parametrize("action, target, detail", [
    ("decide", True, {"from": "pending", "to": "validated"}),
    ("undo", True, {"from": "validated", "to": "pending"}),
    ("on_site", True, {"from": "pending", "to": "validated"}),
    ("role", False, {"from": "contributor", "to": "reviewer"}),
    ("suspend", False, {"rejected": 3}),
    ("setting", False, {"value": True}),
    ("reverse", False, {"of": [1]}),
])  # fmt: skip
def test_the_lines_of_the_first_review_are_only_read(client, cams, pg_dsn, action, target, detail):  # noqa: F811
    uid = seed(pg_dsn, "shape", cams[0], answer="dome")
    with api.pool.connection() as conn, conn.transaction():
        api.journal(conn, Reviewer(conn), action, target=uid if target else None, detail=detail)
    [e] = team(client)
    assert e["undoable"] is False
    r = post(client, "reverse", {"seqs": e["seqs"]})
    assert (r.status_code, r.json()["error"]) == (409, "not_reversible")
    assert statuses(pg_dsn, [uid]) == {uid: "published"}


def test_what_the_old_code_left_waiting_unseen_can_be_put_back(client, cams, pg_dsn):  # noqa: F811
    """« Défaire » a « publier » undid the change and put it to decide, where no list showed
    it: it is an undone change, that the team or its author publishes again."""
    cam = cams[0]
    uid = seed(pg_dsn, "shape", cam, who="ana", answer="dome")
    before = effective(pg_dsn, cam.camera_id)
    with api.pool.connection() as conn, conn.transaction():
        lifecycle.undo(conn, account_id("rvw", conn=conn), [uid], "team")
        lifecycle.events(conn, [uid], "undo", False, "alert")
    assert effective(pg_dsn, cam.camera_id) != before
    ok(post(client, "restore", {"uuids": [uid]}))
    assert effective(pg_dsn, cam.camera_id) == before
