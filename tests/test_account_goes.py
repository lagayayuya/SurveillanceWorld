"""An account deleted at the very moment something else is done about it, or beside it
(lifecycle.account_goes): both answer, one after the other, and nobody else waits for a deletion
that waits. The two are made to meet: one is held at a chosen point of its own, the other sent
then, and the first let go once the other waits for it, or has answered. On the API's own role
(production's grants). Fictitious accounts."""

import re
import threading
import time
import uuid
from pathlib import Path

import psycopg
import pytest
import sessions
from sessions import headers
from test_names_withdrawn import TODAY, fresh, go, world  # noqa: F401 — fixtures
from test_suivi import around, shown_now
from test_suivi_merge import added, rows

from lacarte.api import accounts, auth, changes, game, lifecycle, live, suivi
from lacarte.api import app as api

GONE = "partie"  # the account deleted
PASSWORD = "a-test-password-not-a-secret"
LONG = 300.0  # a deletion's patience, s, where the test ends the wait itself


@pytest.fixture(scope="module")
def password_hash():
    return auth.hash_password(PASSWORD)


@pytest.fixture
def partie(go, password_hash):  # noqa: F811
    """Her account, with a password: its id."""
    sessions.forget()
    aid = sessions.account_id(GONE)
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET password_hash = %s, role = 'contributor' WHERE id = %s",
                     (password_hash, aid))  # fmt: skip
        conn.execute("DELETE FROM suivi_looked")
    yield aid
    sessions.forget()


@pytest.fixture(autouse=True)
def refused(monkeypatch):
    """Set when a deletion was told that gestures are under way."""
    seen, real = threading.Event(), lifecycle.account_goes

    def tried(conn):
        try:
            real(conn)
        except lifecycle.Busy:
            seen.set()
            raise

    monkeypatch.setattr(lifecycle, "account_goes", tried)
    return seen


def patience(monkeypatch, seconds):
    for module in (lifecycle, accounts):
        monkeypatch.setattr(module, "GOES_WITHIN_S", seconds)


class Sent(threading.Thread):
    """A request on its way: `answer`, or None as long as it has none (or raised)."""

    def __init__(self, send):
        super().__init__(daemon=True)
        self.send, self.answer = send, None
        self.start()

    def run(self):
        self.answer = self.send()

    def said(self):
        self.join(60)
        assert self.answer is not None, "no answer"
        return self.answer.status_code, self.answer.json() if self.answer.content else None


class Held:
    """Requests stopped as each enters `module.name` (`calls`: which of its calls), until the
    block ends."""

    def __init__(self, monkeypatch, module, name, *sends, calls=None):
        self.free, self.there = threading.Event(), threading.Semaphore(0)
        calls = calls or range(1, len(sends) + 1)
        real, made = getattr(module, name), []

        def hold(*args, **kw):
            made.append(name)
            if len(made) in calls:
                self.there.release()
                self.free.wait(120)
            return real(*args, **kw)

        monkeypatch.setattr(module, name, hold)
        self.sent = [Sent(s) for s in sends]

    def __enter__(self):
        for s in self.sent:
            assert self.there.acquire(timeout=60), s.answer
        return self.sent

    def __exit__(self, *_):
        self.free.set()
        for s in self.sent:
            s.join(60)


def met(go, other, refused):  # noqa: F811
    """`other` has been stopped by what is held, one way or another, or has answered."""
    until = time.monotonic() + 60
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        while other.is_alive() and not refused.is_set() and not conn.execute(
            "SELECT EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database()"
            " AND wait_event_type = 'Lock')").fetchone()[0]:  # fmt: skip
            assert time.monotonic() < until
            time.sleep(0.01)


def team(go, path, body, who="rvw"):  # noqa: F811
    body = shown_now(path, body)
    return lambda: sessions.proved(go.c, "POST", f"/api/review/suivi/{path}", who, json=body)


def an_add(go, who, dx):  # noqa: F811
    lon, lat = live.to_lonlat(*around(go.cams[0], dx, 40))
    return lambda: go.c.post("/api/contributions", headers=headers(who), json={
        "uuid": str(uuid.uuid4()), "build_id": go.build, "day": TODAY, "on_site": True,
        "kind": "add", "lon": lon, "lat": lat, "placement": "free"})  # fmt: skip


# --- the deletion's three doors ---------------------------------------------------------------


def by_herself(go, aid, _):  # noqa: F811
    return go.c.post("/api/me/delete", json={"password": PASSWORD}, headers=headers(GONE))


def by_an_administrator(go, aid, _):  # noqa: F811
    return sessions.proved(go.c, "POST", "/api/review/account/delete",
                           json={"id": aid, "pseudonym": GONE})  # fmt: skip


class Done:
    """The command's end, as an answer."""

    def __init__(self, status_code, content=b""):
        self.status_code, self.content = status_code, content


def by_the_command(go, aid, monkeypatch):  # noqa: F811
    monkeypatch.setattr("builtins.input", lambda _: GONE)
    try:
        with psycopg.connect(go.dsn, autocommit=True) as conn:
            accounts.delete(conn, GONE)
    except SystemExit as said:
        return Done(503, str(said).encode())
    return Done(204)


DOORS = pytest.mark.parametrize("door", [by_herself, by_an_administrator, by_the_command])


def gone(go, aid):  # noqa: F811
    return rows(go, "SELECT count(*) FROM accounts WHERE id = %s", aid) == [(0,)]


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


@DOORS
@pytest.mark.parametrize("gesture", [an_undo, a_merge, a_sweep, a_limit, lines_opened])
def test_an_account_goes_while_the_team_acts(go, partie, gesture, door, refused, monkeypatch):  # noqa: F811
    patience(monkeypatch, LONG)
    go.watched()  # the reviewer's own mark is written
    (path, body), (module, name, nth) = gesture(go, partie)
    before = rows(go, "SELECT count(*) FROM contributions")
    with Held(monkeypatch, module, name, team(go, path, body), calls=[nth]) as [acts]:
        goes = Sent(lambda: door(go, partie, monkeypatch))
        met(go, goes, refused)
    assert acts.said()[0] == 200, acts.answer.text
    assert goes.said() == (204, None)
    # The account and what is its own are gone; what it sent stays, once each, without author.
    assert gone(go, partie)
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
    sweep, real = [], lifecycle.account_goes
    send = team(go, "sweep", {"account": partie, "day": TODAY})

    def hold(conn):
        real(conn)
        sweep.append(Sent(send))
        sweep[0].join(2)
        assert sweep[0].is_alive()  # it waits

    monkeypatch.setattr(lifecycle, "account_goes", hold)
    assert by_herself(go, partie, None).status_code == 204
    assert sweep[0].said() == (404, {"error": "unknown_account"})
    assert rows(go, "SELECT status, author_id FROM contributions") == [("published", None)]


# --- a deletion that waits --------------------------------------------------------------------


def three_undos(go):  # noqa: F811
    """Of three people's changes, none of hers: with the pool's four connections, one is left."""
    who = ("lea", "pixel", "joe")
    sent = [go.send(w, kind="shape", camera=c.camera_id, answer="bullet")[0]
            for w, c in zip(who, go.cams, strict=False)]  # fmt: skip
    return [team(go, "undo", {"uuids": [u]}) for u in sent]


@DOORS
def test_a_deletion_that_waits_stops_nobody(go, partie, door, refused, monkeypatch):  # noqa: F811
    """Long gestures under way, a deletion that waits for their end: adds and reads made
    meanwhile are answered while it waits. In the lock's queue, it would stop every gesture after
    it, then the reads, each gesture that waits keeping a connection; and a gesture that lets no
    other beside it would do the same."""
    patience(monkeypatch, LONG)
    cam = go.cams[3].camera_id
    with Held(monkeypatch, api, "journal_decisions", *three_undos(go)) as acts:
        goes = Sent(lambda: door(go, partie, monkeypatch))
        met(go, goes, refused)
        beside = [Sent(an_add(go, w, 20 + 9 * i)) for i, w in enumerate(("lea", "pixel", "joe"))]
        beside += [Sent(lambda: go.c.get("/api/camera", params={"camera": cam})),
                   Sent(lambda: go.c.get("/api/me", headers=headers("lea")))]  # fmt: skip
        until = time.monotonic() + 30
        for s in beside:
            s.join(max(0, until - time.monotonic()))
        assert [s.answer and s.answer.status_code for s in beside] == [200] * 5
        assert goes.is_alive() and all(a.is_alive() for a in acts)
    assert [a.said()[0] for a in acts] == [200] * 3
    assert goes.said() == (204, None)
    assert gone(go, partie)


@DOORS
def test_a_deletion_gives_up_in_the_end_and_says_so(go, partie, door, monkeypatch):  # noqa: F811
    """The gestures outlast its patience: an answer of its own, nothing of hers touched; asked
    again once they are over, it goes."""
    patience(monkeypatch, 0.3)
    go.send(GONE, kind="shape", camera=go.cams[3].camera_id, answer="bullet")
    about_her = ("SELECT (SELECT count(*) FROM sessions WHERE account_id = %(a)s), (SELECT count(*)"
                 " FROM contributions WHERE author_id = %(a)s), (SELECT count(*) FROM admin_log"
                 " WHERE action = 'delete')")  # fmt: skip
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        [undo, *_] = three_undos(go)
        with Held(monkeypatch, api, "journal_decisions", undo):
            before = conn.execute(about_her, {"a": partie}).fetchone()
            answer = door(go, partie, monkeypatch)
            assert answer.status_code == 503
            if door is by_the_command:
                assert b"not deleted" in answer.content and b"again" in answer.content
            else:
                assert answer.json() == {"error": "busy"}
                assert int(answer.headers["retry-after"]) > 0
                assert "set-cookie" not in answer.headers
            assert not gone(go, partie)
            assert conn.execute(about_her, {"a": partie}).fetchone() == before
    assert door(go, partie, monkeypatch).status_code == 204
    assert gone(go, partie)


@DOORS
def test_a_deletion_stopped_by_something_else_lets_the_others_by(go, partie, door, monkeypatch):  # noqa: F811
    """It has the accounts' lock, and one of her rows is held by what does not ask for it (a
    deploy settling the contributions): it gives up soon, rather than keep every gesture waiting."""
    monkeypatch.setattr(lifecycle, "GOES_HOLDS_S", 0.3)
    uid, _ = go.send(GONE, kind="shape", camera=go.cams[0].camera_id, answer="bullet")
    with psycopg.connect(go.dsn) as conn:
        conn.execute("UPDATE contributions SET apply_detail = '{}' WHERE uuid = %s", (uid,))
        goes = Sent(lambda: door(go, partie, monkeypatch))
        goes.join(30)
        assert goes.answer is not None and goes.answer.status_code == 503
        assert Sent(an_add(go, "lea", 20)).said()[0] == 200
        assert not gone(go, partie)
    assert door(go, partie, monkeypatch).status_code == 204


def test_the_accounts_are_asked_for_before_the_cameras(go):  # noqa: F811
    """While a deletion has its lock, a gesture that waits for it holds no camera."""
    cam = go.cams[0].camera_id
    with psycopg.connect(go.dsn) as deletion, psycopg.connect(go.dsn) as other:
        lifecycle.account_goes(deletion)

        def gesture():
            with psycopg.connect(go.dsn) as conn:
                lifecycle.lock(conn, [cam])

        waits = Sent(gesture)
        met(go, waits, threading.Event())
        assert waits.is_alive()
        assert other.execute("SELECT pg_try_advisory_xact_lock(hashtext(%s))",
                             (cam,)).fetchone() == (True,)  # fmt: skip
        other.rollback()
        deletion.rollback()
        waits.join(60)
        assert not waits.is_alive()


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


# --- what else is done to the account, or by it, at that moment ----------------------------------


@pytest.mark.parametrize(
    ("step", "first"), [("remove_self", by_herself), ("password_matches", by_an_administrator)]
)
def test_deleted_from_two_devices_at_once(go, partie, step, first, monkeypatch):  # noqa: F811
    """The second, whatever it had checked already, is answered as if it had come later."""
    with Held(monkeypatch, api, step, lambda: by_herself(go, partie, None)) as [second]:
        assert first(go, partie, None).status_code == 204
    assert second.said() == (401, {"error": "session"})
    assert by_herself(go, partie, None).status_code == 401  # and later indeed
    assert gone(go, partie)


def her_settings(go):  # noqa: F811
    return lambda: go.c.post("/api/me/settings", json={"pseudonym": "autre"},
                             headers=headers(GONE))  # fmt: skip


def her_add(go):  # noqa: F811
    return an_add(go, GONE, 20)


@pytest.mark.parametrize(
    ("send", "held"), [(her_add, (lifecycle, "lock")), (her_settings, (game.names, "reserved"))]
)
def test_what_she_sends_as_her_account_goes_finds_the_session_ended(
    go, partie, send, held, monkeypatch  # noqa: F811
):  # fmt: skip
    """Not a failing server: the page keeps what it could not send, and asks her to sign in."""
    headers(GONE)
    with Held(monkeypatch, *held, send(go)) as [hers]:
        assert by_the_command(go, partie, monkeypatch).status_code == 204
    assert hers.said() == (401, {"error": "session"})
    assert rows(go, "SELECT count(*) FROM contributions") == [(0,)]


@pytest.mark.parametrize("door", [by_an_administrator, by_the_command])
@pytest.mark.parametrize("held", [(auth, "new_token"), (api.stats, "hit_day")],
                         ids=["before", "after"])  # fmt: skip
def test_she_signs_in_as_her_account_goes(go, partie, held, door, refused, monkeypatch):  # noqa: F811
    """An expired session of hers left, which the sign-in clears: whichever is first, no 500.
    (Her own deletion never meets it: one password of a pseudonym is checked at a time.)"""
    headers(GONE), headers("rev")  # opened now: opening one clears the expired ones
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO sessions (token_sha256, account_id, expires_on)"
                     " VALUES (sha256('old'), %s, current_date - 1)", (partie,))  # fmt: skip
    with Held(monkeypatch, *held, lambda: go.c.post(
        "/api/session", json={"pseudonym": GONE, "password": PASSWORD},
        headers={"Origin": sessions.ORIGIN})) as [signs]:  # fmt: skip
        goes = Sent(lambda: door(go, partie, monkeypatch))
        met(go, goes, refused)
    assert goes.said() == (204, None)
    assert signs.said() in ((204, None), (401, {"error": "credentials"}))
    assert gone(go, partie)


@pytest.fixture
def administrator(go, partie):  # noqa: F811
    """Her account an administrator's, with an access key: its id."""
    with psycopg.connect(go.dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET role = 'admin' WHERE id = %s", (partie,))
        conn.execute("DELETE FROM team_entries")
        conn.execute("INSERT INTO account_keys (account_id, credential_id, public_key, sign_count,"
                     " name, added_on) VALUES (%s, 'k', 'k', 0, 'k', current_date)"
                     " ON CONFLICT DO NOTHING", (partie,))  # fmt: skip
    api._refusals.clear()
    return partie


def a_key_withdrawn(go):  # noqa: F811
    [(key,)] = rows(go, "SELECT id::text FROM account_keys")
    return lambda: go.c.post("/api/review/keys/remove", json={"id": key}, headers=headers(GONE))


def an_entry_refused(go):  # noqa: F811
    """The last of a row of them, which the journal says; one of the same day is counted."""
    api._refusals[sessions.account_id(GONE)] = api.REFUSALS_LOGGED - 2
    send = lambda: go.c.post("/api/review/session", json={  # noqa: E731
        "pseudonym": GONE, "password": "wrong"}, headers={"Origin": sessions.ORIGIN})  # fmt: skip
    assert send().status_code == 401
    auth.throttle.clear()
    return send


@pytest.mark.parametrize("door", [by_an_administrator, by_the_command])
@pytest.mark.parametrize("gesture", [a_key_withdrawn, an_entry_refused])
def test_an_administrators_account_goes_as_its_access_changes(
    go, administrator, gesture, door, refused, monkeypatch  # noqa: F811
):  # fmt: skip
    """Its own rows were locked before the account, the deletion locks the account first."""
    with Held(monkeypatch, api, "journal", gesture(go)) as [access]:
        goes = Sent(lambda: door(go, administrator, monkeypatch))
        met(go, goes, refused)
    assert goes.said() == (204, None)
    assert access.said()[0] == (200 if gesture is a_key_withdrawn else 401)
    assert gone(go, administrator)


def test_the_command_meets_an_access_cut(go, partie, refused, monkeypatch):  # noqa: F811
    """« Couper l'accès » locks the account, then its sessions: so does the command."""
    headers(GONE)
    with Held(monkeypatch, api, "cut_sessions", lambda: sessions.proved(
        go.c, "POST", "/api/review/account/cut", json={"id": partie})) as [cut]:  # fmt: skip
        goes = Sent(lambda: by_the_command(go, partie, monkeypatch))
        met(go, goes, refused)
    assert cut.said()[0] == 200
    assert goes.said() == (204, None)
    assert gone(go, partie)
