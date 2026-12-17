"""The API in production before migration 028 (commit PROD), run on a database migrated to 028
with rows in every new status and kind: deploy/rollback.sh swaps the API back but never the
schema (spec of Surveillance Go, section 0.3), so that API must still answer — none of its
reading routes a 5xx. The old tree is taken from git (`git archive`), served as a subprocess
on this machine's PostgreSQL; skipped where the commit is not in the clone (a shallow CI
checkout)."""

from __future__ import annotations

import json
import os
import socket
import subprocess
import sys
import tarfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

import psycopg
import pytest
from apiserver import BENCH_PASSWORD, bench_accounts
from psycopg.types.json import Jsonb
from test_db import other_database

from lacarte import db, regions
from lacarte.api import auth

PROD = "906af45"
ORIGIN = "http://localhost:4173"


def has_commit(rev: str) -> bool:
    r = subprocess.run(["git", "-C", str(regions.ROOT), "cat-file", "-e", f"{rev}^{{commit}}"],
                       capture_output=True)  # fmt: skip
    return r.returncode == 0


pytestmark = pytest.mark.skipif(not has_commit(PROD), reason=f"commit {PROD} not in this clone")


def old_tree(dest: Path) -> Path:
    """The API's code, rules and regions as of PROD."""
    archive = dest / "old.tar"
    subprocess.run(["git", "-C", str(regions.ROOT), "archive", "-o", str(archive), PROD,
                    "pipeline", "rules", "regions.yaml"], check=True)  # fmt: skip
    with tarfile.open(archive) as t:
        t.extractall(dest / "old", filter="data")
    return dest / "old"


def call(base: str, path: str, params=None, headers=None, body=None) -> tuple[int, str, dict]:
    """(status, text, headers) of a GET, or of a JSON POST with `body` (stdlib only)."""
    url = base + path + ("?" + urllib.parse.urlencode(params) if params else "")
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            **(headers or {}),
            **({"Content-Type": "application/json"} if body is not None else {}),
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, r.read().decode(), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode(), dict(e.headers)


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


CAMERA_ROW = (
    "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
    " build_id, author_id, day, geom, payload, body_sha256, osm_tags, answer, status,"
    " direction_deg, target) SELECT %(uuid)s, %(kind)s, camera_id, osm_type, osm_id,"
    " osm_version, (SELECT build_id FROM meta), %(author)s, current_date, geom, %(payload)s,"
    " 'x', tags, %(answer)s, %(status)s, %(deg)s, NULL FROM cameras WHERE camera_id = %(cam)s"
)
ADDED_ROW = (
    "INSERT INTO contributions (uuid, kind, camera_id, build_id, author_id, day, geom,"
    " payload, body_sha256, osm_tags, answer, status, target) SELECT %(uuid)s, %(kind)s,"
    " %(cam)s, (SELECT build_id FROM meta), %(author)s, current_date,"
    " ST_Translate(geom, 7, 7), %(payload)s, 'x', '{}', %(answer)s, %(status)s, %(target)s"
    " FROM cameras WHERE camera_id = %(near)s"
)


def seed(dsn: str) -> dict:
    """Rows in each new status and kind, an undo's event, a living field, the journal's new
    actions; returns what the routes ask about."""
    import uuid as uuidlib

    def u() -> str:
        return str(uuidlib.uuid4())

    with psycopg.connect(dsn, autocommit=True) as conn:
        ana, rev = (conn.execute("SELECT id FROM accounts WHERE pseudonym = %s", (n,)).fetchone()[0]
                    for n in ("ana", "rev"))  # fmt: skip
        cams = [
            r[0]
            for r in conn.execute(
                "SELECT camera_id FROM cameras WHERE NOT indoor ORDER BY camera_id LIMIT 3"
            )
        ]
        one, two, three = cams
        base = {"author": ana, "payload": Jsonb({}), "answer": None, "deg": None}
        rows = [
            {"kind": "move", "cam": one, "status": "published"},
            {"kind": "verify", "cam": one, "status": "published", "answer": "present"},
            {"kind": "direction", "cam": one, "status": "undone", "deg": 90},
            {"kind": "name", "cam": one, "status": "published", "answer": "Le Gros Œil"},
            {
                "kind": "verify",
                "cam": two,
                "status": "pending",
                "answer": "not_found",
                "payload": Jsonb({"request": "remove"}),
            },
            {"kind": "verify", "cam": two, "status": "pending", "answer": "not_found"},
            {"kind": "shape", "cam": two, "status": "validated", "answer": "dome"},
            {
                "kind": "verify",
                "cam": three,
                "status": "published",
                "answer": "not_found",
                "payload": Jsonb({"request": "remove"}),
            },
            {"kind": "name", "cam": three, "status": "undone", "answer": "Vieux nom"},
        ]
        uids = {}
        for r in rows:
            uid = u()
            status = r["status"]
            conn.execute(
                CAMERA_ROW,
                {**base, **r, "uuid": uid, "status": "published" if status == "undone" else status},
            )
            uids.setdefault(r["kind"], uid)
            if status == "undone":
                conn.execute("UPDATE contributions SET status = 'undone', undone_on = current_date,"
                             " undone_by_id = %s, undone_why = 'team' WHERE uuid = %s",
                             (rev, uid))  # fmt: skip
                conn.execute("INSERT INTO contribution_events (uuid, action, by_team, why)"
                             " VALUES (%s, 'undo', true, 'team')", (uid,))  # fmt: skip
            if status == "validated":
                conn.execute("UPDATE contributions SET decided_by_id = %s, decided_on ="
                             " current_date WHERE uuid = %s", (rev, uid))  # fmt: skip
        # An added camera, published, with a published answer and an undone one.
        add = u()
        added = "c" + add.replace("-", "")[:12]
        conn.execute(
            ADDED_ROW,
            {
                **base,
                "uuid": add,
                "kind": "add",
                "cam": added,
                "near": one,
                "status": "published",
                "target": None,
                "payload": Jsonb({"placement": "free", "name": "Nouvelle"}),
            },
        )
        for kind, answer, status in (("shape", "bullet", "published"),
                                     ("height", "first", "undone")):  # fmt: skip
            uid = u()
            conn.execute(ADDED_ROW, {**base, "uuid": uid, "kind": kind, "cam": added,
                                     "near": one, "status": "published", "target": add,
                                     "answer": answer})  # fmt: skip
            if status == "undone":
                conn.execute("UPDATE contributions SET status = 'undone', undone_on = current_date,"
                             " undone_by_id = %s, undone_why = 'author' WHERE uuid = %s",
                             (ana, uid))  # fmt: skip
        conn.execute("INSERT INTO live_fields (camera_id, bands) VALUES (%s, %s), (%s, %s)",
                     (one, Jsonb({"type": "FeatureCollection", "features": []}), added,
                      Jsonb({"type": "FeatureCollection", "features": []})))  # fmt: skip
        for action, target in (
            ("publish", uids["verify"]),
            ("refuse", uids["shape"]),
            ("revert", uids["direction"]),
            ("restore", uids["move"]),
        ):
            conn.execute("INSERT INTO admin_log (actor_id, actor, action, target_account,"
                         " target_name, target, detail) VALUES (%s, 'rev', %s, %s, 'ana', %s,"
                         " %s)", (rev, action, ana, target,
                                  Jsonb({"from": "pending", "to": "published",
                                         "camera": one})))  # fmt: skip
        token = auth.open_session(conn, ana, date.today())
    return {"cameras": [one, two, three, added], "token": token, "uuids": uids}


@pytest.fixture(scope="module")
def old_api(pg_dsn, pg_loaded, tmp_path_factory):
    _, out = pg_loaded
    sql = ["psql", "-X", "-q", pg_dsn, "-c"]
    subprocess.run([*sql, "DROP DATABASE IF EXISTS rehearsal"], check=True)
    subprocess.run([*sql, "CREATE DATABASE rehearsal"], check=True)
    dsn = other_database(pg_dsn, "rehearsal")
    db.migrate(dsn)
    db.load(out, dsn)
    bench_accounts(dsn, ["ana", "rev"], {"rev"}, frozenset({"rev"}))
    seeded = seed(dsn)
    tree = old_tree(tmp_path_factory.mktemp("rehearsal"))
    port = free_port()
    env = {**os.environ, "PYTHONPATH": str(tree / "pipeline"), "LACARTE_DSN": dsn,
           "ALLOWED_ORIGIN": ORIGIN, "SESSION_COOKIE": "local", "OSM_SYNC_THREAD": "off",
           "RETENTION_THREAD": "off"}  # fmt: skip
    proc = subprocess.Popen(
        [sys.executable, "-c", "import lacarte.api.app as a, uvicorn;"
         f" assert a.__file__.startswith({str(tree)!r}), a.__file__;"
         f" uvicorn.run(a.app, host='127.0.0.1', port={port}, log_level='warning')"],
        env=env, cwd=tree, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
    )  # fmt: skip
    base = f"http://127.0.0.1:{port}"
    try:
        for _ in range(200):
            if proc.poll() is not None:
                raise AssertionError(proc.stdout.read())
            try:
                call(base, "/api/config")
                break
            except OSError:
                time.sleep(0.05)
        yield base, seeded
    finally:
        proc.terminate()
        proc.wait(timeout=10)
        log = proc.stdout.read()
        assert "unhandled" not in log, log


def test_the_old_api_reads_every_new_status_without_a_5xx(old_api):
    base, seeded = old_api
    one, two, three, added = seeded["cameras"]
    signed = {"Cookie": f"session={seeded['token']}"}
    status, text, headers = call(
        base,
        "/api/review/session",
        headers={"Origin": ORIGIN},
        body={"pseudonym": "rev", "password": BENCH_PASSWORD},
    )
    assert status in (200, 204), text
    cookie = {k.lower(): v for k, v in headers.items()}["set-cookie"].split(";")[0]
    privileged = {"Cookie": cookie}
    calls = [
        ("/api/proposals", {"bbox": "2.20,48.87,2.26,48.91"}, {}),
        *[("/api/proposals", {"camera": cam}, {}) for cam in (one, two, three, added)],
        *[("/api/history", {"camera": cam}, {}) for cam in (one, two, three, added)],
        ("/api/me", {}, signed),
        ("/api/me/contributions", {}, signed),
        ("/api/me/score", {}, signed),
        ("/api/me/points", {}, signed),
        ("/api/me/export", {}, signed),
        ("/api/leaderboard", {}, signed),
        *[
            ("/api/review/queue", {"filter": w}, privileged)
            for w in ("todo", "conflicts", "names", "osm", "all")
        ],
        *[("/api/review/camera", {"camera": cam}, privileged) for cam in (one, two, three, added)],
        *[
            ("/api/review/contributions", {"camera": cam}, privileged)
            for cam in (one, two, three, added)
        ],
        ("/api/review/contributions", {}, privileged),
        ("/api/review/log", {}, privileged),
        ("/api/review/accounts", {}, privileged),
        ("/api/review/hidden", {}, privileged),
        ("/api/review/me", {}, privileged),
        ("/api/review/stats", {}, privileged),
    ]
    answers = {}
    for path, params, headers in calls:
        status, text, _ = call(base, path, params, headers)
        answers[(path, tuple(params.items()))] = status
        assert status < 500, (path, params, text)
    # The calls that need their session got past it (a 401 would hide a 5xx behind it).
    assert {s for (p, _), s in answers.items() if p.startswith(("/api/me", "/api/review"))
            and p != "/api/review/contributions"} <= {200}, answers  # fmt: skip


def test_the_old_api_refuses_to_decide_a_new_status_without_a_5xx(old_api):
    """What the old review and the author may still try on the new rows: a 4xx (the old
    routes' own status checks, then the trigger)."""
    base, seeded = old_api
    published, undone = seeded["uuids"]["move"], seeded["uuids"]["direction"]
    _, _, headers = call(
        base,
        "/api/review/session",
        headers={"Origin": ORIGIN},
        body={"pseudonym": "rev", "password": BENCH_PASSWORD},
    )
    cookie = {k.lower(): v for k, v in headers.items()}["set-cookie"].split(";")[0]
    review = {"Origin": ORIGIN, "Cookie": cookie}
    author = {"Origin": ORIGIN, "Cookie": f"session={seeded['token']}"}
    for uid in (published, undone):
        for decision in ("validated", "rejected"):
            status, text, _ = call(
                base, "/api/review/decide", headers=review, body={"uuid": uid, "decision": decision}
            )
            assert 400 <= status < 500, text
        status, text, _ = call(base, "/api/review/undo", headers=review, body={"uuids": [uid]})
        assert 400 <= status < 500, text
        status, text, _ = call(
            base, "/api/contributions/withdraw", headers=author, body={"uuid": uid}
        )
        assert 400 <= status < 500, text
