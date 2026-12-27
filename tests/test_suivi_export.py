"""« Exporter » (lacarte.api.exports): four files for a French spreadsheet and a map tool, as
many lines as the map has cameras, and nothing of anyone in them."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import csv
import io
import json
import re

import psycopg
import sessions
from sessions import headers
from test_suivi import TODAY, acc, around, build_id, cams, client, fresh, ok, post, seed

from lacarte.api import exports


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
        conn.execute("DELETE FROM site_counters")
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
    assert sum(int(r["map"]) for r in months) == sum(int(r["map"]) for r in days.values()) == 40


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
