"""The suivi, Surveillance Go's team page (migration 030, lacarte.api.suivi): its header, its
alerts at their thresholds, its requests, each gesture's effect on the living layer, its
journal line and its reversal, the journal's groups and filters, the accounts, the
settings, the roles; days only. Rows are seeded by SQL as the owner, with their days."""

import json
import re
import uuid
from collections import namedtuple
from datetime import date, timedelta

import psycopg
import pytest
import sessions
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo
from sessions import headers

from lacarte import participation
from lacarte.api import app as api
from lacarte.api import game, live, state, suivi

TODAY = date.today()


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn):
    sessions.configure(pg_dsn)
    with TestClient(api.app) as c:
        yield c


@pytest.fixture(autouse=True)
def fresh(pg_dsn, client):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions, live_fields, admin_log, suivi_dismissals CASCADE")
        for k, v in suivi.THRESHOLDS.items():
            conn.execute("UPDATE site_thresholds SET value = %s WHERE key = %s", (v, k))
        conn.execute("UPDATE site_settings SET value = (key <> 'morning_mail' AND key <> "
                     "'osm_write_live')")  # fmt: skip
        conn.execute("UPDATE accounts SET daily_limit = NULL, created_on = NULL, disabled = false")
    api.limits.hits.clear()
    api.switches.forget()


@pytest.fixture(scope="module")
def cams(pg_dsn, pg_loaded):
    """Four outdoor OSM cameras of the fixture, spread apart, with their street."""
    with psycopg.connect(pg_dsn) as conn:
        ids = [r[0] for r in conn.execute(
            "SELECT camera_id FROM cameras WHERE NOT indoor AND osm_type IS NOT NULL"
            " AND kind IN ('fixed', 'dome') ORDER BY camera_id")]  # fmt: skip
        picked = []
        for i in ids:
            cam = live.camera(conn, i)
            if all((cam.x - p.x) ** 2 + (cam.y - p.y) ** 2 > 50**2 for p in picked):
                picked.append(cam)
            if len(picked) == 4:
                return picked
    raise AssertionError("four cameras 50 m apart")


@pytest.fixture(scope="module")
def build_id(pg_dsn, pg_loaded):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT build_id FROM meta").fetchone()[0]


def acc(name, created_on=None, dsn=None):
    aid = sessions.account_id(name)
    with psycopg.connect(dsn or sessions._dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = %s WHERE id = %s", (created_on, aid))
    return aid


def seed(pg_dsn, kind, cam=None, *, who="ana", status="published", day=TODAY, answer=None,
         on_site=True, xy=None, name=None, deg=None, payload=None, batch=None,
         target=None):  # fmt: skip
    """One contribution written as the owner, with its days: received `day`, published that
    day when published or undone (an undo its author's). Its uuid (and camera for an add)."""
    uid = str(uuid.uuid4())
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        aid = sessions.account_id(who, conn=conn)
        build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
        if kind == "add":
            camera_id, osm, tags = participation.added_id(uid), (None, None, None), {}
            pay = {**({"name": name} if name else {}), **(payload or {})}
        else:
            camera_id, pay = cam.camera_id if hasattr(cam, "camera_id") else cam, payload or {}
            row = conn.execute("SELECT osm_type, osm_id, osm_version, tags, ST_X(geom),"
                               " ST_Y(geom) FROM cameras WHERE camera_id = %s",
                               (camera_id,)).fetchone()  # fmt: skip
            if row is not None:
                osm, tags, xy = row[:3], row[3], xy or row[4:6]
            else:
                add = conn.execute("SELECT uuid::text, ST_X(geom), ST_Y(geom) FROM contributions"
                                   " WHERE camera_id = %s AND kind = 'add'",
                                   (camera_id,)).fetchone()  # fmt: skip
                osm, tags, target, xy = (None, None, None), {}, add[0], xy or add[1:]
        published = status in ("published", "undone")
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
            " build_id, author_id, day, on_site, answer, target, geom, payload, body_sha256,"
            " osm_tags, direction_deg, batch, status, received_on, published_on, published_seq,"
            " undone_on, undone_by_id, undone_why) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s,"
            " %s, %s, %s, ST_SetSRID(ST_MakePoint(%s, %s), 2154), %s, 'seed', %s, %s, %s, %s,"
            " %s, %s, CASE WHEN %s THEN nextval('contributions_published_seq') END, %s, %s, %s)",
            (uid, kind, camera_id, *osm, build, aid, day, on_site, answer, target, *xy,
             json.dumps(pay), json.dumps(tags), deg, batch, status, day,
             day if published else None, published, day if status == "undone" else None,
             aid if status == "undone" else None, "author" if status == "undone" else None),
        )  # fmt: skip
    return (uid, camera_id) if kind == "add" else uid


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def items(client, kind=None, who="rvw"):
    got = ok(client.get("/api/review/suivi/watch", headers=headers(who)))["items"]
    return [i for i in got if kind is None or i["type"] == kind]


def shown_now(path, body):
    """The body with what a page read just now shows of it (suivi.seen), when the gesture asks
    it and the test does not say."""
    if path not in ("group", "sweep", "settle") or "seen" in body:
        return body
    with api.pool.connection() as conn:
        return {**body, "seen": suivi.seen(suivi.mark(conn), 9999, 9999)}


def post(client, path, body, who="rvw"):
    """A gesture, its password given when it asks one for itself (test_suivi_password.py)."""
    return sessions.proved(client, "POST", f"/api/review/suivi/{path}", who,
                           json=shown_now(path, body))  # fmt: skip


def statuses(pg_dsn, uuids):
    with psycopg.connect(pg_dsn) as conn:
        return dict(conn.execute("SELECT uuid::text, status FROM contributions"
                                 " WHERE uuid = ANY(%s::uuid[])",
                                 (list(uuids),)).fetchall())  # fmt: skip


def log(pg_dsn, action=None):
    with psycopg.connect(pg_dsn) as conn:
        return conn.execute("SELECT seq, action, actor, detail FROM admin_log"
                            + (" WHERE action = %s" if action else "") + " ORDER BY seq",
                            (action,) if action else ()).fetchall()  # fmt: skip


def effective(pg_dsn, cam_id):
    with psycopg.connect(pg_dsn) as conn:
        return state.effective(conn, cam_id)


def threshold(pg_dsn, key, value):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_thresholds SET value = %s WHERE key = %s", (value, key))


def around(cam, dx=0.0, dy=0.0):
    return (cam.x + dx, cam.y + dy)


# --- « à regarder »: each alert at its threshold, not under it --------------------------------


Spot = namedtuple("Spot", "camera_id x y")


def test_a_burst_shows_over_its_threshold_with_the_boards_figures(client, cams, pg_dsn):
    threshold(pg_dsn, "burst_per_day", 5)
    nox = acc("nox", TODAY)
    adds = [seed(pg_dsn, "add", who="nox", xy=around(cams[i % 2], 20 + i, 20), on_site=False)
            for i in range(5)]  # fmt: skip
    assert items(client, "burst") == []  # 5: not more than 5
    adds.append(seed(pg_dsn, "add", who="nox", xy=around(cams[2], 20, 20), on_site=False))
    # Another account confirms two of them: a « toujours là ? oui », the same day.
    for _, cam in adds[:2]:
        seed(pg_dsn, "verify", cam, who="cara", answer="present")
    [b] = items(client, "burst")
    assert b["account"]["id"] == nox and b["account"]["created_on"] == TODAY.isoformat()
    assert b["facts"] == {"changes": 6, "adds": 6, "on_site": 0}  # « aucun sur place »
    assert b["group"] == "alert" and b["day"] == TODAY.isoformat()
    d = b["detail"]
    assert d["confirmed"] == 2 and d["on_site_pct"] == 0 and d["published"] == 6
    assert sum(s["n"] for s in d["streets"]) == 6
    assert [s["n"] for s in d["streets"]] == sorted((s["n"] for s in d["streets"]), reverse=True)
    assert b["dismiss"] == {"alert": "burst", "subject": nox, "day": TODAY.isoformat()}
    # An old account (created before 028, or 7 days ago) makes no burst.
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = %s WHERE id = %s",
                     (TODAY - timedelta(days=7), nox))  # fmt: skip
    assert items(client, "burst") == []


def test_deletion_requests_are_grouped_per_camera(client, cams, pg_dsn):
    cam = cams[0]
    u1 = seed(pg_dsn, "verify", cam, who="ana", status="pending", answer="not_found")
    u2 = seed(pg_dsn, "verify", cam, who="bob", status="pending", answer="not_found",
              on_site=False, payload={"request": "remove"})  # fmt: skip
    seed(pg_dsn, "verify", cams[1], who="bob", status="pending", answer="not_found",
         on_site=False)  # fmt: skip
    rs = {i["camera"]: i for i in items(client, "removal")}
    assert rs[cam.camera_id]["facts"] | {"first_day": None} == {
        "people": 2,
        "on_site": 1,
        "remote": 0,  # nobody asks where one stands who says it wrong
        "requests": 1,
        "signals": 2,
        "first_day": None,
    }
    assert rs[cams[1].camera_id]["facts"]["people"] == 1  # « 1 personne, à distance »
    assert rs[cam.camera_id]["group"] == "request" and rs[cam.camera_id]["label"]["street"]
    # « Supprimer »: the camera leaves the living layer; the journal reverses it.
    ok(post(client, "removal", {"camera": cam.camera_id, "decision": "remove"}))
    assert effective(pg_dsn, cam.camera_id)["removed"]
    assert cam.camera_id not in {i["camera"] for i in items(client, "removal")}
    lon, lat = live.to_lonlat(cam.x, cam.y)
    bbox = f"{lon - 0.001},{lat - 0.001},{lon + 0.001},{lat + 0.001}"
    feats = ok(client.get("/api/live", params={"bbox": bbox}))["features"]
    assert any(f["properties"]["c"] == cam.camera_id and f["properties"]["removed"] for f in feats)
    [team] = [e for e in journal(client, "team")["entries"] if e["action"] == "removal"]
    assert team["undoable"] and team["camera"] == cam.camera_id
    assert team["detail"]["decision"] == "remove"
    assert team["effect"] == {"off": {"removal": 1}, "on": {}, "wait": {"removal": 1}, "lost": {},
                              "n": 2}  # fmt: skip
    r = ok(post(client, "reverse", {"seqs": team["seqs"]}))
    assert (r["undone"], r["waiting"]) == (2, 1)  # two requests, one camera to decide on
    assert not effective(pg_dsn, cam.camera_id)["removed"]
    assert statuses(pg_dsn, [u1, u2]) == {u1: "undone", u2: "undone"}
    # The request is back in the list, whole, and is decided on again, either way.
    back = {i["camera"]: i for i in items(client, "removal")}[cam.camera_id]
    assert back["facts"]["people"] == 2 and back["facts"]["signals"] == 2
    ok(post(client, "removal", {"camera": cam.camera_id, "decision": "remove"}))
    assert effective(pg_dsn, cam.camera_id)["removed"]
    [again] = [e for e in journal(client, "team")["entries"] if e["undoable"]]
    ok(post(client, "reverse", {"seqs": again["seqs"]}))
    ok(post(client, "removal", {"camera": cam.camera_id, "decision": "keep"}))
    assert not effective(pg_dsn, cam.camera_id)["removed"]
    assert cam.camera_id not in {i["camera"] for i in items(client, "removal")}
    # « Garder »: refused, and waiting again once reversed.
    ok(post(client, "removal", {"camera": cams[1].camera_id, "decision": "keep"}))
    assert items(client, "removal") == []
    kept = journal(client, "team")["entries"][0]
    assert (kept["action"], kept["detail"]["decision"]) == ("removal", "keep")
    ok(post(client, "reverse", {"seqs": kept["seqs"]}))
    assert [i["camera"] for i in items(client, "removal")] == [cams[1].camera_id]
    assert post(client, "reverse", {"seqs": kept["seqs"]}).status_code == 409  # done already


def test_a_disagreement_shows_at_its_threshold_and_settles(client, cams, pg_dsn):
    cam = cams[1]
    old = TODAY - timedelta(days=7)
    seed(pg_dsn, "shape", cam, who="zigzag", answer="dome", day=old)  # out of the 7 days
    a = seed(pg_dsn, "shape", cam, who="zigzag", answer="bullet", day=TODAY - timedelta(days=1))
    b = seed(pg_dsn, "shape", cam, who="hibou", answer="dome", day=TODAY - timedelta(days=1))
    assert items(client, "disagreement") == []  # 2 changes: under 3
    c = seed(pg_dsn, "shape", cam, who="zigzag", answer="bullet")
    [d] = items(client, "disagreement")
    q = participation.questions()["shape"]["kinds"]
    assert d["facts"] == {
        "line": "shape",
        "changes": 3,
        "accounts": 2,
        "first_day": (TODAY - timedelta(days=1)).isoformat(),
        "values": [q["bullet"], q["dome"]],
    }  # « tube ↔ demi-boule »
    assert [r["uuid"] for r in d["detail"]["rows"]] == [a, b, c]
    # Three times the same value is no disagreement.
    seed(pg_dsn, "height", cams[2], who="ana", answer="first")
    seed(pg_dsn, "height", cams[2], who="bob", answer="first")
    seed(pg_dsn, "height", cams[2], who="cara", answer="first")
    assert [i["camera"] for i in items(client, "disagreement")] == [cam.camera_id]
    # « Trancher »: dome kept, the bullets undone; the alert leaves, the shape is dome.
    ok(post(client, "settle", {"camera": cam.camera_id, "line": "shape", "keep": b}))
    assert statuses(pg_dsn, [a, b, c]) == {a: "undone", b: "published", c: "undone"}
    assert effective(pg_dsn, cam.camera_id)["lines"]["shape"]["value"] == q["dome"]
    assert items(client, "disagreement") == []
    [(seq, _, actor, detail)] = log(pg_dsn, "settle")
    assert (
        actor == "rvw" and detail["undone"] == sorted([a, c]) and detail["camera"] == cam.camera_id
    )
    assert post(client, "settle", {"camera": cam.camera_id, "line": "shape", "keep": a}
                ).status_code == 409  # fmt: skip
    ok(post(client, "reverse", {"seqs": [seq]}))
    assert statuses(pg_dsn, [a, c]) == {a: "published", c: "published"}
    assert len(items(client, "disagreement")) == 1


def test_a_duplicate_shows_under_its_distance_and_merges(client, cams, pg_dsn, build_id):
    cam = cams[3]
    seed(pg_dsn, "add", who="pixel", xy=around(cam, 5.5, 0))  # 5.5 m: not under 5
    assert items(client, "duplicate") == []
    ua, added = seed(pg_dsn, "add", who="pixel", xy=around(cam, 0, 3.0))
    shape = seed(pg_dsn, "shape", added, who="bob", answer="dome")  # a change made on it
    asked = seed(pg_dsn, "verify", added, who="cara", status="pending", answer="not_found")
    dups = items(client, "duplicate")
    [d] = [i for i in dups if added in i["cameras"] and cam.camera_id in i["cameras"]]
    assert d["facts"]["m"] == 3.0 and d["facts"]["accounts"] == 1  # « à 3 m d'écart »
    assert len(d["labels"]) == 2
    # Which one stays is chosen by name: each side's, whether it was added, and when.
    sides = {x["camera"]: x for x in d["facts"]["sides"]}
    assert all(x["name"] for x in sides.values())
    assert sides[added]["added"] and sides[added]["day"] == TODAY.isoformat()
    assert not sides[cam.camera_id]["added"] and sides[cam.camera_id]["day"] is None
    # Two adds 2 m apart: a pair of adds, two accounts.
    _, a1 = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 30, 30))
    _, a2 = seed(pg_dsn, "add", who="bob", xy=around(cams[0], 32, 30))
    [p] = [i for i in items(client, "duplicate") if a1 in i["cameras"]]
    assert p["cameras"] == sorted([a1, a2]) and p["facts"]["accounts"] == 2
    # « Fusionner »: the add, the change on it undone, the request refused; gone from the map.
    r = ok(post(client, "merge", {"keep": cam.camera_id, "drop": added}))
    assert (r["undone"], r["refused"]) == (2, 1)
    assert statuses(pg_dsn, [ua, shape, asked]) == {ua: "undone", shape: "undone",
                                                    asked: "rejected"}  # fmt: skip
    assert effective(pg_dsn, added) is None
    assert not [i for i in items(client, "duplicate") if added in i["cameras"]]
    assert post(client, "merge", {"keep": added, "drop": cam.camera_id}).status_code == 404
    assert post(client, "merge", {"keep": a1, "drop": cam.camera_id}).status_code == 409
    [(seq, *_)] = log(pg_dsn, "merge")
    ok(post(client, "reverse", {"seqs": [seq]}))
    assert statuses(pg_dsn, [ua, shape, asked]) == {ua: "published", shape: "published",
                                                    asked: "pending"}  # fmt: skip
    assert effective(pg_dsn, added)["added"]


def test_a_name_like_a_persons_is_flagged_refused_or_kept(client, cams, pg_dsn):
    cam = cams[0]
    seed(pg_dsn, "shape", cam, who="zigzag", answer="dome")
    un = seed(pg_dsn, "name", cam, who="zigzag", answer="Jean-Michel Œil")
    seed(pg_dsn, "name", cams[1], who="zigzag", answer="Méduse Patiente")  # no first name
    [n] = items(client, "name")
    assert n["uuid"] == un and n["facts"] == {"name": "Jean-Michel Œil", "held": False,
                                              "source": "rename",
                                              "times": 1, "shown": "name"}  # fmt: skip
    assert n["group"] == "alert" and n["label"]["street"] is not None
    # « Refuser »: undone, the camera's previous name back.
    ok(post(client, "name", {"uuid": un, "decision": "refuse"}))
    assert statuses(pg_dsn, [un]) == {un: "undone"}
    assert effective(pg_dsn, cam.camera_id)["name"]["value"] != "Jean-Michel Œil"
    assert items(client, "name") == []
    # An add's own name: the camera's drawn name instead; reversed, it waits for a decision.
    ua, added = seed(pg_dsn, "add", who="pixel", xy=around(cams[2], 40, 40), name="Paul Bert")
    [n] = items(client, "name")
    assert n["facts"]["source"] == "add"
    ok(post(client, "name", {"uuid": ua, "decision": "refuse"}))
    drawn = effective(pg_dsn, added)["name"]["value"]
    assert drawn and drawn != "Paul Bert" and items(client, "name") == []
    # The team's journal reads the name, and whether it was refused.
    assert [(e["name"], e["detail"]["decision"]) for e in journal(client, "team")["entries"]
            if e["action"] == "name"] == [
        ("Paul Bert", "refuse"), ("Jean-Michel Œil", "refuse")]  # fmt: skip
    [(seq, _, _, detail)] = log(pg_dsn, "name")[-1:]
    assert detail["carrier"] and detail["from"] == "add"
    ok(post(client, "reverse", {"seqs": [seq]}))
    assert effective(pg_dsn, added)["name"]["value"] == drawn
    [n] = items(client, "name")
    assert n["group"] == "request" and n["facts"] == {"name": "Paul Bert", "held": True,
                                                      "source": "add", "again": True,
                                                      "times": 1, "shown": None}  # fmt: skip
    assert n["account"]["pseudonym"] == "pixel"
    # « Laisser »: kept, on the map, the alert dismissed for good (no newer day can come).
    assert post(client, "name", {"uuid": ua, "decision": "keep"}).status_code == 409  # taken up
    ok(post(client, "name", {"uuid": n["uuid"], "decision": "keep"}))
    assert effective(pg_dsn, added)["name"]["value"] == "Paul Bert"
    assert items(client, "name") == []
    assert post(client, "name", {"uuid": cams[0].camera_id, "decision": "keep"}).status_code == 422


def send(client, build_id, who, **body):
    """A contribution sent through the API (the game's own path), its answer."""
    r = client.post("/api/contributions", headers=headers(who), json={
        "uuid": str(uuid.uuid4()), "build_id": build_id, "day": TODAY.isoformat(),
        "on_site": True, **body})  # fmt: skip
    return ok(r)


def test_a_held_name_is_a_request(client, cams, build_id, pg_dsn, monkeypatch):
    """A held name (migration 029, the « noms » switch on): a `name` row received undone,
    why alert, by no one — a rename's, or the name written with an add. « Laisser »
    restores it (the camera bears it), « refuser » leaves it undone; both reversed from the
    journal, to decide on again (tests/test_names_withdrawn.py). The switch off: published,
    and flagged as any published name."""
    monkeypatch.setattr(game, "allows", lambda conn, account_id, right: True)
    seed(pg_dsn, "shape", cams[1], who="ana", answer="dome")  # a change of her own
    held = send(client, build_id, "ana", kind="name", camera=cams[1].camera_id,
                answer="Kevin Durand")["uuid"]  # fmt: skip
    assert statuses(pg_dsn, [held]) == {held: "undone"}
    [n] = items(client, "name")
    assert n["uuid"] == held and n["group"] == "request" and n["dismiss"] is None
    assert n["facts"] == {"name": "Kevin Durand", "held": True, "source": "rename",
                          "times": 1, "shown": None}  # fmt: skip
    ok(post(client, "name", {"uuid": held, "decision": "keep"}))
    assert statuses(pg_dsn, [held]) == {held: "published"}
    assert effective(pg_dsn, cams[1].camera_id)["name"]["value"] == "Kevin Durand"
    assert items(client, "name") == []  # kept: its alert dismissed
    assert post(client, "name", {"uuid": held, "decision": "keep"}).status_code == 200  # published
    [(seq, _, _, detail)] = log(pg_dsn, "name")[:1]
    assert detail["from"] == "held" and detail["dismissed"]
    ok(post(client, "reverse", {"seqs": [seq]}))  # a kept one: undone, to decide on again
    assert statuses(pg_dsn, [held]) == {held: "undone"}
    [n] = items(client, "name")
    assert n["uuid"] == held and n["facts"]["held"] and n["facts"]["again"]
    ok(post(client, "name", {"uuid": held, "decision": "refuse"}))
    # The name written with an add: the add published with its drawn name, the name held.
    lon, lat = live.to_lonlat(*around(cams[2], 40, 40))
    add = send(client, build_id, "ana", kind="add", lon=lon, lat=lat, placement="free",
               name="Kevin Martin")  # fmt: skip
    assert add["status"] == "published" and add["name_held"]
    added = participation.added_id(add["uuid"])
    [n] = [i for i in items(client, "name") if i["camera"] == added]
    assert n["facts"] == {"name": "Kevin Martin", "held": True, "source": "add",
                          "times": 1, "shown": None}  # fmt: skip
    ok(post(client, "name", {"uuid": n["uuid"], "decision": "refuse"}))
    assert statuses(pg_dsn, [n["uuid"]]) == {n["uuid"]: "undone"}
    assert effective(pg_dsn, added)["name"]["value"] != "Kevin Martin"
    assert [i for i in items(client, "name") if i["camera"] == added] == []
    assert post(client, "name", {"uuid": n["uuid"], "decision": "keep"}).status_code == 409
    [(seq, *_)] = log(pg_dsn, "name")[-1:]
    ok(post(client, "reverse", {"seqs": [seq]}))  # a refused one put back: to decide on
    assert effective(pg_dsn, added)["name"]["value"] != "Kevin Martin"
    assert [i["facts"]["name"] for i in items(client, "name")] == ["Kevin Martin"]
    # The switch off: published at once, flagged as a published name.
    threshold(pg_dsn, "names_hold", 0)
    seed(pg_dsn, "shape", cams[3], who="ana", answer="dome")
    sent = send(client, build_id, "ana", kind="name", camera=cams[3].camera_id,
                answer="Kevin Petit")  # fmt: skip
    assert sent["status"] == "published"
    [n] = [i for i in items(client, "name") if i["uuid"] == sent["uuid"]]
    assert n["facts"]["held"] is False and n["group"] == "alert" and n["dismiss"]


# --- dismissal ----------------------------------------------------------------------------------


def test_cest_normal_dismisses_an_alert_until_a_newer_day(client, cams, pg_dsn):
    threshold(pg_dsn, "burst_per_day", 2)
    acc("nox", TODAY - timedelta(days=1))
    yesterday = TODAY - timedelta(days=1)
    for i in range(3):
        seed(pg_dsn, "add", who="nox", xy=around(cams[0], 60 + 3 * i, 60), day=yesterday)
    [b] = items(client, "burst")
    assert b["day"] == yesterday.isoformat()
    ok(post(client, "dismiss", b["dismiss"]))
    assert items(client, "burst") == []
    # The same day's alert does not come back with one more change that day...
    seed(pg_dsn, "add", who="nox", xy=around(cams[0], 80, 60), day=yesterday)
    assert items(client, "burst") == []
    # ...a new burst (today) does.
    for i in range(3):
        seed(pg_dsn, "add", who="nox", xy=around(cams[1], 60 + 3 * i, 60))
    [b2] = items(client, "burst")
    assert b2["day"] == TODAY.isoformat() and b2["facts"]["changes"] == 3
    [(seq, *_)] = log(pg_dsn, "dismiss")
    ok(post(client, "reverse", {"seqs": [seq]}))  # the dismissal withdrawn
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT count(*) FROM suivi_dismissals").fetchone()[0] == 0
    assert post(client, "dismiss", {**b["dismiss"], "day": (TODAY + timedelta(days=1))
                                    .isoformat()}).status_code == 422  # fmt: skip


# --- gestures on an account -------------------------------------------------------------------


def test_a_day_of_deletion_requests_is_a_burst_too(client, cams, pg_dsn):
    """Open to every account since 2026-12-28: many at once from a young one shows."""
    threshold(pg_dsn, "burst_per_day", 3)
    nox = acc("nox", TODAY)
    for cam in cams:
        seed(pg_dsn, "verify", cam, who="nox", answer="not_found", status="pending",
             payload={"request": "remove"})  # fmt: skip
    [b] = items(client, "burst")
    assert b["account"]["id"] == nox and b["facts"]["changes"] == 4
    assert all(i["facts"]["requests"] == 1 for i in items(client, "removal"))


def test_deletion_requests_are_an_alert_at_any_age_swept_and_put_back(client, cams, pg_dsn):
    """An old account's day: its requests alone, over the rules' number; « tout annuler » sets
    them aside in one gesture, and « défaire » puts them back to decide."""
    over = suivi.asks_over()
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        old = sessions.account_id("bob", conn=conn)
        conn.execute("UPDATE accounts SET created_on = current_date - 400 WHERE id = %s", (old,))
        every = [Spot(*r) for r in conn.execute(
            "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras ORDER BY 1 LIMIT %s",
            (over + 1,))]  # fmt: skip
    good = seed(pg_dsn, "shape", cams[0], who="bob", answer="dome")
    asks = [seed(pg_dsn, "verify", c, who="bob", answer="not_found", status="pending",
                 on_site=False, payload={"request": "remove"} if n % 2 else {})
            for n, c in enumerate(every[:-1])]  # fmt: skip
    assert items(client, "burst") == []  # not over it yet
    asks.append(seed(pg_dsn, "verify", every[-1], who="bob", answer="not_found",
                     status="pending", on_site=False))  # fmt: skip
    [b] = items(client, "burst")
    assert (b["account"]["id"], b["only"], b["facts"]["changes"]) == (old, "removal", over + 1)
    assert b["detail"]["by_what"] == {"removal": over + 1}
    key = ok(client.get("/api/review/suivi/item", params={"key": b["key"]},
                        headers=headers("rvw")))  # fmt: skip
    assert key["sheet"]["cameras"] == over + 1
    r = ok(post(client, "sweep", {"account": old, "day": b["day"], "keep_confirmed": True,
                                  "only": "removal", "seen": b["seen"]}))  # fmt: skip
    assert (r["undone"], r["refused"]) == (0, over + 1)
    assert set(statuses(pg_dsn, asks).values()) == {"rejected"}
    assert statuses(pg_dsn, [good]) == {good: "published"}
    assert items(client, "burst") == items(client, "removal") == []
    [line] = [e for e in journal(client, "team")["entries"] if e["action"] == "sweep"]
    assert (line["n"], line["undoable"]) == (over + 1, True)
    ok(post(client, "reverse", {"seqs": line["seqs"]}))
    assert set(statuses(pg_dsn, asks).values()) == {"pending"}


def test_the_alert_counts_the_requests_that_wait_whichever_day(client, cams, pg_dsn):
    """A few a day for weeks: one alert, on the latest one's day, and one gesture for them all."""
    over = suivi.asks_over()
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        old = sessions.account_id("bob", conn=conn)
        every = [Spot(*r) for r in conn.execute(
            "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras ORDER BY 1 LIMIT %s",
            (over + 2,))]  # fmt: skip
    days = [TODAY - timedelta(days=2 * n + 1) for n in range(over + 1)]
    asks = [seed(pg_dsn, "verify", c, who="bob", answer="not_found", status="pending", day=d)
            for c, d in zip(every, days, strict=False)]  # fmt: skip
    good = seed(pg_dsn, "shape", cams[0], who="bob", answer="dome", day=days[0])
    [b] = items(client, "burst")
    assert (b["account"]["id"], b["only"], b["day"]) == (old, "removal", days[0].isoformat())
    assert b["facts"]["changes"] == b["detail"]["asked"] == over + 1
    it = ok(client.get("/api/review/suivi/item", params={"key": b["key"]}, headers=headers("rvw")))
    assert it["sheet"]["cameras"] == over + 1
    # Seen and left: not again until one more is asked.
    ok(post(client, "dismiss", b["dismiss"]))
    assert items(client, "burst") == []
    asks.append(seed(pg_dsn, "verify", every[-1], who="bob", answer="not_found", status="pending"))
    [b] = items(client, "burst")
    r = ok(post(client, "sweep", {"account": old, "day": b["day"], "only": "removal",
                                  "keep_confirmed": True, "seen": b["seen"]}))  # fmt: skip
    assert (r["undone"], r["refused"], r["arrived"]) == (0, over + 2, 0)
    assert set(statuses(pg_dsn, asks).values()) == {"rejected"}
    assert statuses(pg_dsn, [good]) == {good: "published"}


def test_all_of_an_account_s_changes_undone_takes_its_requests_too(client, cams, pg_dsn):
    mine = seed(pg_dsn, "shape", cams[0], who="bob", answer="dome")
    asks = [seed(pg_dsn, "verify", c, who="bob", answer="not_found", status="pending", day=d)
            for c, d in ((cams[1], TODAY), (cams[2], TODAY - timedelta(days=40)))]  # fmt: skip
    theirs = seed(pg_dsn, "verify", cams[1], who="ana", answer="not_found", status="pending")
    bob = sessions.account_id("bob")
    seen_ = ok(client.get("/api/review/suivi/account", params={"id": bob},
                          headers=headers("rev")))  # fmt: skip
    assert (seen_["published"], seen_["asked"]) == (1, 2)
    # One more since the page was read: said, and nothing done.
    late = seed(pg_dsn, "verify", cams[3], who="bob", answer="not_found", status="pending")
    body = {"account": bob, "seen": seen_["seen"]}
    assert post(client, "sweep", body, "rev").json() == {"error": "changed"}
    done = ok(post(client, "sweep", {"account": bob}, "rev"))
    assert (done["undone"], done["refused"]) == (1, 3)
    now = statuses(pg_dsn, [mine, *asks, late, theirs])
    assert [now[u] for u in (mine, *asks, late, theirs)] == [
        "undone", "rejected", "rejected", "rejected", "pending"]  # fmt: skip
    [line] = [e for e in journal(client, "team", who="rev")["entries"] if e["action"] == "sweep"]
    ok(post(client, "reverse", {"seqs": line["seqs"]}, "rev"))
    now = statuses(pg_dsn, [mine, *asks, late])
    assert [now[u] for u in (mine, *asks, late)] == ["published"] + ["pending"] * 3


def test_sweeping_a_burst_keeps_the_confirmed_ones_and_reverses(client, cams, pg_dsn):
    threshold(pg_dsn, "burst_per_day", 3)
    threshold(pg_dsn, "duplicate_m", 1)  # the fixture's cameras out of the way
    nox = acc("nox", TODAY)
    adds = [seed(pg_dsn, "add", who="nox", xy=around(cams[i % 4], 70, 10 + 3 * i), on_site=False)
            for i in range(6)]  # fmt: skip
    for _, cam in adds[:2]:
        seed(pg_dsn, "verify", cam, who="cara", answer="present")
    before = ok(client.get("/api/review/suivi/summary", headers=headers("rvw")))
    assert before["watch"]["alerts"] == 1 and before["changes"]["undone"] == 0
    r = ok(post(client, "sweep", {"account": nox, "day": TODAY.isoformat(),
                                  "keep_confirmed": True}))  # fmt: skip
    assert (r["undone"], r["kept"]) == (4, 2)
    st = statuses(pg_dsn, [u for u, _ in adds])
    assert [st[u] for u, _ in adds] == ["published"] * 2 + ["undone"] * 4
    assert all(effective(pg_dsn, c) is None for _, c in adds[2:])
    with psycopg.connect(pg_dsn) as conn:
        why = {w for (w,) in conn.execute("SELECT DISTINCT undone_why FROM contributions"
                                          " WHERE status = 'undone'")}  # fmt: skip
        assert why == {"account_sweep"}
    after = ok(client.get("/api/review/suivi/summary", headers=headers("rvw")))
    assert after["watch"]["alerts"] == 0  # 2 left: not more than 3
    assert after["changes"]["undone"] == 4 and after["changes"]["undone_pct"] == 50  # 4 of 8
    [sweep] = [e for e in journal(client, "team")["entries"] if e["action"] == "sweep"]
    assert sweep["n"] == 4 and sweep["account"] == "nox" and sweep["detail"]["kept"] == 2
    ok(post(client, "reverse", {"seqs": sweep["seqs"]}))
    assert set(statuses(pg_dsn, [u for u, _ in adds]).values()) == {"published"}
    [sweep] = [e for e in journal(client, "team")["entries"] if e["action"] == "sweep"]
    assert sweep["reversed"] and not sweep["undoable"]


def test_a_burst_put_back_draws_again_what_changed_meanwhile_only(
    client, cams, pg_dsn, monkeypatch
):
    """A field takes 40 ms to compute: 400 adds undone, then put back, took 24 s."""
    nox = acc("nox", TODAY)
    adds = [seed(pg_dsn, "add", who="nox", xy=around(cams[i % 4], 70, 10 + 3 * i))
            for i in range(6)]  # fmt: skip
    turned = adds[0][1]

    def fields():
        with psycopg.connect(pg_dsn) as conn:
            return state.stored_bands(conn, [c for _, c in adds])

    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        for _, c in adds:
            state.store_field(conn, c)
    before = fields()
    assert len(before) == 6 and all(set(b) == {"type", "features"} for b in before.values())
    r = ok(post(client, "sweep", {"account": nox, "day": TODAY.isoformat()}))
    assert r["undone"] == 6 and [effective(pg_dsn, c) for _, c in adds] == [None] * 6
    seed(pg_dsn, "direction", turned, who="ana", deg=200)  # while it was off the map
    drawn, draw = [], state.field_bands
    monkeypatch.setattr(state, "field_bands", lambda conn, cam: drawn.append(cam.camera_id)
                        or draw(conn, cam))  # fmt: skip
    ok(post(client, "reverse", {"seqs": [int(r["gesture"][1:])]}))
    assert drawn == [turned]
    now = fields()
    assert now.pop(turned) != before.pop(turned) and now == before


def test_a_gesture_answers_with_the_line_that_undoes_it(client, cams, pg_dsn):
    cam = cams[0].camera_id
    seed(pg_dsn, "verify", cams[0], who="cara", status="pending", answer="not_found")
    r = ok(post(client, "removal", {"camera": cam, "decision": "remove"}))
    line = ok(client.get("/api/review/suivi/change", params={"key": r["gesture"]},
                         headers=headers("rvw")))  # fmt: skip
    assert line["action"] == "removal" and line["undoable"]
    assert ok(post(client, "limit", {"account": acc("nox"), "per_day": 5}))["gesture"]
    # Nothing changed: nothing to undo.
    assert "gesture" not in ok(post(client, "limit", {"account": acc("nox"), "per_day": 5}))


def test_a_limit_and_its_reversal(client, pg_dsn):
    nox = acc("nox", TODAY)
    ok(post(client, "limit", {"account": nox, "per_day": 10}))
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT daily_limit FROM accounts WHERE id = %s",
                            (nox,)).fetchone()[0] == 10  # fmt: skip
    [(seq, _, _, detail)] = log(pg_dsn, "limit")
    assert detail == {"from": None, "to": 10}
    ok(post(client, "reverse", {"seqs": [seq]}))
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT daily_limit FROM accounts WHERE id = %s",
                            (nox,)).fetchone()[0] is None  # fmt: skip
    assert post(client, "limit", {"account": nox, "per_day": 2000}).status_code == 422


# --- roles ---------------------------------------------------------------------------------------


def test_roles(client, pg_dsn):
    nox = acc("nox", TODAY)
    reads = ("summary", "watch", "journal", f"map?account={nox}")
    admin_reads = ("accounts", f"account?id={nox}", "settings", "digest")
    for path in reads:
        assert client.get(f"/api/review/suivi/{path}", headers=headers("rvw")).status_code == 200
        assert client.get(f"/api/review/suivi/{path}", headers=headers("ana")).status_code == 401
    for path in admin_reads:
        r = client.get(f"/api/review/suivi/{path}", headers=headers("rvw"))
        assert (r.status_code, r.json()) == (403, {"error": "admin"}), path
        assert client.get(f"/api/review/suivi/{path}", headers=headers("rev")).status_code == 200
        assert client.get(f"/api/review/suivi/{path}", headers=headers("ana")).status_code == 401
    assert ok(client.get("/api/review/suivi/summary", headers=headers("rvw")))["tabs"] == [
        "watch",
        "journal",
    ]
    assert ok(client.get("/api/review/suivi/summary", headers=headers("rev")))["role"] == "admin"
    for path, body in (
        ("sweep", {"account": nox}),
        ("limit", {"account": nox, "per_day": 3}),
        ("settings", {"key": "burst_per_day", "value": 9}),
    ):
        assert post(client, path, body, who="ana").status_code == 401
    # A whole account's sweep (its password: test_suivi_password.py) and the settings: an
    # administrator, after the password again.
    assert post(client, "sweep", {"account": nox}).json() == {"error": "admin"}
    assert post(client, "settings", {"key": "burst_per_day", "value": 9}).status_code == 403
    sessions.token("rev")
    sessions.mark("rev", reauth=False)
    try:
        assert post(client, "settings", {"key": "burst_per_day", "value": 9},
                    who="rev").json() == {"error": "reauth"}  # fmt: skip
    finally:
        sessions.mark("rev")
    assert ok(post(client, "sweep", {"account": nox}, who="rev"))["undone"] == 0
    assert post(client, "sweep", {"account": nox, "day": TODAY.isoformat()}).status_code == 200


# --- the journal -------------------------------------------------------------------------------


def journal(client, which="all", days=7, before=None, who="rvw"):
    params = {"filter": which, "days": days, **({"before": before} if before else {})}
    return ok(client.get("/api/review/suivi/journal", params=params, headers=headers(who)))


def test_the_journal_groups_and_filters_as_the_board(client, cams, pg_dsn):
    adds = [seed(pg_dsn, "add", who="nox", xy=around(cams[0], 90 + 3 * i, 0)) for i in range(4)]
    seed(pg_dsn, "add", who="pixel", xy=around(cams[1], 90, 0), name="Douanier Zélé",
               day=TODAY - timedelta(days=1))  # fmt: skip
    z = seed(pg_dsn, "shape", cams[2], who="zigzag", answer="bullet", day=TODAY - timedelta(days=1))
    for cam in cams[:3]:
        seed(pg_dsn, "verify", cam, who="cara", answer="present", day=TODAY - timedelta(days=3))
    seed(pg_dsn, "verify", cams[3], who="bob", status="pending", answer="not_found")
    seed(pg_dsn, "height", cams[3], who="ana", answer="first", day=TODAY - timedelta(days=12))
    seed(pg_dsn, "tilt", cams[3], who="ana", answer="unknown")  # « je ne sais pas »: nothing
    j = journal(client)
    whats = [(e["day"], e["type"], e["what"], e["n"]) for e in j["entries"]]
    t, y3 = TODAY.isoformat(), (TODAY - timedelta(days=3)).isoformat()
    y = (TODAY - timedelta(days=1)).isoformat()
    assert whats == [(t, "group", "add", 4), (t, "change", "removal", 1),
                     (y, "change", "change", 1), (y, "change", "add", 1),
                     (y3, "group", "seen", 3)]  # fmt: skip
    g, _, shape, single, seen = j["entries"]
    assert g["account"]["pseudonym"] == "nox" and g["statuses"] == {"published": 4}
    # 90 m from any camera of the build and no tables to say its commune: the nearest camera
    # does not lend it its own (tests/test_api_areas.py has the tables).
    assert single["name"] == "Douanier Zélé"
    assert (single["label"]["street"], single["label"]["commune"]) == (None, None)
    q = participation.questions()["shape"]["kinds"]
    assert (shape["uuid"], shape["kind"], shape["line"], shape["value"]) == (
        z,
        "shape",
        "shape",
        q["bullet"],
    )  # « forme : demi-boule → tube »
    assert shape["label"]["street"] is not None and seen["on_site"] == 3
    assert j["next"] is None and j["left"] == 0
    assert len(journal(client, days=30)["entries"]) == 6  # the height of 12 days ago
    assert [e["what"] for e in journal(client, "adds")["entries"]] == ["add", "add"]
    assert [e["what"] for e in journal(client, "changes")["entries"]] == ["change"]
    assert [e["what"] for e in journal(client, "removals")["entries"]] == ["removal"]
    # « Tout défaire » the group, then « rétablir » it; the team's gesture listed.
    r = ok(post(client, "group", {"key": g["key"], "action": "undo"}))
    assert r["n"] == 4 and set(statuses(pg_dsn, [u for u, _ in adds]).values()) == {"undone"}
    team = journal(client, "team")["entries"]
    assert [(e["action"], e["n"], e["you"], e["account"]) for e in team] == [
        ("revert", 4, True, "nox")
    ]
    assert journal(client, "team", who="rev")["entries"][0]["you"] is False
    assert journal(client)["entries"][0]["statuses"] == {"undone": 4}
    ok(post(client, "group", {"key": g["key"], "action": "restore"}))
    assert set(statuses(pg_dsn, [u for u, _ in adds]).values()) == {"published"}
    assert post(client, "group", {"key": g["key"], "action": "restore"}).status_code == 409
    assert post(client, "group", {"key": "bm90IGEga2V5", "action": "undo"}).status_code == 422
    # A single change: « défaire » (the lifecycle's own route), then « rétablir ».
    ok(post(client, "undo", {"uuids": [z]}, who="rev"))
    [team_undo] = [e for e in journal(client, "team")["entries"] if e["actor"] == "rev"]
    assert team_undo["kinds"] == ["shape"] and team_undo["label"]["street"] is not None


def test_a_journal_group_counts_its_cameras_and_those_seen_there(client, cams, pg_dsn):
    """A row says « a modifié 2 caméras · 3 changements » and how many were seen there: the
    group counts both, apart."""
    seed(pg_dsn, "shape", cams[0], who="ana", answer="dome", on_site=False)
    seed(pg_dsn, "height", cams[0], who="ana", answer="first", on_site=False)
    seed(pg_dsn, "shape", cams[1], who="ana", answer="dome", on_site=False)
    for i, cam in enumerate(cams[:3]):
        seed(pg_dsn, "verify", cam, who="bob", answer="present", on_site=i == 0)
    groups = {e["what"]: e for e in journal(client)["entries"] if e["type"] == "group"}
    assert (groups["change"]["n"], groups["change"]["cameras"]) == (3, 2)
    assert groups["change"]["on_site"] == 0 and groups["change"]["cameras_on_site"] == 0
    seen = groups["seen"]
    assert (seen["n"], seen["cameras"], seen["cameras_on_site"]) == (3, 3, 1)


def test_a_journal_change_says_the_value_it_replaced(client, cams, pg_dsn):
    """« dôme → fixe »: the prior the lifecycle stored when it published the change."""
    u = seed(pg_dsn, "shape", cams[0], who="ana", answer="bullet")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute('UPDATE contributions SET prior = \'{"value": "dome"}\' WHERE uuid = %s', (u,))
    [e] = [e for e in journal(client)["entries"] if e.get("uuid") == u]
    assert (e["line"], e["prior"], e["value"]) == ("shape", "dome", "fixed")  # camera:type


def test_a_reversed_line_holds_reversed_gestures_only(client, cams, pg_dsn):
    """The same person undoes three changes, puts that back, then undoes a deletion's grant:
    one line « défait », one that still has its button; and of several gestures on one line,
    one is reversed without the others."""
    us = [seed(pg_dsn, "height", c, who="bob", answer="first") for c in cams[:3]]
    ok(post(client, "undo", {"uuids": us[:2]}))
    ok(post(client, "undo", {"uuids": us[2:]}))
    [e] = journal(client, "team")["entries"]
    assert (e["n"], e["reversed"], e["undoable"], e["parts_left"]) == (3, False, True, 0)
    assert e["effect"] == {"off": {}, "on": {"change": 3}, "wait": {}, "lost": {}, "n": 3}
    last, first = e["parts"]  # the latest first; a gesture on two cameras is one
    assert (last["n"], first["n"]) == (1, 2)
    assert last["camera"] == cams[2].camera_id and last["label"]["street"] is not None
    # One gesture of the line, the others as they were.
    ok(post(client, "reverse", {"seqs": first["seqs"]}))
    assert statuses(pg_dsn, us) == {us[0]: "published", us[1]: "published", us[2]: "undone"}
    # A gesture made since: never under « défait ».
    gone = seed(pg_dsn, "verify", cams[3], who="cara", answer="not_found")
    ok(post(client, "undo", {"uuids": [gone]}))
    mine = [e for e in journal(client, "team")["entries"] if e["action"] == "revert"]
    assert sorted((e["n"], e["reversed"], e["undoable"]) for e in mine) == [
        (2, False, True), (2, True, False)]  # fmt: skip
    left = next(e for e in mine if not e["reversed"])
    assert left["effect"] == {
        "off": {},
        "on": {"change": 1, "removal": 1},
        "wait": {},
        "lost": {},
        "n": 2,
    }  # fmt: skip  — « dont 1 suppression »
    ok(post(client, "reverse", {"seqs": left["seqs"]}))
    assert effective(pg_dsn, cams[3].camera_id)["removed"]


def test_a_gesture_with_nothing_left_to_put_back_has_no_button(client, cams, pg_dsn):
    """Undone, then published again by « rétablir » on the change itself: the first gesture
    changes nothing any more, and the journal never says « défait » of what was not."""
    u = seed(pg_dsn, "height", cams[0], who="bob", answer="first")
    ok(post(client, "undo", {"uuids": [u]}))
    [e] = journal(client, "team")["entries"]
    ok(post(client, "restore", {"uuids": [u]}))
    e = next(x for x in journal(client, "team")["entries"] if x["seqs"] == e["seqs"])
    assert (e["undoable"], e["reversed"], e["effect"]["n"]) == (False, False, 0)
    r = post(client, "reverse", {"seqs": e["seqs"]})
    assert (r.status_code, r.json()) == (409, {"error": "nothing"})
    assert log(pg_dsn, "reverse") == []


def test_a_change_says_what_undoing_and_putting_back_would_do(client, cams, pg_dsn):
    """The page asks before it publishes or takes off: a deletion put back removes its
    camera, a name goes to « à regarder »."""
    gone = seed(pg_dsn, "verify", cams[0], who="cara", answer="not_found")
    name = seed(pg_dsn, "name", cams[1], who="bob", answer="Méduse Patiente")
    nothing = {"off": {}, "on": {}, "wait": {}, "lost": {}, "n": 0}
    by = {e["uuid"]: e for e in journal(client)["entries"]}
    assert by[gone]["undo"] == {**nothing, "off": {"removal": 1}, "n": 1}
    assert by[gone]["restore"] == nothing
    ok(post(client, "undo", {"uuids": [gone, name]}))
    by = {e.get("uuid"): e for e in journal(client)["entries"]}
    assert by[gone]["restore"] == {**nothing, "on": {"removal": 1}, "n": 1}
    assert by[name]["restore"] == {**nothing, "wait": {"name": 1}, "n": 1}
    r = ok(post(client, "restore", {"uuids": [gone, name]}))
    assert (r["restored"], r["waiting"]) == ([gone], 1)
    by = {e.get("uuid"): e for e in journal(client)["entries"]}
    assert by[name]["status"] == "waiting" and by[name]["restore"] == nothing


def test_the_camera_other_requests_keep_removed(client, cams, pg_dsn):
    """Three people asked: one request undone, the camera stays removed, and the answer says
    by how many."""
    cam = cams[0]
    us = [seed(pg_dsn, "verify", cam, who=w, answer="not_found") for w in ("ana", "bob", "cara")]
    by = {e.get("uuid"): e for e in journal(client)["entries"]}
    assert by[us[0]]["undo"] == {"off": {}, "on": {}, "wait": {}, "lost": {}, "n": 1,
                                 "kept": {"cameras": 1, "requests": 2}}  # fmt: skip
    r = ok(post(client, "undo", {"uuids": [us[0]]}))
    assert r["still_removed"] == {"cameras": 1, "requests": 2}
    assert effective(pg_dsn, cam.camera_id)["removed"]
    r = ok(post(client, "undo", {"uuids": us[1:]}))
    assert r["still_removed"] == {"cameras": 0, "requests": 0}
    assert not effective(pg_dsn, cam.camera_id)["removed"]


def test_a_groups_question_counts_what_its_gesture_does(client, cams, pg_dsn):
    """R32: one removal undone and two that wait in one group: « tout rétablir » announces the
    camera that will leave the map, not three; one that somebody else's request already keeps
    removed changes nothing there; and a request that waits is not « rétabli » by hand."""
    one, two, three, four = cams[:4]
    undone = [seed(pg_dsn, "verify", c, who="nox", answer="not_found") for c in (one, four)]
    waits = [seed(pg_dsn, "verify", c, who="nox", status="pending", answer="not_found")
             for c in (two, three)]  # fmt: skip
    seed(pg_dsn, "verify", four, who="cara", answer="not_found")
    ok(post(client, "undo", {"uuids": undone}))
    [g] = [e for e in journal(client)["entries"] if e["type"] == "group"]
    assert g["statuses"] == {"undone": 2, "pending": 2}
    assert g["restore"] == {"off": {}, "on": {"removal": 1}, "wait": {}, "lost": {}, "n": 2,
                            "same": {"removal": 1}}  # fmt: skip
    r = post(client, "restore", {"uuids": waits[:1]})
    assert (r.status_code, r.json()["error"]) == (409, "not_undone")
    before = [effective(pg_dsn, c.camera_id)["removed"] for c in (one, two, three, four)]
    r = ok(post(client, "group", {"key": g["key"], "action": "restore", "seen": g["seen"]}))
    assert (r["n"], r["waiting"], r["arrived"]) == (2, 0, 0)
    after = [effective(pg_dsn, c.camera_id)["removed"] for c in (one, two, three, four)]
    assert (before, after) == ([False, False, False, True], [True, False, False, True])
    assert set(statuses(pg_dsn, waits).values()) == {"pending"}


def test_put_a_group_back_leaves_what_its_author_undid(client, cams, pg_dsn):
    """« Tout rétablir » puts back what the team undid, not the add its author took back herself;
    nothing else left in the group, there is nothing to put back."""
    us = [seed(pg_dsn, "add", who="nox", xy=around(cams[0], 90 + 3 * i, 0))[0] for i in range(4)]
    ok(client.post("/api/contributions/undo", json={"uuid": us[0]}, headers=headers("nox")))
    ok(post(client, "undo", {"uuids": us[1:]}))
    [g] = [e for e in journal(client)["entries"] if e["type"] == "group"]
    assert g["statuses"] == {"undone": 4} and g["restore"]["on"] == {"add": 3}
    assert g["restore"]["own"] == 1 and "own" not in g["undo"]
    r = ok(post(client, "group", {"key": g["key"], "action": "restore", "seen": g["seen"]}))
    assert (r["n"], r["arrived"]) == (3, 0)
    assert statuses(pg_dsn, us) == {us[0]: "undone", **dict.fromkeys(us[1:], "published")}
    [g] = [e for e in journal(client)["entries"] if e["type"] == "group"]
    assert g["restore"]["n"] == 0
    r = post(client, "group", {"key": g["key"], "action": "restore", "seen": g["seen"]})
    assert (r.status_code, r.json()["error"]) == (409, "nothing")


def test_a_gesture_on_several_changes_touches_those_shown(client, cams, pg_dsn):
    """R33: what comes while the question is open is left alone, and the answer says how many
    came: a journal group both ways, a day's sweep, an account's, a disagreement."""
    threshold(pg_dsn, "burst_per_day", 2)
    nox = acc("nox", TODAY)

    def late(cam, answer="first", who="nox"):
        return seed(pg_dsn, "height", cam, who=who, answer=answer)

    def group():
        return next(e for e in journal(client)["entries"] if e["type"] == "group")

    us = [seed(pg_dsn, "shape", c, who="nox", answer="dome") for c in cams[:4]]
    g = group()
    assert g["undo"]["n"] == 4
    more = late(cams[0])
    r = ok(post(client, "group", {"key": g["key"], "action": "undo", "seen": g["seen"]}))
    assert (r["n"], r["arrived"]) == (4, 1) and statuses(pg_dsn, [more]) == {more: "published"}
    # Back: one undone since the question is not put back with those it showed.
    g = group()
    ok(post(client, "undo", {"uuids": [more]}))
    r = ok(post(client, "group", {"key": g["key"], "action": "restore", "seen": g["seen"]}))
    assert (r["n"], r["arrived"]) == (4, 1) and statuses(pg_dsn, [more]) == {more: "undone"}
    # A day's sweep from « à regarder », then the account's from its sheet.
    [b] = items(client, "burst")
    more = late(cams[1])
    r = ok(post(client, "sweep", {"account": nox, "day": b["day"], "seen": b["seen"]}))
    assert (r["undone"], r["arrived"]) == (4, 1) and statuses(pg_dsn, [more]) == {
        more: "published"}  # fmt: skip
    a = ok(client.get("/api/review/suivi/account", params={"id": nox}, headers=headers("rev")))
    last = late(cams[2])
    r = ok(post(client, "sweep", {"account": nox, "seen": a["seen"]}, who="rev"))
    assert (r["undone"], r["arrived"]) == (1, 1)
    assert statuses(pg_dsn, [more, last]) == {more: "undone", last: "published"}
    assert set(statuses(pg_dsn, us).values()) == {"undone"}
    # A disagreement: the value kept, a third one sent since left alone.
    threshold(pg_dsn, "disagreement_changes", 2)
    keep, other = late(cams[3], "first", "ana"), late(cams[3], "ground", "bob")
    [d] = items(client, "disagreement")
    more = late(cams[3], "upper", "cara")
    r = ok(post(client, "settle", {"camera": cams[3].camera_id, "line": "height", "keep": keep,
                                   "seen": d["seen"]}))  # fmt: skip
    assert (r["undone"], r["arrived"]) == (1, 1)
    assert statuses(pg_dsn, [other, more]) == {other: "undone", more: "published"}


def test_a_gesture_says_when_what_it_showed_is_gone(client, cams, pg_dsn):
    """Nothing left of what the page showed: 409, nothing done; without what it showed: 422."""
    us = [seed(pg_dsn, "shape", c, who="nox", answer="dome") for c in cams[:3]]
    [g] = [e for e in journal(client)["entries"] if e["type"] == "group"]
    ok(post(client, "undo", {"uuids": us}))
    seed(pg_dsn, "shape", cams[3], who="nox", answer="dome")
    body = {"key": g["key"], "action": "undo"}
    r = post(client, "group", {**body, "seen": g["seen"]})
    assert (r.status_code, r.json()["error"]) == (409, "changed")
    # More of them than it counted (one was being written as the list was read).
    r = post(client, "group", {**body, "seen": suivi.seen((10**9, 10**9), 0, 0)})
    assert (r.status_code, r.json()["error"]) == (409, "changed")
    for bad in ("", "1.2", "x.y.z"):
        r = post(client, "group", {**body, "seen": bad})
        assert (r.status_code, r.json()["error"]) == (422, "seen"), bad
    r = client.post("/api/review/suivi/group", json=body, headers=headers("rvw"))
    assert r.status_code == 422


def test_a_blocked_account_stays_listed_after_the_others(client, cams, pg_dsn):
    """R40: blocked, it is still in « comptes », first of « les autres » (the latest to
    contribute), with its state; the header counts the active ones, as before."""
    for i, who in enumerate(("ana", "bob", "cara")):
        for cam in cams[: 3 - i]:
            seed(pg_dsn, "shape", cam, who=who, answer="dome")

    def listed():
        return ok(client.get("/api/review/suivi/accounts", headers=headers("rev")))

    assert [a["pseudonym"] for a in listed()["active"]["accounts"]] == ["ana", "bob", "cara"]
    r = sessions.proved(client, "POST", "/api/review/account/state",
                        json={"id": acc("ana", TODAY), "disabled": True})  # fmt: skip
    assert r.status_code in (200, 204), r.text
    got = listed()
    assert [a["pseudonym"] for a in got["active"]["accounts"]] == ["bob", "cara"]
    first = got["others"]["accounts"][0]
    assert (first["pseudonym"], first["disabled"]) == ("ana", True)
    h = ok(client.get("/api/review/suivi/summary", headers=headers("rev")))
    assert got["active"]["total"] == h["accounts"]["active"] == 2


def test_a_granted_removal_says_what_still_keeps_it_removed(client, cams, pg_dsn):
    """Granted, then asked again by two more (published by the old review): undoing the
    grant would not bring the camera back, and the journal's line says so before the tap."""
    cam = cams[0]
    seed(pg_dsn, "verify", cam, who="ana", status="pending", answer="not_found")
    ok(post(client, "removal", {"camera": cam.camera_id, "decision": "remove"}))
    [e] = journal(client, "team")["entries"]
    assert e["effect"]["off"] == {"removal": 1} and "kept" not in e["effect"]
    for w in ("bob", "cara"):
        seed(pg_dsn, "verify", cam, who=w, answer="not_found")
    [e] = journal(client, "team")["entries"]
    assert e["effect"]["kept"] == {"cameras": 1, "requests": 2} and e["effect"]["off"] == {}
    did = ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert did["still_removed"] == e["effect"]["kept"]


def test_the_right_to_reverse_is_the_right_to_do(client, cams, pg_dsn):
    """« Annuler tous ses changements » is an administrator's, after the password again:
    so is putting it back, whole, by group or one by one; a burst's day is any reviewer's."""
    nox = acc("nox")
    us = [seed(pg_dsn, "add", who="nox", xy=around(cams[0], 40 + 9 * i, 40))[0] for i in range(3)]
    ok(post(client, "sweep", {"account": nox}, who="rev"))
    [seen] = journal(client, "team")["entries"]
    [admin] = journal(client, "team", who="rev")["entries"]
    assert (seen["undoable"], admin["undoable"]) == (False, True)
    [group] = journal(client, "adds")["entries"]
    assert group["locked"] is True
    assert journal(client, "adds", who="rev")["entries"][0]["locked"] is False
    for path, body in (("reverse", {"seqs": seen["seqs"]}), ("restore", {"uuids": us[:1]}),
                       ("group", {"key": group["key"], "action": "restore"})):  # fmt: skip
        r = post(client, path, body)
        assert r.status_code == 403, (path, r.text)
    assert set(statuses(pg_dsn, us).values()) == {"undone"}
    # The administrator's password again, as for the gesture.
    sessions.mark("rev", reauth=False)
    r = post(client, "reverse", {"seqs": admin["seqs"]}, who="rev")
    assert (r.status_code, r.json()) == (403, {"error": "reauth"})
    sessions.mark("rev")
    ok(post(client, "reverse", {"seqs": admin["seqs"]}, who="rev"))
    assert set(statuses(pg_dsn, us).values()) == {"published"}
    # One day's: a reviewer's, both ways.
    ok(post(client, "sweep", {"account": nox, "day": TODAY.isoformat()}))
    e = next(e for e in journal(client, "team")["entries"] if e["undoable"])
    ok(post(client, "reverse", {"seqs": e["seqs"]}))
    assert set(statuses(pg_dsn, us).values()) == {"published"}


def test_the_journal_pages_by_whole_days(client, cams, pg_dsn):
    for d in range(5):
        for i in range(suivi.JOURNAL_PAGE // 4):
            seed(pg_dsn, "verify", cams[i % 4], who=f"v{i}", answer="present",
                 day=TODAY - timedelta(days=d))  # fmt: skip
    first = journal(client)
    days = {e["day"] for e in first["entries"]}
    assert len(first["entries"]) >= suivi.JOURNAL_PAGE and first["next"] == min(days)
    second = journal(client, before=first["next"])
    assert not days & {e["day"] for e in second["entries"]}
    assert len(first["entries"]) + len(second["entries"]) == 5 * (suivi.JOURNAL_PAGE // 4)
    assert first["left"] == len(second["entries"]) and second["next"] is None


# --- accounts and settings -----------------------------------------------------------------


def test_every_account_is_listed_page_after_page(client, cams, pg_dsn, monkeypatch):
    """As many lines as the database, once each, the test accounts marked; an active test
    account is among « les autres », as it counts in no figure."""
    monkeypatch.setattr(suivi, "ACCOUNTS_PAGE", 2)
    for i, who in enumerate(("ana", "bob", "cara", "tess")):
        for cam in cams[: 4 - i]:
            seed(pg_dsn, "shape", cam, who=who, answer="dome")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET test = true WHERE pseudonym = 'tess'")
    try:
        seen, at = [], {"offset": 0, "others": 0}
        while True:
            got = ok(client.get("/api/review/suivi/accounts", params=at, headers=headers("rev")))
            page = got["active"]["accounts"] + got["others"]["accounts"]
            if not page:
                break
            seen += page
            at = {"offset": at["offset"] + 2, "others": at["others"] + 2}
        with psycopg.connect(pg_dsn) as conn:
            every = {p for (p,) in conn.execute("SELECT pseudonym FROM accounts")}
            tests = [p for (p,) in conn.execute("SELECT pseudonym FROM accounts WHERE test")]
        assert sorted(a["pseudonym"] for a in seen) == sorted(every)
        assert "tess" in tests
        assert sorted(a["pseudonym"] for a in seen if a["test"]) == sorted(tests)
        assert [a["pseudonym"] for a in seen if a["active"]] == ["ana", "bob", "cara"]
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE accounts SET test = false WHERE pseudonym = 'tess'")


def test_accounts_list_and_detail(client, cams, pg_dsn, monkeypatch):
    monkeypatch.setattr(suivi, "ACCOUNTS_PAGE", 1000)  # the other test files' accounts too
    threshold(pg_dsn, "burst_per_day", 1)
    zig = acc("zigzag", TODAY - timedelta(days=40))
    nox = acc("nox", TODAY)
    for i, cam in enumerate(cams):
        seed(pg_dsn, "shape", cam, who="zigzag", answer="dome", on_site=i < 3)
    seed(pg_dsn, "add", who="zigzag", xy=around(cams[0], 100, 0), status="undone")
    seed(pg_dsn, "verify", cams[0], who="zigzag", answer="present")
    seed(pg_dsn, "add", who="nox", xy=around(cams[1], 100, 0))
    seed(pg_dsn, "add", who="nox", xy=around(cams[1], 104, 0))
    seed(pg_dsn, "shape", cams[0], who="old", answer="dome", day=TODAY - timedelta(days=40))
    got = ok(client.get("/api/review/suivi/accounts", headers=headers("rev")))
    rows = {a["pseudonym"]: a for a in got["active"]["accounts"]}
    assert set(rows) == {"zigzag", "nox"} and got["active"]["total"] == 2
    # « les autres »: everyone else, as many lines as the database has accounts
    others = [a["pseudonym"] for a in got["others"]["accounts"]]
    assert others[0] == "old" and "rev" in others  # the latest to contribute first
    with psycopg.connect(pg_dsn) as conn:
        [n] = conn.execute("SELECT count(*) FROM accounts").fetchone()
    assert got["total"] == n == 2 + len(others)
    h = ok(client.get("/api/review/suivi/summary", headers=headers("rev")))
    assert (h["accounts"]["total"], h["accounts"]["active"]) == (n, 2)
    z = rows["zigzag"]
    assert (z["changes"], z["undone"], z["adds"], z["modifications"], z["verifications"]) == (
        6,
        1,
        1,
        4,
        1,
    )
    assert z["on_site_pct"] == pct(5, 6) and z["since"]
    assert z["published"] == 5  # what « annuler tous ses changements » would undo
    assert rows["nox"]["arrived_today"] and rows["nox"]["watched"] and not z["watched"]
    assert got["active"]["accounts"][0]["pseudonym"] == "zigzag"  # the most changes first
    every = ok(client.get("/api/review/suivi/accounts", params={"q": "OL"}, headers=headers("rev")))
    assert [a["pseudonym"] for a in every["others"]["accounts"]] == ["old"]
    assert every["active"]["accounts"] == [] and every["total"] == 1
    d = ok(client.get("/api/review/suivi/account", params={"id": zig}, headers=headers("rev")))
    with psycopg.connect(pg_dsn) as conn:  # the game's score (rows seeded without points:
        assert d["points"] == game.score(conn, acc("zigzag")) > 0  # the old scale's)
    assert d["changes"] == 6 and d["self"] is False and d["protected"] is False
    assert client.get("/api/review/suivi/account", params={"id": str(uuid.uuid4())},
                      headers=headers("rev")).status_code == 404  # fmt: skip
    # « Supprimer le compte »: the existing route; its changes stay, without author.
    r = sessions.proved(client, "POST", "/api/review/account/delete",
                        json={"id": nox, "pseudonym": "nox"})  # fmt: skip
    assert r.status_code == 204
    adds = [
        e for e in journal(client, "adds", who="rev")["entries"] if e["day"] == TODAY.isoformat()
    ]
    assert len([e for e in adds if e["account"] is None]) == 2  # « anonyme »
    sessions.forget()


def pct(a, b):
    return suivi.pct(a, b)


def test_settings_thresholds_switches_and_digest(client, pg_dsn):
    s = ok(client.get("/api/review/suivi/settings", headers=headers("rev")))
    assert s["switches"] == {"contributions_open": True, "signups_open": True,
                             "morning_mail": False}  # fmt: skip
    assert s["thresholds"] == {
        "brake_per_day": 50,
        "burst_per_day": 20,
        "disagreement_changes": 3,
        "duplicate_m": 5,
        "names_hold": 1,
    }
    assert s["mail"] == {"sending": False, "reason": "no_relay"}
    for key, value in (("burst_per_day", 0), ("duplicate_m", 101), ("names_hold", 2),
                       ("disagreement_changes", 1)):  # fmt: skip
        r = post(client, "settings", {"key": key, "value": value}, who="rev")
        assert (r.status_code, r.json()) == (422, {"error": "bounds"}), key
    assert (
        post(client, "settings", {"key": "morning_mail", "value": 3}, who="rev").status_code == 422
    )
    s = ok(post(client, "settings", {"key": "burst_per_day", "value": 12}, who="rev"))
    assert s["thresholds"]["burst_per_day"] == 12
    s = ok(post(client, "settings", {"key": "morning_mail", "value": True}, who="rev"))
    assert s["switches"]["morning_mail"] is True
    s = ok(post(client, "settings", {"key": "names_hold", "value": 0}, who="rev"))
    assert s["thresholds"]["names_hold"] == 0
    ok(post(client, "settings", {"key": "contributions_open", "value": False}, who="rev"))
    assert ok(client.get("/api/config"))["contributions"] is False
    assert [(a, d) for _, a, _, d in log(pg_dsn)] == [
        ("threshold", {"from": 20, "to": 12}),
        ("setting", {"value": True}),
        ("threshold", {"from": 1, "to": 0}),
        ("setting", {"value": False}),
    ]
    d = ok(client.get("/api/review/suivi/digest", headers=headers("rev")))
    assert d["quiet"] is True and d["changes"] == 0  # « rien quand tout va bien »


def test_the_header_figures(client, cams, pg_dsn):
    threshold(pg_dsn, "duplicate_m", 1)
    acc("nox", TODAY)
    acc("cara", TODAY - timedelta(days=60))
    seed(pg_dsn, "shape", cams[0], who="cara", answer="dome", on_site=True,
         day=TODAY - timedelta(days=1))  # fmt: skip
    seed(pg_dsn, "shape", cams[1], who="cara", answer="dome", on_site=True,
         day=TODAY - timedelta(days=20))  # fmt: skip
    seed(pg_dsn, "add", who="nox", xy=around(cams[2], 110, 0), on_site=False)
    seed(pg_dsn, "add", who="nox", xy=around(cams[2], 114, 0), on_site=False, status="undone")
    seed(pg_dsn, "shape", cams[3], who="gone", answer="dome", day=TODAY - timedelta(days=40))
    seed(pg_dsn, "verify", cams[3], who="cara", answer="not_found", status="pending")
    h = ok(client.get("/api/review/suivi/summary", headers=headers("rvw")))
    assert h["changes"] == {"since": (TODAY - timedelta(days=1)).isoformat(), "n": 4,
                            "undone": 1, "undone_pct": 25}  # fmt: skip
    assert h["on_site"] == {"days": 30, "n": 5, "on_site": 3, "pct": 60}
    assert h["accounts"].pop("total") > 2  # every account there is
    assert h["accounts"] == {"days": 30, "active": 2, "arrived_today": 1}
    assert h["watch"] == {"n": 1, "requests": 1, "alerts": 0,
                          "by_type": {**dict.fromkeys(suivi.TYPES, 0), "removal": 1}}  # fmt: skip


# --- « voir », days only, the API's role ---------------------------------------------------


def test_voir_draws_an_accounts_changes_or_cameras(client, cams, pg_dsn):
    nox = acc("nox", TODAY)
    _, a = seed(pg_dsn, "add", who="nox", xy=around(cams[0], 120, 0))
    _, b = seed(pg_dsn, "add", who="nox", xy=around(cams[0], 124, 0), status="undone")
    seed(pg_dsn, "shape", cams[1], who="nox", answer="dome", day=TODAY - timedelta(days=2))
    m = ok(client.get("/api/review/suivi/map", params={"account": nox}, headers=headers("rvw")))
    props = {f["properties"]["camera"]: f["properties"] for f in m["features"]}
    assert set(props) == {a, b, cams[1].camera_id}
    assert props[a]["exists"] and not props[b]["exists"] and props[b]["added"]
    assert props[b]["changes"][0]["status"] == "undone"
    m = ok(client.get("/api/review/suivi/map", params={"account": nox, "day": TODAY.isoformat()},
                      headers=headers("rvw")))  # fmt: skip
    assert len(m["features"]) == 2
    m = ok(client.get("/api/review/suivi/map", params={"cameras": cams[2].camera_id},
                      headers=headers("rvw")))  # fmt: skip
    [f] = m["features"]
    assert f["geometry"]["coordinates"] == pytest.approx(list(live.to_lonlat(cams[2].x, cams[2].y)))
    assert client.get("/api/review/suivi/map", params={"cameras": "x;y"},
                      headers=headers("rvw")).status_code == 422  # fmt: skip


TIME_OF_DAY = re.compile(r"\b\d{1,2}:\d{2}\b|\d{4}-\d{2}-\d{2}[T ]\d")


def test_days_only_in_every_answer(client, cams, pg_dsn):
    threshold(pg_dsn, "burst_per_day", 1)
    nox = acc("nox", TODAY)
    for i in range(3):
        seed(pg_dsn, "add", who="nox", xy=around(cams[i], 130, 0), name="Jean Valjean")
    u = seed(pg_dsn, "shape", cams[0], who="ana", answer="dome")
    seed(pg_dsn, "shape", cams[0], who="bob", answer="bullet")
    seed(pg_dsn, "shape", cams[0], who="cara", answer="dome")
    seed(pg_dsn, "verify", cams[1], who="bob", status="pending", answer="not_found")
    ok(post(client, "undo", {"uuids": [u]}))
    ok(post(client, "limit", {"account": nox, "per_day": 5}))
    texts = [client.get(f"/api/review/suivi/{p}", headers=headers("rev")).text for p in (
        "summary", "watch", "journal", "journal?filter=team&days=30", "accounts",
        f"account?id={nox}", "settings", "digest", f"map?account={nox}")]  # fmt: skip
    assert len(items(client)) >= 4
    for text in texts:
        assert not TIME_OF_DAY.search(text), TIME_OF_DAY.search(text)


def test_every_gesture_as_the_api_role(as_role):
    """Production's grants (preview_api, not the owner): each gesture's writes pass."""
    c, owner, cams = as_role
    dsn = owner
    threshold(dsn, "burst_per_day", 1)
    nox = acc("nox", TODAY, dsn=dsn)
    adds = [seed(dsn, "add", who="nox", xy=around(cams[0], 30 + 3 * i, 30)) for i in range(3)]
    _, near = seed(dsn, "add", who="bob", xy=around(cams[1], 0, 2))
    ua, named = seed(dsn, "add", who="pixel", xy=around(cams[1], 40, 40), name="Paul Bert")
    a = seed(dsn, "shape", cams[0], who="ana", answer="dome")
    seed(dsn, "shape", cams[0], who="bob", answer="bullet")
    b = seed(dsn, "shape", cams[0], who="cara", answer="dome")

    def go(path, body, who="rvw"):
        r = post(c, path, body, who)
        assert r.status_code == 200, (path, r.text)
        return r.json()

    for path, body in (
        ("dismiss", {"alert": "burst", "subject": nox, "day": TODAY.isoformat()}),
        ("limit", {"account": nox, "per_day": 4}),
        ("sweep", {"account": nox, "day": TODAY.isoformat(), "keep_confirmed": True}),
        ("settle", {"camera": cams[0].camera_id, "line": "shape", "keep": a}),
        ("merge", {"keep": cams[1].camera_id, "drop": near}),
        ("name", {"uuid": ua, "decision": "refuse"}),
    ):
        go(path, body)
    go("settings", {"key": "duplicate_m", "value": 7}, who="rev")
    go("settings", {"key": "morning_mail", "value": True}, who="rev")
    with psycopg.connect(owner) as conn:
        seqs = [s for (s,) in conn.execute(
            "SELECT seq FROM admin_log WHERE action IN ('dismiss', 'limit', 'sweep', 'settle',"
            " 'merge', 'name') ORDER BY seq")]  # fmt: skip
    for s in seqs:
        go("reverse", {"seqs": [s]})
    with psycopg.connect(owner) as conn:
        st = dict(conn.execute("SELECT uuid::text, status FROM contributions").fetchall())
        assert all(st[u] == "published" for u, _ in adds) and st[b] == "published"
        assert conn.execute("SELECT count(*) FROM suivi_dismissals").fetchone()[0] == 0
        assert conn.execute("SELECT daily_limit FROM accounts WHERE id = %s",
                            (nox,)).fetchone()[0] is None  # fmt: skip
        # The add's name, taken up in a row of its own, waits for a decision.
        assert conn.execute("SELECT status, answer FROM contributions WHERE kind = 'name'"
                            ).fetchall() == [("undone", "Paul Bert")]  # fmt: skip
    for path in ("summary", "watch", "journal", "accounts", "settings", "digest"):
        r = c.get(f"/api/review/suivi/{path}", headers=headers("rev"))
        assert r.status_code == 200, (path, r.text)
    assert named


@pytest.fixture(scope="module")
def as_role(pg_dsn, pg_loaded):
    """A database set up as bootstrap.sh sets production's, and the API on it as its role
    (as tests/test_lifecycle_role.py)."""
    from test_db import other_database, sql

    from lacarte import db

    _, out = pg_loaded
    sql(pg_dsn, "DROP DATABASE IF EXISTS suivi_role")
    sql(pg_dsn, "CREATE DATABASE suivi_role")
    owner = other_database(pg_dsn, "suivi_role")
    sql(owner, "DO $$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api')"
               " THEN CREATE ROLE preview_api; END IF; END $$")  # fmt: skip
    sql(owner, "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO preview_api")
    db.migrate(owner)
    db.load(out, owner)
    sessions.configure(owner)
    api.settings.dsn = make_conninfo(owner, options="-c role=preview_api")
    api.limits.hits.clear()
    with TestClient(api.app) as c:
        with psycopg.connect(owner) as conn:
            ids = [r[0] for r in conn.execute(
                "SELECT camera_id FROM cameras WHERE NOT indoor AND osm_type IS NOT NULL"
                " AND kind IN ('fixed', 'dome') ORDER BY camera_id")]  # fmt: skip
            picked = []
            for i in ids:
                cam = live.camera(conn, i)
                if all((cam.x - p.x) ** 2 + (cam.y - p.y) ** 2 > 50**2 for p in picked):
                    picked.append(cam)
        yield c, owner, picked[:2]
    sessions.configure(pg_dsn)
    sessions.forget()


BENCH_SQL = """
WITH acc AS (
    INSERT INTO accounts (pseudonym, password_hash, role, created_month, created_on)
    SELECT 'bench' || i, 'x', 'contributor', date_trunc('month', current_date),
           current_date - (i % 40)
    FROM generate_series(0, 299) i RETURNING id
), a AS (SELECT id, row_number() OVER () - 1 AS n FROM acc),
k AS (SELECT camera_id, osm_type, osm_id, osm_version, tags, geom,
             row_number() OVER (ORDER BY camera_id) - 1 AS n, count(*) OVER () AS total
      FROM cameras),
s AS (SELECT i, gen_random_uuid() AS u, current_date - (i % 30) AS d
      FROM generate_series(0, 19999) i)
INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version, build_id,
    author_id, day, on_site, answer, geom, payload, body_sha256, osm_tags, status, received_on,
    published_on, published_seq)
SELECT s.u, CASE WHEN s.i % 10 < 3 THEN 'add' WHEN s.i % 10 < 6 THEN 'shape'
                 WHEN s.i % 10 = 6 THEN 'height' ELSE 'verify' END,
       CASE WHEN s.i % 10 < 3 THEN 'c' || substr(replace(s.u::text, '-', ''), 1, 12)
            ELSE k.camera_id END,
       CASE WHEN s.i % 10 >= 3 THEN k.osm_type END, CASE WHEN s.i % 10 >= 3 THEN k.osm_id END,
       CASE WHEN s.i % 10 >= 3 THEN k.osm_version END, (SELECT build_id FROM meta), a.id, s.d,
       s.i % 3 > 0,
       CASE WHEN s.i % 10 < 3 THEN NULL
            WHEN s.i % 10 < 6 THEN (ARRAY['dome', 'bullet'])[s.i % 2 + 1]
            WHEN s.i % 10 = 6 THEN 'first' ELSE 'present' END,
       CASE WHEN s.i % 10 < 3 THEN ST_Translate(k.geom, 30 * (s.i % 200), 30 * (s.i / 200))
            ELSE k.geom END,
       '{}', 'bench', CASE WHEN s.i % 10 < 3 THEN '{}'::jsonb ELSE k.tags END, 'published', s.d,
       s.d, nextval('contributions_published_seq')
FROM s JOIN a ON a.n = s.i % 300 JOIN k ON k.n = s.i % k.total
"""


@pytest.mark.skipif(not __import__("os").environ.get("SUIVI_BENCH"), reason="SUIVI_BENCH=1")
def test_bench_20000_published_rows_over_300_accounts(client, pg_dsn):
    """The reads' timings on 20,000 published rows of 300 accounts over 30 days (printed;
    run with SUIVI_BENCH=1 pytest -s -k bench)."""
    import time

    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(BENCH_SQL)
        conn.execute("ANALYZE contributions")
    try:
        for path in ("summary", "watch", "journal", "journal?days=30",
                     "journal?filter=team&days=30", "accounts"):  # fmt: skip
            client.get(f"/api/review/suivi/{path}", headers=headers("rev"))  # warm
            t = time.perf_counter()
            r = client.get(f"/api/review/suivi/{path}", headers=headers("rev"))
            ms = 1000 * (time.perf_counter() - t)
            assert r.status_code == 200, r.text
            print(f"{path}: {ms:.0f} ms, {len(r.content)} bytes")
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("TRUNCATE contributions CASCADE")
            conn.execute("DELETE FROM accounts WHERE pseudonym LIKE 'bench%'")
