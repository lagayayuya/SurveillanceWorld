"""Sessions at random on the team page: writers and the team in turn, on a few cameras, and
after every gesture two things hold (the review of 2026-12-23 found each broken by hand):

- a text the team refused, withdrew or has to decide on is in none of a camera's public
  answers until « laisser », whatever row carries it, and the camera bears the last name
  written there that is none of those;
- what the journal announced is what the gesture did: as many rows touched, as many cameras
  leaving or coming back, as many names withdrawn or waiting; no name comes back that way,
  and nothing sent since the question is touched.

`Model` is the test's own reading of the rule, from the rows' statuses and events: never the
API's. A session is its list of steps, (gesture, two numbers that pick among what the page
offers), so that a red one is kept as it was played (FROZEN). Short here;
LACARTE_SESSIONS=<n> plays n sessions of 100 steps."""

import json
import os
import random
import uuid
from collections import Counter
from typing import NamedTuple

import psycopg
import pytest
import sessions
from sessions import headers
from test_game_api import write_tables
from test_names_withdrawn import (  # noqa: F401 — fixtures
    NAME,
    PLAIN,
    TODAY,
    fresh,
    go,
    public_answers,
    world,
)
from test_suivi import around, ok, seed

from lacarte import participation
from lacarte.api import app as api
from lacarte.api import gametables, live
from lacarte_jeu import names as jeu_names

WRITERS = ("lea", "pixel", "cara")
TEXTS = (PLAIN, PLAIN.upper(), "Zorblax-Tututû", "Méduse Patiente", NAME)
# What a session draws, by weight.
GESTURES = {"rename": 6, "author_undo": 3, "author_restore": 3, "add": 1, "ask_removal": 2,
            "journal": 12, "late": 2, "decide_name": 5, "decide_removal": 3, "undo_by_hand": 2,
            "restore_by_hand": 3, "sweep": 1, "leave": 1}  # fmt: skip


@pytest.fixture(autouse=True)
def tables(world, tmp_path):  # noqa: F811 — the fixture
    """The served build's game tables, as in production, each unit named as the extract's
    commune: the journal groups an add with the build's cameras of its commune, and a session's
    numbers pick among those lines."""
    before, d = list(gametables.DIRS), tmp_path / "jeu"
    gametables.DIRS[:] = [d]
    with psycopg.connect(world[1]) as conn:
        write_tables(d, conn)
        [(commune,)] = conn.execute(
            "SELECT DISTINCT commune FROM cameras WHERE camera_id = ANY(%s)",
            ([c.camera_id for c in world[2]],),
        ).fetchall()
    index = json.loads((d / "cameras.json").read_text())
    index["names"] = dict.fromkeys(index["names"], commune)
    (d / "cameras.json").write_text(json.dumps(index))
    gametables.forget()
    yield
    gametables.DIRS[:] = before
    gametables.forget()


def key(text):
    return "".join(ch for ch in jeu_names.fold(text) if ch.isalnum())


class Row(NamedTuple):
    camera: str
    kind: str
    answer: str | None
    given: str | None  # the name an add was sent with
    status: str
    events: list[str] | None
    held: bool
    who: str | None
    team: bool  # a drawn name put over a refused one: nobody's words
    beside: bool  # the name of its camera's add, taken out of it
    seq: int | None

    @property
    def text(self):
        said = None if self.team else self.answer if self.kind == "name" else self.given
        return (self.camera, key(said)) if said and self.kind in ("name", "add") else None

    @property
    def waits(self):
        return self.status == "undone" and (
            self.events[-1] == "undofalsealert" if self.events else self.held)  # fmt: skip


class Model:
    """The rows as they are, read before and after a gesture, and the texts the team refused,
    withdrew or took up to decide."""

    def __init__(self, on):
        self.go, self.refused = on, set()
        self.rows = self.read()

    def read(self):
        with psycopg.connect(self.go.dsn) as conn:
            return {u: Row(*r) for u, *r in conn.execute(
                "SELECT c.uuid::text, c.camera_id, c.kind, c.answer, c.payload->>'name', c.status,"
                " (SELECT array_agg(e.action || e.by_team || coalesce(e.why, '') ORDER BY e.seq)"
                "  FROM contribution_events e WHERE e.uuid = c.uuid), c.payload ? 'held',"
                " a.pseudonym, c.payload ? 'team', coalesce(c.payload->>'origin', '') = 'add',"
                " c.published_seq FROM contributions c"
                " LEFT JOIN accounts a ON a.id = c.author_id")}  # fmt: skip

    def present(self, rows, cam):
        of = [r for r in rows.values() if r.camera == cam and r.status == "published"]
        return (cam[0] != "c" or any(r.kind == "add" for r in of)) and not any(
            r.kind == "verify" and r.answer == "not_found" for r in of)  # fmt: skip

    def after(self, by_team: bool):
        """The rows read again: (before, after, those touched, the texts in force before)."""
        before, public, self.rows = self.rows, self.public(self.rows), self.read()
        touched = [u for u, r in before.items() if (r.status, r.events) != (
            self.rows[u].status, self.rows[u].events)]  # fmt: skip
        for r, now in ((before[u], self.rows[u]) for u in touched if by_team):
            if now.waits or (r.status, now.status) == ("published", "undone"):
                self.refused |= {r.text} - {None}
        return before, self.rows, touched, public

    def lines(self, rows):
        """The rows in force that say a name, in the order they apply; an add's own name only
        while no row beside it does."""
        beside = {r.camera for r in rows.values() if r.beside}
        said = [r for r in rows.values() if r.status == "published" and r.text
                and not (r.kind == "add" and r.camera in beside)]  # fmt: skip
        return sorted(said, key=lambda r: (r.kind != "add", not r.beside, r.seq))

    def public(self, rows):
        return {r.text for r in self.lines(rows)} - self.refused

    def waiting(self, rows):
        return {r.text for r in rows.values() if r.kind == "name" and r.waits} - {None}

    def name(self, cam):
        """The name the camera bears: the last in force not refused, None for a drawn one."""
        said = [r for r in self.lines(self.rows)
                if r.camera == cam and r.text not in self.refused]  # fmt: skip
        return (said[-1].answer or said[-1].given) if said else None


class Session:
    def __init__(self, on):
        self.go = on
        self.acted, self.log = Counter(), []
        for who in WRITERS:
            sessions.account_id(who)
        self.adds = []
        for i in range(2):  # an added camera with its written name, one without
            text = TEXTS[0] if i == 0 else None
            self.adds.append(self.go.add(text, who=WRITERS[i], i=i)[1])
        self.cams = [self.go.cams[2].camera_id, *self.adds]
        for cam in self.cams:  # the rename's condition: a change of one's own there
            for who in WRITERS:
                seed(self.go.dsn, "shape", cam, who=who, answer="dome")
        self.model = Model(self.go)

    # --- the gestures: each returns whether it did something ---------------------------------

    def post(self, path, body, who):
        api.limits.hits.clear()
        return self.go.c.post(path, json=body, headers=headers(who))

    def team(self, path, body):
        return self.post(f"/api/review/suivi/{path}", body, "rvw")

    def mine(self, a, status):
        rows = sorted((u, r.who) for u, r in self.model.rows.items()
                      if r.who in WRITERS and r.status == status and r.kind != "shape")  # fmt: skip
        return rows[a % len(rows)] if rows else None

    def send(self, who, **body):
        return self.post("/api/contributions", {
            "uuid": str(uuid.uuid4()),
            "build_id": self.go.build, "day": TODAY, "on_site": True, **body}, who)  # fmt: skip

    def rename(self, a, b):
        cam, who = self.cams[a % len(self.cams)], WRITERS[b % len(WRITERS)]
        text = TEXTS[(a // 7 + b // 5) % len(TEXTS)]
        return self.send(who, kind="name", camera=cam, answer=text)

    def add(self, a, b):
        if len(self.cams) > 4:
            return None
        lon, lat = live.to_lonlat(*around(self.go.cams[1], 40.0 + 9 * len(self.cams), -40))
        uid = str(uuid.uuid4())
        r = self.post("/api/contributions", {
            "uuid": uid, "build_id": self.go.build, "day": TODAY, "on_site": True, "kind": "add",
            "lon": lon, "lat": lat, "placement": "free", "name": TEXTS[a % len(TEXTS)],
        }, WRITERS[b % len(WRITERS)])  # fmt: skip
        if r.status_code == 200:
            self.cams.append(participation.added_id(uid))
            for who in WRITERS:
                seed(self.go.dsn, "shape", self.cams[-1], who=who, answer="dome")
        return r

    def ask_removal(self, a, b):
        return self.send(WRITERS[b % len(WRITERS)], kind="remove",
                         camera=self.cams[a % len(self.cams)])  # fmt: skip

    def author_undo(self, a, _):
        if got := self.mine(a, "published"):
            return self.post("/api/contributions/undo", {"uuid": got[0]}, got[1])

    def author_restore(self, a, _):
        if got := self.mine(a, "undone"):
            return self.post("/api/contributions/restore", {"uuid": got[0]}, got[1])

    def undo_by_hand(self, a, _):
        if got := self.mine(a, "published"):
            return self.team("undo", {"uuids": [got[0]]})

    def restore_by_hand(self, a, _):
        if got := self.mine(a, "undone"):
            waits = self.model.rows[got[0]].waits
            r = self.team("restore", {"uuids": [got[0]]})
            assert not waits or r.status_code == 409, "a request that waits was put back"
            return r

    def sweep(self, a, _):
        who = WRITERS[a % len(WRITERS)]
        got = ok(self.go.c.get("/api/review/suivi/accounts", params={"q": who},
                               headers=headers("rev")))  # fmt: skip
        [row] = [x for x in got["active"]["accounts"] + got["others"]["accounts"]
                 if x["pseudonym"] == who]  # fmt: skip
        r = self.team("sweep", {"account": row["id"], "day": TODAY, "seen": row.get("seen")})
        assert ok(r)["undone"] == row["published"]
        return r

    def leave(self, a, _):
        """A writer's account deleted: what she wrote stays, nobody's. She signs up again."""
        who = WRITERS[a % len(WRITERS)]
        api.limits.hits.clear()
        r = sessions.proved(self.go.c, "POST", "/api/review/account/delete",
                            json={"id": sessions.account_id(who), "pseudonym": who})  # fmt: skip
        sessions.forget()
        sessions.account_id(who)
        for cam in self.cams:
            seed(self.go.dsn, "shape", cam, who=who, answer="dome")
        return r

    def decide_removal(self, a, b):
        if items := self.go.watched("removal"):
            it = items[a % len(items)]
            decision = ("remove", "remove", "keep")[b % 3]
            return self.team("removal", {"camera": it["camera"], "decision": decision})

    def decide_name(self, a, b):
        items = self.go.watched()
        if not items:
            return None
        it, decision = items[a % len(items)], ("refuse", "keep")[b % 2]
        text = (it["camera"], key(it["facts"]["name"]))
        m = self.model
        lines = [r for r in (*m.lines(m.rows), *(r for r in m.rows.values()
                                                 if r.kind == "name" and r.waits))
                 if r.text == text]  # fmt: skip
        r = self.team("name", {"uuid": it["uuid"], "decision": decision})
        # « écrit n fois »: the lines that say it, or wait to.
        assert it["facts"]["times"] == len(lines), (it["facts"], lines)
        if r.status_code == 200:
            (self.model.refused.discard if decision == "keep" else self.model.refused.add)(text)
        return r

    def late(self, a, b):
        """A gesture of the journal, something sent between its question and « confirmer »."""
        return self.journal(a, b, late=True)

    def journal(self, a, b, late=False):
        page = ok(self.go.c.get("/api/review/suivi/journal", params={"filter": "all"},
                                headers=headers("rvw")))["entries"]  # fmt: skip
        page += [{**e, **p} for e in page for p in e.get("parts", [])]
        able = [(e, *g) for e in page if (g := offered(e))]
        if not able:
            return None
        e, path, body, said = able[a % len(able)]
        if late:
            for i, who in enumerate(WRITERS):
                self.rename(a + i, b + WRITERS.index(who))
            self.ask_removal(a, b)
            shown = {*self.model.rows}
            self.model.after(by_team=False)
            self.since = {*self.model.rows} - shown
        r = self.team(path, body)
        if r.status_code == 200 and not late:
            self.announced = said
        elif not late:
            raise AssertionError((path, e, r.text))
        return r

    # --- a step, then what must hold ----------------------------------------------------------

    def step(self, gesture, a, b, full=False):
        self.log.append((gesture, a, b))
        self.announced, self.since = None, set()
        r = getattr(self, gesture)(a, b)
        team = gesture in ("journal", "late", "decide_name", "decide_removal", "undo_by_hand",
                           "restore_by_hand", "sweep")  # fmt: skip
        before, after, touched, public = self.model.after(by_team=team)
        assert not self.since & {*touched}, "sent since the question, and touched"
        if self.announced is not None:
            self.as_announced(self.announced, before, after, touched, public)
        self.acted[gesture] += r is not None and r.status_code in (200, 204)
        self.as_the_rule_says(full)

    def as_announced(self, x, before, after, touched, public):
        m = self.model
        assert x["n"] == len(touched), (x, touched)
        was, now = ({c for c in self.cams if m.present(rows, c)} for rows in (before, after))
        assert x["off"].get("add", 0) + x["on"].get("removal", 0) == len(was - now), (x, was - now)
        assert x["on"].get("add", 0) + x["off"].get("removal", 0) == len(now - was), (x, now - was)
        for cam in self.cams:
            drawn = ok(self.go.c.get("/api/review/suivi/map", params={"cameras": cam},
                                     headers=headers("rvw")))["features"]  # fmt: skip
            at = drawn[0]["properties"]
            assert (at["exists"] and not at["removed"]) == (cam in now), cam
        gone = {t for t in public - m.public(after) if t[0] in now}
        assert x["off"].get("name", 0) == len(gone), (x, gone)
        lines = sum(r.text in gone for r in m.lines(before))
        assert x.get("times", len(gone)) == lines, (x, lines)
        assert x["wait"].get("name", 0) == len(m.waiting(after) - m.waiting(before)), x
        back = {t for t in m.public(after) - public if t[0] in was}
        assert not back, "a name published without « laisser »"

    def as_the_rule_says(self, full):
        """The camera bears the last name in force; a text in force through nothing (refused,
        waiting, taken back) is written nowhere."""
        m = self.model
        allowed = m.public(m.rows)
        for cam in self.cams:
            texts = [t for t in TEXTS if (cam, key(t)) not in allowed]
            r = self.go.c.get("/api/camera", params={"camera": cam})
            if r.status_code == 200:
                name, want = r.json()["name"], m.name(cam)
                assert name == want if want else name not in TEXTS, (cam, name, want)
            for who in (None, "joe") if full else (None,):
                said = public_answers(self.go, cam, who) if full else {
                    "/api/camera": r.text, "/api/camera/history": self.go.c.get(
                        "/api/camera/history", params={"camera": cam}).text}  # fmt: skip
                for path, body in said.items():
                    if path.startswith(("/api/area", "/api/search", "/api/profile", "/api/live")):
                        body = "".join(about(body, cam))
                    for t in texts:
                        assert t not in body, (who, path, t)


def offered(e):
    """What the page offers on a journal line (words.ts entryAction): (path, body, what it
    announces); None without a button."""
    if e["type"] == "team":
        said = e["effect"]
        return ("reverse", {"seqs": e["seqs"]}, said) if e["undoable"] and said["n"] else None
    if e["type"] == "group":
        if e["statuses"].get("published"):
            action = "undo"
        elif e["statuses"].get("undone") and not e["locked"] and e["restore"]["n"]:
            action = "restore"
        else:
            return None
        return "group", {"key": e["key"], "action": action, "seen": e.get("seen")}, e[action]
    if e["status"] == "published":
        return "undo", {"uuids": [e["uuid"]]}, e["undo"]
    if e["status"] == "undone" and not e["locked"] and e["restore"]["n"]:
        return "restore", {"uuids": [e["uuid"]]}, e["restore"]
    return None


def about(body: str, cam: str):
    """The parts of an answer on several cameras that speak of this one: another camera may
    bear the same text, never refused there."""

    def walk(v):
        if isinstance(v, dict):
            if cam in (v.get("camera"), v.get("id"), v.get("c")) or (
                isinstance(v.get("camera"), dict) and v["camera"].get("camera") == cam
            ):
                yield json.dumps(v, ensure_ascii=False)
            else:
                for x in v.values():
                    yield from walk(x)
        elif isinstance(v, list):
            for x in v:
                yield from walk(x)

    return walk(json.loads(body))


def played(on, monkeypatch, seed_, steps):
    """A session of these steps (a number: as many at random)."""
    draw = random.Random(1000 + seed_)
    monkeypatch.setattr(uuid, "uuid4",
                        lambda: uuid.UUID(int=draw.getrandbits(128), version=4))  # fmt: skip
    s = Session(on)
    if isinstance(steps, int):
        pick = random.Random(seed_)
        steps = [(pick.choices([*GESTURES], [*GESTURES.values()])[0], pick.randrange(1000),
                  pick.randrange(1000)) for _ in range(steps)]  # fmt: skip
    try:
        for i, (gesture, a, b) in enumerate(steps):
            s.step(gesture, a, b, full=i % 25 == 24 or i == len(steps) - 1)
    except AssertionError as e:
        raise AssertionError(f"seed {seed_}, after {s.log}: {e}") from e
    return s


SESSIONS = int(os.environ.get("LACARTE_SESSIONS", 0))


@pytest.mark.parametrize("seed_", range(SESSIONS or 3))
def test_a_session_at_random(request, monkeypatch, seed_):
    s = played(request.getfixturevalue("go"), monkeypatch, seed_, 100 if SESSIONS else 25)
    done = sum(s.acted.values())
    print(f"seed {seed_}: {done} gestures of {len(s.log)}", dict(s.acted))
    assert done >= len(s.log) / 2, s.acted  # a session where nothing passes proves nothing


# Four sessions red before the rule was one (2026-12-23), cut to the steps they need.
FROZEN = {
    "a name still read after its refusal": (5, [("late", 759, 367)]),
    "what came since the question": (3, [("late", 67, 620)]),
    "a name counted that stays": (
        0,
        [
            ("undo_by_hand", 776, 911),
            ("journal", 265, 988),
            ("journal", 414, 940),
            ("restore_by_hand", 516, 142),
            ("add", 773, 97),
            ("late", 256, 931),
            ("journal", 722, 829),
        ],
    ),
    "two names counted for one": (
        6,
        [
            ("journal", 267, 37),
            ("rename", 678, 600),
            ("journal", 777, 752),
            ("journal", 788, 22),
            ("author_undo", 566, 716),
            ("journal", 419, 824),
            ("decide_name", 717, 650),
            ("rename", 924, 205),
            ("journal", 852, 931),
            ("author_undo", 589, 660),
            ("sweep", 913, 824),
            ("journal", 938, 29),
            ("late", 250, 616),
            ("journal", 365, 603),
            ("decide_name", 203, 119),
            ("journal", 274, 319),
            ("decide_name", 388, 495),
            ("decide_removal", 897, 714),
            ("journal", 193, 796),
            ("author_undo", 663, 340),
            ("journal", 687, 635),
            ("late", 383, 386),
            ("journal", 296, 129),
            ("author_undo", 608, 764),
            ("leave", 98, 451),
            ("journal", 891, 910),
        ],
    ),
}


@pytest.mark.parametrize("name", FROZEN)
def test_a_red_session_stays_green(request, monkeypatch, name):
    played(request.getfixturevalue("go"), monkeypatch, *FROZEN[name])
