"""An account deleted at the very moment the team acts on what it sent (lifecycle.account_goes): one
follows the other, whoever came first, and both answer. The two are made to meet: the gesture is
held at a chosen point of its own, the deletion sent then, and the gesture let go once the
deletion waits for a lock, or has answered. On the API's own role (production's grants).
Fictitious accounts."""

import re
import threading
import time
from pathlib import Path

import psycopg
import pytest
import sessions
from sessions import headers
from test_names_withdrawn import TODAY, fresh, go, world  # noqa: F401 — fixtures
from test_suivi import shown_now
from test_suivi_merge import added, rows

from lacarte.api import accounts, auth, changes, lifecycle, suivi
from lacarte.api import app as api

GONE = "partie"  # the account deleted
PASSWORD = "a-test-password-not-a-secret"


@pytest.fixture(scope="module")
def password_hash():
    return auth.hash_password(PASSWORD)


@pytest.fixture
def partie(go, password_hash):  # noqa: F811
    """Her account, with a password: its id."""
    sessions.forget()
    aid = sessions.account_id(GONE)
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET password_hash = %s WHERE id = %s", (password_hash, aid))
        conn.execute("DELETE FROM suivi_looked")
    yield aid
    sessions.forget()


# --- the deletion's three doors ---------------------------------------------------------------


def by_herself(go, aid, _):  # noqa: F811
    return go.c.post("/api/me/delete", json={"password": PASSWORD}, headers=headers(GONE))


def by_an_administrator(go, aid, _):  # noqa: F811
    return sessions.proved(go.c, "POST", "/api/review/account/delete",
                           json={"id": aid, "pseudonym": GONE})  # fmt: skip


def by_the_command(go, aid, monkeypatch):  # noqa: F811
    monkeypatch.setattr("builtins.input", lambda _: GONE)
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        accounts.delete(conn, GONE)


# --- the team's gestures on what she sent -----------------------------------------------------
# Each: what is there before, then (the gesture, where it is held: module, function, which call).


def an_undo(go, aid):  # noqa: F811
    """Its row changed, its line of the journal not written yet: it names her account."""
    uid, _ = go.send(GONE, kind="shape", camera=go.cams[0].camera_id, answer="bullet")
    return ("undo", {"uuids": [uid]}), (api, "journal_decisions", 1)


def a_merge(go, aid):  # noqa: F811
    """Two of her rows, changed one after the other; the deletion comes to them the other way."""
    _, keep = added(go, 40, 40, "pixel")
    _, drop = added(go, 42, 40, "pixel")
    go.send(GONE, kind="verify", camera=drop, answer="not_found")
    go.send(GONE, kind="shape", camera=drop, answer="bullet")
    return ("merge", {"keep": keep, "drop": drop}), (lifecycle, "decide_pending", 1)


def a_sweep(go, aid):  # noqa: F811
    """Her account read, nothing of hers changed yet."""
    go.send(GONE, kind="shape", camera=go.cams[0].camera_id, answer="bullet")
    return ("sweep", {"account": aid, "day": TODAY}), (suivi, "as_seen", 1)


def a_limit(go, aid):  # noqa: F811
    return ("limit", {"account": aid, "per_day": 5}), (suivi, "limiting", 1)


def lines_opened(go, aid):  # noqa: F811
    """Two lines of hers opened, the first for the second time."""
    keys = []
    for cam in sorted(go.cams[:2], key=lambda c: c.camera_id):
        go.send(GONE, kind="shape", camera=cam.camera_id, answer="bullet")
        keys.append(f"change:{aid}:{cam.camera_id}:{TODAY}")
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE suivi_marks SET published = 0")
        changes.looked(conn, sessions.account_id("rvw"), [(keys[0], 10**9)])
    lines = [{"key": k, "number": 10**9} for k in keys]
    # Read twice by the route itself, then each as it is written.
    return ("seen", {"lines": lines}), (changes, "read_key", 4)


def meet(go, gesture, held, deletion, monkeypatch):  # noqa: F811
    """The gesture's answer and the deletion's, met as the module says."""
    (path, body), (module, name, nth) = gesture, held
    body = shown_now(path, body)
    real, calls = getattr(module, name), []
    there, free = threading.Event(), threading.Event()

    def hold(*args, **kw):
        calls.append(name)
        if len(calls) == nth:
            there.set()
            free.wait(60)
        return real(*args, **kw)

    said = {}
    monkeypatch.setattr(module, name, hold)
    team = threading.Thread(target=lambda: said.update(team=sessions.proved(
        go.c, "POST", f"/api/review/suivi/{path}", "rvw", json=body)))  # fmt: skip
    gone = threading.Thread(target=lambda: said.update(gone=deletion()))
    team.start()
    try:
        assert there.wait(60), said
        gone.start()
        with psycopg.connect(go.dsn, autocommit=True) as conn:
            until = time.monotonic() + 60
            while gone.is_alive() and not conn.execute(
                "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database()"
                " AND wait_event_type = 'Lock')").fetchone()[0]:  # fmt: skip
                assert time.monotonic() < until
                time.sleep(0.01)
    finally:
        free.set()
        for request in (team, gone):
            if request.ident is not None:
                request.join(60)
    return said.get("team"), said


@pytest.mark.parametrize("door", [by_herself, by_an_administrator, by_the_command])
@pytest.mark.parametrize("gesture", [an_undo, a_merge, a_sweep, a_limit, lines_opened])
def test_an_account_goes_while_the_team_acts(go, partie, gesture, door, monkeypatch):  # noqa: F811
    go.watched()  # the reviewer's own mark is written
    asked, held = gesture(go, partie)
    before = rows(go, "SELECT count(*) FROM contributions")
    team, said = meet(go, asked, held, lambda: door(go, partie, monkeypatch), monkeypatch)
    assert team is not None and team.status_code == 200, team and team.text
    assert "gone" in said, "the deletion raised"
    if door is not by_the_command:
        assert (said["gone"].status_code, said["gone"].content) == (204, b"")
    # The account and what is its own are gone; what it sent stays, once each, without author.
    assert rows(go, "SELECT count(*) FROM accounts WHERE id = %s", partie) == [(0,)]
    assert rows(go, "SELECT count(*) FROM sessions s LEFT JOIN accounts a ON a.id = s.account_id"
                    " WHERE a.id IS NULL") == [(0,)]  # fmt: skip
    copies = 1 if gesture is a_merge else 0  # what the camera kept took of the other
    assert rows(go, "SELECT count(*) FROM contributions") == [(before[0][0] + copies,)]
    sent = rows(go, "SELECT kind, status, author_id FROM contributions WHERE author_id IS DISTINCT"
                    " FROM %s ORDER BY kind, status", sessions.account_id("pixel"))  # fmt: skip
    assert sent == {
        an_undo: [("shape", "undone", None)],
        a_merge: [("shape", "published", None), ("shape", "undone", None),
                  ("verify", "rejected", None)],
        a_sweep: [("shape", "undone", None)],
        a_limit: [],
        lines_opened: [("shape", "published", None)] * 2,
    }[gesture]  # fmt: skip
    assert rows(go, "SELECT DISTINCT target_account FROM admin_log") in ([], [(None,)])


def test_a_gesture_on_an_account_that_goes_waits_and_finds_it_gone(go, partie, monkeypatch):  # noqa: F811
    """The deletion first: the sweep reads the account once it is over. Nothing is undone."""
    go.send(GONE, kind="shape", camera=go.cams[0].camera_id, answer="bullet")
    path, body = "sweep", {"account": partie, "day": TODAY}
    body = shown_now(path, body)
    said, real = [], api.last_admin
    sweep = threading.Thread(target=lambda: said.append(go.c.post(
        f"/api/review/suivi/{path}", json=body, headers=headers("rvw"))))  # fmt: skip

    def hold(conn, account_id):
        sweep.start()
        sweep.join(2)  # it waits
        return real(conn, account_id)

    monkeypatch.setattr(api, "last_admin", hold)
    assert by_herself(go, partie, None).status_code == 204
    sweep.join(60)
    assert [(r.status_code, r.json()) for r in said] == [(404, {"error": "unknown_account"})]
    assert rows(go, "SELECT status, author_id FROM contributions") == [("published", None)]


def test_a_cameras_lock_is_asked_for_through_one_door():
    """lifecycle.lock(), which keeps the accounts first: a camera locked otherwise, then an
    account waited for, would be the deadlock again."""
    here = Path(lifecycle.__file__).parent
    found = {
        p.name: n
        for p in sorted(here.glob("*.py"))
        if (n := len(re.findall(r"advisory_xact_lock\(hashtext\((?!')", p.read_text())))
    }
    assert found == {"lifecycle.py": 1}
