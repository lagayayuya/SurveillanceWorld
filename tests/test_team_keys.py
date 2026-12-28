"""The team's access keys (lacarte.api.team_keys, migration 032): the entry in two steps for an
account that has one and unchanged for the others, the key before a grave gesture, adding and
removing, every bad answer refused, « dernières entrées », the key lost, and the API before this
one on the new schema. Passkeys made of code (tests/passkey.py), fictitious accounts."""

import json
import re
import threading
import time
import uuid
from datetime import date, timedelta

import psycopg
import pytest
import sessions
from argon2 import PasswordHasher
from fastapi.testclient import TestClient
from passkey import Passkey
from sessions import ORIGIN

from lacarte.api import accounts, auth
from lacarte.api import app as api
from lacarte.api import team_keys as keys

PASSWORD = "a fictitious review password"
JSON = {"Origin": ORIGIN, "Content-Type": "application/json"}
RP = "preview.test"
TODAY = date.today().isoformat()


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn):
    sessions.configure(pg_dsn)
    with TestClient(api.app) as c:
        yield c


class Clock:
    def __init__(self):
        self.now = 1000.0

    def __call__(self):
        return self.now

    async def sleep(self, seconds):
        self.now += seconds


@pytest.fixture(autouse=True)
def clock(monkeypatch, client, pg_dsn):
    monkeypatch.setattr(auth, "hasher", PasswordHasher(time_cost=1, memory_cost=8, parallelism=1))
    monkeypatch.setattr(auth, "_dummy", None)
    c = Clock()
    monkeypatch.setattr(auth, "throttle", auth.Throttle(clock=c))
    monkeypatch.setattr(auth, "sleep", c.sleep)
    for marks in ("privileged", "reauthed"):
        monkeypatch.setattr(auth, marks, auth.Marks(clock=c))
    monkeypatch.setattr(keys, "challenges", keys.Challenges(clock=c))
    monkeypatch.setattr(api.settings, "origin", ORIGIN)
    api._refusals.clear()
    run(pg_dsn, "DELETE FROM admin_log")
    run(pg_dsn, "DELETE FROM accounts WHERE pseudonym IN ('kea', 'kob')")
    client.cookies.clear()
    yield c
    client.cookies.clear()


def run(dsn, sql, *args) -> list[tuple]:
    with psycopg.connect(dsn, autocommit=True) as conn:
        cur = conn.execute(sql, args)
        return cur.fetchall() if cur.description else []


class Tab:
    """A browser: its cookies, its requests, the site's own headers."""

    def __init__(self, client, dsn, name="kea", role="admin"):
        self.client, self.dsn, self.name, self.jar = client, dsn, name, {}
        [(self.id,)] = run(dsn, "SELECT id::text FROM accounts WHERE pseudonym = %s", name) or run(
            dsn, "INSERT INTO accounts (pseudonym, password_hash, role, created_month) VALUES"
            " (%s, %s, %s, date_trunc('month', current_date)) RETURNING id::text",
            name, auth.hash_password(PASSWORD), role)  # fmt: skip

    def other(self):
        return Tab(self.client, self.dsn, self.name)

    def call(self, method, path, body=None):
        self.client.cookies.clear()
        cookie = "; ".join(f"{k}={v}" for k, v in self.jar.items())
        r = self.client.request(method, path, json=body,
                                headers=JSON | ({"Cookie": cookie} if cookie else {}))  # fmt: skip
        for raw in r.headers.get_list("set-cookie"):
            name, value = re.match(r'([^=]+)="?([^;"]*)', raw).groups()
            self.jar.pop(name, None)
            if value and "Max-Age=0" not in raw:
                self.jar[name] = value
        return r

    def post(self, path, body=None):
        return self.call("POST", path, body)

    def password(self, password=PASSWORD):
        return self.post("/api/review/session", {"pseudonym": self.name, "password": password})

    def key(self, credential, path="/api/review/session/key"):
        return self.post(path, {"credential": credential})

    def me(self):
        return self.call("GET", "/api/review/me")

    def confirm(self, passkey=None):
        """The fresh proof: the key, or the password."""
        if passkey is None:
            return self.post("/api/review/reauth", {"password": PASSWORD})
        options = self.post("/api/review/reauth/options").json()["key"]
        return self.key(passkey.get(options), "/api/review/reauth/key")

    def options(self):
        r = self.post("/api/review/keys/options")
        assert r.status_code == 200, r.text
        return r.json()["key"]

    def add(self, name="téléphone", passkey=None, **made):
        passkey = passkey or Passkey(ORIGIN, RP)
        made = passkey.create(self.options(), **made)
        r = self.post("/api/review/keys", {"name": name, "credential": made})
        return passkey, r

    def listed(self):
        return self.call("GET", "/api/review/keys").json()


def said(r) -> tuple:
    return r.status_code, r.json()["error"]


@pytest.fixture
def tab(client, pg_dsn):
    """kea, administrator, entered by her password, which she has just given again."""
    t = Tab(client, pg_dsn)
    assert t.password().status_code == 204
    assert t.confirm().status_code == 204
    return t


@pytest.fixture
def keyed(tab):
    """kea with one key, and a new browser of hers."""
    passkey, r = tab.add()
    assert r.status_code == 200, r.text
    return tab, passkey, tab.other()


# --- without a key ------------------------------------------------------------------------------


def test_without_a_key_nothing_changes(tab, client, pg_dsn):
    t = tab.other()
    r = t.password()
    assert (r.status_code, r.content, list(t.jar)) == (204, b"", ["session"])
    assert t.post("/api/review/reauth/options").json() == {"key": None}
    assert t.confirm().status_code == 204
    assert t.me().json() == {"pseudonym": "kea", "role": "admin", "reauth": True}


# --- adding --------------------------------------------------------------------------------------


def test_what_the_options_ask(tab):
    o = tab.options()
    assert o["rp"] == {"id": RP, "name": RP}
    assert o["attestation"] == "none"
    assert o["authenticatorSelection"]["userVerification"] == "required"
    assert o["user"]["name"] == "kea" and "@" not in json.dumps(o)
    assert o["challenge"] != tab.options()["challenge"]


def test_a_key_is_added_and_only_what_checks_it_is_kept(keyed, pg_dsn):
    tab, passkey, _ = keyed
    [key] = tab.listed()["keys"]
    assert key == {"id": key["id"], "name": "téléphone", "added": TODAY, "used": None}
    columns = {c for (c,) in run(pg_dsn, "SELECT column_name FROM information_schema.columns"
                                         " WHERE table_name = 'account_keys'")}  # fmt: skip
    assert columns == {"id", "account_id", "credential_id", "public_key", "sign_count", "name",
                       "added_on", "used_on", "seq"}  # fmt: skip
    assert run(pg_dsn, "SELECT action, actor, detail FROM admin_log") == [("key_add", "kea", None)]


def test_adding_wants_a_fresh_proof(tab, clock):
    clock.now += 11 * 60
    assert said(tab.post("/api/review/keys/options")) == (403, "reauth")
    assert said(tab.post("/api/review/keys", {"name": "x", "credential": {}})) == (403, "reauth")
    assert said(tab.post("/api/review/keys/remove", {"id": str(uuid.uuid4())})) == (403, "reauth")


@pytest.mark.parametrize("bad", [{"verified": False}, {"origin": "https://evil.test"},
                                 {"origin": "https://a.preview.test"}, {"rp_id": "evil.test"},
                                 {"framed": True}])  # fmt: skip
def test_a_bad_creation_is_refused(tab, bad):
    _, r = tab.add(**bad)
    assert said(r) == (422, "key")
    assert tab.listed()["keys"] == []


def test_a_name_is_one_line_of_the_persons_own(tab):
    for name, kept in (("  mon\n Mac \t bleu ", "mon Mac bleu"), ("<b>x</b>", "<b>x</b>")):
        _, r = tab.add(name)
        assert r.json()["keys"][-1]["name"] == kept
    for name in ("", " \n ", "x" * 41):
        assert said(tab.add(name)[1]) == (422, "name")


def test_the_same_key_twice_and_too_many(tab, client, pg_dsn, monkeypatch):
    passkey, _ = tab.add()
    assert said(tab.add(passkey=passkey)[1]) == (409, "known_key")
    assert [d["id"] for d in tab.options()["excludeCredentials"]] == [passkey.answer({})["id"]]
    monkeypatch.setattr(keys, "MAX_KEYS", 1)
    assert said(tab.post("/api/review/keys/options")) == (409, "too_many_keys")


def test_adding_ends_the_other_sessions(tab):
    other = tab.other()
    assert other.password().status_code == 204
    assert tab.confirm().status_code == 204
    assert tab.add()[1].status_code == 200
    assert other.me().status_code == 401
    assert tab.me().status_code == 200


def test_keys_are_the_administrators_settings(client, pg_dsn):
    t = Tab(client, pg_dsn, "kob", "reviewer")
    assert t.password().status_code == 204
    for method, path in (("GET", "/api/review/keys"), ("POST", "/api/review/keys/options")):
        assert t.call(method, path).status_code == 403, path


# --- entering -----------------------------------------------------------------------------------


def test_with_a_key_the_password_alone_opens_nothing(keyed, pg_dsn):
    _, passkey, t = keyed
    r = t.password()
    assert r.status_code == 202 and r.headers["cache-control"] == "no-store"
    raw = r.headers["set-cookie"]
    assert raw.startswith("review-key=") and "HttpOnly" in raw and "SameSite=strict" in raw
    assert list(t.jar) == ["review-key"]
    assert t.me().status_code == 401
    t.jar["session"] = t.jar["review-key"]  # the step's cookie is no session
    assert t.me().status_code == 401
    del t.jar["session"]
    o = r.json()["key"]
    assert (o["rpId"], o["userVerification"], len(o["allowCredentials"])) == (RP, "required", 1)
    done = t.key(passkey.get(o))
    assert done.status_code == 204, done.text
    assert sorted(t.jar) == ["review-key", "session"]
    assert t.me().json() == {"pseudonym": "kea", "role": "admin", "reauth": False}
    assert t.listed()["keys"][0]["used"] == TODAY
    # A wrong password still says what it said, key or not.
    assert said(t.other().password("wrong")) == (401, "credentials")


def test_a_challenge_serves_once(keyed):
    _, passkey, t = keyed
    answer = passkey.get(t.password().json()["key"])
    assert t.key(answer).status_code == 204
    # Its answer lost on the way, sent again: said as it is, not as a delay.
    assert said(t.key(answer)) == (401, "served")
    assert said(t.other().key(answer)) == (401, "challenge")  # another browser learns nothing
    # Even when it was refused the first time.
    o = t.password().json()["key"]
    assert said(t.key(passkey.get(o, verified=False))) == (401, "key")
    assert said(t.key(passkey.get(o))) == (401, "served")


def test_a_challenge_expires(keyed, clock):
    _, passkey, t = keyed
    o = t.password().json()["key"]
    clock.now += keys.CHALLENGE_S
    assert said(t.key(passkey.get(o))) == (401, "challenge")


def test_a_challenge_is_one_browsers_and_one_purposes(keyed):
    tab, passkey, t = keyed
    o = t.password().json()["key"]
    thief = t.other()
    assert said(thief.key(passkey.get(o))) == (401, "challenge")  # no cookie
    o = t.password().json()["key"]
    thief.password()
    assert said(thief.key(passkey.get(o))) == (401, "challenge")  # another's cookie
    o = tab.post("/api/review/reauth/options").json()["key"]
    assert said(t.key(passkey.get(o))) == (401, "challenge")  # a confirmation's
    o = t.password().json()["key"]
    assert said(tab.key(passkey.get(o), "/api/review/reauth/key")) == (422, "challenge")
    o = tab.options()  # an addition's, in the same session
    assert said(tab.key(passkey.get(o), "/api/review/reauth/key")) == (422, "challenge")


@pytest.mark.parametrize("bad", [{"verified": False}, {"origin": "https://evil.test"},
                                 {"origin": "http://preview.test"}, {"rp_id": "evil.test"},
                                 {"framed": True}, {"handle": uuid.uuid4().bytes}])  # fmt: skip
def test_a_bad_answer_opens_nothing(keyed, bad):
    _, passkey, t = keyed
    r = t.key(passkey.get(t.password().json()["key"], **bad))
    assert said(r) == (401, "key")
    assert list(t.jar) == ["review-key"]


@pytest.mark.parametrize("raw", [{}, {"response": None}, {"response": {"clientDataJSON": "é"}},
                                 {"id": 3, "response": {"clientDataJSON": "e30"}}])  # fmt: skip
def test_a_malformed_answer_is_a_refusal(keyed, raw):
    _, _, t = keyed
    t.password()
    assert said(t.key(raw)) == (401, "key")


def test_anothers_key_does_not_open_ones_account(keyed, client, pg_dsn):
    _, _, t = keyed
    kob = Tab(client, pg_dsn, "kob")
    kob.password()
    kob.confirm()
    theirs, r = kob.add()
    assert r.status_code == 200
    assert said(t.key(theirs.get(t.password().json()["key"]))) == (401, "key")
    # Nor under the id of the account's own key: the signature is another's.
    _, mine, _ = keyed
    theirs.id, theirs.handle = mine.id, mine.handle
    assert said(t.key(theirs.get(t.password().json()["key"]))) == (401, "key")


def test_the_signature_counter(tab):
    passkey, r = tab.add(passkey=Passkey(ORIGIN, RP, counter=5))
    assert r.status_code == 200
    t = tab.other()
    assert t.key(passkey.get(t.password().json()["key"])).status_code == 204
    passkey.counter -= 1  # a copy: the same count again
    assert said(t.key(passkey.get(t.password().json()["key"]))) == (401, "key")


def test_two_tabs_wait_for_the_key_together(keyed):
    _, passkey, t = keyed
    first = t.password().json()["key"]
    second = t.password().json()["key"]  # the same browser: the same cookie
    assert t.key(passkey.get(first)).status_code == 204
    assert t.key(passkey.get(second)).status_code == 204


def test_blocked_between_the_password_and_the_key(keyed, pg_dsn):
    _, passkey, t = keyed
    o = t.password().json()["key"]
    run(pg_dsn, "UPDATE accounts SET role = 'contributor' WHERE pseudonym = 'kea'")
    assert said(t.key(passkey.get(o))) == (401, "challenge")


def test_no_session_of_the_password_alone_outlives_the_first_key(client, pg_dsn, monkeypatch):
    """The entry stopped after it has seen no key, until the addition is done (or waits for
    it): whichever goes first, no session opened by the password alone is left."""
    seen, go_on = threading.Event(), threading.Event()
    asked = keys.has_keys

    def slow(conn, account_id):
        answer = asked(conn, account_id)
        if threading.current_thread().name == "entry":
            seen.set()
            go_on.wait(1)
        return answer

    tab = Tab(client, pg_dsn)
    tab.password()
    tab.confirm()
    options = tab.options()
    monkeypatch.setattr(keys, "has_keys", slow)
    got = []
    entry = threading.Thread(
        name="entry", target=lambda: got.append(api.privileged_sign_in("kea", PASSWORD, ""))
    )
    entry.start()
    assert seen.wait(5)
    made = Passkey(ORIGIN, RP).create(options)
    r = tab.post("/api/review/keys", {"name": "a", "credential": made})
    go_on.set()
    entry.join()
    assert r.status_code == 200, r.text
    left = {bytes(d) for (d,) in run(pg_dsn, "SELECT token_sha256 FROM sessions"
                                             " WHERE account_id = %s", tab.id)}  # fmt: skip
    assert left == {auth.digest(tab.jar["session"])}


def test_a_role_changed_as_the_key_enters(keyed, pg_dsn):
    """A role taken away locks the account, then its keys: so does an entry, which waits for it
    and is refused. The other way round each waited for the other, and one failed."""
    _, passkey, t = keyed
    answer = passkey.get(t.password().json()["key"])
    got = []
    entry = threading.Thread(target=lambda: got.append(t.key(answer)))
    with psycopg.connect(pg_dsn) as conn:
        conn.execute("SELECT FROM accounts WHERE pseudonym = 'kea' FOR UPDATE")
        entry.start()
        waits = ("SELECT count(*) FROM pg_stat_activity WHERE wait_event_type = 'Lock'"
                 " AND datname = current_database()")  # fmt: skip
        for _ in range(100):
            if run(pg_dsn, waits) != [(0,)]:
                break
            time.sleep(0.05)
        else:
            pytest.fail("the entry does not wait")
        conn.execute("DELETE FROM account_keys")
    entry.join(10)
    assert said(got[0]) == (401, "key")


# --- before a grave gesture ---------------------------------------------------------------------


def test_the_key_confirms_and_the_password_no_longer(keyed, clock):
    tab, passkey, _ = keyed
    clock.now += 11 * 60
    assert tab.me().json()["reauth"] is False
    assert said(tab.confirm()) == (403, "key")
    assert tab.confirm(passkey).status_code == 204
    assert tab.me().json()["reauth"] is True
    o = tab.post("/api/review/reauth/options").json()["key"]
    r = tab.key(passkey.get(o, verified=False), "/api/review/reauth/key")
    assert said(r) == (422, "key")


# --- removing -----------------------------------------------------------------------------------


def test_removing_the_last_key_gives_the_former_entry_back(keyed, pg_dsn):
    tab, passkey, t = keyed
    assert t.key(passkey.get(t.password().json()["key"])).status_code == 204
    assert tab.confirm(passkey).status_code == 204
    [key] = tab.listed()["keys"]
    r = tab.post("/api/review/keys/remove", {"id": key["id"]})
    assert r.status_code == 200 and r.json()["keys"] == []
    # The session the key had opened is over; the password alone enters.
    assert t.me().status_code == 401
    assert t.password().status_code == 204
    assert [a for (a,) in run(pg_dsn, "SELECT action FROM admin_log ORDER BY seq")] == [
        "key_add", "key_remove"]  # fmt: skip
    assert said(tab.post("/api/review/keys/remove", {"id": key["id"]})) == (404, "unknown_key")


def test_a_key_removed_while_it_is_awaited(keyed):
    tab, passkey, t = keyed
    spare, r = tab.add("Mac")
    assert r.status_code == 200
    o = t.password().json()["key"]
    [key] = [k for k in tab.listed()["keys"] if k["name"] == "téléphone"]
    assert tab.post("/api/review/keys/remove", {"id": key["id"]}).status_code == 200
    assert said(t.key(passkey.get(o))) == (401, "key")
    assert t.key(spare.get(t.password().json()["key"])).status_code == 204


def test_nobody_removes_anothers_key(keyed, client, pg_dsn):
    tab, _, _ = keyed
    kob = Tab(client, pg_dsn, "kob")
    kob.password()
    kob.confirm()
    [key] = tab.listed()["keys"]
    assert said(kob.post("/api/review/keys/remove", {"id": key["id"]})) == (404, "unknown_key")


# --- « dernières entrées », what is kept --------------------------------------------------------


def test_the_last_entries_are_days_and_means(keyed, clock, pg_dsn):
    tab, passkey, t = keyed
    t.password("wrong")
    clock.now += 60
    t.password("wrong")
    clock.now += 60
    t.key(passkey.get(t.password().json()["key"], verified=False))
    t.key(passkey.get(t.password().json()["key"]))
    assert t.listed()["entries"] == [
        {"day": TODAY, "how": "key", "ok": True, "key": "téléphone", "n": 1},
        {"day": TODAY, "how": "key", "ok": False, "key": None, "n": 1},
        {"day": TODAY, "how": "password", "ok": False, "key": None, "n": 2},
        {"day": TODAY, "how": "password", "ok": True, "key": None, "n": 1}]  # fmt: skip
    columns = {c for (c,) in run(pg_dsn, "SELECT column_name FROM information_schema.columns"
                                         " WHERE table_name = 'team_entries'")}  # fmt: skip
    assert columns == {"account_id", "day", "how", "ok", "key_id", "n", "seq"}


def test_the_right_password_without_the_key_is_an_entry_of_its_own(keyed, clock):
    """What a stolen password looks like: said, until the key follows it."""
    _, passkey, t = keyed
    for _ in range(3):
        o = t.password().json()["key"]
    alone = {"day": TODAY, "how": "no_key", "ok": False, "key": None, "n": 3}
    assert t.key(passkey.get(o)).status_code == 204  # the third one's
    assert t.listed()["entries"][1:2] == [alone | {"n": 2}]
    t.key(passkey.get(t.password().json()["key"], verified=False))  # refused: said once
    listed = sorted((e["how"], e["ok"], e["n"]) for e in t.listed()["entries"])
    assert listed == [("key", False, 1), ("key", True, 1), ("no_key", False, 2),
                      ("password", True, 1)]  # fmt: skip


def test_the_entries_are_kept_as_long_as_the_journal(tab, pg_dsn):
    old = date.today() - timedelta(days=400)
    run(pg_dsn, "INSERT INTO team_entries (account_id, day, how, ok) VALUES (%s, %s, 'key', true)",
        tab.id, old)  # fmt: skip
    run(pg_dsn, "DELETE FROM team_entries WHERE day = current_date")
    tab.other().password()
    assert run(pg_dsn, "SELECT day FROM team_entries WHERE account_id = %s", tab.id) == [
        (date.today(),)]  # fmt: skip


def test_the_export_and_the_deletion_take_the_keys(keyed, pg_dsn):
    tab, _, _ = keyed
    r = tab.call("GET", "/api/me/export")
    assert r.status_code == 200, r.text
    data = r.json()["team_access"]
    assert data["keys"] == [{"name": "téléphone", "added": TODAY, "used": None}]
    assert data["entries"][0]["how"] == "password"
    run(pg_dsn, "DELETE FROM accounts WHERE id = %s", tab.id)
    assert run(pg_dsn, "SELECT count(*) FROM account_keys") == [(0,)]
    assert run(pg_dsn, "SELECT count(*) FROM team_entries WHERE account_id = %s", tab.id) == [(0,)]


def test_the_keys_gestures_are_not_the_teams_changes(keyed):
    tab, _, _ = keyed
    r = tab.call("GET", f"/api/review/suivi/journal?start={TODAY}&end={TODAY}")
    assert "key_add" not in r.text


# --- no longer an administrator, no longer an account ---------------------------------------------


@pytest.mark.parametrize("role", ["reviewer", "contributor"])
def test_an_administrator_no_more_has_no_key_any_more(keyed, client, pg_dsn, role):
    """« Réglages », the only place a key is seen and removed, is the administrators'."""
    tab, _, t = keyed
    kob = Tab(client, pg_dsn, "kob")
    kob.password()
    gesture = {"id": tab.id, "role": role}
    asked = kob.post("/api/review/account/role", gesture).json()["for"]
    proof = auth.proofs.draw(auth.digest(kob.jar["session"]), kob.id, asked)
    r = client.post("/api/review/account/role", json=gesture, headers=JSON | {
        "Cookie": f"session={kob.jar['session']}", "X-Proof": proof})  # fmt: skip
    assert r.status_code == 200, r.text
    assert run(pg_dsn, "SELECT count(*) FROM account_keys") == [(0,)]
    assert run(pg_dsn, "SELECT count(*) FROM sessions WHERE account_id = %s", tab.id) == [(0,)]
    assert tab.me().status_code == 401
    lines = run(pg_dsn, "SELECT action, detail FROM admin_log ORDER BY seq DESC LIMIT 2")
    assert lines == [("keys_forget", {"keys": 1, "sessions": 1}),
                     ("role", {"from": "admin", "to": role})]  # fmt: skip
    assert t.password().status_code == (204 if role == "reviewer" else 401)


def test_the_servers_role_command_forgets_them_too(keyed, pg_dsn, capsys):
    tab, _, _ = keyed
    accounts.main(["--dsn", pg_dsn, "role", "kea", "admin"])  # nothing changes for the keys
    assert run(pg_dsn, "SELECT count(*) FROM account_keys") == [(1,)]
    accounts.main(["--dsn", pg_dsn, "role", "kea", "reviewer"])
    assert run(pg_dsn, "SELECT count(*) FROM account_keys") == [(0,)]
    assert "access keys of kea forgotten: 1" in capsys.readouterr().out


def test_deleting_ones_account_asks_the_key_after_the_password(keyed, client, pg_dsn, clock):
    tab, passkey, _ = keyed
    Tab(client, pg_dsn, "kob")  # another administrator is left
    assert said(tab.post("/api/me/delete", {"password": "wrong"})) == (401, "credentials")
    clock.now += 60
    r = tab.post("/api/me/delete", {"password": PASSWORD})
    assert r.status_code == 202, r.text
    bad = passkey.get(r.json()["key"], verified=False)
    r = tab.post("/api/me/delete", {"password": PASSWORD, "credential": bad})
    assert said(r) == (422, "key")
    assert said(tab.post("/api/me/delete", {"password": PASSWORD, "credential": bad})) == (
        422, "served")  # fmt: skip
    o = tab.post("/api/review/reauth/options").json()["key"]  # another purpose's
    assert said(tab.post("/api/me/delete", {"password": PASSWORD, "credential": passkey.get(o)})
                ) == (422, "challenge")  # fmt: skip
    good = passkey.get(tab.post("/api/me/delete", {"password": PASSWORD}).json()["key"])
    assert tab.post("/api/me/delete", {"password": "wrong", "credential": good}).status_code == 401
    assert run(pg_dsn, "SELECT count(*) FROM accounts WHERE pseudonym = 'kea'") == [(1,)]
    clock.now += 60
    assert tab.post("/api/me/delete", {"password": PASSWORD, "credential": good}).status_code == 204
    assert run(pg_dsn, "SELECT count(*) FROM accounts WHERE pseudonym = 'kea'") == [(0,)]


# --- a key lost ---------------------------------------------------------------------------------


def test_the_server_forgets_a_lost_key(keyed, pg_dsn, capsys):
    tab, _, t = keyed
    assert accounts.main(["--dsn", pg_dsn, "forget-keys", "KEA"]) in (0, None)
    assert "forgotten: 1" in capsys.readouterr().out
    assert tab.me().status_code == 401  # its sessions are closed
    assert t.password().status_code == 204
    line = run(pg_dsn, "SELECT actor_id, actor, action, target_name, detail FROM admin_log"
                       " ORDER BY seq DESC LIMIT 1")  # fmt: skip
    assert line == [(None, "", "keys_forget", "kea", {"keys": 1, "sessions": 1})]
    accounts.main(["--dsn", pg_dsn, "forget-keys", "kea"])
    assert "nothing changed" in capsys.readouterr().out


# --- where keys cannot be -----------------------------------------------------------------------


@pytest.mark.parametrize("origin,expected", [
    ("https://preview.test", "preview.test"), ("http://localhost:4750", "localhost"),
    ("https://192.0.2.7", None), ("https://[2001:db8::1]", None), ("http://127.0.0.1:4750", None),
    ("http://preview.test", None), ("", None)])  # fmt: skip
def test_the_rp_id_is_the_origins_host(origin, expected):
    assert keys.rp_id(origin) == expected


def test_a_site_without_a_name_has_no_keys(tab, monkeypatch):
    monkeypatch.setattr(api.settings, "origin", "https://192.0.2.7")
    tab.client.headers["Origin"] = "https://192.0.2.7"
    try:
        assert tab.listed()["available"] is False
    finally:
        del tab.client.headers["Origin"]


def test_the_oldest_challenges_go_first():
    c = keys.Challenges(size=2)
    first, second, third = (c.draw("enter", b"b", "a") for _ in range(3))
    with pytest.raises(keys.Expired):
        c.take(first, "enter", b"b")
    assert c.take(second, "enter", b"b") == "a" and c.take(third, "enter", b"b") == "a"
