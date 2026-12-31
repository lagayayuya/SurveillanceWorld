"""Of a camera no longer on the map, everyone and who added it, changed it or asked for its
deletion are told the same, whichever way it left (docs/interface/participation.md, « the
rule »): every way crossed with every public reading and every gesture of theirs, compared two by
two, before and after the team changes the reason, both ways."""

# ruff: noqa: F401, F811 — pytest's fixtures, imported and asked for by name
import json

import psycopg
import pytest
import sessions
from sessions import headers
from test_asked_back import REQUEST, asked_for, granted
from test_four_cases import ASKED, WRONG, why
from test_suivi import around, build_id, cams, client, fresh, ok, post, seed
from test_suivi_delete import cid, delete, drawn, nothing_hidden

from lacarte.api import live

READERS = (None, "ana", "bob")  # nobody signed in, who asked, who added it


@pytest.fixture(autouse=True)
def signed(pg_dsn, client, small_board):
    """Whoever changed or asked signs, and has a public profile: the most there is to tell."""
    sql = ("UPDATE accounts SET history_pseudonym = {0}, public = {0}"
           " WHERE pseudonym IN ('ana', 'bob')")  # fmt: skip
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        for who in ("ana", "bob", "carla", "dave"):
            sessions.account_id(who, conn=conn)
        conn.execute(sql.format("true"))
    yield
    with psycopg.connect(pg_dsn, autocommit=True) as conn:
        conn.execute(sql.format("false"))


class World:
    """A camera bob added (or OpenStreetMap's), ana and bob changed it, ana asked for its
    deletion; another beside it, that carla added."""

    def __init__(self, client, pg_dsn, cams, payload, osm=False):
        self.client, self.dsn = client, pg_dsn
        self.names: dict[str, str] = {}
        self.at = (cams[0].x, cams[0].y) if osm else around(cams[1], 60, 0)
        self.add = None
        if osm:
            self.camera = cid(cams[0])
        else:
            self.add, self.camera = seed(pg_dsn, "add", who="bob", xy=self.at)
            self.beside = seed(pg_dsn, "add", who="carla", xy=around(cams[1], 63, 0))[1]
        self.shape = seed(pg_dsn, "shape", self.camera, answer="dome")
        self.height = seed(pg_dsn, "height", self.camera, who="bob", answer="upper")
        self.request = asked_for(pg_dsn, self.camera, payload=payload)
        with psycopg.connect(pg_dsn, autocommit=True) as conn:  # points that still wait
            conn.execute("UPDATE contributions SET points = 50 WHERE kind <> 'verify'")

    def said(self, r) -> tuple:
        """A response without what differs from one world to the next by chance alone."""
        text = r.text
        for value, word in ((self.camera, "<camera>"), (self.add, "<add>"),
                            (self.shape, "<shape>"), (self.height, "<height>"),
                            (self.request, "<request>")):  # fmt: skip
            if value:
                text = text.replace(value, word)
        return r.status_code, text

    def read(self) -> dict:
        lon, lat = live.to_lonlat(*self.at)
        box = f"{lon - 0.004},{lat - 0.003},{lon + 0.004},{lat + 0.003}"
        out = {}
        for who in READERS:
            h = headers(who) if who else {}
            for path in ("/api/camera", "/api/camera/history", "/api/history", "/api/proposals"):
                out[f"{who} {path}"] = self.said(
                    self.client.get(path, params={"camera": self.camera}, headers=h))  # fmt: skip
            fc = ok(self.client.get("/api/proposals", params={"bbox": box}, headers=h))
            out[f"{who} proposals in view"] = [
                f for f in fc["features"] if f["properties"]["c"] == self.camera]  # fmt: skip
            shown = self.client.get("/api/area/shown", params={"insee": "97411", "bbox": box})
            out[f"{who} shown to a kept copy"] = self.camera in ok(shown)["cameras"].get(
                self.camera[-1], [])  # fmt: skip
            recent = self.client.get("/api/cameras/recent", headers=h)
            out[f"{who} recent"] = self.camera in recent.text
        out["live"] = json.dumps(drawn(self.client, self.at).get(self.camera)).replace(
            self.camera, "<camera>")  # fmt: skip
        return out

    def own(self) -> dict:
        """What each reads of their own work, and others of it: the days and the points differ
        from one way to another as what was decided does, never with the reason."""
        out = {}
        for who, uids in (("ana", (self.shape, self.request)), ("bob", (self.height, self.add))):
            for path, params in (
                ("/api/me/dashboard", {}),
                ("/api/me/contributions", {}),
                ("/api/me/export", {}),
                ("/api/profile", {"pseudonym": who}),
                ("/api/classement", {}),
                *(("/api/me/points", {"uuid": u}) for u in uids if u),
            ):
                r = self.client.get(path, params=params, headers=headers(who))
                out[f"{who} {path} {len(out)}"] = self.said(r)
        return out

    def gestures(self) -> list[tuple]:
        """What each may still do of what they said, in turn, and what is read after it."""
        out = []
        for who, uid, word in (
            ("ana", self.request, "request"),
            ("ana", self.shape, "shape"),
            ("bob", self.height, "height"),
            ("bob", self.add, "add"),
        ):
            for step in ("withdraw", "undo", "restore") if uid else ():
                r = self.client.post(f"/api/contributions/{step}", json={"uuid": uid},
                                     headers=headers(who))  # fmt: skip
                out.append((f"{step} the {word}", self.said(r), self.read()))
        return out


def gone_wrong(w):
    ok(delete(w.client, w.camera))
    return w.camera


def gone_asked(w):
    ok(delete(w.client, w.camera))
    ok(why(w.client, w.camera, ASKED))
    return w.camera


def gone_granted(w):
    granted(w.client, w.camera)
    return w.camera


def add_undone(w):
    """By the team: a camera nobody has, unknown (404) and not removed (410), as every undone
    add; never compared but with itself, whatever is said of it afterwards."""
    ok(post(w.client, "undo", {"uuids": [w.add]}))
    return w.camera


def merged(go):
    def way(w):
        ok(post(w.client, "merge", {"keep": w.beside, "drop": w.camera}))
        if go is gone_granted:
            asked_for(w.dsn, w.beside, who="dave")
        kept, w.camera = w.camera, w.beside
        go(w)
        w.camera = kept
        return w.beside

    way.__name__ = f"merged_{go.__name__}"
    return way


DIRECT = (gone_wrong, gone_asked, gone_granted)
MERGED = tuple(merged(go) for go in DIRECT)
REASONS = ((), (ASKED, WRONG), (WRONG, ASKED))


@pytest.mark.parametrize("osm", (False, True), ids=("added_here", "openstreetmap_s"))
def test_whichever_way_it_left_the_same_is_told(client, cams, pg_dsn, osm, request):
    firsts, differ = {}, []
    for way in DIRECT if osm else (*DIRECT, *MERGED, add_undone):
        for payload in (REQUEST, {}):
            for reasons in REASONS:
                request.getfixturevalue("clean_slate")()
                w = World(client, pg_dsn, cams, payload, osm)
                left = way(w)
                name = f"{way.__name__} {'wrong' if payload else 'gone'} {'>'.join(reasons)}"
                told, own = [("gone", None, w.read())], w.own()
                for reason in reasons:
                    ok(why(client, left, reason))
                    told.append(("gone", None, w.read()))
                    differ += [f"{name}: said {reason}: {k}: {v} not {own[k]}"
                               for k, v in w.own().items() if v != own[k]]  # fmt: skip
                told += w.gestures()
                first = firsts.setdefault(way is add_undone, {t[0]: t for t in told})
                for what, answer, read in told:
                    if answer != first[what][1]:
                        differ.append(f"{name}: {what}: {answer} not {first[what][1]}")
                    differ += [f"{name}: after {what}: {k}: {v} not {first[what][2][k]}"
                               for k, v in read.items() if v != first[what][2][k]]  # fmt: skip
    assert not differ, f"{len(differ)} answers differ\n" + "\n".join(differ[:60])


@pytest.fixture
def clean_slate(pg_dsn):
    from lacarte.api import app as api

    def clean():
        with psycopg.connect(pg_dsn, autocommit=True) as conn:
            conn.execute("TRUNCATE contributions, live_fields, admin_log CASCADE")
            conn.execute("DELETE FROM hidden_cameras")
        api.limits.hits.clear()

    return clean
