"""Which gestures of the team ask the password, and how often (DECISIONS 2026-12-27): one test
per line of the table. A grave gesture asks it each time, for itself alone: the proof given
opens this gesture, on this account, from this session, once. The site's settings and the
access keys keep their ten minutes; what one click undoes asks nothing."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import uuid
from datetime import timedelta
from pathlib import Path

import psycopg
import pytest
from argon2 import PasswordHasher
from sessions import ORIGIN
from test_suivi import (
    TODAY,
    acc,
    around,
    cams,
    client,
    fresh,
    seed,
    shown_now,
    statuses,
)
from test_team_keys import PASSWORD, Clock, Tab, run

from lacarte.api import app as api
from lacarte.api import auth, suivi
from lacarte.api import team_keys as keys


@pytest.fixture(autouse=True)
def clock(monkeypatch, client, pg_dsn):
    monkeypatch.setattr(auth, "hasher", PasswordHasher(time_cost=1, memory_cost=8, parallelism=1))
    monkeypatch.setattr(auth, "_dummy", None)
    c = Clock()
    monkeypatch.setattr(auth, "throttle", auth.Throttle(clock=c))
    monkeypatch.setattr(auth, "sleep", c.sleep)
    for marks in ("privileged", "reauthed"):
        monkeypatch.setattr(auth, marks, auth.Marks(clock=c))
    monkeypatch.setattr(auth, "proofs", auth.Proofs(clock=c))
    monkeypatch.setattr(keys, "challenges", keys.Challenges(clock=c))
    monkeypatch.setattr(api.settings, "origin", ORIGIN)
    run(pg_dsn, "DELETE FROM accounts WHERE pseudonym IN ('kea', 'kob', 'lou', 'mia')")
    client.cookies.clear()
    yield c
    client.cookies.clear()


def account(pg_dsn, name, role="contributor") -> str:
    [(aid,)] = run(pg_dsn, "INSERT INTO accounts (pseudonym, password_hash, role, created_month)"
                   " VALUES (%s, %s, %s, date_trunc('month', current_date)) RETURNING id::text",
                   name, auth.hash_password(PASSWORD), role)  # fmt: skip
    return aid


class Team(Tab):
    """A member of the team, in: her gestures, with or without a proof."""

    def do(self, gesture, proof=None):
        method, path, body = gesture
        if body and path.startswith("/api/review/suivi/"):
            body = shown_now(path.rsplit("/", 1)[1], body)
        self.client.cookies.clear()
        cookie = "; ".join(f"{k}={v}" for k, v in self.jar.items())
        sent = {"Origin": ORIGIN, "Cookie": cookie} | ({"X-Proof": proof} if proof else {})
        return self.client.request(method, path, json=body, headers=sent)

    def asked(self, gesture) -> str:
        """The gesture refused for want of a proof: which one it asks."""
        r = self.do(gesture)
        assert r.status_code == 403 and r.json()["error"] == "reauth", r.text
        return r.json()["for"]

    def prove(self, what, passkey=None):
        if passkey is None:
            r = self.post("/api/review/reauth", {"password": PASSWORD, "for": what})
        else:
            options = self.post("/api/review/reauth/options").json()["key"]
            r = self.post("/api/review/reauth/key", {"credential": passkey.get(options),
                                                     "for": what})  # fmt: skip
        assert r.status_code == 200, r.text
        return r.json()["proof"]


@pytest.fixture
def kea(client, pg_dsn):
    t = Team(client, pg_dsn)
    assert t.password().status_code == 204
    return t


@pytest.fixture
def lou(pg_dsn):
    return account(pg_dsn, "lou")


A = "/api/review/account/"
S = "/api/review/suivi/"


def refresh(pg_dsn, lou):
    """`lou` as before the gesture, for a second one."""
    run(pg_dsn, "UPDATE accounts SET role = 'contributor', disabled = false, daily_limit = NULL"
        " WHERE id = %s", lou)  # fmt: skip


# --- « à chaque fois » ------------------------------------------------------------------------

GRAVE = {
    "change a role": lambda a: ("POST", A + "role", {"id": a, "role": "reviewer"}),
    "block": lambda a: ("POST", A + "state", {"id": a, "disabled": True}),
    "unblock": lambda a: ("POST", A + "state", {"id": a, "disabled": False}),
    "cut the access": lambda a: ("POST", A + "cut", {"id": a}),
    "reset the password": lambda a: ("POST", A + "reset", {"id": a}),
    "undo all the changes": lambda a: ("POST", S + "sweep", {"account": a}),
    "limit to 0": lambda a: ("POST", S + "limit", {"account": a, "per_day": 0}),
    "export an account's data": lambda a: ("GET", A + f"export?id={a}", None),
    "export the contributions": lambda a: ("GET", "/api/review/export.csv", None),
}


@pytest.mark.parametrize("name", GRAVE)
def test_a_grave_gesture_asks_each_time(kea, lou, pg_dsn, name):
    gesture = GRAVE[name](lou)
    what = kea.asked(gesture)
    done = kea.do(gesture, kea.prove(what))
    assert done.status_code == 200, done.text
    refresh(pg_dsn, lou)
    assert kea.asked(gesture) == what  # done once: asked again
    # Nor do the ten minutes of the settings open it.
    assert kea.confirm().status_code == 204
    assert kea.asked(gesture) == what


def test_deleting_an_account_asks_each_time(kea, lou, pg_dsn):
    for name in ("lou", "mia"):
        aid = lou if name == "lou" else account(pg_dsn, name)
        gesture = ("POST", A + "delete", {"id": aid, "pseudonym": name})
        assert kea.do(gesture, kea.prove(kea.asked(gesture))).status_code == 204
    assert not run(pg_dsn, "SELECT FROM accounts WHERE pseudonym IN ('lou', 'mia')")


@pytest.mark.parametrize("role", ["reviewer", "admin"])
@pytest.mark.parametrize("path", ["sweep", "undo", "group"])
def test_undoing_more_than_ten_lines_asks_each_time(client, cams, pg_dsn, role, path):
    """« Tout annuler » a burst: over ten lines, any of the team is asked; ten or fewer are
    undone at once. By whatever route."""
    kob = Team(client, pg_dsn, "kob", role)
    assert kob.password().status_code == 204
    nox = acc("nox")

    def day_of(n, day):
        us = [seed(pg_dsn, "add", who="nox", xy=around(cams[0], 40 + 9 * i, 40), day=day)[0]
              for i in range(n)]  # fmt: skip
        if path == "undo":
            return us, ("POST", S + "undo", {"uuids": us})
        if path == "sweep":
            return us, ("POST", S + "sweep", {"account": nox, "day": day.isoformat()})
        entries = kob.call("GET", S + "journal?filter=adds").json()["entries"]
        [key] = [e["key"] for e in entries if e["day"] == day.isoformat()]
        return us, ("POST", S + "group", {"key": key, "action": "undo"})

    for back in (1, 2):
        us, gesture = day_of(11, TODAY - timedelta(days=back))
        what = kob.asked(gesture)
        assert set(statuses(pg_dsn, us).values()) == {"published"}
        assert kob.do(gesture, kob.prove(what)).status_code == 200
        assert set(statuses(pg_dsn, us).values()) == {"undone"}
    us, gesture = day_of(10, TODAY)
    assert kob.do(gesture).status_code == 200
    assert set(statuses(pg_dsn, us).values()) == {"undone"}


def test_the_confirmed_ones_kept_are_not_counted(kea, cams, pg_dsn):
    made = [seed(pg_dsn, "add", who="nox", xy=around(cams[0], 40 + 9 * i, 40)) for i in range(12)]
    for _, cam in made[:2]:
        seed(pg_dsn, "verify", cam, who="ana", answer="present")
    body = {"account": acc("nox"), "day": TODAY.isoformat()}
    kea.asked(("POST", S + "sweep", body))
    r = kea.do(("POST", S + "sweep", {**body, "keep_confirmed": True}))
    assert (r.json()["undone"], r.json()["kept"]) == (10, 2)


def test_limiting_to_nothing_is_blocking(client, kea, lou, pg_dsn):
    """An administrator's, as blocking is; any other cap is any reviewer's, at once."""
    kob = Team(client, pg_dsn, "kob", "reviewer")
    assert kob.password().status_code == 204
    r = kob.do(("POST", S + "limit", {"account": lou, "per_day": 0}))
    assert (r.status_code, r.json()) == (403, {"error": "admin"})
    assert kob.do(("POST", S + "limit", {"account": lou, "per_day": 1})).status_code == 200

    def cap():
        [(n,)] = run(pg_dsn, "SELECT daily_limit FROM accounts WHERE id = %s", lou)
        return n

    def made(gesture):
        """Refused to a reviewer, the password asked of an administrator, then done."""
        assert kob.do(gesture).json() == {"error": "admin"}
        r = kea.do(gesture, kea.prove(kea.asked(gesture)))
        assert r.status_code == 200, r.text
        return r.json().get("gesture")

    def line(gesture):
        return ("POST", S + "reverse", {"seqs": [int(gesture[1:])]})

    zero = made(("POST", S + "limit", {"account": lou, "per_day": 0}))
    # Lifting it, to any other cap or none, is unblocking.
    lifted = made(("POST", S + "limit", {"account": lou, "per_day": None}))
    assert cap() is None
    # Nor by undoing the line that lifted it, or the one that set it.
    made(line(lifted))
    assert cap() == 0
    assert kob.do(("GET", S + f"change?key={zero}", None)).json()["undoable"] is False
    assert kea.do(("GET", S + f"change?key={zero}", None)).json()["undoable"] is True
    made(line(zero))
    assert cap() == 1
    made(("POST", S + "limit", {"account": lou, "per_day": 0}))
    made(("POST", S + "limit", {"account": lou, "per_day": 5}))
    assert cap() == 5


# --- ten minutes, as before -------------------------------------------------------------------


def test_the_settings_and_the_keys_keep_their_ten_minutes(kea, clock):
    setting = ("POST", S + "settings", {"key": "burst_per_day", "value": 9})
    new_key = ("POST", "/api/review/keys/options", {})
    for gesture in (setting, new_key):
        r = kea.do(gesture)
        assert (r.status_code, r.json()) == (403, {"error": "reauth"})  # no `for`: not one use
    assert kea.confirm().status_code == 204
    for gesture in (setting, setting, new_key):
        assert kea.do(gesture).status_code == 200
    clock.now += 601
    assert kea.do(setting).status_code == 403


# --- nothing asked ----------------------------------------------------------------------------


def test_what_one_click_undoes_asks_nothing(kea, cams, pg_dsn):
    def done(path, body):
        r = kea.do(("POST", S + path, body))
        assert r.status_code == 200, (path, r.text)
        return r.json()

    gone = done("delete", {"cameras": [cams[0].camera_id]})
    done("reverse", {"seqs": [int(gone["gesture"][1:])]})
    u = seed(pg_dsn, "shape", cams[0], answer="ptz")
    done("undo", {"uuids": [u]})
    done("restore", {"uuids": [u]})
    v = seed(pg_dsn, "shape", cams[0], who="bob", answer="bullet")
    done("settle", {"camera": cams[0].camera_id, "line": "shape", "keep": v})
    a, b = (seed(pg_dsn, "add", who=w, xy=around(cams[1], 60 + d, 0))[1]
            for w, d in (("ana", 0), ("bob", 3)))  # fmt: skip
    done("merge", {"keep": a, "drop": b})
    n = seed(pg_dsn, "name", cams[2], answer="Jean Dupont")
    done("name", {"uuid": n, "decision": "refuse"})


# --- a proof is for one gesture ---------------------------------------------------------------


def test_a_proof_serves_its_gesture_only(client, kea, lou, pg_dsn, clock):
    mia = account(pg_dsn, "mia")
    role, block = GRAVE["change a role"](lou), GRAVE["block"](lou)
    # Another gesture, another account, another value of it.
    for other in (block, GRAVE["change a role"](mia),
                  ("POST", A + "role", {"id": lou, "role": "admin"})):  # fmt: skip
        assert kea.do(other, kea.prove(kea.asked(role))).status_code == 403
    # Another session of the same account, another member's.
    tab = Team(client, pg_dsn)
    assert tab.password().status_code == 204
    assert tab.do(role, kea.prove(kea.asked(role))).status_code == 403
    kob = Team(client, pg_dsn, "kob", "admin")
    assert kob.password().status_code == 204
    assert kob.do(role, kea.prove(kea.asked(role))).status_code == 403
    # Too late, made up, or one the gesture used already.
    late = kea.prove(kea.asked(role))
    clock.now += auth.PROOF_S + 1
    assert kea.do(role, late).status_code == 403
    assert kea.do(role, uuid.uuid4().hex).status_code == 403
    once = kea.prove(kea.asked(role))
    assert kea.do(role, once).status_code == 200
    refresh(pg_dsn, lou)
    assert kea.do(role, once).status_code == 403
    # It opens nothing else: neither the settings, nor what /me says.
    kea.prove(kea.asked(role))
    assert kea.me().json()["reauth"] is False


def test_a_wrong_password_gives_no_proof(kea, lou, pg_dsn, clock):
    what = kea.asked(GRAVE["block"](lou))
    r = kea.post("/api/review/reauth", {"password": "wrong", "for": what})
    assert (r.status_code, r.json()["error"]) == (401, "credentials")
    kea.post("/api/review/reauth", {"password": "wrong", "for": what})
    assert clock.now > 1000  # the sign-in's delay, as before
    # The gesture is still there to confirm.
    assert kea.do(GRAVE["block"](lou), kea.prove(what)).status_code == 200


def test_the_access_key_is_worth_the_password(kea, lou, pg_dsn):
    assert kea.confirm().status_code == 204
    passkey, added = kea.add()
    assert added.status_code == 200
    gesture = GRAVE["block"](lou)
    what = kea.asked(gesture)
    r = kea.post("/api/review/reauth", {"password": PASSWORD, "for": what})
    assert (r.status_code, r.json()["error"]) == (403, "key")  # never the password alone then
    assert kea.do(gesture, kea.prove(what, passkey)).status_code == 200
    refresh(pg_dsn, lou)
    assert kea.asked(gesture) == what


def test_blocked_or_demoted_meanwhile(client, kea, lou, pg_dsn):
    """A proof dies with the session's rights."""
    proof = kea.prove(kea.asked(GRAVE["block"](lou)))
    auth.forget_marks(account_id=kea.id)
    assert not auth.proofs.entries
    assert kea.do(GRAVE["block"](lou), proof).status_code == 401
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT disabled FROM accounts WHERE id = %s", (lou,)).fetchone() == (
            False,
        )


def test_the_page_knows_the_same_threshold():
    """The page opens the password's window in place of its question over the same count; the
    server decides whatever it does."""
    sheets = (Path(__file__).parent.parent / "web/src/go/suivi/sheets.ts").read_text()
    assert f"PROVED_OVER = {suivi.PROVED_OVER};" in sheets
