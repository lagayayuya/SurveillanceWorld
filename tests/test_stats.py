"""The site's counters (migration 021, lot 4 and its « go »): POST /api/hit, anonymous,
behind the Origin and JSON guard; an hour, a name, a number; robots and the hour's cap add
nothing; a session opened adds a `signin`, a refused sign-in nothing. Fictitious counts in
the throwaway database."""

import json
import logging
import re
import time
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import psycopg
import pytest
import sessions
from fastapi.testclient import TestClient
from sessions import ORIGIN
from test_accounts_db import at
from test_db import sql

from lacarte.api import app as api
from lacarte.api import exports, stats

JSON = {"Origin": ORIGIN, "Content-Type": "application/json"}
FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0"
SAFARI = ("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15"
          " (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")  # fmt: skip
DAY = date(2026, 10, 16)
ROOT = Path(__file__).parent.parent


@pytest.fixture(scope="module")
def client(pg_loaded, pg_dsn):
    sessions.configure(pg_dsn)
    with TestClient(api.app) as c:
        yield c


@pytest.fixture(autouse=True)
def empty(pg_dsn, client, monkeypatch):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE site_counters_hour, site_counters, site_counters_month")
    monkeypatch.setattr(stats, "utc_now", lambda: datetime(2026, 10, 16, 12, 34, 56, 789,
                                                           tzinfo=UTC))  # fmt: skip


def counts(dsn, counters=("map", "welcome")) -> dict[tuple[str, str], int]:
    """The hourly counters, by the hour's start in UTC (ISO, `Z`-less) and name."""
    with psycopg.connect(dsn) as conn:
        rows = conn.execute("SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD\"T\"HH24:MI'),"
                            " counter, n FROM site_counters_hour WHERE counter = ANY(%s)",
                            (list(counters),)).fetchall()  # fmt: skip
    return {(d, c): n for d, c, n in rows}


NOON = "2026-10-16T12:00"  # the hour of `empty`'s clock, in UTC


def hit(client, event="map", ua=FIREFOX, headers=None):
    h = {**JSON, **({"User-Agent": ua} if ua is not None else {}), **(headers or {})}
    return client.post("/api/hit", json={"event": event}, headers=h)


# --- POST /api/hit ---------------------------------------------------------------------


def test_a_hit_adds_one_to_its_counter_of_the_day(client, pg_dsn):
    for event, ua in (("map", FIREFOX), ("map", SAFARI), ("welcome", SAFARI)):
        r = hit(client, event, ua)
        assert r.status_code == 204 and r.content == b""
    assert counts(pg_dsn) == {(NOON, "map"): 2, (NOON, "welcome"): 1}


def test_it_needs_no_session_and_sets_no_cookie(client, pg_dsn):
    client.cookies.clear()
    r = hit(client)
    assert r.status_code == 204 and "set-cookie" not in r.headers
    assert counts(pg_dsn) == {(NOON, "map"): 1}


def test_a_hit_counts_on_its_hour_and_the_paris_day_is_paris_s(client, pg_dsn, monkeypatch):
    """The hour is stored as its start (UTC); 22:30 UTC on the 16th is 00:30 on the 17th in
    Paris (summer time, UTC+2); 23:30 UTC on 31 December is already New Year's Day there
    (UTC+1)."""
    for now, day in ((datetime(2026, 10, 16, 22, 30, tzinfo=UTC), "2026-10-17"),
                     (datetime(2026, 10, 16, 21, 59, tzinfo=UTC), "2026-10-16"),
                     (datetime(2026, 10, 16, 21, 1, tzinfo=UTC), "2026-10-16"),
                     (datetime(2026, 12, 31, 23, 30, tzinfo=UTC), "2027-01-01")):  # fmt: skip
        monkeypatch.setattr(stats, "utc_now", lambda now=now: now)
        assert stats.paris_day() == date.fromisoformat(day)
        assert hit(client).status_code == 204
    assert counts(pg_dsn) == {("2026-10-16T22:00", "map"): 1, ("2026-10-16T21:00", "map"): 2,
                              ("2026-12-31T23:00", "map"): 1}  # fmt: skip


def test_an_hour_is_stored_on_the_hour_whatever_the_session_s_zone(pg_dsn, client):
    """The CHECK truncates in UTC (date_trunc's third argument), not in the session's
    TimeZone: in a zone half an hour off UTC, a UTC hour is still on the hour."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("SET TIME ZONE 'Asia/Kolkata'")
        conn.execute("INSERT INTO site_counters_hour VALUES ('2026-10-16 12:00+00', 'map', 1)")
        with pytest.raises(psycopg.errors.CheckViolation):
            conn.execute("INSERT INTO site_counters_hour VALUES ('2026-10-16 12:30+00',"
                         " 'map', 1)")  # fmt: skip


@pytest.mark.parametrize("ua", [
    "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0)",
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "WhatsApp/2.23.20.0 A",
    "TelegramBot (like TwitterBot)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko)"
    " HeadlessChrome/129.0.0.0 Safari/537.36",
    "curl/8.7.1",
    "python-requests/2.32.3",
    "",
])  # fmt: skip
def test_a_robot_adds_nothing_and_is_answered_the_same(client, pg_dsn, ua):
    assert hit(client, ua=ua).status_code == 204
    assert counts(pg_dsn) == {}


def test_without_a_user_agent_nothing_is_counted(client, pg_dsn):
    r = client.post("/api/hit", json={"event": "map"},
                    headers={**JSON, "User-Agent": ""})  # fmt: skip
    assert r.status_code == 204 and counts(pg_dsn) == {}


def test_the_user_agent_is_neither_kept_nor_logged(client, pg_dsn, caplog):
    marker = "Mozilla/5.0 Fictitious-Marker-7d1e (X11; Linux) Firefox/131.0"
    with caplog.at_level(logging.DEBUG):
        hit(client, ua=marker)
        hit(client, ua="Fictitious-Marker-7d1e Googlebot/2.1")
    assert "7d1e" not in caplog.text
    with psycopg.connect(pg_dsn) as conn:
        dumped = conn.execute("SELECT string_agg(t::text, ' ') FROM site_counters_hour t"
                              ).fetchone()  # fmt: skip
    assert "7d1e" not in (dumped[0] or "")


def test_the_cap_stops_a_counter_not_the_other_and_not_the_next_hour(client, pg_dsn, monkeypatch):
    conf = {**stats.rules(), "hourly_cap": 3}
    monkeypatch.setattr(stats, "rules", lambda: conf)
    for _ in range(5):
        assert hit(client).status_code == 204
    assert hit(client, "welcome").status_code == 204
    monkeypatch.setattr(stats, "utc_now", lambda: datetime(2026, 10, 16, 13, 0, tzinfo=UTC))
    assert hit(client).status_code == 204
    assert counts(pg_dsn) == {(NOON, "map"): 3, (NOON, "welcome"): 1,
                              ("2026-10-16T13:00", "map"): 1}  # fmt: skip


@pytest.mark.parametrize(("headers", "status", "error"), [
    ({"Origin": "https://evil.test"}, 403, "origin"),
    ({"Origin": ""}, 403, "origin"),
    ({"Content-Type": "text/plain"}, 415, "content_type"),
])  # fmt: skip
def test_another_origin_or_a_form_is_refused(client, pg_dsn, headers, status, error):
    r = hit(client, headers=headers)
    assert (r.status_code, r.json()) == (status, {"error": error})
    assert counts(pg_dsn) == {}


@pytest.mark.parametrize("body", [{"event": "visit"}, {}, {"event": ["map"]},
                                  {"event": "signin"}])  # fmt: skip
def test_the_page_has_only_its_two_counters(client, pg_dsn, body):
    """`signin` is the API's own: the page cannot add one."""
    r = client.post("/api/hit", json=body, headers={**JSON, "User-Agent": FIREFOX})
    assert r.status_code == 422 and counts(pg_dsn, stats.COUNTERS) == {}


def test_closed_contributions_do_not_close_it(client, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_settings SET value = false WHERE key LIKE '%_open'")
    api.switches.forget()
    try:
        assert hit(client).status_code == 204
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("UPDATE site_settings SET value = true WHERE key LIKE '%_open'")
        api.switches.forget()
    assert counts(pg_dsn) == {(NOON, "map"): 1}


def test_the_api_role_may_add_an_hour_but_not_fold_nor_delete(pg_dsn, pg_loaded):
    """On a database set up as bootstrap.sh sets the server's (the API's role reading by
    default privileges), migrated to 021: an hour's counter added to, the three read,
    nothing folded nor deleted (lacarte_retention(), 023, does that as the owner)."""
    dsn = at(pg_dsn, "counters_021", "021")
    can = sql(dsn, "SELECT t, p, has_table_privilege('preview_api', t, p) FROM"
                   " (VALUES ('site_counters_hour'), ('site_counters'),"
                   " ('site_counters_month')) a(t),"
                   " (VALUES ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) b(p)")  # fmt: skip
    assert {(t, p): v == "t" for t, p, v in can} == {
        ("site_counters_hour", "SELECT"): True,
        ("site_counters_hour", "INSERT"): True,
        ("site_counters_hour", "UPDATE"): False,  # its number only, below
        ("site_counters_hour", "DELETE"): False,
        ("site_counters", "SELECT"): True,
        ("site_counters", "INSERT"): False,
        ("site_counters", "UPDATE"): False,
        ("site_counters", "DELETE"): False,
        ("site_counters_month", "SELECT"): True,
        ("site_counters_month", "INSERT"): False,
        ("site_counters_month", "UPDATE"): False,
        ("site_counters_month", "DELETE"): False,
    }
    columns = sql(dsn, "SELECT table_name, column_name FROM information_schema.column_privileges"
                       " WHERE grantee = 'preview_api' AND table_name LIKE 'site_counters%'"
                       " AND privilege_type = 'UPDATE'")  # fmt: skip
    assert columns == [["site_counters_hour", "n"]]


# --- `signin`: a session opened, counted by the API ----------------------------------------

PASSWORD = "a fictitious password for the counters"


@pytest.fixture
def cheap(monkeypatch, pg_dsn):
    """argon2 at a test cost, no delay between attempts; `sc-pass` a contributor and
    `sc-rev` an administrator, both with PASSWORD."""
    from argon2 import PasswordHasher

    from lacarte.api import auth

    monkeypatch.setattr(auth, "hasher", PasswordHasher(time_cost=1, memory_cost=8, parallelism=1))
    monkeypatch.setattr(auth, "_dummy", None)
    monkeypatch.setattr(auth, "throttle", auth.Throttle(first=0.0, cap=0.0))
    stored = auth.hash_password(PASSWORD)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        for name, role in (("sc-pass", "contributor"), ("sc-rev", "admin")):
            conn.execute("INSERT INTO accounts (pseudonym, password_hash, role, created_month)"
                         " VALUES (%s, %s, %s, '2026-10-01') ON CONFLICT ((lower(pseudonym)))"
                         " DO UPDATE SET password_hash = EXCLUDED.password_hash, role ="
                         " EXCLUDED.role", (name, stored, role))  # fmt: skip
    api._refusals.clear()
    yield
    api._refusals.clear()


def by_day(dsn, *counters) -> dict[str, int]:
    """The counters kept by the Paris day only (site_counters), by name."""
    with psycopg.connect(dsn) as conn:
        got = dict(conn.execute("SELECT counter, sum(n)::int FROM site_counters GROUP BY 1"
                                ).fetchall())  # fmt: skip
    return {c: got[c] for c in counters if c in got} if counters else got


def by_hour(dsn) -> dict[str, int]:
    with psycopg.connect(dsn) as conn:
        return dict(conn.execute("SELECT counter, sum(n)::int FROM site_counters_hour"
                                 " GROUP BY 1").fetchall())  # fmt: skip


def signins(dsn) -> dict[str, int]:
    return by_day(dsn, "signin")


@pytest.mark.parametrize(("path", "who"), [("/api/session", "sc-pass"),
                                           ("/api/review/session", "sc-rev")])  # fmt: skip
def test_a_session_opened_counts_one_signin_a_refusal_none(client, pg_dsn, cheap, path, who):
    """A wrong password, a privileged account at the ordinary entry, a contributor at the
    privileged one: refused, nothing counted. The right one: one, on the day (never the
    hour, 2026-12-28), for a
    contributor; none for the team, whose visits stay out (2026-12-28: it counted, when
    only the sessions' number was asked, not how much the site is used)."""
    client.cookies.clear()
    other = {"sc-pass": "sc-rev", "sc-rev": "sc-pass"}[who]
    for name, password in ((who, "not the password"), (other, PASSWORD)):
        r = client.post(path, json={"pseudonym": name, "password": password}, headers=JSON)
        assert (r.status_code, r.json()) == (401, {"error": "credentials"})
    assert signins(pg_dsn) == {}
    r = client.post(path, json={"pseudonym": who, "password": PASSWORD}, headers=JSON)
    assert r.status_code == 204, r.text
    client.cookies.clear()
    assert signins(pg_dsn) == ({"signin": 1} if who == "sc-pass" else {})
    assert by_hour(pg_dsn) == {}  # nothing of a session has an hour


def test_signins_are_capped_but_the_session_still_opens(client, pg_dsn, cheap, monkeypatch):
    conf = {**stats.rules(), "daily_cap": 1}
    monkeypatch.setattr(stats, "rules", lambda: conf)
    for _ in range(2):
        r = client.post("/api/session", json={"pseudonym": "sc-pass", "password": PASSWORD},
                        headers=JSON)  # fmt: skip
        assert r.status_code == 204 and "session=" in r.headers["set-cookie"]
    client.cookies.clear()
    assert signins(pg_dsn) == {"signin": 1}


def test_the_page_s_two_lists_are_the_rules_s_and_the_privacy_page_names_the_sites():
    conf = stats.rules()
    src = (ROOT / "web/src/hit.ts").read_text()
    for name, want in (("SOURCES", conf["sources"]), ("SEARCH_ENGINES", conf["search_engines"])):
        listed = re.search(rf"export const {name} = \[(.*?)\];", src, re.S)[1]
        assert re.findall(r'"([^"]+)"', listed) == want, name
    said = json.loads((ROOT / "web/src/locales/fr.json").read_text())["legal.privacy.reading.3"]
    # By their names (the legal texts write no domain), in the list's order.
    names = {"mastodon.social": "mastodon.social", "piaille.fr": "Piaille", "bsky.app": "Bluesky",
             "reddit.com": "Reddit", "facebook.com": "Facebook", "linkedin.com": "LinkedIn",
             "openstreetmap.org": "OpenStreetMap", "github.com": "GitHub"}  # fmt: skip
    assert f"({', '.join(names[s] for s in conf['sources'])})" in said


def test_every_bot_pattern_is_lower_case_and_no_browser_matches():
    conf = stats.rules()
    assert all(b == b.lower() and b for b in conf["bots"])
    assert not stats.is_bot(FIREFOX, conf) and not stats.is_bot(SAFARI, conf)
    chrome_android = ("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML,"
                      " like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36")  # fmt: skip
    assert not stats.is_bot(chrome_android, conf)


# --- GET /api/review/stats -------------------------------------------------------------

TODAY = date(2026, 10, 16)  # the clock of `empty`: 12:34 UTC, the same day in Paris
BLOCK_KEYS = {
    "hours": {"enough", "n", "need", "rows"},
    "days": {"enough", "n", "need", "rows"},
    "weeks": {"enough", "n", "need", "rows"},
    "months": {"enough", "n", "need", "rows"},
    "queue": {"enough", "n", "n_weeks", "need", "weekly", "pending_by_day", "pending_now",
              "oldest_days", "median_wait_days"},
    "contributors": {"enough", "n", "need", "monthly", "top3_share", "top"},
    "osm": {"enough", "n", "need", "offered", "server", "accepted", "published", "conflict",
            "sending", "uncertain", "stays"},
    "hidden": {"enough", "n", "need", "monthly"},
}  # fmt: skip


def ago(days: int) -> date:
    return date.fromordinal(TODAY.toordinal() - days)


@pytest.fixture
def world(pg_dsn, client):
    """No contribution, no hidden camera, no counter, no sign-up; st1..st6 contributors, stt
    a test account. The accounts other files left are dated long ago while the test runs
    (no sign-up of any period, none undated), then given their dates back."""
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("TRUNCATE contributions, hidden_cameras CASCADE")
        conn.execute("DELETE FROM accounts WHERE pseudonym LIKE 'st_'")
        dates_ = conn.execute("SELECT created_on, created_month, id FROM accounts").fetchall()
        conn.execute("UPDATE accounts SET created_on = NULL, created_month = '2000-01-01'")
    ids = {n: sessions.account_id(n, pg_dsn) for n in ("st1", "st2", "st3", "st4", "st5",
                                                         "st6", "stt")}  # fmt: skip
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET test = true WHERE pseudonym = 'stt'")
    yield ids
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.cursor().executemany(
            "UPDATE accounts SET created_on = %s, created_month = %s WHERE id = %s", dates_
        )


def put(dsn, author, day, *, kind="verify", answer="present", status="pending",
        decided=None, batch=None, target=None) -> str:  # fmt: skip
    """A contribution as the API stores it (on n1), decided on `decided` when given."""
    import uuid

    uid = str(uuid.uuid4())
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
            " build_id, author_id, day, geom, payload, body_sha256, osm_tags, answer, status,"
            " decided_on, batch, target) VALUES (%s, %s, 'n1', 'n', 1, 1, 'b', %s, %s,"
            " ST_SetSRID(ST_MakePoint(0, 0), 2154), '{}', 'x', '{}', %s, %s, %s, %s, %s)",
            (uid, kind, author, day, answer, status, decided, batch, target),
        )  # fmt: skip
    return uid


def get_stats(client) -> dict:
    r = client.get("/api/review/stats", headers=sessions.headers("rev"))
    assert r.status_code == 200, r.text
    return r.json()


def test_only_an_administrator_reads_them(client):
    assert client.get("/api/review/stats").json() == {"error": "privileged"}
    r = client.get("/api/review/stats", headers=sessions.headers("ana"))
    assert (r.status_code, r.json()) == (401, {"error": "privileged"})
    r = client.get("/api/review/stats", headers=sessions.headers("rvw"))
    assert (r.status_code, r.json()) == (403, {"error": "admin"})


COUNTS = {"hours", "days", "weeks", "months", "hidden"}
COMPUTED = set(BLOCK_KEYS) - COUNTS


def test_with_nothing_yet_counts_have_no_threshold_computed_values_do(client, world):
    """Lot M (2026-10-17): the counts are shown from the first one (no need, always
    enough); only the median wait and the shares keep a threshold."""
    s = get_stats(client)
    assert s["today"] == "2026-10-16"
    assert {k: set(v) for k, v in s.items() if k != "today"} == BLOCK_KEYS
    conf = stats.rules()["blocks"]
    for name in COUNTS:
        assert (s[name]["need"], s[name]["enough"]) == ({}, True), name
    assert s["queue"]["need"] == {"n": conf["queue"]["contributions"],
                                  "n_weeks": conf["queue"]["weeks"]}  # fmt: skip
    assert s["contributors"]["need"] == {"n": conf["contributors"]["active"]}
    assert s["osm"]["need"] == {"n": conf["osm"]["accepted"]}
    for name in COMPUTED:
        assert s[name]["enough"] is False and s[name]["n"] == 0, name
    for name in COUNTS - {"months"}:  # the tests' own accounts sign up this month
        assert s[name]["n"] == 0, name
    # Every window whole, zero-filled; no reference without a counted hour.
    assert len(s["hours"]["rows"]) == 24 and len(s["days"]["rows"]) == 30
    assert len(s["months"]["rows"]) == 13 and s["months"]["rows"][-1]["month"] == "2026-10"
    assert s["hours"]["rows"][-1] == {"at": "2026-10-16T14:00:00+02:00", "map": 0, "welcome": 0,
                                      "ref": None}  # fmt: skip
    assert s["hours"]["rows"][0]["at"] == "2026-10-15T15:00:00+02:00"
    assert s["days"]["rows"][-1] == {"day": "2026-10-16", "map": 0, "welcome": 0, "signin": 0,
                                     "contributions": 0, "decisions": 0}  # fmt: skip
    weeks = s["weeks"]["rows"]
    assert (weeks[0]["week"], weeks[-1]["week"]) == ("2025-09-29", "2026-10-12")
    assert len(weeks) == 55 and all(w["map"] == 0 for w in weeks)
    assert s["queue"]["pending_now"] == 0
    assert s["queue"]["oldest_days"] is None and s["queue"]["median_wait_days"] is None
    assert len(s["queue"]["pending_by_day"]) == conf["queue"]["window_days"]
    assert s["contributors"]["top"] == [] and s["contributors"]["top3_share"] is None
    assert (s["osm"]["offered"], s["osm"]["server"]) == (False, "live")


def put_hours(dsn, *rows) -> None:
    """(UTC timestamp text, counter, n) rows of site_counters_hour."""
    with psycopg.connect(dsn, autocommit=True) as conn:
        for at_, counter, n in rows:
            conn.execute("INSERT INTO site_counters_hour VALUES (%s, %s, %s)", (at_, counter, n))


def freeze(monkeypatch, *args) -> None:
    monkeypatch.setattr(stats, "utc_now", lambda: datetime(*args, tzinfo=UTC))


def test_hours_say_the_last_24_and_the_same_hour_over_the_week_before(client, world, pg_dsn):
    """Now 12:34 UTC (14:34 in Paris). The first hour ever counted on the 8th: the 7 days
    before today (the 9th to the 15th) are all counted, the 9th with nothing at 14:00 —
    its mean is over 7 days. An older row (the 8th) is past the kept week: not in it. An
    hour's `signin`, kept from before 2026-12-28, is not said: the hours have none now.
    Ten openings at least: under them no hour is said (the second review)."""
    put_hours(pg_dsn, ("2026-10-08 00:00+00", "map", 1), ("2026-10-08 12:00+00", "map", 50),
              *[(f"2026-10-{d} 12:00+00", "map", 6) for d in range(10, 16)],
              ("2026-10-15 12:00+00", "signin", 7), ("2026-10-16 12:00+00", "map", 3),
              ("2026-10-16 08:00+00", "map", 6),
              ("2026-10-16 12:00+00", "welcome", 2), ("2026-10-15 13:00+00", "map", 1),
              ("2026-10-15 12:00+00", "welcome", 70))  # fmt: skip
    h = get_stats(client)["hours"]
    rows = h["rows"]
    assert rows[-1] == {
        "at": "2026-10-16T14:00:00+02:00",
        "map": 3,
        "welcome": 2,
        "ref": {"map": round(36 / 7, 2), "welcome": 10.0},
    }
    assert rows[0]["at"] == "2026-10-15T15:00:00+02:00" and rows[0]["map"] == 1
    # 15:00 the day before: the 8th to the 14th; the 8th is past the kept week (the cut is
    # the 9th), so six days, none with a count.
    assert rows[0]["ref"] == {"map": 0.0, "welcome": 0.0}
    assert (h["n"], h["enough"]) == (10, True)


def test_without_an_hour_counted_before_there_is_no_reference(client, world, pg_dsn):
    put_hours(pg_dsn, ("2026-10-16 12:00+00", "map", 10))
    rows = get_stats(client)["hours"]["rows"]
    assert all(r["ref"] is None for r in rows)
    assert rows[-1]["map"] == 10


def test_the_night_summer_time_ends_has_two_two_o_clocks(client, world, pg_dsn, monkeypatch):
    """25 October 2026: 02:00 summer time (00:00 UTC), then 02:00 winter time (01:00 UTC).
    Both are shown, each with the mean of 02:00 over the 7 days before."""
    freeze(monkeypatch, 2026, 10, 25, 3, 30)  # 04:30 in Paris, winter time
    put_hours(pg_dsn, ("2026-10-17 00:00+00", "map", 1), ("2026-10-24 00:00+00", "map", 7),
              ("2026-10-24 12:00+00", "map", 3), ("2026-10-25 00:00+00", "map", 2),
              ("2026-10-25 01:00+00", "map", 5))  # fmt: skip
    s = get_stats(client)
    assert s["today"] == "2026-10-25"
    rows = {r["at"]: r for r in s["hours"]["rows"]}
    summer, winter = rows["2026-10-25T02:00:00+02:00"], rows["2026-10-25T02:00:00+01:00"]
    assert (summer["map"], winter["map"]) == (2, 5)
    assert summer["ref"]["map"] == winter["ref"]["map"] == 1.0  # (7 + 0 * 6) / 7
    assert s["hours"]["rows"][-1]["at"] == "2026-10-25T04:00:00+01:00"


def test_the_night_summer_time_starts_has_no_two_o_clock(client, world, pg_dsn, monkeypatch):
    """29 March 2026 has no 02:00: on the 30th, 02:00's mean is over the six days that had
    one."""
    freeze(monkeypatch, 2026, 3, 30, 0, 30)  # 02:30 in Paris, summer time
    put_hours(pg_dsn, ("2026-03-20 00:00+00", "map", 1), ("2026-03-28 01:00+00", "map", 6))
    rows = get_stats(client)["hours"]["rows"]
    assert rows[-1]["at"] == "2026-03-30T02:00:00+02:00"
    assert rows[-1]["ref"]["map"] == 1.0
    assert not [r for r in rows if r["at"].startswith("2026-03-29T02")]


def test_days_add_their_hours_to_what_is_folded_and_count_sends_and_decisions(
    client, world, pg_dsn
):
    """A folded day and the hours not folded yet of others, today's included; sends
    received (a « Modifier » once, an opinion and a withdrawn one too, a test account's
    not) and decided (by decided_on; a withdrawal is no decision)."""
    import uuid

    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO site_counters VALUES (%s, 'map', 40), (%s, 'signin', 2)",
                     (ago(20), ago(20)))  # fmt: skip
    # 21:30 UTC on the 12th is the 12th in Paris; 22:00 UTC is already the 13th.
    put_hours(
        pg_dsn,
        ("2026-10-12 21:00+00", "map", 3),
        ("2026-10-12 22:00+00", "map", 4),
        ("2026-10-16 08:00+00", "welcome", 5),
        ("2026-10-16 09:00+00", "signin", 1),
    )
    st1, stt = world["st1"], world["stt"]
    batch = str(uuid.uuid4())
    first = put(pg_dsn, st1, ago(2), status="validated", decided=ago(1))
    put(pg_dsn, st1, ago(2), kind="shape", answer="dome", batch=batch, status="rejected",
        decided=TODAY)  # fmt: skip
    put(pg_dsn, st1, ago(2), kind="height", answer="first", batch=batch, status="rejected",
        decided=TODAY)  # fmt: skip
    put(pg_dsn, st1, ago(1), kind="agree", answer=None, target=first)
    put(pg_dsn, st1, ago(1), status="withdrawn", decided=ago(1))
    put(pg_dsn, stt, ago(1), status="validated", decided=TODAY)
    d = {r["day"]: r for r in get_stats(client)["days"]["rows"]}
    assert d[ago(20).isoformat()] == {
        "day": ago(20).isoformat(),
        "map": 40,
        "welcome": 0,
        "signin": 2,
        "contributions": 0,
        "decisions": 0,
    }
    assert (d["2026-10-12"]["map"], d["2026-10-13"]["map"]) == (3, 4)
    today = d["2026-10-16"]
    assert (today["welcome"], today["signin"], today["decisions"]) == (5, 1, 1)
    assert (d[ago(2).isoformat()]["contributions"], d[ago(1).isoformat()]["contributions"]) == (
        2, 2)  # fmt: skip
    assert d[ago(1).isoformat()]["decisions"] == 1
    w = {r["week"]: r for r in get_stats(client)["weeks"]["rows"]}
    assert w["2026-10-12"] == {
        "week": "2026-10-12",
        "map": 7,
        "welcome": 5,
        "signin": 1,
        "contributions": 4,
        "decisions": 2,
    }
    assert w["2026-09-21"]["map"] == 40 and w["2026-09-21"]["signin"] == 2


def test_days_count_the_window_s_loads_from_the_first(client, world, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO site_counters VALUES (%s, 'map', 2)", (ago(3),))
        conn.execute("INSERT INTO site_counters VALUES (%s, 'map', 500)", (ago(40),))  # before
    d = get_stats(client)["days"]
    assert (d["enough"], d["n"]) == (True, 2)


def test_weeks_count_the_map_loads_from_the_first(client, world, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO site_counters VALUES (%s, 'map', 1)", (ago(7),))
        conn.execute("INSERT INTO site_counters VALUES (%s, 'welcome', 1)", (ago(0),))
    w = get_stats(client)["weeks"]
    assert (w["enough"], w["n"]) == (True, 1)


def test_months_count_sign_ups_without_tests_nor_placeholders(client, world, pg_dsn):
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM accounts WHERE created_month IN ('2025-11-01', '2025-09-01')")
        conn.execute("INSERT INTO accounts (pseudonym, password_hash, created_month, test,"
                     " osm_id, osm_server) VALUES ('su1', 'x', '2025-11-01', false, NULL, NULL),"
                     " ('su2', NULL, '2025-11-01', false, 999001, 'dev'),"
                     " ('su3', 'x', '2025-11-01', true, NULL, NULL),"
                     " ('su4', NULL, '2025-11-01', false, NULL, NULL),"
                     " ('su5', 'x', '2025-09-01', false, NULL, NULL)")  # fmt: skip
    try:
        m = get_stats(client)["months"]
        rows = {r["month"]: r["signups"] for r in m["rows"]}
        assert list(rows)[0] == "2025-10" and list(rows)[-1] == "2026-10"
        assert rows["2025-11"] == 2 and "2025-09" not in rows  # 13 months: from October
        assert m["n"] == sum(rows.values())
    finally:
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("DELETE FROM accounts WHERE pseudonym LIKE 'su_'")


@pytest.mark.parametrize(("sends", "enough"), [(30, True), (29, False)])
def test_the_queue_needs_four_weeks_and_thirty_sends(client, world, pg_dsn, sends, enough):
    """`sends` decidable sends from 28 days ago (four weeks): a « Modifier » send of two
    pieces counts once; a test account's, an opinion, a « Je ne sais pas » and a withdrawn
    one count for nothing."""
    st1, st2, stt = world["st1"], world["st2"], world["stt"]
    import uuid

    batch = str(uuid.uuid4())
    first = put(pg_dsn, st1, ago(28), status="validated", decided=ago(26))  # waited 2 days
    put(pg_dsn, st1, ago(20), status="rejected", decided=ago(16))  # waited 4 days
    put(pg_dsn, st2, ago(10), kind="shape", answer="dome", batch=batch)
    put(pg_dsn, st2, ago(10), kind="height", answer="first", batch=batch)
    for i in range(sends - 3):
        put(pg_dsn, st2, ago(5 - i % 5))
    put(pg_dsn, stt, ago(3))
    put(pg_dsn, st2, ago(3), kind="agree", answer=None, target=first)
    put(pg_dsn, st2, ago(3), kind="shape", answer="unknown")
    put(pg_dsn, st2, ago(3), status="withdrawn")
    q = get_stats(client)["queue"]
    assert (q["enough"], q["n"], q["n_weeks"]) == (enough, sends, 4)
    assert q["pending_now"] == sends - 2 and q["oldest_days"] == 10
    assert q["median_wait_days"] == 3.0
    by_day = {d["day"]: d["n"] for d in q["pending_by_day"]}
    assert by_day[ago(29).isoformat()] == 0 and by_day[ago(28).isoformat()] == 1
    assert by_day[ago(26).isoformat()] == 0  # decided that day: no longer waiting
    assert by_day[ago(17).isoformat()] == 1 and by_day[ago(10).isoformat()] == 1
    assert by_day["2026-10-16"] == sends - 2
    weeks = {w["week"]: w for w in q["weekly"]}
    assert all(date.fromisoformat(w).weekday() == 0 for w in weeks)
    assert sum(w["in"] for w in weeks.values()) == sends
    assert sum(w["decided"] for w in weeks.values()) == 2
    assert weeks["2026-10-12"]["in"] == sum(ago(5 - i % 5) >= date(2026, 10, 12)
                                            for i in range(sends - 3))  # fmt: skip


@pytest.mark.parametrize(("accounts", "enough"), [(5, True), (4, False)])
def test_contributors_need_five_active_accounts(client, world, pg_dsn, accounts, enough):
    """Active over the last 30 days; the top by accepted sends made then (a test account,
    and an account active only before, are not in it)."""
    names = ["st1", "st2", "st3", "st4", "st5"][:accounts]
    accepted = {"st1": 4, "st2": 3, "st3": 2, "st4": 1, "st5": 0}
    for name in names:
        put(pg_dsn, world[name], ago(3))  # pending: active, not accepted
        for _ in range(accepted[name]):
            put(pg_dsn, world[name], ago(10), status="validated", decided=ago(8))
    put(pg_dsn, world["st6"], ago(45), status="validated", decided=ago(40))
    put(pg_dsn, world["stt"], ago(2), status="validated", decided=ago(1))
    c = get_stats(client)["contributors"]
    assert (c["enough"], c["n"]) == (enough, accounts)
    expected = [(n, accepted[n]) for n in names if accepted[n]]
    assert [(t["pseudonym"], t["accepted"]) for t in c["top"]] == expected
    assert c["top"][0]["id"] == world["st1"]
    total = sum(n for _, n in expected)
    assert c["top3_share"] == round(9 / total, 3)
    months = {m["month"]: m for m in c["monthly"]}
    assert months["2026-10"] == {"month": "2026-10", "active": accounts, "new": accounts}
    assert months["2026-09"] == {"month": "2026-09", "active": 1, "new": 1}  # st6


@pytest.mark.parametrize(("accepted", "enough"), [(20, True), (19, False)])
def test_osm_needs_twenty_accepted_sends_and_tells_where_they_went(
    client, world, pg_dsn, monkeypatch, accepted, enough
):
    uids = [put(pg_dsn, world["st1"], ago(9), status=s, decided=ago(8))
            for s in (["validated", "applied", "superseded"] * 7)[:accepted]]  # fmt: skip
    put(pg_dsn, world["st1"], ago(9), status="rejected", decided=ago(8))
    put(pg_dsn, world["stt"], ago(9), status="validated", decided=ago(8))
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        for uid, server, state, reason in ((uids[0], "live", "published", None),
                                           (uids[1], "live", "published", None),
                                           (uids[2], "live", "conflict", "osm_version"),
                                           (uids[3], "live", "sending", None),
                                           (uids[5], "live", "uncertain", None),
                                           (uids[4], "dev", "published", None)):  # fmt: skip
            conn.execute("INSERT INTO osm_publications (uuid, server, state, reason, month)"
                         " VALUES (%s, %s, %s, %s, '2026-10-01')",
                         (uid, server, state, reason))  # fmt: skip
    o = get_stats(client)["osm"]
    assert (o["enough"], o["n"], o["accepted"]) == (enough, accepted, accepted)
    assert (o["offered"], o["server"]) == (False, "live")
    assert (o["published"], o["conflict"], o["sending"], o["uncertain"]) == (2, 1, 1, 1)
    assert o["stays"] == accepted - 5
    # Offered on the test server (the preview): its publications are the ones counted.
    monkeypatch.setattr(api, "publish_server", lambda: type("S", (), {"name": "dev"})())
    o = get_stats(client)["osm"]
    assert (o["offered"], o["server"], o["published"], o["conflict"]) == (True, "dev", 1, 0)


def test_hidden_cameras_by_month(client, world, pg_dsn):
    assert get_stats(client)["hidden"]["n"] == 0
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO hidden_cameras (camera_id, added_on) VALUES ('n42',"
                     " '2026-09-03'), ('n43', '2026-10-01'), ('n44', '2026-10-05')")  # fmt: skip
    h = get_stats(client)["hidden"]
    assert (h["enough"], h["n"]) == (True, 3)
    assert h["monthly"] == [{"month": "2026-09", "n": 1}, {"month": "2026-10", "n": 2}]


def test_a_counter_added_by_a_later_version_is_left_alone(client, world, pg_dsn, monkeypatch):
    """After a rollback the database keeps the rows the later version counted: the screen and
    the export read their own counters, and only those."""
    freeze(monkeypatch, 2026, 10, 16, 12, 0)
    with psycopg.connect(pg_dsn) as conn:
        for t in ("site_counters_hour", "site_counters", "site_counters_month"):
            (name,) = conn.execute(
                "SELECT conname FROM pg_constraint WHERE conrelid = %s::regclass"
                " AND pg_get_constraintdef(oid) LIKE '%%welcome%%'", (t,)).fetchone()  # fmt: skip
            conn.execute(f"ALTER TABLE {t} DROP CONSTRAINT {name}")
        for hour, counter, n in (("2026-10-16 12:00+00", "later", 3),
                                 ("2026-10-15 12:00+00", "later", 2),
                                 ("2026-10-16 12:00+00", "map", 1)):  # fmt: skip
            conn.execute("INSERT INTO site_counters_hour VALUES (%s, %s, %s)", (hour, counter, n))
        conn.execute("INSERT INTO site_counters VALUES ('2026-10-01', 'later', 4)")
        conn.execute("INSERT INTO site_counters_month VALUES ('2025-10-01', 'later', 5)")
        got = stats.review_stats(conn, api.DECIDABLE, None)
        columns, rows = exports.statistics(conn, DAY, api.DECIDABLE)
        conn.rollback()
    assert got["days"]["n"] == 1 and set(got["days"]["rows"][-1]) == set(got["days"]["rows"][0])
    assert "later" not in str(got)
    assert "later" not in str(columns) and {len(r) for r in rows} == {len(columns)}


# --- migration 036 (2026-12-28): the events of the page, the screen of the suivi ------------
# Each event adds one to each of its counters, never crossed; GET /api/review/stats?period=
# against the seed it was given, Paris days with both clock changes; a number from before its
# counting is None, never 0; a département named only from the floor.


def say(client, ua=FIREFOX, **body):
    return client.post("/api/hit", json=body, headers={**JSON, "User-Agent": ua})


def every(dsn) -> dict[str, int]:
    """Every counter, by the hour and by the day together."""
    got = by_day(dsn)
    for counter, n in by_hour(dsn).items():
        got[counter] = got.get(counter, 0) + n
    return got


def screen(client, period="30d") -> dict:
    r = client.get(f"/api/review/stats?period={period}", headers=sessions.headers("rev"))
    assert r.status_code == 200, r.text
    return r.json()


# --- what the page says ----------------------------------------------------------------------


def test_a_map_load_counts_itself_what_loaded_it_and_where_from(client, pg_dsn):
    for device, source in (("phone", "direct"), ("phone", "mastodon.social"),
                           ("computer", "search"), ("computer", "other")):  # fmt: skip
        assert say(client, event="map", device=device, source=source).status_code == 204
    say(client, event="map", device="computer")  # from the site itself: no source
    assert every(pg_dsn) == {"map": 5, "phone": 2, "computer": 3, "from:direct": 1,
                             "from:mastodon.social": 1, "from:search": 1,
                             "from:other": 1}  # fmt: skip


def test_a_site_outside_the_list_is_others_and_its_name_is_nowhere(client, pg_dsn, caplog):
    with caplog.at_level(logging.DEBUG):
        r = say(client, event="map", source="forum.example")
    assert r.status_code == 204 and every(pg_dsn) == {"map": 1, "from:other": 1}
    assert "forum.example" not in caplog.text


def test_a_sheet_an_add_and_a_departement(client, pg_dsn):
    for event in ("sheet", "sheet", "add"):
        say(client, event=event, device="phone", source="direct", dep="75")
    for dep in ("2A", "75", "974", "99", "2C", "00", "20", "", "'; -"):
        assert say(client, event="dep", dep=dep).status_code in (204, 422), dep
    say(client, event="dep")
    assert every(pg_dsn) == {"sheet": 2, "add": 1, "dep:2A": 1, "dep:75": 1,
                             "dep:974": 1}  # fmt: skip


def test_only_the_map_and_the_welcome_are_kept_by_the_hour(client, pg_dsn, world):
    """« Le jour, jamais l'heure » (DECISIONS 2026-10-16): beside the two loads, nothing says
    when in the day, in the base as in its backups. An add's hour, the sheet's, the sign-in's
    would give back the hour of its author's contribution, dated by the day."""
    say(client, event="map", device="phone", source="mastodon.social")
    say(client, event="welcome")
    say(client, event="sheet")
    say(client, event="add")
    say(client, event="dep", dep="48")
    with psycopg.connect(pg_dsn) as conn:
        api.open_session(conn, world["st1"])
        conn.commit()
    assert by_hour(pg_dsn) == {"map": 1, "welcome": 1}
    assert by_day(pg_dsn) == {"phone": 1, "from:mastodon.social": 1, "sheet": 1, "add": 1,
                              "dep:48": 1, "signin": 1}  # fmt: skip
    with psycopg.connect(pg_dsn) as conn:
        for counter in ("signin", "phone", "add", "from:direct", "dep:48"):
            if counter == "signin":  # the version before still writes it there
                continue
            with pytest.raises(psycopg.errors.CheckViolation), conn.transaction():
                conn.execute("INSERT INTO site_counters_hour VALUES (%s, %s, 1)",
                             (stats.this_hour(), counter))  # fmt: skip


def test_the_day_of_an_event_is_paris_s(client, pg_dsn, monkeypatch):
    freeze(monkeypatch, 2026, 10, 16, 22, 30)  # 00:30 on the 17th in Paris
    say(client, event="sheet")
    with psycopg.connect(pg_dsn) as conn:
        assert conn.execute("SELECT day, counter, n FROM site_counters").fetchall() == [
            (date(2026, 10, 17), "sheet", 1)]  # fmt: skip


def test_the_api_role_adds_to_a_day_and_an_hour_and_nothing_else(pg_dsn, pg_loaded):
    """Migration 036 on a database set up as bootstrap.sh sets the server's: the API adds a
    day's counter beside an hour's; a month, and any deletion, stay the retention's."""
    dsn = at(pg_dsn, "counters_036", "036")
    can = sql(dsn, "SELECT t, p, has_table_privilege('preview_api', t, p) FROM"
                   " (VALUES ('site_counters'), ('site_counters_month')) a(t),"
                   " (VALUES ('INSERT'), ('DELETE')) b(p)")  # fmt: skip
    assert {(t, p): v == "t" for t, p, v in can} == {
        ("site_counters", "INSERT"): True,
        ("site_counters", "DELETE"): False,
        ("site_counters_month", "INSERT"): False,
        ("site_counters_month", "DELETE"): False,
    }
    columns = sql(dsn, "SELECT table_name, column_name FROM information_schema.column_privileges"
                       " WHERE grantee = 'preview_api' AND table_name LIKE 'site_counters%'"
                       " AND privilege_type = 'UPDATE' ORDER BY 1")  # fmt: skip
    assert columns == [["site_counters", "n"], ["site_counters_hour", "n"]]


@pytest.mark.parametrize("body", [{"event": "signin"}, {"event": "phone"}, {"event": "sent"},
                                  {"event": "from:direct"}, {"event": "dep:75"},
                                  {"event": "map", "device": "tablet"},
                                  {"event": "map", "source": "x" * 41},
                                  {"event": "dep", "dep": "27229"}])  # fmt: skip
def test_only_the_events_of_the_page(client, pg_dsn, body):
    assert client.post("/api/hit", json=body, headers=JSON).status_code == 422
    assert every(pg_dsn) == {}


def test_a_robot_adds_to_no_counter_and_the_cap_is_each_counter_s(client, pg_dsn, monkeypatch):
    say(client, ua="curl/8.7.1", event="map", device="phone", source="direct")
    assert every(pg_dsn) == {}
    conf = {**stats.rules(), "hourly_cap": 2, "daily_cap": 2}
    monkeypatch.setattr(stats, "rules", lambda: conf)
    for _ in range(3):
        say(client, event="map", device="phone")
    say(client, event="map", device="computer")
    assert every(pg_dsn) == {"map": 2, "phone": 2, "computer": 1}


@pytest.mark.parametrize("busy", ["a row held", "no connection left"])
def test_a_busy_database_is_answered_soon_and_the_count_let_go(client, pg_dsn, caplog, busy):
    with psycopg.connect(pg_dsn) as other:
        held = []
        if busy == "a row held":
            other.execute(stats.HIT_SQL, (stats.this_hour(), "map", 100))  # not committed
        else:
            held = [api.pool.getconn() for _ in range(4)]
        try:
            began = time.monotonic()
            r = say(client, event="map", device="phone")
            took = time.monotonic() - began
        finally:
            for conn in held:
                api.pool.putconn(conn)
            other.rollback()
    assert r.status_code == 204 and took < 3 * stats.HIT_WAIT_S + 1, took
    assert every(pg_dsn) == {}  # all of one event, or nothing
    assert "a count was not kept" in caplog.text


def test_the_team_and_test_accounts_are_told_not_to_be_counted(client, pg_dsn, world):
    def me(name):
        r = client.get("/api/me", headers=sessions.headers(name))
        assert r.status_code == 200, r.text
        return r.json()

    assert "uncounted" not in me("ana")
    assert me("rev")["uncounted"] is True
    assert me("rvw")["uncounted"] is True
    assert me("stt")["uncounted"] is True


def test_a_test_account_s_session_is_not_a_signin(client, pg_dsn, world):
    with psycopg.connect(pg_dsn) as conn:
        api.open_session(conn, world["stt"])
        conn.commit()
    assert every(pg_dsn) == {}
    with psycopg.connect(pg_dsn) as conn:
        api.open_session(conn, world["st1"])
        conn.commit()
    assert every(pg_dsn) == {"signin": 1}


# --- the screen against its seed ------------------------------------------------------------

NOW = datetime(2026, 10, 16, 12, 34, tzinfo=UTC)
FIRST_DAY = date(2025, 10, 1)  # 13 months: 2025-10 to 2026-10
HOURS_FROM = datetime(2026, 10, 9, 0, 0, tzinfo=UTC)
HOURLY = ("map", "welcome")
NAMES = (*HOURLY, "phone", "computer", "sheet", "add", "from:direct", "from:search",
         "from:github.com", "from:other", "dep:75", "dep:69", "dep:13", "dep:27",
         "dep:2A")  # fmt: skip


def paris(at: datetime) -> date:
    return at.astimezone(stats.PARIS).date()


def seed(dsn) -> dict[tuple[date, str], int]:
    """13 months: every counter by the day, but `map` and `welcome` by the hour since the
    9th. Returns {(Paris day, counter): n} as inserted, what every figure is checked against.
    `dep:2A` stays under the floor."""
    told: dict[tuple[date, str], int] = {}
    days, hours = [], []
    d = FIRST_DAY
    while d <= paris(NOW):
        for i, name in enumerate(NAMES):
            if name in HOURLY and d >= paris(HOURS_FROM):
                continue
            n = (d.toordinal() * (i + 3)) % 17 if name != "dep:2A" else int(d.day == 1)
            if name == "dep:27":
                n = int(d.day <= 2)
            if n:
                days.append((d, name, n))
                told[d, name] = told.get((d, name), 0) + n
        d += timedelta(days=1)
    at = HOURS_FROM
    while at <= NOW:
        for i, name in enumerate(HOURLY):
            n = int((at.hour + i) % 5 == 0) * (1 + i % 3)
            if n:
                hours.append((at, name, n))
                told[paris(at), name] = told.get((paris(at), name), 0) + n
        at += timedelta(hours=1)
    with psycopg.connect(dsn) as conn:
        cur = conn.cursor()
        cur.executemany("INSERT INTO site_counters VALUES (%s, %s, %s)", days)
        cur.executemany("INSERT INTO site_counters_hour VALUES (%s, %s, %s)", hours)
    return told


def part(n: int) -> int | str:
    """A split's figure as the screen is told it: under the floor, no number."""
    return n if n >= stats.rules()["min_openings"] else "few"


def add_of(dsn, author, day, *, status="pending") -> str:
    """A new camera received on `day`, as the API stores one (its camera named from it)."""
    import uuid

    uid = str(uuid.uuid4())
    with psycopg.connect(dsn, autocommit=True) as conn:
        conn.execute(
            "INSERT INTO contributions (uuid, kind, camera_id, osm_type, osm_id, osm_version,"
            " build_id, author_id, day, received_on, geom, payload, body_sha256, osm_tags,"
            " status) VALUES (%s, 'add', %s, NULL, NULL, NULL, 'b', %s, %s, %s,"
            " ST_SetSRID(ST_MakePoint(0, 0), 2154), '{}', 'x', '{}', %s)",
            (uid, "c" + uid.replace("-", "")[:12], author, day, day,
             "pending" if status in ("published", "undone") else status),
        )  # fmt: skip
        if status == "published" or status == "undone":
            conn.execute(
                "UPDATE contributions SET status = %s, published_on = %s, published_seq ="
                " (SELECT coalesce(max(published_seq), 0) + 1 FROM contributions),"
                " undone_on = %s, undone_why = %s WHERE uuid = %s",
                (status, day, *((day, "team") if status == "undone" else (None, None)), uid),
            )  # fmt: skip
    return uid


def span(told, name, first: date, last: date) -> int:
    return sum(n for (d, c), n in told.items() if c == name and first <= d <= last)


@pytest.mark.parametrize(("period", "n"), [("7d", 7), ("30d", 30)])
def test_the_days_and_their_totals_are_the_seed_s(client, world, pg_dsn, monkeypatch, period, n):
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    told = seed(pg_dsn)
    s = screen(client, period)
    today = date(2026, 10, 16)
    window = [today - timedelta(days=i) for i in range(n - 1, -1, -1)]
    assert (s["period"], s["start"], s["today"]) == (period, window[0].isoformat(), "2026-10-16")
    assert [(p["at"], p["map"]) for p in s["points"]] == [
        (d.isoformat(), span(told, "map", d, d)) for d in window]  # fmt: skip
    assert s["totals"]["map"] == span(told, "map", window[0], today)
    for name in ("phone", "computer", "sheet", "add"):
        assert s["parts"][name] == part(span(told, name, window[0], today)), name
    assert s["parts"]["opened"] == span(told, "phone", window[0], today) + span(
        told, "computer", window[0], today)  # fmt: skip
    assert s["few"] is False
    before = window[0] - timedelta(days=1)
    assert s["before"]["map"] == span(told, "map", before - timedelta(days=n - 1), before)
    sources = {x["source"]: x["n"] for x in s["sources"]}
    assert sources == {c[5:]: part(span(told, c, window[0], today)) for c in NAMES
                       if c.startswith("from:")}  # fmt: skip
    assert [x["source"] for x in s["sources"]][-1] == "other"
    floor = stats.rules()["min_openings"]
    named = {c[4:]: span(told, c, window[0], today) for c in NAMES if c.startswith("dep:")}
    want = sorted(((k, v) for k, v in named.items() if v >= floor), key=lambda t: (-t[1], t[0]))
    assert [(x["code"], x["n"]) for x in s["departements"]] == want[:4]
    assert s["min_openings"] == floor


def test_the_13_months_are_the_seed_s(client, world, pg_dsn, monkeypatch):
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    told = seed(pg_dsn)
    # The oldest month folded, as the retention leaves it.
    with psycopg.connect(pg_dsn) as conn:
        conn.execute("INSERT INTO site_counters_month SELECT date '2025-10-01', counter, sum(n)"
                     " FROM site_counters WHERE day < '2025-11-01' GROUP BY counter")  # fmt: skip
        conn.execute("DELETE FROM site_counters WHERE day < '2025-11-01'")
    s = screen(client, "13m")
    months = [f"2025-{m:02d}" for m in range(10, 13)] + [f"2026-{m:02d}" for m in range(1, 11)]
    assert [p["at"] for p in s["points"]] == months
    assert [p["map"] for p in s["points"]] == [
        sum(n for (d, c), n in told.items() if c == "map" and stats.month_of(d) == m)
        for m in months]  # fmt: skip
    today = date(2026, 10, 16)
    assert s["totals"]["map"] == span(told, "map", FIRST_DAY, today)
    assert s["parts"]["sheet"] == span(told, "sheet", FIRST_DAY, today)
    assert s["before"] == {"map": None, "signups": None} and s["month_before"] is None


def test_the_last_24_hours(client, world, pg_dsn, monkeypatch):
    """The openings by the hour, over 24 hours; everything split is today's in Paris, for
    nothing else has an hour."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    told = seed(pg_dsn)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:  # the hours are said from ten
        conn.execute(
            "INSERT INTO site_counters_hour VALUES ('2026-10-16 05:00+00', 'map', 10)"
            " ON CONFLICT (at, counter) DO UPDATE SET n = site_counters_hour.n + 10"
        )
    s = screen(client, "24h")

    def want(last: datetime) -> list[int]:
        with psycopg.connect(pg_dsn) as conn:
            got = dict(conn.execute("SELECT at, n FROM site_counters_hour WHERE counter = 'map'"
                                    ).fetchall())  # fmt: skip
        return [got.get(last - timedelta(hours=i), 0) for i in range(23, -1, -1)]

    last = NOW.replace(minute=0)
    assert [p["map"] for p in s["points"]] == want(last)
    assert s["points"][-1]["at"] == "2026-10-16T14:00:00+02:00"
    assert s["totals"]["map"] == sum(want(last))
    assert s["before"]["map"] == sum(want(last - timedelta(hours=24)))
    today = date(2026, 10, 16)
    for name in ("sheet", "add"):
        assert s["parts"][name] == part(span(told, name, today, today)), name
    # The phones are under ten today: the computers' figure goes with them.
    assert span(told, "phone", today, today) < 10 <= span(told, "computer", today, today)
    assert (s["parts"]["phone"], s["parts"]["computer"]) == ("few", "withheld")
    assert {x["source"]: x["n"] for x in s["sources"]} == {
        c[5:]: part(span(told, c, today, today)) for c in NAMES
        if c.startswith("from:") and span(told, c, today, today)}  # fmt: skip
    # Changes and accounts have no hour: the day's total, no hourly figure.
    assert {p["changes"] for p in s["points"]} == {None} == {p["signups"] for p in s["points"]}
    assert s["totals"]["changes"] == 0


def test_the_night_summer_time_ends_paris_s_two_is_twice(client, world, pg_dsn, monkeypatch):
    """25 October 2026: 00:00 and 01:00 UTC are both 02:00 in Paris; the 25th lasts 25 h."""
    put_hours(pg_dsn, ("2026-10-24 22:00+00", "map", 1), ("2026-10-25 00:00+00", "map", 2),
              ("2026-10-25 01:00+00", "map", 4), ("2026-10-25 22:00+00", "map", 8),
              ("2026-10-25 23:00+00", "map", 16), ("2026-10-25 10:00+00", "map", 3))  # fmt: skip
    freeze(monkeypatch, 2026, 10, 25, 12, 0)
    two = [(p["at"], p["map"]) for p in screen(client, "24h")["points"] if "T02:" in p["at"]]
    assert two == [("2026-10-25T02:00:00+02:00", 2), ("2026-10-25T02:00:00+01:00", 4)]
    freeze(monkeypatch, 2026, 10, 26, 12, 0)
    days = {p["at"]: p["map"] for p in screen(client, "7d")["points"]}
    assert (days["2026-10-25"], days["2026-10-26"]) == (1 + 2 + 3 + 4 + 8, 16)


def test_the_night_summer_time_starts_the_day_lasts_23_hours(client, world, pg_dsn, monkeypatch):
    """29 March 2026: 23:00 UTC on the 28th is midnight in Paris, 22:00 UTC on the 29th too."""
    put_hours(pg_dsn, ("2026-03-28 22:00+00", "map", 1), ("2026-03-28 23:00+00", "map", 2),
              ("2026-03-29 01:00+00", "map", 4), ("2026-03-29 21:00+00", "map", 8),
              ("2026-03-29 22:00+00", "map", 16))  # fmt: skip
    freeze(monkeypatch, 2026, 3, 30, 12, 0)
    days = {p["at"]: p["map"] for p in screen(client, "7d")["points"]}
    assert (days["2026-03-28"], days["2026-03-29"], days["2026-03-30"]) == (1, 2 + 4 + 8, 16)


def test_before_the_first_count_nothing_is_zero(client, world):
    for period, n in stats.PERIODS.items():
        s = screen(client, period)
        assert len(s["points"]) == n
        assert {p["map"] for p in s["points"]} == {None}, period
        assert s["since"] == {"map": None, "added": None, "signups": None}
        assert s["totals"]["map"] is None and s["few"] is False, period
        assert set(s["parts"].values()) == {None}, period
        assert s["before"]["map"] is None and s["month_before"] is None
        assert s["sources"] == s["departements"] == []


def put_days(dsn, *rows) -> None:
    """(day, counter, n) rows of site_counters."""
    with psycopg.connect(dsn, autocommit=True) as conn:
        for row in rows:
            conn.execute("INSERT INTO site_counters VALUES (%s, %s, %s)", row)


def test_a_counter_says_nothing_before_it_began(client, world, pg_dsn, monkeypatch):
    """The map counted since the 10th, migration 036's since the 14th."""
    put_hours(pg_dsn, ("2026-10-10 10:00+00", "map", 5), ("2026-10-15 13:00+00", "map", 1))
    put_days(pg_dsn, ("2026-10-14", "phone", 12))
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    s = screen(client, "30d")
    assert s["since"] == {"map": "2026-10-10", "added": "2026-10-14", "signups": None}
    values = {p["at"]: p["map"] for p in s["points"]}
    assert (values["2026-10-09"], values["2026-10-10"], values["2026-10-11"]) == (None, 5, 0)
    assert s["before"]["map"] is None  # the 30 days before were not counted
    assert s["totals"]["map"] == 6
    # No computer counted: the phone's figure is not said beside it (the second review).
    parts = s["parts"]
    assert (parts["phone"], parts["computer"], parts["add"]) == ("withheld", "few", "few")
    assert s["month_before"] is None
    s = screen(client, "13m")
    assert [p["map"] for p in s["points"]] == [None] * 12 + [6]


def test_under_ten_openings_nothing_is_split(client, world, pg_dsn, monkeypatch):
    """One visit's device, source, département and steps would be read off the screen (R2 of
    the review): under `min_openings` over the period, the split says so and nothing more."""
    for counter in ("phone", "from:mastodon.social", "dep:48", "sheet", "add"):
        put_days(pg_dsn, ("2026-10-16", counter, 1))
    put_days(pg_dsn, ("2026-09-01", "phone", 9), ("2026-09-01", "computer", 40))
    put_hours(pg_dsn, ("2026-10-16 12:00+00", "map", 1))
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    for period in ("24h", "7d"):
        s = screen(client, period)
        assert s["few"] is True, period
        assert set(s["parts"].values()) == {"few"}, period
        assert s["sources"] == s["departements"] == [], period
        assert s["totals"]["map"] == 1  # the openings themselves are not a split
    # A side of the month before under the floor: the share would give it.
    assert screen(client, "7d")["month_before"] is None
    # Over ten openings, a line under ten says so, after those that do not, by its name.
    put_days(pg_dsn, ("2026-10-15", "phone", 30), ("2026-10-15", "from:search", 20),
             ("2026-10-15", "from:direct", 3), ("2026-10-15", "from:other", 25))  # fmt: skip
    s = screen(client, "7d")
    assert s["few"] is False and s["parts"]["computer"] == "few" and s["parts"]["sheet"] == "few"
    assert s["sources"] == [{"source": "search", "n": 20}, {"source": "direct", "n": "few"},
                            {"source": "mastodon.social", "n": "few"},
                            {"source": "other", "n": 25}]  # fmt: skip


def test_the_adds_received_are_the_contributions_own(client, world, pg_dsn, monkeypatch):
    """« ajouts reçus » (R3 of the review: it was counted at the touch of « envoyer »): the
    new cameras the API has received, by the day it received them, the team's and test
    accounts' left out, and those cancelled since."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    put_days(pg_dsn, ("2026-10-01", "phone", 50), ("2026-10-16", "phone", 50))
    st1, stt, rev = world["st1"], world["stt"], sessions.account_id("rev", pg_dsn)
    for _ in range(11):
        add_of(pg_dsn, st1, date(2026, 10, 16), status="published")
    add_of(pg_dsn, st1, date(2026, 10, 10))
    add_of(pg_dsn, stt, date(2026, 10, 16), status="published")
    add_of(pg_dsn, rev, date(2026, 10, 16), status="published")
    for status in ("withdrawn", "rejected", "undone"):
        add_of(pg_dsn, st1, date(2026, 10, 16), status=status)
    put(pg_dsn, st1, date(2026, 10, 16))  # a sheet's answer is no new camera
    # Put down on the phone the 1st, received on the 16th: the day it arrived.
    uid = add_of(pg_dsn, st1, date(2026, 10, 16))
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE contributions SET day = '2026-09-01' WHERE uuid = %s", (uid,))
    assert screen(client, "30d")["parts"]["received"] == 13
    assert screen(client, "24h")["parts"]["received"] == 12
    assert screen(client, "13m")["parts"]["received"] == 13


def test_a_camera_the_team_deleted_since_was_still_received(client, world, pg_dsn, monkeypatch):
    """« Supprimer » hides the camera and says nothing of its contribution (suivi.delete):
    the add stays among those received."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    put_days(pg_dsn, ("2026-10-16", "phone", 12), ("2026-10-16", "computer", 12),
             ("2026-10-16", "add", 12))  # fmt: skip
    uids = [add_of(pg_dsn, world["st1"], date(2026, 10, 16), status="published")
            for _ in range(10)]  # fmt: skip
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO hidden_cameras (camera_id) SELECT camera_id FROM contributions"
                     " WHERE uuid = %s", (uids[0],))  # fmt: skip
    assert screen(client, "30d")["parts"]["received"] == 10


def test_the_month_before_s_devices_once_it_was_counted_whole(client, world, pg_dsn, monkeypatch):
    put_days(pg_dsn, ("2026-09-01", "phone", 16), ("2026-09-30", "computer", 14),
             ("2026-10-02", "phone", 11), ("2026-10-02", "computer", 10))  # fmt: skip
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    assert screen(client)["month_before"] == {"month": "2026-09", "phone": 16, "computer": 14}
    # October with one opening: the 13 months' total less September would give it, so
    # September's devices are not said either (the second review).
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("DELETE FROM site_counters WHERE day = '2026-10-02'")
    put_days(pg_dsn, ("2026-10-02", "phone", 1))
    assert screen(client)["month_before"] is None


@pytest.fixture
def dates(pg_dsn):
    """Every account's dates, put back after: the database is the whole run's."""
    with psycopg.connect(pg_dsn) as conn:
        kept = conn.execute("SELECT created_month, created_on, id FROM accounts").fetchall()
    yield
    with psycopg.connect(pg_dsn) as conn:
        conn.cursor().executemany(
            "UPDATE accounts SET created_month = %s, created_on = %s WHERE id = %s", kept
        )


def test_accounts_older_than_their_date_say_since_when(client, world, dates, pg_dsn,
                                                       monkeypatch):  # fmt: skip
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_month = '2026-01-01', created_on = NULL")
        for name, day in (("st1", "2026-10-12"), ("st2", "2026-10-15")):
            conn.execute("UPDATE accounts SET password_hash = 'x', created_on = %s,"
                         " created_month = '2026-10-01' WHERE pseudonym = %s",
                         (day, name))  # fmt: skip
        conn.execute("UPDATE accounts SET password_hash = 'x', created_month = '2026-10-01'"
                     " WHERE pseudonym = 'st3'")  # fmt: skip
    s = screen(client, "30d")
    assert s["since"]["signups"] == "2026-10-12" and s["totals"]["signups"] == 2
    values = {p["at"]: p["signups"] for p in s["points"]}
    assert (values["2026-10-11"], values["2026-10-12"], values["2026-10-13"]) == (None, 1, 0)
    assert s["before"]["signups"] is None
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE accounts SET created_on = '2026-01-01' WHERE created_on IS NULL")
        conn.execute("UPDATE accounts SET created_on = '2026-10-01' WHERE pseudonym = 'st3'")
    s = screen(client, "30d")
    assert s["since"]["signups"] is None and s["totals"]["signups"] == 3
    assert s["before"]["signups"] == 0


def test_the_retention_changes_no_figure(client, world, pg_dsn, monkeypatch):
    """Hours into days, days into months (migration 023, as it is): the new counters with the
    others, and the screen says the same."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    seed(pg_dsn)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("INSERT INTO site_counters VALUES ('2025-06-03', 'add', 2),"
                     " ('2025-06-09', 'dep:2A', 1)")  # fmt: skip
        before = [screen(client, p) for p in ("30d", "13m")]
        conn.execute("SELECT * FROM lacarte_retention_at(date '2026-10-16')")
        assert conn.execute("SELECT counter, n FROM site_counters_month WHERE month ="
                            " '2025-06-01' ORDER BY 1"
                            ).fetchall() == [("add", 2), ("dep:2A", 1)]  # fmt: skip
    after = [screen(client, p) for p in ("30d", "13m")]
    # A month folded no longer says its first counted day: its own first stands for it, older
    # than any period shown.
    assert [a.pop("since")["added"] for a in after] == ["2025-06-01"] * 2
    assert [b.pop("since")["added"] for b in before] == ["2025-06-03"] * 2
    assert after == before


def test_the_screen_is_an_administrator_s_and_its_periods_are_four(client):
    assert client.get("/api/review/stats?period=30d").status_code == 401
    r = client.get("/api/review/stats?period=30d", headers=sessions.headers("rvw"))
    assert r.status_code == 403
    r = client.get("/api/review/stats?period=1y", headers=sessions.headers("rev"))
    assert r.status_code == 422


def test_the_export_holds_the_new_counters_and_no_rare_departement(client, world, pg_dsn,
                                                                   monkeypatch):  # fmt: skip
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    told = seed(pg_dsn)
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute("UPDATE site_counters SET n = 1 WHERE counter = 'from:github.com'"
                     " AND day = '2026-10-01'")  # fmt: skip
        conn.execute("DELETE FROM site_counters WHERE counter = 'from:github.com'"
                     " AND day > '2026-10-01'")  # fmt: skip
    with psycopg.connect(pg_dsn) as conn:
        columns, rows = exports.statistics(conn, date(2026, 10, 16), api.DECIDABLE)
        conn.rollback()
    got = [dict(zip(columns, r, strict=True)) for r in rows]
    months = {r["date"]: r for r in got if r["period"] == "month"}
    october = months["2026-10"]
    first, last = date(2026, 10, 1), date(2026, 10, 16)
    # GitHub is then October's one small source: the smallest shown beside it is withheld,
    # or it would be the openings less the others (the second review).
    assert october["from_direct"] == "withheld"
    for column, counter in (("map", "map"), ("phone", "phone"), ("sheet_opened", "sheet"),
                            ("add_pressed", "add"), ("from_search", "from:search"),
                            ("from_other", "from:other"), ("dep_75", "dep:75")):  # fmt: skip
        assert october[column] == span(told, counter, first, last), column
    assert october["from_github.com"] == "<10" and october["from_mastodon.social"] == "<10"
    assert october["add_received"] == "<10" and "add_sent" not in columns
    assert "dep_2A" not in columns and "dep_75" in columns
    floor = stats.rules()["min_openings"]
    split = [c for c in columns if c == "phone" or c == "computer" or c.startswith(
        ("sheet_", "add_", "from_", "dep_"))]  # fmt: skip
    for r in got:
        for name in split:
            value = r[name]
            if r["period"] == "day":
                assert value is None, (r, name)  # by the month only
            else:
                assert value in (None, "<10", "withheld") or value >= floor, (r, name)


def test_a_month_with_one_side_under_the_floor_says_neither_device(client, world, pg_dsn,
                                                                   monkeypatch):  # fmt: skip
    """The other side and the month's openings would give it."""
    put_days(pg_dsn, ("2026-10-02", "phone", 40), ("2026-10-02", "computer", 4),
             ("2026-10-02", "map", 44), ("2026-09-02", "phone", 4), ("2026-09-02", "sheet", 3),
             ("2026-09-02", "map", 4))  # fmt: skip
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    with psycopg.connect(pg_dsn) as conn:
        columns, rows = exports.statistics(conn, date(2026, 10, 16), api.DECIDABLE)
        conn.rollback()
    months = {r[1]: dict(zip(columns, r, strict=True)) for r in rows if r[0] == "month"}
    assert (months["2026-10"]["phone"], months["2026-10"]["computer"]) == ("withheld", "<10")
    # A month under ten openings: nothing of it is split.
    september = months["2026-09"]
    assert {september[c] for c in ("phone", "computer", "sheet_opened", "add_pressed",
                                   "from_direct", "add_received")} == {"<10"}  # fmt: skip


# --- the second review (2026-12-28): no hour under the floor, and nothing given back by
# subtraction -------------------------------------------------------------------------------


def test_under_ten_openings_no_hour_is_said(client, world, pg_dsn, monkeypatch):
    """One opening drawn at its hour, beside « 1 changement aujourd'hui », dates the add to
    the hour (N1): under the floor the hours are not sent, the total stays."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    put_hours(pg_dsn, ("2026-10-16 07:00+00", "map", 9))
    s = screen(client, "24h")
    assert (s["points"], s["hours_few"], s["totals"]["map"]) == ([], True, 9)
    old = get_stats(client)["hours"]
    assert (old["rows"], old["n"]) == ([], 9)
    assert screen(client, "7d")["hours_few"] is False  # days are not hours
    put_hours(pg_dsn, ("2026-10-16 09:00+00", "map", 1))
    s = screen(client, "24h")
    assert (len(s["points"]), s["hours_few"]) == (24, False)
    assert len(get_stats(client)["hours"]["rows"]) == 24


def test_a_line_left_alone_under_the_floor_takes_its_neighbour_with_it(client, world, pg_dsn,
                                                                       monkeypatch):  # fmt: skip
    """100 openings, 60 typed, 35 searched: « reddit moins de 10 » would be 5 (N2). The next
    smallest line is withheld with it, and the other device with the small one."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    put_days(pg_dsn, *[("2026-10-16", c, n) for c, n in (
        ("map", 100), ("phone", 3), ("computer", 97), ("from:direct", 60),
        ("from:search", 35), ("from:reddit.com", 5))])  # fmt: skip
    for period in ("24h", "7d", "30d", "13m"):
        s = screen(client, period)
        assert (s["parts"]["opened"], s["parts"]["phone"], s["parts"]["computer"]) == (
            100, "few", "withheld"), period  # fmt: skip
        assert s["sources"] == [{"source": "direct", "n": 60},
                                {"source": "reddit.com", "n": "few"},
                                {"source": "search", "n": "withheld"}], period  # fmt: skip


LINES = ("phone", "computer", "sheet", "add", "from:direct", "from:search", "from:reddit.com",
         "from:github.com", "from:other", "dep:48", "dep:75")  # fmt: skip
SOURCE_LINES = tuple(c for c in LINES if c.startswith("from:"))
COLUMN = {"phone": "phone", "computer": "computer", "sheet": "sheet_opened",
          "add": "add_pressed", "dep:48": "dep_48", "dep:75": "dep_75",
          **{c: "from_" + c[5:] for c in SOURCE_LINES}}  # fmt: skip


def given_back(equations: list[tuple[dict, int]], hidden: set) -> list:
    """The hidden figures the shown ones give back, by any addition and subtraction of them:
    those a row of the reduced system holds alone (Gauss-Jordan, exact)."""
    from fractions import Fraction

    pivots: dict = {}
    for terms, total in equations:
        row = {k: Fraction(v) for k, v in terms.items() if v}
        value = Fraction(total)
        for k, (other, v) in pivots.items():
            if k in row:
                f = row.pop(k)
                for j, c in other.items():
                    row[j] = row.get(j, 0) - f * c
                    if not row[j]:
                        del row[j]
                value -= f * v
        if not row:
            assert value == 0, "the shown figures disagree"
            continue
        k = next(iter(row))
        f = row.pop(k)
        row = {j: c / f for j, c in row.items()}
        value /= f
        for j, (other, v) in pivots.items():
            if k in other:
                g = other.pop(k)
                for i, c in row.items():
                    other[i] = other.get(i, 0) - g * c
                    if not other[i]:
                        del other[i]
                pivots[j] = (other, v - g * value)
        pivots[k] = (row, value)
    return [(k, int(v)) for k, (row, v) in pivots.items() if not row and k in hidden]


# Days that fall apart from one another in the four periods, on 16 October: today; the last
# 7 days; earlier in October; September inside the last 30 days, and before them; summer.
SEGMENTS = (date(2026, 10, 16), date(2026, 10, 12), date(2026, 10, 3), date(2026, 9, 25),
            date(2026, 9, 8), date(2026, 8, 12), date(2026, 7, 12))  # fmt: skip
STARTS = {"24h": date(2026, 10, 16), "7d": date(2026, 10, 10), "30d": date(2026, 9, 17),
          "13m": date(2025, 10, 1)}  # fmt: skip


def drawn(seed_: int) -> dict[date, dict[str, int]]:
    """A few days of counts, many of them small or empty: a source may be the only small
    one, a period may hold almost nothing more than the one before."""
    import random

    r = random.Random(seed_)
    days_ = r.sample(SEGMENTS, r.randrange(1, len(SEGMENTS) + 1))
    busy = r.random() < 0.7
    out = {}
    for d in sorted(days_):
        sizes = [0, 1, 4, 9, 10, 11, 14, 40, 90] if busy else [0, 0, 1, 2, 3, 9, 12]
        got = {c: r.choice(sizes) for c in LINES}
        # As the page counts them: one device and one source a load.
        loads = max(got["phone"] + got["computer"], sum(got[c] for c in SOURCE_LINES))
        got["from:direct"] += loads - sum(got[c] for c in SOURCE_LINES)
        got["computer"] += loads - got["phone"] - got["computer"]
        got["map"] = loads
        out[d] = got
    return out


def shown_by(view: dict) -> dict:
    """{line: the number said, or None} of one period's screen."""
    listed = {"from:" + x["source"]: x["n"] for x in view["sources"]}
    named = {"dep:" + x["code"]: x["n"] for x in view["departements"]}
    out = {}
    for c in LINES:
        if view["few"]:
            n = None
        elif c.startswith("from:"):
            n = listed.get(c, 0)  # a source not listed has none
        elif c.startswith("dep:"):
            n = named.get(c)
        else:
            n = view["parts"][c]
        out[c] = n if isinstance(n, int) else None
    return out


@pytest.mark.parametrize("seed_", range(60))
def test_nothing_hidden_is_given_back_by_subtraction(client, world, pg_dsn, monkeypatch, seed_):
    """The four periods, their totals, the month before and the export's months, with the
    openings of each day the charts draw: no figure under the floor comes out of any sum or
    difference of the shown ones, nor any figure a block hides."""
    freeze(monkeypatch, 2026, 10, 16, 12, 34)
    truth = drawn(seed_)
    put_days(pg_dsn, *[(d, c, n) for d, got in truth.items() for c, n in got.items() if n])
    with psycopg.connect(pg_dsn) as conn:
        views = {p: stats.screen(conn, p, stats.rules(), api.DECIDABLE) for p in STARTS}
        columns, rows = exports.statistics(conn, date(2026, 10, 16), api.DECIDABLE)
        conn.rollback()
    file = {r[1]: dict(zip(columns, r, strict=True)) for r in rows if r[0] == "month"}
    equations, hidden = [], {}

    def said(block: str, line: str, days_: list[date], value) -> None:
        """A block's figure, over the days it covers."""
        key, true = (block, line), sum(truth[d][line] for d in days_)
        equations.append(({key: 1, **{(d, line): -1 for d in days_}}, 0))
        if value is None:
            hidden[key] = true
        else:
            assert value == true, key
            equations.append(({key: 1}, true))

    for period, first in STARTS.items():
        for c, value in shown_by(views[period]).items():
            said(period, c, [d for d in truth if d >= first], value)
        if views[period]["month_before"]:
            for c in ("phone", "computer"):
                said("before", c, [d for d in truth if d.month == 9],
                     views[period]["month_before"][c])  # fmt: skip
    for month in {stats.month_of(d) for d in truth}:
        days_ = [d for d in truth if stats.month_of(d) == month]
        for c in LINES:
            value = file[month].get(COLUMN[c])
            said(month, c, days_, value if isinstance(value, int) else None)
    # A day's openings are on the charts: one device and one source for each.
    for d, got in truth.items():
        equations.append(({(d, "phone"): 1, (d, "computer"): 1}, got["map"]))
        equations.append(({(d, c): 1 for c in SOURCE_LINES}, got["map"]))
        if not got["map"]:
            equations += [({(d, c): 1}, 0) for c in LINES]
    # Given back: a hidden figure, or a day's own under the floor. That there were none
    # tells nothing.
    small = {(d, c) for d, got in truth.items() for c in LINES if 0 < got[c] < 10}
    found = given_back(equations, small | {k for k, v in hidden.items() if v})
    assert found == [], (truth, views)
