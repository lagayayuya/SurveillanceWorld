"""The API in production before migration 028 (commit PROD), run on a database migrated to 028
with rows in every new status and kind: deploy/rollback.sh swaps the API back but never the
schema (spec of Surveillance Go, section 0.3), so that API must still answer — none of its
reading routes a 5xx. The old tree is taken from git (`git archive`), served as a subprocess
on this machine's PostgreSQL; skipped where the commit is not in the clone (a shallow CI
checkout)."""

from __future__ import annotations

import contextlib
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
from psycopg.conninfo import make_conninfo
from psycopg.types.json import Jsonb
from test_db import other_database

from lacarte import db, regions
from lacarte.api import auth

PROD = "906af45"
# The API before migration 037 (the day « public » was chosen having been told what it shows):
# the settings write `accounts.public` alone.
BEFORE_037 = "568c2956"
ORIGIN = "http://localhost:4173"


def has_commit(rev: str) -> bool:
    r = subprocess.run(["git", "-C", str(regions.ROOT), "cat-file", "-e", f"{rev}^{{commit}}"],
                       capture_output=True)  # fmt: skip
    return r.returncode == 0


pytestmark = pytest.mark.skipif(not has_commit(PROD), reason=f"commit {PROD} not in this clone")


def old_tree(dest: Path, rev: str = PROD) -> Path:
    """The API's code, rules and regions as of `rev`."""
    archive = dest / "old.tar"
    subprocess.run(["git", "-C", str(regions.ROOT), "archive", "-o", str(archive), rev,
                    "pipeline", "rules", "regions.yaml"], check=True)  # fmt: skip
    with tarfile.open(archive) as t:
        t.extractall(dest / "old", filter="data")
    return dest / "old"


def call(base: str, path: str, params=None, headers=None, body=None,
         method: str | None = None) -> tuple[int, str, dict]:  # fmt: skip
    """(status, text, headers) of a GET, or of a JSON POST (or `method`) with `body` (stdlib
    only)."""
    url = base + path + ("?" + urllib.parse.urlencode(params) if params else "")
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        url,
        data=data,
        method=method,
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
            # Migration 030's gestures (the suivi): the old journal must read them too.
            ("sweep", uids["verify"]),
            ("settle", uids["shape"]),
            ("merge", uids["move"]),
            ("name", uids["verify"]),
            ("limit", uids["verify"]),
            ("dismiss", uids["verify"]),
            ("threshold", uids["verify"]),
            ("reverse", uids["verify"]),
        ):
            conn.execute("INSERT INTO admin_log (actor_id, actor, action, target_account,"
                         " target_name, target, detail) VALUES (%s, 'rev', %s, %s, 'ana', %s,"
                         " %s)", (rev, action, ana, target,
                                  Jsonb({"from": "pending", "to": "published",
                                         "camera": one})))  # fmt: skip
        conn.execute("INSERT INTO suivi_dismissals (alert, subject, day) VALUES"
                     " ('burst', 'ana', current_date)")  # fmt: skip
        # Migration 031: a line a merge took to another camera, its source undone; a deletion
        # decided in one line of the journal; where a member of the team has got to.
        carried, copied = u(), u()
        conn.execute(CAMERA_ROW, {**base, "uuid": carried, "kind": "tilt", "cam": two,
                                  "status": "published", "answer": "slight"})  # fmt: skip
        conn.execute("UPDATE contributions SET status = 'undone', undone_on = current_date,"
                     " undone_by_id = %s, undone_why = 'merge' WHERE uuid = %s",
                     (rev, carried))  # fmt: skip
        conn.execute("INSERT INTO contribution_events (uuid, action, by_team, why)"
                     " VALUES (%s, 'undo', true, 'merge')", (carried,))  # fmt: skip
        conn.execute(CAMERA_ROW, {**base, "uuid": copied, "kind": "tilt", "cam": three,
                                  "status": "published", "answer": "slight"})  # fmt: skip
        conn.execute("UPDATE contributions SET merged_from = %s WHERE uuid = %s",
                     (carried, copied))  # fmt: skip
        conn.execute("INSERT INTO admin_log (actor_id, actor, action, detail) VALUES"
                     " (%s, 'rev', 'removal', %s)",
                     (rev, Jsonb({"camera": one, "decision": "keep", "lines": []})))  # fmt: skip
        conn.execute("INSERT INTO suivi_marks (account_id, published, gesture) VALUES"
                     " (%s, 3, 2)", (rev,))  # fmt: skip
        conn.execute("INSERT INTO suivi_looked (account_id, line, published) VALUES"
                     " (%s, 'n42:2026-12-17', 4)", (rev,))  # fmt: skip
        # The game (migration 029): points and payload.game on the new rows (the old ones
        # keep NULL), a held name waiting, one refused, the « noms » switch.
        conn.execute("UPDATE contributions SET points = 20, payload = payload || %s"
                     " WHERE status IN ('published', 'undone')",
                     (Jsonb({"game": {"step": "rare", "lines": {"height": 20},
                                      "commune": "92062"}}),))  # fmt: skip
        # Held names: received undone, why alert, by no one; the add's refused by the team.
        held = {"held": True, "name_alert": True}
        conn.execute(CAMERA_ROW, {
            **base, "uuid": (h1 := u()), "kind": "name", "cam": two, "status": "published",
            "answer": "Jean Dupont", "payload": Jsonb(held)})  # fmt: skip
        h2 = u()
        conn.execute(ADDED_ROW, {**base, "uuid": h2, "kind": "name", "cam": added, "near": one,
                                 "status": "published", "target": add, "answer": "Marie Coupole",
                                 "payload": Jsonb({**held, "origin": "add"})})  # fmt: skip
        conn.execute("UPDATE contributions SET status = 'undone', undone_on = current_date,"
                     " undone_why = 'alert', points = 0 WHERE uuid IN (%s, %s)",
                     (h1, h2))  # fmt: skip
        conn.execute("INSERT INTO contribution_events (uuid, action, by_team, why)"
                     " VALUES (%s, 'undo', true, 'alert')", (h2,))  # fmt: skip
        token = auth.open_session(conn, ana, date.today())
    return {"cameras": [one, two, three, added], "token": token, "uuids": uids}


@pytest.fixture(scope="module")
def old_api(pg_dsn, pg_loaded, tmp_path_factory):
    _, out = pg_loaded
    sql = ["psql", "-X", "-q", pg_dsn, "-c"]
    subprocess.run([*sql, "DROP DATABASE IF EXISTS rehearsal"], check=True)
    subprocess.run([*sql, "CREATE DATABASE rehearsal"], check=True)
    dsn = other_database(pg_dsn, "rehearsal")
    # As bootstrap.sh sets production up: the API's role, reading by default privileges,
    # the rest granted by the migrations; the old API connects as that role, so that
    # migration 028's guard and receipt trigger judge its every write.
    subprocess.run([*sql[:-2], dsn, "-c",
                    "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname ="
                    " 'preview_api') THEN CREATE ROLE preview_api; END IF; END $$;"
                    " ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES"
                    " TO preview_api"], check=True)  # fmt: skip
    db.migrate(dsn)
    db.load(out, dsn)
    bench_accounts(dsn, ["ana", "rev", "bob", "carla", "del", "eve"], {"rev"},
                   frozenset({"rev"}))  # fmt: skip
    seeded = seed(dsn)
    tree = old_tree(tmp_path_factory.mktemp("rehearsal"))
    with served(tree, dsn) as base:
        yield base, {**seeded, "dsn": dsn}


@contextlib.contextmanager
def served(tree: Path, dsn: str):
    """The API of `tree` as a subprocess on `dsn`, as the API's role; its base address."""
    port = free_port()
    api_dsn = make_conninfo(dsn, options="-c role=preview_api")
    with psycopg.connect(api_dsn) as conn:
        assert conn.execute("SELECT current_user").fetchone()[0] == "preview_api"
    env = {**os.environ, "PYTHONPATH": str(tree / "pipeline"), "LACARTE_DSN": api_dsn,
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
        yield base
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


# --- the old API's own writes, as its role, after a rollback ---------------------------------


def signed_in(base: str, who: str) -> dict:
    """A contributor's session through the old sign-in: the headers of its writes."""
    status, text, headers = call(base, "/api/session", headers={"Origin": ORIGIN},
                                 body={"pseudonym": who, "password": BENCH_PASSWORD})  # fmt: skip
    assert status == 204, text
    cookie = {k.lower(): v for k, v in headers.items()}["set-cookie"].split(";")[0]
    return {"Origin": ORIGIN, "Cookie": cookie}


def team(base: str) -> dict:
    """The administrator's privileged session, its password given again (reauth)."""
    status, text, headers = call(base, "/api/review/session", headers={"Origin": ORIGIN},
                                 body={"pseudonym": "rev", "password": BENCH_PASSWORD})  # fmt: skip
    assert status in (200, 204), text
    cookie = {k.lower(): v for k, v in headers.items()}["set-cookie"].split(";")[0]
    h = {"Origin": ORIGIN, "Cookie": cookie}
    status, text, _ = call(base, "/api/review/reauth", headers=h,
                           body={"password": BENCH_PASSWORD})  # fmt: skip
    assert status in (200, 204), text
    return h


def owner_sql(dsn: str, query: str, args=()) -> list[tuple]:
    with psycopg.connect(dsn, autocommit=True) as conn:
        cur = conn.execute(query, args)
        return cur.fetchall() if cur.description else []


def fresh_cameras(dsn: str) -> list[tuple[str, float, float]]:
    """Outdoor cameras the seed left alone: (id, x, y) in metres."""
    return owner_sql(dsn, "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras WHERE NOT indoor"
                          " ORDER BY camera_id OFFSET 3 LIMIT 3")  # fmt: skip


def post(base: str, h: dict, build: str, **body) -> str:
    import uuid as uuidlib

    uid = str(uuidlib.uuid4())
    status, text, _ = call(base, "/api/contributions", headers=h, body={
        "uuid": uid, "build_id": build, "day": date.today().isoformat(), "on_site": True,
        **body})  # fmt: skip
    assert status == 200, (body, text)
    assert json.loads(text)["status"] == "pending", text
    return uid


def test_the_old_api_still_receives_withdraws_and_decides_as_its_role(old_api):
    from lacarte.api import live

    base, seeded = old_api
    dsn = seeded["dsn"]
    build = owner_sql(dsn, "SELECT build_id FROM meta")[0][0]
    (four, x4, y4), (five, x5, y5), (six, *_) = fresh_cameras(dsn)
    ana, bob = signed_in(base, "ana"), signed_in(base, "bob")
    lon, lat = live.to_lonlat(x4 + 8, y4 + 8)
    mine = {
        "add": post(base, ana, build, kind="add", lon=lon, lat=lat, placement="free"),
        "move": post(base, ana, build, kind="move", camera=four,
                     **dict(zip(("lon", "lat"), live.to_lonlat(x4 + 3, y4), strict=True)),
                     placement="free"),
        "shape": post(base, ana, build, kind="shape", camera=four, answer="dome"),
        "direction": post(base, ana, build, kind="direction", camera=four, direction=90),
        "operator": post(base, ana, build, kind="operator", camera=four, answer="public"),
        "present": post(base, ana, build, kind="verify", camera=five, answer="present"),
        "not_found": post(base, ana, build, kind="verify", camera=six, answer="not_found"),
    }  # fmt: skip
    theirs = post(base, bob, build, kind="move", camera=five, placement="free",
                  **dict(zip(("lon", "lat"), live.to_lonlat(x5 + 3, y5), strict=True)))  # fmt: skip
    mine["agree"] = post(base, ana, build, kind="agree", camera=five, target=theirs)
    rows = dict(
        (u, r)
        for u, *r in owner_sql(
            dsn,
            "SELECT uuid::text, status, received_on, published_on, published_seq"
            " FROM contributions WHERE uuid = ANY(%s::uuid[])",
            ([*mine.values(), theirs],),
        )
    )
    assert len(rows) == 9
    for uid, (status, received, on, seq) in rows.items():
        assert (status, received, on, seq) == ("pending", date.today(), None, None), uid
    # The author withdraws one.
    status, text, _ = call(base, "/api/contributions/withdraw", headers=ana,
                           body={"uuid": mine["shape"]})  # fmt: skip
    assert status == 200, text
    # The old review decides one each way, then undoes both.
    review = team(base)
    rev = owner_sql(dsn, "SELECT id::text FROM accounts WHERE pseudonym = 'rev'")[0][0]
    for uid, decision in ((mine["direction"], "validated"), (mine["operator"], "rejected")):
        status, text, _ = call(base, "/api/review/decide", headers=review,
                               body={"uuid": uid, "decision": decision})  # fmt: skip
        assert status == 200, text

    def state(*keys):
        return [tuple(r) for r in owner_sql(
            dsn, "SELECT status, decided_by_id::text FROM contributions"
                 " WHERE uuid = ANY(%s::uuid[]) ORDER BY array_position(%s::uuid[], uuid)",
            ([mine[k] for k in keys], [mine[k] for k in keys]))]  # fmt: skip

    ana_id = owner_sql(dsn, "SELECT id::text FROM accounts WHERE pseudonym = 'ana'")[0][0]
    assert state("shape", "direction", "operator") == [
        ("withdrawn", ana_id), ("validated", rev), ("rejected", rev)]  # fmt: skip
    status, text, _ = call(base, "/api/review/undo", headers=review,
                           body={"uuids": [mine["direction"], mine["operator"]]})  # fmt: skip
    assert status == 200, text
    assert state("direction", "operator") == [("pending", None), ("pending", None)]
    # On site, the add with its answers; then validated again for the owner's side below.
    status, text, _ = call(base, "/api/review/decide-on-site", headers=review,
                           body={"camera": four})  # fmt: skip
    assert status == 200, text
    status, text, _ = call(base, "/api/review/decide", headers=review,
                           body={"uuid": mine["present"], "decision": "validated"})  # fmt: skip
    assert status == 200, text
    # The review's other writes: a camera hidden and shown, a setting, the journal read.
    for hide in (True, False):
        status, text, _ = call(base, "/api/review/hidden", headers=review,
                               body={"camera": six, "hide": hide})  # fmt: skip
        assert status in (200, 204), text
    for value in (False, True):
        status, text, _ = call(base, "/api/review/settings", headers=review,
                               body={"key": "signups_open", "value": value})  # fmt: skip
        assert status in (200, 204), text
    status, text, _ = call(base, "/api/review/log", headers=review)
    assert status == 200 and "hide" in text, text
    # Nothing it wrote was published: the old API never writes the new statuses.
    assert owner_sql(
        dsn,
        "SELECT count(*) FROM contributions WHERE uuid = ANY(%s::uuid[])"
        " AND published_on IS NOT NULL",
        (list(mine.values()),),
    ) == [(0,)]


def lived(dsn: str, who: str, camera: str) -> list[str]:
    """As the new API left them on `who`'s account before the rollback: a published change,
    one she undid herself (with its event), and a pending one."""
    import uuid as uuidlib

    aid = owner_sql(dsn, "SELECT id FROM accounts WHERE pseudonym = %s", (who,))[0][0]
    out = []
    for kind, answer, status in (("shape", "dome", "published"), ("tilt", "steep", "published"),
                                 ("height", "first", "pending")):  # fmt: skip
        uid = str(uuidlib.uuid4())
        owner_sql(dsn, CAMERA_ROW, {"uuid": uid, "kind": kind, "cam": camera, "author": aid,
                                    "payload": Jsonb({}), "answer": answer, "status": status,
                                    "deg": None})  # fmt: skip
        out.append(uid)
    owner_sql(
        dsn,
        "UPDATE contributions SET status = 'undone', undone_on = current_date,"
        " undone_by_id = author_id, undone_why = 'author' WHERE uuid = %s",
        (out[1],),
    )
    owner_sql(dsn, "INSERT INTO contribution_events (uuid, action, by_team, why)"
                   " VALUES (%s, 'undo', false, 'author')", (out[1],))  # fmt: skip
    return out


def test_the_old_account_routes_write_as_its_role(old_api):
    base, seeded = old_api
    dsn = seeded["dsn"]
    (cam, *_), *_ = fresh_cameras(dsn)
    bob = signed_in(base, "bob")
    for path in ("/api/me/leaderboard", "/api/me/history-pseudonym"):
        status, text, _ = call(base, path, headers=bob, body={"on": True}, method="PUT")
        assert status == 204, text
    status, text, _ = call(base, "/api/me/export", headers=bob)
    assert status == 200, text
    status, text, _ = call(base, "/api/me/password", headers=bob,
                           body={"current": BENCH_PASSWORD, "new": BENCH_PASSWORD})  # fmt: skip
    assert status == 204, text
    # « Supprimer mon compte » with published, undone (and its event) and pending rows.
    rows = lived(dsn, "del", cam)
    status, text, _ = call(base, "/api/me/delete", headers=signed_in(base, "del"),
                           body={"password": BENCH_PASSWORD})  # fmt: skip
    assert status == 204, text
    kept = owner_sql(dsn, "SELECT status, author_id, undone_by_id, undone_why FROM contributions"
                          " WHERE uuid = ANY(%s::uuid[]) ORDER BY array_position(%s::uuid[], uuid)",
                     (rows, rows))  # fmt: skip
    assert kept == [("published", None, None, None), ("undone", None, None, "author"),
                    ("pending", None, None, None)]  # fmt: skip
    assert owner_sql(dsn, "SELECT count(*) FROM contribution_events WHERE uuid = %s",
                     (rows[1],)) == [(1,)]  # fmt: skip
    # The administrator: disable and enable, cut, suspend (a pending row rejected, the
    # published one left), delete an account with new rows.
    review = team(base)
    ids = dict(owner_sql(dsn, "SELECT pseudonym, id::text FROM accounts"
                              " WHERE pseudonym IN ('bob', 'carla', 'eve')"))  # fmt: skip
    for path, body in (("state", {"id": ids["bob"], "disabled": True}),
                       ("state", {"id": ids["bob"], "disabled": False}),
                       ("cut", {"id": ids["bob"]})):  # fmt: skip
        status, text, _ = call(base, f"/api/review/account/{path}", headers=review, body=body)
        assert status in (200, 204), (path, text)
    carla = lived(dsn, "carla", cam)
    status, text, _ = call(base, "/api/review/account/suspend", headers=review,
                           body={"id": ids["carla"]})  # fmt: skip
    assert status == 200, text
    assert [s for (s,) in owner_sql(
        dsn, "SELECT status FROM contributions WHERE uuid = ANY(%s::uuid[])"
             " ORDER BY array_position(%s::uuid[], uuid)", (carla, carla))] == [
        "published", "undone", "rejected"]  # fmt: skip
    eve = lived(dsn, "eve", cam)
    status, text, _ = call(base, "/api/review/account/delete", headers=review,
                           body={"id": ids["eve"], "pseudonym": "eve"})  # fmt: skip
    assert status == 204, text
    assert owner_sql(dsn, "SELECT count(*) FROM contributions WHERE uuid = ANY(%s::uuid[])"
                          " AND author_id IS NULL", (eve,)) == [(3,)]  # fmt: skip
    # OSM's sign-up writes the account as the old API does, its new columns by default.
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute("SET ROLE preview_api")
        conn.execute(
            "INSERT INTO accounts (pseudonym, created_month, osm_id, osm_server)"
            " VALUES ('osmien', %s, 4242, 'live')",
            (date.today().replace(day=1),),
        )
        conn.execute("RESET ROLE")
        assert conn.execute(
            "SELECT created_on, daily_limit, public FROM accounts WHERE pseudonym = 'osmien'"
        ).fetchone() == (date.today(), None, False)


def test_the_owner_s_deploy_settles_and_exports_as_before(old_api, tmp_path, monkeypatch):
    """What a later deploy runs on that database (db/settle.sh, `lacarte contrib export`):
    the accepted rows settled, published and undone ones untouched; the export the same
    bytes with or without them."""
    from lacarte import contrib

    base, seeded = old_api
    dsn = seeded["dsn"]
    build = owner_sql(dsn, "SELECT build_id FROM meta")[0][0]
    statuses = dict(owner_sql(dsn, "SELECT uuid::text, status FROM contributions"))
    new = {u for u, s in statuses.items() if s in ("published", "undone")}
    accepted = {u for u, s in statuses.items() if s == "validated"}
    assert new and accepted
    monkeypatch.setattr(regions, "CONTRIB_ROOT", tmp_path)

    def exported():
        contrib.export(dsn=dsn)
        return regions.load("ci").contrib_file.read_bytes()

    before = exported()
    assert all(u in before.decode() for u in accepted)
    assert not any(u in before.decode() for u in new)
    outcome = {
        "build_id": build,
        "contributions": [
            {"uuid": u, "result": "applied", "osm_version": 1} for u in sorted(new | accepted)
        ],
    }
    (tmp_path / "contrib_outcome.json").write_text(json.dumps(outcome))
    out = subprocess.run([str(regions.ROOT / "db" / "settle.sh"), str(tmp_path), dsn],
                         check=True, capture_output=True, text=True).stdout  # fmt: skip
    assert f"settled applied: {len(accepted)}" in out, out
    after = dict(owner_sql(dsn, "SELECT uuid::text, status FROM contributions"))
    assert {u: after[u] for u in new} == {u: statuses[u] for u in new}
    assert {after[u] for u in accepted} == {"applied"}
    # Without the new rows, the same bytes.
    settled = exported()
    owner_sql(dsn, "DELETE FROM contributions WHERE uuid = ANY(%s::uuid[])", (sorted(new),))
    assert exported() == settled


@pytest.mark.skipif(not has_commit(BEFORE_037), reason=f"commit {BEFORE_037} not in this clone")
def test_the_api_before_037_makes_public_without_saying_where(old_api, tmp_path):
    """Rolled back to: its « public » sets no day, and its « private » drops the one there was,
    so that once the newer API is back no place shows of a choice made on the older page."""
    _, seeded = old_api
    dsn = seeded["dsn"]
    bench_accounts(dsn, ["pia"], set(), frozenset())
    # As the newer API leaves an account told and public.
    owner_sql(dsn, "UPDATE accounts SET public = true, places_public_on = current_date"
                   " WHERE pseudonym = 'pia' RETURNING id")  # fmt: skip
    kept = "SELECT public, places_public_on FROM accounts WHERE pseudonym = 'pia'"
    assert owner_sql(dsn, kept) == [(True, date.today())]
    with served(old_tree(tmp_path, BEFORE_037), dsn) as base:
        pia = signed_in(base, "pia")
        for public in (False, True):
            status, text, _ = call(base, "/api/me/settings", headers=pia, body={"public": public})
            assert status == 200, text
            assert owner_sql(dsn, kept) == [(public, None)]
