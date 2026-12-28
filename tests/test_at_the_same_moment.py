"""Two gestures on the same cameras at the very same moment (lacarte.api.lifecycle.lock): one
follows the other, whoever came first, and both answer. The two are made to meet: the first is
held at a chosen point of its own, the second sent then, and the first let go once the second
waits for a lock, or has answered."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import threading
import time

import psycopg
import pytest
import sessions
from sessions import headers
from test_asked_back import asked_for, granted
from test_four_cases import ASKED, WRONG, on_the_list, why
from test_lifecycle_api import send
from test_suivi import TODAY, build_id, cams, client, fresh, log, ok, post, seed
from test_suivi_delete import cid, delete, nothing_hidden, sheet

from lacarte.api import app as api
from lacarte.api import hidden, lifecycle, moves
from lacarte_jeu import rules


def meet(dsn, first, held, second, monkeypatch) -> tuple:
    """What `first` and `second` answer, met as the module says; `held`: (module, function)."""
    module, name = held
    real, calls, said = getattr(module, name), [], {}
    there, free = threading.Event(), threading.Event()

    def hold(*args, **kw):
        calls.append(name)
        if len(calls) == 1:
            there.set()
            free.wait(60)
        return real(*args, **kw)

    monkeypatch.setattr(module, name, hold)
    one = threading.Thread(target=lambda: said.update(first=first()))
    two = threading.Thread(target=lambda: said.update(second=second()))
    one.start()
    try:
        assert there.wait(60), said
        two.start()
        with psycopg.connect(dsn, autocommit=True) as conn:
            until = time.monotonic() + 60
            while two.is_alive() and not conn.execute(
                "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database()"
                " AND wait_event_type = 'Lock')").fetchone()[0]:  # fmt: skip
                assert time.monotonic() < until
                time.sleep(0.01)
    finally:
        free.set()
        for t in (one, two):
            if t.ident is not None:
                t.join(60)
    assert set(said) == {"first", "second"}, "one of them raised"
    return tuple((r.status_code, r.json().get("error")) for r in (said["first"], said["second"]))


def by_the_older_way(client, cam):
    return lambda: sessions.proved(client, "POST", "/api/review/hidden", "rev",
                                   json={"camera": cid(cam), "hide": False})  # fmt: skip


@pytest.mark.parametrize("older_first", (True, False))
def test_a_camera_put_back_by_two_at_once(client, cams, pg_dsn, monkeypatch, older_first):
    """« Retraits » and « défaire » of its deletion request granted: the second finds it done."""
    asked_for(pg_dsn, cams[0])
    seqs = [int(granted(client, cams[0])["gesture"][1:])]
    ok(why(client, cams[0], ASKED))
    older = by_the_older_way(client, cams[0])
    undo = lambda: post(client, "reverse", {"seqs": seqs, "asked": True}, "rev")  # noqa: E731
    if older_first:
        got = meet(pg_dsn, older, (moves, "do"), undo, monkeypatch)
        assert got == ((200, None), (409, "nothing"))
    else:
        got = meet(pg_dsn, undo, (hidden, "put_back"), older, monkeypatch)
        assert got == ((200, None), (404, "not_hidden"))
    assert on_the_list(pg_dsn) == {} and ok(sheet(client, cams[0]))


def two_cameras(cams) -> tuple[str, str]:
    """In the order they are locked."""
    return tuple(sorted(cid(c) for c in cams[:2]))


def test_several_gestures_undone_lock_their_cameras_at_once(client, cams, pg_dsn, monkeypatch):
    """The deletion of one and a change undone on another, while someone deletes both."""
    a, b = two_cameras(cams)
    uid = seed(pg_dsn, "shape", a, answer="dome")
    ok(post(client, "undo", {"uuids": [uid]}))
    deletion = int(ok(delete(client, b))["gestures"][0][1:])
    seqs = [ln[0] for ln in log(pg_dsn, "revert")] + [deletion]
    got = meet(pg_dsn, lambda: post(client, "reverse", {"seqs": seqs}), (moves, "do"),
               lambda: post(client, "why", {"cameras": [b, a], "why": WRONG}),
               monkeypatch)  # fmt: skip
    assert got == ((200, None), (409, "on_map"))


def test_an_account_swept_locks_its_cameras_at_once(client, cams, pg_dsn, monkeypatch):
    """Its changes undone on one, its requests refused on another, while someone deletes both."""
    a, b = two_cameras(cams)
    seed(pg_dsn, "shape", b, who="bob", answer="dome")
    asked_for(pg_dsn, a, who="bob")
    bob = {"account": sessions.account_id("bob"), "day": TODAY.isoformat()}
    got = meet(pg_dsn, lambda: post(client, "sweep", bob), (lifecycle, "decide_pending"),
               lambda: post(client, "delete", {"cameras": [a, b]}), monkeypatch)  # fmt: skip
    assert got == ((200, None), (200, None))


def test_the_day_s_cap_holds_when_requests_leave_together(client, cams, build_id, pg_dsn,
                                                          monkeypatch):  # fmt: skip
    """Two at the last place of the day, each on its camera: one goes through."""
    ours = rules.game()
    held = {**ours, "removal_requests": {**ours["removal_requests"], "per_day": 1}}
    monkeypatch.setattr(rules, "game", lambda: held)
    got = meet(pg_dsn, lambda: send(client, cams[0], build_id, "remove")[1], (lifecycle, "receipt"),
               lambda: send(client, cams[1], build_id, "remove")[1], monkeypatch)  # fmt: skip
    assert got == ((200, None), (429, "removals"))
