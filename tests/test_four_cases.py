"""A camera that is not on the map, four cases never confused (docs/interface/participation.md,
« four cases »): 1. deleted by the team, wrong or a duplicate; 2. taken off at someone's
request; 3. gone from OpenStreetMap; 4. sent to OpenStreetMap, refused there. One test per case,
through a real build of the CI extract without the cameras that go, then what must stay equal:
to everyone but the team, 2 reads as 1, byte for byte."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import dataclasses
import subprocess

import osmium
import psycopg
import pytest
import sessions
from conftest import pinned
from sessions import headers
from test_accounts_db import apply as migrate_one
from test_accounts_db import at
from test_db import sql
from test_suivi import (
    TODAY,
    around,
    build_id,
    cams,
    client,
    fresh,
    journal,
    log,
    ok,
    post,
    seed,
)
from test_suivi_delete import cid, delete, drawn, give_back, opened, sheet

from lacarte import apply, contrib, db, extract, normalize, regions
from lacarte.api import hidden

WRONG, ASKED = "wrong", "asked"


@pytest.fixture(autouse=True)
def nothing_hidden(pg_dsn):
    yield
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM hidden_cameras")
        conn.execute("DELETE FROM osm_publications")


def why(client, cam, reason, who="rvw"):
    return post(client, "why", {"cameras": [cid(cam)], "why": reason}, who)


def on_the_list(pg_dsn) -> dict[str, str]:
    with psycopg.connect(pg_dsn) as conn:
        return dict(conn.execute("SELECT camera_id, why FROM hidden_cameras").fetchall())


def team_line(client, cam) -> dict | None:
    """The deletion's line in « changements », whatever took the camera off."""
    lines = [e for e in journal(client, "team")["entries"] if e.get("camera") == cid(cam)]
    return next((e for e in lines if e["action"] == "hide"), None)


def change(client, cam, who="ana") -> dict:
    """The sheet of what `who` said of it today, in « changements »."""
    return opened(client, f"change:{sessions.account_id(who)}:{cid(cam)}:{TODAY.isoformat()}")


def everyone_sees(client, cam, at) -> dict:
    """All the site says of a camera to who is not of the team: nobody signed in, who
    added or surveyed it, someone else; its sheet, history, proposals, the living layer, the
    lists, the profile, the leaderboard, one's own file."""
    out = {}
    for who in (None, "ana", "bob"):
        h = headers(who) if who else {}
        for path, params in (
            ("/api/camera", {"camera": cid(cam)}),
            ("/api/camera/history", {"camera": cid(cam)}),
            ("/api/proposals", {"camera": cid(cam)}),
            ("/api/history", {"camera": cid(cam)}),
            ("/api/cameras/recent", {}),
            ("/api/profile", {"name": "bob"}),
            ("/api/classement", {}),
            *([("/api/me/dashboard", {}), ("/api/me/contributions", {}), ("/api/me/export", {}),
               ("/api/me/points", {})] if who else []),
        ):  # fmt: skip
            r = client.get(path, params=params, headers=h)
            out[f"{who} {path}"] = (r.status_code, dict(r.headers), r.text)
    out["live"] = drawn(client, at).get(cid(cam))
    return out


# --- the next build, with an extract some cameras left ----------------------------------------


class Without(osmium.SimpleHandler):
    def __init__(self, writer, gone):
        super().__init__()
        self.writer, self.gone = writer, gone

    def node(self, n):
        if f"n{n.id}" not in self.gone:
            self.writer.add_node(n)

    def way(self, w):
        self.writer.add_way(w)

    def relation(self, r):
        self.writer.add_relation(r)


@pytest.fixture
def next_build(pg_loaded, pg_dsn, tmp_path, monkeypatch):
    """next_build(gone…): what a deploy does, from the export of the contributions and of the
    hidden list to db/settle.sh, on the CI extract without these nodes. The session's own build
    is loaded back at the end. Returns the ids of the cameras the build kept."""

    def run(*gone) -> set[str]:
        folder = tmp_path / "contrib"
        folder.mkdir(exist_ok=True)
        monkeypatch.setattr(regions, "CONTRIB_ROOT", folder)
        contrib.export(pg_dsn)
        source = regions.load("ci").source_pbf
        pbf = tmp_path / "next.osm.pbf"
        writer = osmium.SimpleWriter(str(pbf), overwrite=True)
        Without(writer, {cid(c) for c in gone}).apply_file(str(source))
        writer.close()
        region = dataclasses.replace(pinned("ci", tmp_path / "build", folder), pbf=pbf)
        for stage in (extract, normalize, apply):
            stage.run(region)
        db.export(region, tmp_path / "load", workers=2)
        db.load(tmp_path / "load", pg_dsn)
        subprocess.run([str(regions.ROOT / "db" / "settle.sh"), str(region.build_dir), pg_dsn],
                       check=True, capture_output=True, text=True)  # fmt: skip
        with psycopg.connect(pg_dsn) as conn:
            return {c for (c,) in conn.execute("SELECT camera_id FROM cameras")}

    yield run
    db.load(pg_loaded[1], pg_dsn)


# --- 1. deleted by the team, wrong or a duplicate ----------------------------------------------


def test_1_deleted_by_the_team(client, cams, pg_dsn, next_build):
    cam, at = cams[0], (cams[0].x, cams[0].y)
    seed(pg_dsn, "shape", cam, answer="dome")
    read = ok(sheet(client, cam))
    done = ok(delete(client, cam))
    assert on_the_list(pg_dsn) == {cid(cam): WRONG}
    assert team_line(client, cam)["why"] == WRONG
    assert opened(client, done["gestures"][0])["why"] == WRONG
    [(_, _, detail)] = [ln[-3:] for ln in log(pg_dsn, "hide")]
    assert detail["why"] == WRONG
    assert change(client, cam)["deleted"] == {"gesture": done["gestures"][0], "why": WRONG,
                                              "seq": int(done["gestures"][0][1:])}  # fmt: skip
    assert (sheet(client, cam).status_code, sheet(client, cam).json()["error"]) == (410, "removed")
    assert drawn(client, at)[cid(cam)]["removed"]

    assert cid(cam) not in next_build()
    assert sheet(client, cam).json() == {"error": "unknown_camera"}
    assert on_the_list(pg_dsn) == {cid(cam): WRONG}
    line = team_line(client, cam)
    assert (line["why"], line["next_data"], line["undoable"]) == (WRONG, True, True)
    # One click puts it back; the build after has it again, with all that was said of it.
    assert ok(give_back(client, done))["next_data"] == 1
    assert on_the_list(pg_dsn) == {}
    assert cid(cam) in next_build()
    assert ok(sheet(client, cam))["lines"]["shape"] == read["lines"]["shape"]


# --- 2. taken off at someone's request ----------------------------------------------------------


def test_2_taken_off_at_someone_s_request(client, cams, pg_dsn, next_build):
    cam = cams[1]
    seed(pg_dsn, "shape", cam, answer="dome")
    done = ok(delete(client, cam))
    assert ok(why(client, cam, ASKED)) == {"cameras": [cid(cam)], "why": ASKED}
    assert on_the_list(pg_dsn) == {cid(cam): ASKED}
    # « changements » says it on the deletion's own line, and has no other.
    lines = [e for e in journal(client, "team")["entries"] if e.get("camera") == cid(cam)]
    assert [(e["action"], e["why"], e["undoable"]) for e in lines] == [("hide", ASKED, True)]
    assert change(client, cam)["deleted"]["why"] == ASKED
    with psycopg.connect(pg_dsn) as conn:
        kept = conn.execute("SELECT target, detail FROM admin_log WHERE action = 'why'").fetchall()
    assert kept == [(cid(cam), {"from": WRONG, "to": ASKED})]  # and nothing of who asked
    # Not by one distracted click, nor by a page that had not read it yet.
    r = give_back(client, done)
    assert (r.status_code, r.json()["error"]) == (409, "asked")
    assert on_the_list(pg_dsn) == {cid(cam): ASKED}

    # It stays case 2 when OpenStreetMap loses it too (case 3 as well).
    assert cid(cam) not in next_build(cam)
    assert on_the_list(pg_dsn) == {cid(cam): ASKED}
    assert team_line(client, cam)["why"] == ASKED
    assert cid(cam) not in next_build()  # mapped there again: still left out

    # Both ways, then back.
    seqs = [int(g[1:]) for g in done["gestures"]]
    ok(post(client, "reverse", {"seqs": seqs, "asked": True}))
    assert on_the_list(pg_dsn) == {}
    line = team_line(client, cam)
    assert (line["reversed"], line["why"]) == (True, ASKED)  # the last reason it had
    assert cid(cam) in next_build()


def test_2_whoever_reads_it_reads_case_1(client, cams, pg_dsn, next_build):
    """The same answers, headers and words for one of OpenStreetMap's and one added here,
    before and after the build that leaves them out: nothing says someone asked."""
    xy = around(cams[1], 60, 0)
    _, added = seed(pg_dsn, "add", who="bob", xy=xy, name="Vieille Branche")
    seed(pg_dsn, "shape", added, who="ana", answer="dome")
    seed(pg_dsn, "shape", cams[0], who="ana", answer="dome")
    seed(pg_dsn, "verify", cams[0], who="bob", answer="present")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET public = true WHERE pseudonym = 'bob'")
    try:
        both = ((cams[0], (cams[0].x, cams[0].y)), (added, xy))
        ok(delete(client, cams[0], added))
        for _ in ("on the map's tiles", "left out by a build"):
            said = {}
            for reason in (WRONG, ASKED):
                for c, _at in both:
                    if on_the_list(pg_dsn)[cid(c)] != reason:
                        ok(why(client, c, reason))
                said[reason] = [everyone_sees(client, c, at) for c, at in both]
            assert said[WRONG] == said[ASKED]
            for c, _at in both:
                ok(why(client, c, WRONG))
            next_build()
        assert sheet(client, added).status_code == 410
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE accounts SET public = false WHERE pseudonym = 'bob'")


def test_2_the_administrators_older_way_in_writes_it_too(client, cams, pg_dsn):
    """/api/review/hidden and the server's command are for what someone asked: over a deletion
    of the team's as well."""

    def hide(cam, who="rev"):
        return client.post("/api/review/hidden", json={"camera": cid(cam), "hide": True},
                           headers=headers(who))  # fmt: skip

    ok(hide(cams[0]))
    assert team_line(client, cams[0])["why"] == ASKED
    ok(delete(client, cams[1]))
    assert ok(hide(cams[1]))["changed"] is True and ok(hide(cams[1]))["changed"] is False
    hidden.main(["--dsn", pg_dsn, "add", cid(cams[2])])
    ok(delete(client, cams[3]))
    hidden.main(["--dsn", pg_dsn, "add", cid(cams[3])])
    assert set(on_the_list(pg_dsn).values()) == {ASKED} and len(on_the_list(pg_dsn)) == 4
    rows = ok(client.get("/api/review/hidden", headers=headers("rev")))
    assert {r["why"] for r in rows} == {ASKED}


# --- 3. gone from OpenStreetMap ----------------------------------------------------------------


def test_3_gone_from_openstreetmap(client, cams, pg_dsn, next_build):
    cam = cams[2]
    living = seed(pg_dsn, "shape", cam, answer="dome")
    replayed = seed(pg_dsn, "shape", cam, who="bob", answer="dome", status="pending")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET status = 'validated', decided_on = current_date"
                     " WHERE uuid = %s", (replayed,))  # fmt: skip
    assert cid(cam) not in next_build(cam)
    # The build takes it off, settles what it replays, and puts nothing on the team's list.
    assert on_the_list(pg_dsn) == {}
    with psycopg.connect(pg_dsn) as conn:
        settled = {u: (s, d and d.get("reason")) for u, s, d in conn.execute(
            "SELECT uuid::text, status, apply_detail FROM contributions")}  # fmt: skip
    assert settled == {living: ("published", None), replayed: ("conflict", "osm_deleted")}
    # Nobody deleted it: an unknown camera to everyone, no line and no way back to the team.
    r = sheet(client, cam)
    assert (r.status_code, r.json()) == (404, {"error": "unknown_camera"})
    assert team_line(client, cam) is None
    said = change(client, cam)
    assert said["gone"] is True and said["deleted"] is None
    assert why(client, cam, ASKED).status_code == delete(client, cam).status_code == 404


# --- 4. sent to OpenStreetMap, refused there ---------------------------------------------------


def test_4_refused_by_openstreetmap(client, cams, pg_dsn, next_build):
    """What the code knows today: the refusal when it is sent. The camera stays here."""
    cam = cams[3]
    uid = seed(pg_dsn, "shape", cam, answer="dome")
    before = ok(sheet(client, cam))
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO osm_publications (uuid, server, state, reason, month) VALUES"
                     " (%s, 'live', 'conflict', 'osm_value', date_trunc('month', current_date))",
                     (uid,))  # fmt: skip
    for _ in range(2):
        assert ok(sheet(client, cam))["lines"] == before["lines"]
        assert on_the_list(pg_dsn) == {} and team_line(client, cam) is None
        assert change(client, cam)["deleted"] is None
        assert cid(cam) in next_build()


# --- the four beside one another ---------------------------------------------------------------


def test_the_four_at_once(client, cams, pg_dsn, next_build):
    uids = [seed(pg_dsn, "shape", c, answer="dome") for c in cams]
    ok(delete(client, cams[0], cams[1]))
    ok(why(client, cams[1], ASKED))
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO osm_publications (uuid, server, state, reason, month) VALUES"
                     " (%s, 'live', 'conflict', 'osm_value', date_trunc('month', current_date))",
                     (uids[3],))  # fmt: skip
    there = next_build(cams[2])

    def team(i):
        d = change(client, cams[i])
        return (cid(cams[i]) in there, d["gone"], d["deleted"] and d["deleted"]["why"])

    assert [team(i) for i in range(4)] == [
        (False, True, WRONG), (False, True, ASKED), (False, True, None), (True, False, None)
    ]  # fmt: skip


# --- the reason itself --------------------------------------------------------------------------


def test_the_reason_changes_both_ways_and_says_when_it_cannot(client, cams, pg_dsn):
    assert why(client, cams[0], ASKED).json()["error"] == "on_map"
    assert why(client, "n999999999", ASKED).status_code == 404
    ok(delete(client, cams[0], cams[1]))
    both = {"cameras": [cid(cams[0]), cid(cams[1])], "why": ASKED}
    ok(post(client, "why", both))
    ok(post(client, "why", both))  # already so: nothing written again
    assert len(log(pg_dsn, "why")) == 2
    ok(why(client, cams[0], WRONG))
    assert on_the_list(pg_dsn) == {cid(cams[0]): WRONG, cid(cams[1]): ASKED}
    assert post(client, "why", {**both, "why": "because"}).status_code == 422
    assert client.post("/api/review/suivi/why", json=both, headers=headers("ana")).status_code in (
        401, 403)  # fmt: skip


def test_a_request_is_never_told_as_a_camera_said_gone(client, cams, pg_dsn):
    """« fausse ou en double », asked by a contributor, and « toujours là ? non »: two things, on
    the team's page as on the public one."""
    seed(pg_dsn, "verify", cams[0], answer="not_found", payload={"request": "remove"})
    seed(pg_dsn, "verify", cams[1], answer="not_found")
    (wrong,), (gone,) = (change(client, c.camera_id)["infos"] for c in cams[:2])
    assert (wrong["what"], wrong.get("request")) == ("removed", True)
    assert (gone["what"], "request" in gone) == ("removed", False)


def test_the_reason_outlives_the_journal(client, cams, pg_dsn):
    ok(delete(client, cams[0]))
    ok(why(client, cams[0], ASKED))
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM admin_log")  # as retention does, 12 months after
    assert on_the_list(pg_dsn) == {cid(cams[0]): ASKED}
    rows = ok(client.get("/api/review/hidden", headers=headers("rev")))
    assert [(r["camera"], r["why"]) for r in rows] == [(cid(cams[0]), ASKED)]


def test_038_reads_what_was_listed_before_it(pg_dsn):
    """Every camera of the list was asked for, but those the team page deleted."""
    other = at(pg_dsn, "why_038", "037")
    sql(other, "INSERT INTO hidden_cameras (camera_id) VALUES ('n1'), ('n2'), ('n3'), ('n4');"
               " INSERT INTO admin_log (actor, action, target, detail) VALUES"
               " ('rev', 'hide', 'n2', '{\"known\": true}'),"
               " ('rvw', 'hide', 'n3', '{\"known\": true, \"suivi\": true}'),"
               " ('rvw', 'hide', 'n4', '{\"known\": true, \"suivi\": true}'),"
               " ('rvw', 'reverse', NULL, '{\"of\": [3]}'),"
               " ('rev', 'hide', 'n4', '{\"known\": true}')")  # fmt: skip
    migrate_one(other, "038_hidden_why")
    assert sql(other, "SELECT camera_id, why FROM hidden_cameras ORDER BY 1") == [
        ["n1", ASKED], ["n2", ASKED], ["n3", WRONG], ["n4", ASKED]]  # fmt: skip
    # The API's role: the reason, and nothing else of the line.
    as_api = "SET ROLE preview_api; UPDATE hidden_cameras SET {} WHERE false"
    sql(other, as_api.format("why = 'wrong'"))
    for refused in ("added_on = current_date", "applied_build = 'b'", "camera_id = 'n5'"):
        with pytest.raises(subprocess.CalledProcessError):
            sql(other, as_api.format(refused))
