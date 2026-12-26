"""What is left of the review before publishing (gone 2026-12-26): its routes answer nothing
any more, what it decided stays readable everywhere the team reads, and the team's gestures
share one rate bucket. The fixtures and `accepted` also serve the other tests of /revue."""

import subprocess
import uuid

import psycopg
import pytest
import sessions
import test_api_app
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb
from test_add import post
from test_api_app import headers

from lacarte import participation, regions
from lacarte.api import app as api

near_wall = test_api_app.near_wall  # a camera near a facade, a fixture
SCRIPT = regions.ROOT / "db" / "test_authors.sh"


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn):
    sessions.configure(pg_dsn)
    with TestClient(api.app) as c:
        yield c


@pytest.fixture(autouse=True)
def fresh(pg_dsn, client):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions CASCADE")
    api.limits.hits.clear()
    yield
    subprocess.run([SCRIPT, "", pg_dsn], check=True, capture_output=True)


@pytest.fixture(scope="module")
def build_id(pg_dsn, pg_loaded):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT build_id FROM meta").fetchone()[0]


def decided(dsn, uid, decision="validated", action="decide"):
    """`uid` as the review of before decided it: never published, its status, who and when,
    and its journal line."""
    rev = sessions.account_id("rev", dsn)
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute("SET session_replication_role = replica")
        cam, author, name = conn.execute(
            "UPDATE contributions c SET status = %s, decided_by_id = %s, decided_on ="
            " current_date, published_on = NULL, published_seq = NULL, points = NULL"
            " FROM accounts a WHERE a.id = c.author_id AND c.uuid = %s"
            " RETURNING c.camera_id, a.id, a.pseudonym", (decision, rev, uid),
        ).fetchone()  # fmt: skip
        conn.execute(
            "INSERT INTO admin_log (actor, actor_id, action, target_account, target_name,"
            " target, detail) VALUES ('rev', %s, %s, %s, %s, %s, %s)",
            (rev, action, author, name, uid,
             Jsonb({"from": "pending", "to": decision, "camera": cam})),
        )  # fmt: skip


@pytest.mark.parametrize(
    "path",
    ["decide", "decide-on-site", "undo", "queue", "camera", "account/suspend", "suivi/queue"],
)
def test_the_routes_of_the_old_review_are_gone(client, path):
    for r in (client.get(f"/api/review/{path}", headers=headers("rev")),
              client.post(f"/api/review/{path}", json={}, headers=headers("rev"))):  # fmt: skip
        assert r.status_code in (404, 405), (path, r.status_code)
    routes = {getattr(r, "path", "") for r in api.app.routes}
    assert f"/api/review/{path}" not in routes


def test_what_the_old_review_decided_stays_readable(client, near_wall, build_id, pg_dsn):
    cam = near_wall[0].camera_id
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM admin_log")
    yes, _ = post(client, cam, build_id, "shape", answer="dome")
    no, _ = post(client, cam, build_id, "height", who="bob", answer="upper")
    site, _ = post(client, cam, build_id, "direction", who="bob", direction=90)
    decided(pg_dsn, yes)
    decided(pg_dsn, no, "rejected")
    decided(pg_dsn, site, action="on_site")

    def get(path, **params):
        r = client.get(f"/api/review/{path}", params=params, headers=headers("rev"))
        assert r.status_code == 200, (path, r.text)
        return r.json()

    lines = get("log", type="decisions")["entries"]
    assert [(e["action"], e["target"], e["detail"]["to"], e["camera"]) for e in lines] == [
        ("on_site", site, "validated", cam), ("decide", no, "rejected", cam),
        ("decide", yes, "validated", cam)]  # fmt: skip
    # « Changements »: what was accepted, said so, never undone from there; what was refused
    # never appeared. The team's gestures: the three decisions, none reversible.
    shown = {i["uuid"]: (e["account"]["pseudonym"], i["status"])
             for e in get("suivi/changes")["entries"] for i in e.get("infos", [])}  # fmt: skip
    assert shown == {yes: ("ana", "accepted"), site: ("bob", "accepted")}
    sheet = get("suivi/change", key=next(
        e["key"] for e in get("suivi/changes", what="edits")["entries"]
        if e["account"]["pseudonym"] == "ana"))  # fmt: skip
    assert sheet["undo"]["uuids"] == [] and sheet["restore"]["uuids"] == []
    team = get("suivi/changes", what="team")["entries"]
    assert sorted(e["action"] for e in team) == ["decide", "on_site"]  # a run of one action
    assert not any(e["undoable"] for e in team)
    get("suivi/journal")
    get("suivi/watch")
    rows = {r["uuid"]: r["status"] for r in get("contributions")["contributions"]}
    assert rows == {yes: "validated", no: "rejected", site: "validated"}
    account = get("account", id=sessions.account_id("bob"))
    assert (account["accepted"], account["rejected"]) == (1, 1)
    get("suivi/account", id=sessions.account_id("bob"))


def test_the_team_s_gestures_share_one_rate_bucket(client, near_wall, build_id, monkeypatch):
    """limits.review_per_minute counts them together; over it, 429 rate; another member of
    the team has their own bucket."""
    rules = participation.rules()
    limited = {**rules, "limits": {**rules["limits"], "review_per_minute": 3}}
    monkeypatch.setattr(participation, "rules", lambda: limited)
    cam = near_wall[0].camera_id
    a, _ = post(client, cam, build_id, "shape", answer="dome")
    b, _ = post(client, cam, build_id, "height", who="bob", answer="upper")

    def gesture(what, body, who="rev"):
        return client.post(f"/api/review/suivi/{what}", json=body, headers=headers(who))

    got = [gesture("undo", {"uuids": [a]}), gesture("restore", {"uuids": [a]}),
           gesture("undo", {"uuids": [b]}), gesture("restore", {"uuids": [b]})]  # fmt: skip
    assert [r.status_code for r in got] == [200, 200, 200, 429]
    assert got[-1].json() == {"error": "rate"}
    sessions.account_id("rev2", role="admin")
    assert gesture("restore", {"uuids": [b]}, "rev2").status_code == 200
    assert gesture("undo", {"uuids": [str(uuid.uuid4())]}, "rev2").status_code < 500
