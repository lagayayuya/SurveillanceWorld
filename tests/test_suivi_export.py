"""« Exporter » (lacarte.api.exports): four files for a French spreadsheet and a map tool, as
many lines as the map has cameras, and nothing of anyone in them."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import csv
import io
import json
import re

import psycopg
import pytest
import sessions
from fastapi.testclient import TestClient
from sessions import headers
from test_suivi import TODAY, acc, around, build_id, cams, client, fresh, ok, post, seed

from lacarte.api import exports


@pytest.fixture(autouse=True)
def nothing_hidden(pg_dsn):
    yield
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM hidden_cameras")


def taken(client, file: str, who="rev"):
    return sessions.proved(client, "GET", f"/api/review/suivi/export?file={file}", who)


def lines(client, file: str) -> list[dict]:
    r = taken(client, file)
    assert r.status_code == 200, r.text
    assert r.content.startswith(b"\xef\xbb\xbf")  # a French Excel then reads the accents
    return list(csv.DictReader(io.StringIO(r.content.decode("utf-8-sig")), delimiter=";"))


def count(client) -> dict:
    return ok(client.get("/api/review/suivi/settings", headers=headers("rev")))["exports"]


def test_the_cameras_are_the_map_s(client, cams, pg_dsn):
    before = count(client)["cameras"]
    _, added = seed(pg_dsn, "add", who="ana", xy=around(cams[0], 60, 60))
    seed(pg_dsn, "height", cams[1], who="ana", answer="upper")
    seed(pg_dsn, "verify", cams[2], who="ana", answer="not_found")
    ok(post(client, "delete", {"cameras": [cams[3].camera_id]}))
    got = {r["camera_id"]: r for r in lines(client, "cameras.csv")}
    assert len(got) == count(client)["cameras"] == before - 1  # one more, two fewer
    assert added in got and not {cams[2].camera_id, cams[3].camera_id} & set(got)
    assert got[added]["origin"] == "surveillance-go" and got[cams[1].camera_id]["origin"] == "osm"
    c = got[cams[1].camera_id]
    # each value with what it is worth, and the decimal comma
    assert (c["height_status"], got[added]["height_status"]) == ("surveyed", "assumed")
    assert re.fullmatch(r"-?\d+,\d+", c["lon"]) and "ODbL" in c["licence"] and c["name"]
    geo = json.loads(taken(client, "cameras.geojson").text)
    assert {f["properties"]["camera_id"] for f in geo["features"]} == set(got)
    assert "ODbL" in geo["licence"]
    lon, lat = geo["features"][0]["geometry"]["coordinates"]
    assert -10 < lon < 11 and 40 < lat < 52


def test_a_page_boundary_loses_no_camera(client, cams, monkeypatch):
    whole = [r["camera_id"] for r in lines(client, "cameras.csv")]
    monkeypatch.setattr(exports, "CHUNK", 3)
    assert [r["camera_id"] for r in lines(client, "cameras.csv")] == whole
    assert len(set(whole)) == len(whole) > 3


class Counted:
    """The app, and how many pieces each answer left in: what a browser has to put together
    (WebKit took minutes over a France sent line by line)."""

    def __init__(self, app):
        self.app, self.pieces = app, []

    async def __call__(self, scope, receive, send):
        async def counting(message):
            if message["type"] == "http.response.body" and message.get("body"):
                self.pieces.append(len(message["body"]))
            await send(message)

        await self.app(scope, receive, counting)


def test_a_file_leaves_by_packets_never_line_by_line(client, cams, pg_dsn, monkeypatch):
    for c in cams[:4]:
        seed(pg_dsn, "shape", c, who="ana", answer="dome")
    files = ("cameras.csv", "cameras.geojson", "contributions.csv", "statistics.csv")
    counted = Counted(client.app)
    for file in files:
        counted.pieces.clear()
        r = taken(TestClient(counted), file)
        assert r.status_code == 200 and len(r.text.splitlines()) > 4, file
        # (the refusal that asks for the proof is the first piece)
        assert len(counted.pieces) == 2, file
    # A longer one: a packet each time it is full, nothing lost nor twice.
    whole = {f: taken(client, f).content for f in files}
    monkeypatch.setattr(exports, "PACKET", 200)
    for file in files:
        counted.pieces.clear()
        assert taken(TestClient(counted), file).content == whole[file]
        sent = counted.pieces[1:]
        assert len(sent) > 1 and all(n >= 200 for n in sent[:-1]), file


def test_a_direction_reads_the_same_in_both_files(client, cams, pg_dsn):
    """As OpenStreetMap writes it, a text whatever their number: one type for the column."""
    seed(pg_dsn, "direction", cams[0], who="ana", deg=90)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        had = conn.execute("SELECT directions, kind FROM cameras WHERE camera_id = %s",
                           (cams[1].camera_id,)).fetchone()  # fmt: skip
        conn.execute("UPDATE cameras SET directions = '{0,180}', kind = 'fixed'"
                     " WHERE camera_id = %s", (cams[1].camera_id,))  # fmt: skip
    try:
        table = {r["camera_id"]: r["direction_deg"] for r in lines(client, "cameras.csv")}
        geo = {f["properties"]["camera_id"]: f["properties"]["direction_deg"]
               for f in json.loads(taken(client, "cameras.geojson").text)["features"]}  # fmt: skip
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            # Both put back: the database is the whole run's.
            conn.execute("UPDATE cameras SET directions = %s, kind = %s WHERE camera_id = %s",
                         (*had, cams[1].camera_id))  # fmt: skip
    assert (geo[cams[0].camera_id], geo[cams[1].camera_id]) == ("90", "0;180")
    assert {k: v or "" for k, v in geo.items()} == table
    assert {type(v) for v in geo.values()} <= {str, type(None)}


def test_a_name_refused_is_in_neither_file(client, cams, build_id, pg_dsn):
    """The team refuses a text on a camera, whatever row says it (lacarte.api.written)."""
    us = [seed(pg_dsn, "name", cams[0], who=w, answer=n)
          for w, n in (("ana", "Vilain Machin"), ("bob", "Vilain  machin"),
                       ("carla", "VILAIN MACHIN"))]  # fmt: skip
    seed(pg_dsn, "name", cams[1], who="ana", answer="Vilain Machin")  # another camera's: kept
    ok(post(client, "name", {"uuid": us[-1], "decision": "refuse"}))
    of = {c.camera_id: [] for c in cams}
    for file in ("cameras.csv", "contributions.csv"):
        for line in taken(client, file).text.split("\r\n"):
            if "machin" in line.lower():
                of[next(c for c in of if c in line)].append(file)
    assert of[cams[0].camera_id] == [] and len(of[cams[1].camera_id]) == 2
    assert len([r for r in lines(client, "contributions.csv")
                if r["camera_id"] == cams[0].camera_id]) == 3  # fmt: skip


def test_no_contribution_of_a_camera_deleted_or_taken_off(client, cams, pg_dsn):
    """Deleted by the team, hidden at someone's request: none of its lines, its place with them.
    One confirmed gone has nothing to hide: its story stays, what says it is gone too."""
    for c in cams[:4]:
        seed(pg_dsn, "shape", c, who="ana", answer="dome")
    ok(post(client, "delete", {"cameras": [cams[0].camera_id]}))
    ok(client.post("/api/review/hidden", json={"camera": cams[1].camera_id, "hide": True},
                   headers=headers("rev")))  # fmt: skip
    seed(pg_dsn, "verify", cams[2], who="bob", answer="not_found",
         payload={"request": "remove"})  # fmt: skip
    got = lines(client, "contributions.csv")
    assert sorted((r["camera_id"], r["kind"], r["answer"]) for r in got) == sorted([
        (cams[2].camera_id, "shape", "dome"), (cams[2].camera_id, "verify", "not_found"),
        (cams[3].camera_id, "shape", "dome")])  # fmt: skip
    assert count(client)["contributions"] == len(got)


def test_the_contributions_say_nothing_of_anyone(client, cams, pg_dsn):
    """No account, pseudonym, identifier nor hour; no name held or refused, no operator that is
    a person; a test account's and a withdrawn one are not counted."""
    a = seed(pg_dsn, "name", cams[0], who="nox", answer="Jean Dupont", status="undone",
             payload={"held": True, "name_alert": True})  # fmt: skip
    seed(pg_dsn, "name", cams[1], who="ana", answer="Fantôme du Pont")
    seed(pg_dsn, "operator", cams[1], who="ana", answer="business")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET operator_name = 'Monsieur Jean Dupont'"
                     " WHERE kind = 'operator'")  # fmt: skip
        conn.execute("UPDATE accounts SET test = true WHERE id = %s", (acc("tess", TODAY),))
    try:
        seed(pg_dsn, "shape", cams[2], who="tess", answer="dome")
        seed(pg_dsn, "shape", cams[2], who="ana", answer="dome", status="withdrawn")
        text = taken(client, "contributions.csv").text
        got = lines(client, "contributions.csv")
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE accounts SET test = false WHERE id = %s", (acc("tess", TODAY),))
    assert len(got) == 3 and "Fantôme du Pont" in text
    for told in (
        "nox",
        "ana;",
        "Dupont",
        a,
        sessions.account_id("nox"),
        sessions.account_id("ana"),
    ):
        assert told not in text, told
    assert not re.search(r"\d\d:\d\d", text)
    assert set(got[0]) == {"day", "camera_id", "kind", "answer", "direction_deg", "operator",
                           "lon", "lat", "on_site", "status"}  # fmt: skip


def test_the_statistics_are_the_page_s(client, cams, pg_dsn):
    seed(pg_dsn, "shape", cams[0], who="ana", answer="dome")
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE site_counters_hour, site_counters, site_counters_month")
        conn.execute("INSERT INTO site_counters VALUES (current_date - 2, 'map', 40)")
    try:
        got = lines(client, "statistics.csv")
        page = ok(client.get("/api/review/stats", headers=headers("rev")))
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("DELETE FROM site_counters")
    days = {r["date"]: r for r in got if r["period"] == "day"}
    for r in page["days"]["rows"]:
        if r["day"] in days:
            assert [int(days[r["day"]][k]) for k in ("map", "contributions")] == [
                r["map"], r["contributions"]]  # fmt: skip
        else:
            assert not r["map"] and not r["contributions"]
    months = [r for r in got if r["period"] == "month"]
    assert len(months) == len(page["months"]["rows"])
    assert [int(r["signups"]) for r in months] == [r["signups"] for r in page["months"]["rows"]]
    # A month before the counting began is blank, never 0 (2026-12-28).
    assert [r["map"] for r in months[:-2]] == [""] * (len(months) - 2)
    assert sum(int(r["map"] or 0) for r in months) == sum(
        int(r["map"] or 0) for r in days.values()) == 40  # fmt: skip


def test_a_cell_is_never_a_formula():
    assert [exports.cell(v) for v in ("=1+1", "+33", "-A1", "@x", "\t=1")] == [
        "'=1+1", "'+33", "'-A1", "'@x", "'\t=1"]  # fmt: skip
    assert [exports.cell(v) for v in (-1.61, -3, 0.5, None, True)] == [
        "-1,61",
        "-3",
        "0,5",
        "",
        "1",
    ]
    assert exports.cell('a;"b"\nc') == '"a;""b""\nc"'
    assert exports.cell("rue de l'Église") == "rue de l'Église"


def test_a_stranger_s_words_are_neutralised_in_the_file(client, cams, pg_dsn):
    seed(pg_dsn, "name", cams[0], who="ana", answer="=HYPERLINK(1)")
    for file in ("cameras.csv", "contributions.csv"):
        assert "'=HYPERLINK(1)" in taken(client, file).text


def test_journalled_with_its_lines_and_an_administrator_s_alone(client, pg_dsn):
    n = count(client)["cameras"]
    assert taken(client, "cameras.csv", "rvw").json() == {"error": "admin"}
    assert taken(client, "cameras.csv").status_code == 200
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT actor, action, detail FROM admin_log").fetchall() == [
            ("rev", "export_csv", {"rows": n, "file": "cameras.csv"})]  # fmt: skip
    r = client.get("/api/review/suivi/export?file=accounts.csv", headers=headers("rev"))
    assert r.status_code == 422
