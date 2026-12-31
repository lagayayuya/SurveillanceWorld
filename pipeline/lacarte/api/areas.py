"""The commune and département screens and the search: a place's cameras as their effective
state says them, its last changes, and the search box (communes, cameras, streets).

An area is a commune (`insee`: a unit of the game tables; a city with municipal
arrondissements — Paris, Lyon, Marseille — folds all of them, an arrondissement's code
gives just it) or a département (`dep`). Its cameras: the build's, by the game tables'
unit of each (lacarte.api.gametables), and the published adds, by the commune written at
publish (payload.game.commune, else where the add stands: lacarte.api.places.communes'
rule). No tables for the served build: every area is unknown (404), the search finds
nothing; never a 5xx.

Rows are computed in bulk: a few `ANY()` queries and the pure fold of lacarte.api.state
(state.effective_many), so a row says what GET /api/camera says. Never a hidden camera,
a removed one, an undone add (route 1, the search); never a uuid, a time of day, a test
account's change in a history, nor an author who does not sign (lacarte.api.state's WHO).

Routes (install()): GET /api/area/cameras, GET /api/area/history, GET /api/search — for
everyone, `no-store`.
"""

from __future__ import annotations

import bisect
import functools
import math
import re
import threading
import unicodedata
from dataclasses import dataclass, field
from datetime import date
from types import ModuleType
from typing import Annotated, Any

from fastapi import Query, Request
from fastapi.responses import JSONResponse

from lacarte.api import asked, game, gametables, hidden, live, state, written
from lacarte.api import score as scoring
from lacarte_jeu import points, rarity

PER_PAGE = 8  # route 1's page
# « Presque vide » (« à faire ici »: « une caméra presque vide »): at most this many of the
# six lines surveyed (« relevés » n/6, offered lines included). No rule of rules/game.yaml
# names it; a product threshold of this screen's, here alone.
NEARLY_EMPTY_MAX = 2
TODO_ROWS = 3
HISTORY_PAGE = 20  # about: a day is never split
SEARCH_LIMIT, SEARCH_MAX = 4, 20
SORTS = ("recent", "rare", "empty")
INSEE = re.compile(r"\d[\dAB]\d{3}")
DEP = re.compile(r"\d[\dAB]|97\d")
DAY = re.compile(r"\d{4}-\d{2}-\d{2}")
# The kinds of change that date a camera (« dernière modification »): a sighting is none.
CHANGE_KINDS = ("add", "move", "name", "shape", "direction", "operator", "height", "tilt")
ACCEPTED = ("validated", "applied", "superseded")  # legacy rows the review accepted
NO_ANSWER = ("unknown", "not_visible", "unsure")
OPERATORS = 5  # « exploitants »: as many as the area's tile keeps


def no_store(body: dict) -> JSONResponse:
    return JSONResponse(body, headers={"Cache-Control": "no-store"})


def lonlat(xy) -> list[float] | None:
    return None if xy is None else list(live.to_lonlat(*xy))


# --- areas ---------------------------------------------------------------------------------


@dataclass(frozen=True)
class Area:
    insee: str | None
    dep: str | None
    units: tuple[str, ...]

    def answer(self) -> dict:
        return {"insee": self.insee, "dep": self.dep, "units": list(self.units)}


def resolve(index: Index | None, insee: str | None, dep: str | None) -> Area | int:
    """The area asked, or the HTTP status that refuses it: 422 when not exactly one code of
    the right form is given, 404 when the served tables do not know it."""
    if (insee is None) == (dep is None):
        return 422
    if insee is not None and not INSEE.fullmatch(insee):
        return 422
    if dep is not None and not DEP.fullmatch(dep):
        return 422
    if index is None:
        return 404
    if insee is not None:
        if insee in index.children:
            return Area(insee, None, tuple(index.children[insee]))
        return Area(insee, None, (insee,)) if insee in index.unit_names else 404
    units = index.by_dep.get(dep)
    return Area(None, dep, tuple(units)) if units else 404


def area_cameras(conn, tabs, units, statuses=("published",)) -> dict[str, str]:
    """camera id -> its unit, for the area's cameras: the build's by the tables, the adds
    of `statuses` by the commune written at publish (else where they stand)."""
    communes = tabs.index.get("communes", {})
    out = {cam: u for u in units for cam in communes.get(u, ())}
    wanted = set(units)
    for cam, code, x, y in conn.execute(
        "SELECT DISTINCT ON (camera_id) camera_id, payload->'game'->>'commune', ST_X(geom),"
        " ST_Y(geom) FROM contributions WHERE kind = 'add' AND status = ANY(%s)"
        " AND (payload->'game'->>'commune' = ANY(%s) OR payload->'game'->>'commune' IS NULL)"
        " ORDER BY camera_id, published_seq NULLS LAST, day",
        (list(statuses), list(units)),
    ):
        if cam in out or cam in tabs.camera_commune:
            continue
        code = code or tabs.place(x, y)
        if code in wanted:
            out[cam] = code
    return out


# --- route 1: the area's cameras ----------------------------------------------------------

LAST_CHANGE_SQL = """
SELECT c.camera_id, max(c.published_on)
FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id
WHERE c.camera_id = ANY(%s) AND c.status = 'published' AND NOT coalesce(a.test, false)
  AND c.kind = ANY(%s) AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible')
GROUP BY 1
"""
# Seen on site: a published or accepted on-site sighting or answer (an opinion, « je ne sais
# pas », a deletion signal are none).
ON_SITE_SQL = """
SELECT DISTINCT camera_id FROM contributions
WHERE camera_id = ANY(%s) AND on_site IS TRUE AND kind NOT IN ('agree', 'disagree')
  AND coalesce(answer, '') NOT IN ('unknown', 'not_visible', 'unsure', 'not_found')
  AND (status = 'published' OR status = ANY(%s))
"""


def step_rank(step: str | None) -> int:
    """Rarest first: unique, very rare … common; no rarity last."""
    return -1 if step is None else rarity.steps().index(step)


def todo_task(st: dict, seen: bool, recent: bool = False) -> str | None:
    """« À faire ici »: complete a nearly empty camera; else check a public one nobody saw
    on site (« une caméra publique que personne n'a revue sur place »), unless the question is
    not put on it (`recent`: lacarte.api.asked)."""
    if st["surveyed"] <= NEARLY_EMPTY_MAX:
        return "complete"
    if st["lines"]["owner"]["value"] == "public" and not seen and not recent:
        return "still_there"
    return None


def task_points(st: dict, task: str, step: str | None) -> int:
    """What the task pays now (the game's points, times the camera's rarity): « toujours
    là ? », or every empty line filled."""
    s = step or game.COMMON
    if task == "still_there":
        return points.still_there_points(s)
    states = points.line_states(game.kind_of(st), game.known(st))
    return sum(points.line_points("empty", s) for v in states.values() if v == "empty")


def who_films(states: dict[str, dict]) -> dict:
    """What the panel says of these cameras together, as each one's sheet says it: how many of
    each owner class (its « who films » bar), the lines surveyed, line by line (its gauge's six
    parts, `n` their sum; a line offered counts, as in a sheet's « n / 6 ») — the build's
    figures said « 0 » beside a count that had five, all added since — and the operators named,
    the most cameras first."""
    owners = dict.fromkeys(state.OP_CODE, 0)
    names: dict[str, int] = {}
    for st in states.values():
        owner = st["lines"]["owner"]
        owners[owner["value"] if owner["value"] in owners else "unknown"] += 1
        if owner["name"]:
            names[owner["name"]] = names.get(owner["name"], 0) + 1
    top = sorted(names.items(), key=lambda x: (-x[1], x[0]))[:OPERATORS]
    by_line = {k: sum(st["lines"][k]["status"] in state.COUNTED for st in states.values())
               for k in state.LINES}  # fmt: skip
    return {
        "owners": owners,
        "surveyed": {"n": sum(by_line.values()), "of": len(state.LINES) * len(states),
                     "lines": by_line},
        "operators": [list(x) for x in top],
    }  # fmt: skip


def cameras_answer(conn, tabs, area: Area, kind: str | None, sort: str, page: int,
                   reader: str | None = None, per_page: int = PER_PAGE) -> dict:  # fmt: skip
    where = area_cameras(conn, tabs, area.units)
    states = {c: st for c, st in state.effective_many(conn, list(where)).items()
              if not st["removed"]}  # fmt: skip
    ids = sorted(states)
    build = {r[0]: (r[1], r[2]) for r in conn.execute(
        "SELECT camera_id, osm_timestamp, street FROM cameras WHERE camera_id = ANY(%s)",
        (ids,))}  # fmt: skip
    last = dict(conn.execute(LAST_CHANGE_SQL, (ids, list(CHANGE_KINDS))).fetchall())
    seen = {r[0] for r in conn.execute(ON_SITE_SQL, (ids, list(ACCEPTED)))}
    recent = asked.recent(conn, ids)
    # The cameras she added: their « toujours là ? » pays her rules/game.yaml points.own_add.
    hers = {r[0] for r in conn.execute(
        "SELECT camera_id FROM contributions WHERE kind = 'add' AND camera_id = ANY(%s)"
        " AND author_id = %s", (ids, reader))} if reader else set()  # fmt: skip
    counts: dict[str, int] = {}
    units: dict[str, int] = {}
    rows, todo = [], []
    for cam in ids:
        st = states[cam]
        units[where[cam]] = units.get(where[cam], 0) + 1
        counts[st["kind"]] = counts.get(st["kind"], 0) + 1
        step = game.step_of(tabs, st, where[cam])
        base = {
            "camera": cam, "name": st["name"]["value"], "kind": st["kind"],
            "surveyed": {"n": st["surveyed"], "of": len(state.LINES)},
            "street": build.get(cam, (None, None))[1],
            "position": lonlat(st["lines"]["position"]["value"]),
        }  # fmt: skip
        task = todo_task(st, cam in seen, cam in recent)
        if task is not None:
            # On a camera she added, « toujours là ? » pays what the rule says: nothing, not asked.
            own = task == "still_there" and cam in hers
            pays = (game.own_still_there(step or game.COMMON) if own
                    else task_points(st, task, step))  # fmt: skip
            if pays or not own:
                todo.append((step, {**base, "task": task, "points": pays}))
        if kind is not None and st["kind"] != kind:
            continue
        day = last.get(cam)
        rows.append({**base, "day": day.isoformat() if day else None,
                     "rarity": game.rarity_answer(step), "added": st["added"],
                     "_osm": build.get(cam, (None,))[0], "_step": step})  # fmt: skip
    if sort == "recent":
        rows.sort(key=lambda r: r["_osm"].timestamp() if r["_osm"] else float("-inf"),
                  reverse=True)  # fmt: skip
        rows.sort(key=lambda r: r["day"] or "", reverse=True)
    elif sort == "rare":
        rows.sort(key=lambda r: step_rank(r["_step"]), reverse=True)
    else:
        rows.sort(key=lambda r: r["surveyed"]["n"])
    todo.sort(key=lambda t: (-t[1]["points"], -step_rank(t[0]), t[1]["camera"]))
    kinds = tabs.tables.get("kinds", [])
    order = [*kinds, *sorted(set(counts) - set(kinds))]  # the tables' order, then any other
    page_rows = rows[page * per_page : (page + 1) * per_page]
    for r in page_rows:
        del r["_osm"], r["_step"]
    return {
        "area": area.answer(),
        "total": len(ids),
        "counts": {k: counts[k] for k in order if counts.get(k)},
        "units": {u: units.get(u, 0) for u in area.units},
        **who_films(states),
        "kind": kind, "sort": sort, "matched": len(rows),
        "page": page, "per_page": per_page, "rows": page_rows,
        "todo": {"total": len(todo), "rows": [t[1] for t in todo[:TODO_ROWS]]},
    }  # fmt: skip


# --- route 2: the area's history ----------------------------------------------------------


def _per_area(sql: str, select: str) -> str:
    """lacarte.api.state's per-camera history query for many cameras, the camera's id
    first: the same predicates, kept in one place."""
    assert sql.count("WHERE c.camera_id = %s") == 1 and sql.count(select) == 1
    return sql.replace(select, select.replace("SELECT ", "SELECT c.camera_id, ", 1)).replace(
        "WHERE c.camera_id = %s", "WHERE c.camera_id = ANY(%s)"
    )


AREA_HISTORY_SQL = _per_area(state.HISTORY_SQL, "SELECT c.uuid::text,")
AREA_EVENTS_SQL = _per_area(state.EVENTS_SQL, "SELECT e.uuid::text,")
OSM_MONTHS_SQL = """
SELECT to_char(osm_timestamp, 'YYYY-MM'), coalesce(osm_version, 1) > 1, count(*) FROM cameras
WHERE camera_id = ANY(%s) AND osm_type IS NOT NULL AND osm_timestamp IS NOT NULL
GROUP BY 1, 2 ORDER BY 1, 2
"""
# What the history says of a change's value: the line's value as the camera's sheet says it.
DETAILED = ("named", "shape", "operator", "height", "tilt", "direction")


def change_detail(what, kind, answer, deg, op_name, prior_, names: state.Names) -> dict:
    if what not in DETAILED:
        return {}
    if what == "named":  # a name undone: its entry, never its text (state.Names)
        return {**names.prior(prior_), **names.value(answer)}
    _, value = state.change_value(kind, answer, deg, op_name, None, None)
    if what == "operator":
        value = value["class"]
    return {"prior": (prior_ or {}).get("value"), "value": value}


def history_entries(conn, cams: list[str]) -> list[tuple]:
    """(sort key, camera or None, entry) for every change, undo, « Rétablir », refused
    deletion and OSM month of these cameras (lacarte.api.state.history's, camera by camera)."""
    out: list[tuple] = []
    what_of: dict[str, tuple] = {}
    held: set[str] = set()
    rows = conn.execute(AREA_HISTORY_SQL, (cams,)).fetchall()
    texts = written.of_many(conn, [r[0] for r in rows if r[2] == "name"])
    names = {cam: state.Names(cam, said) for cam, said in texts.items()}
    for (cam, uid, kind, answer, deg, op_name, _domes, status, prior_, day, pub_seq, dec_seq,
         decided_on, on_site, who, public, _author, _given, _named, was_held, _x, _y,
         recent, _request) in rows:  # fmt: skip
        if status == "rejected":
            if recent and decided_on is not None:
                out.append(((decided_on, 0, dec_seq or 0), cam,
                            {"day": decided_on.isoformat(), "what": "kept", "by": None,
                             "by_team": True}))  # fmt: skip
            continue
        what = ("removed" if state.removal(kind, answer) else "seen" if kind == "verify"
                else state.WHAT[kind])  # fmt: skip
        by = state.signature(who, public)
        what_of[uid] = (cam, what, by)
        if was_held:
            held.add(uid)
        out.append(((day, 0, pub_seq or dec_seq or 0), cam, {
            "day": day.isoformat(), "what": what, **by,
            "status": status if status in ("published", "undone") else "accepted",
            "on_site": on_site, **change_detail(what, kind, answer, deg, op_name, prior_,
                                                 names.get(cam)),
        }))  # fmt: skip
    events = conn.execute(AREA_EVENTS_SQL, (cams,)).fetchall()
    cam_of = {e[1]: e[0] for e in events}
    for uid, seq, day, action, by_team in state.told([e[1:] for e in events], held):
        cam = cam_of[uid]
        if uid not in what_of:
            continue
        _, what, author = what_of[uid]
        out.append(((day, 1, seq), cam, {
            "day": day.isoformat(), "what": "undone" if action == "undo" else "restored",
            "of": what, **(state.signature(None) if by_team else author), "by_team": by_team,
        }))  # fmt: skip
    # The month is the element's last edit: an addition only while it has one version.
    for month, edited, n in conn.execute(OSM_MONTHS_SQL, (cams,)):
        first = date.fromisoformat(month + "-01")
        out.append(((first, -1, 0), None,
                    {"month": month, "what": "osm", "edited": edited, "count": n}))  # fmt: skip
    return out


def grouped(entries: list[tuple]) -> list[tuple]:
    """« a ajouté 6 caméras »: a signed author's entries of one day, one `what` and one
    status on several cameras, one entry. An anonymous author's entries stay apart: nothing
    links two anonymous rows (lacarte.api.state counts anonymous authors, never shows
    which rows are one's)."""
    groups: dict[tuple, list[tuple]] = {}
    for e in entries:
        _, cam, body = e
        if cam is not None and body.get("by") and body["what"] != "kept":
            groups.setdefault((body["day"], body["what"], body["by"], body.get("status"),
                               body.get("of")), []).append(e)  # fmt: skip
    out, done = [], set()
    for e in entries:
        _, cam, body = e
        key = (body.get("day"), body["what"], body.get("by"), body.get("status"), body.get("of"))
        members = groups.get(key) if cam is not None and body.get("by") else None
        if not members or len({m[1] for m in members}) < 2:
            out.append(e)
            continue
        if key in done:
            continue
        done.add(key)
        cams = sorted({m[1] for m in members})
        top = max(m[0] for m in members)
        head = {"day": body["day"], "what": body["what"], "by": body["by"], "count": len(cams),
                "cameras": cams}  # fmt: skip
        for extra in ("status", "of", "profile"):
            if extra in body:
                head[extra] = body[extra]
        out.append((top, None, head))
    return out


def history_answer(conn, tabs, area: Area, before: date | None) -> dict:
    where = area_cameras(conn, tabs, area.units, ("published", "undone"))
    cams = sorted(hidden.told(conn, where))
    entries = [e for e in history_entries(conn, cams) if before is None or e[0][0] < before]
    entries = grouped(entries)
    entries.sort(key=lambda e: e[0], reverse=True)
    page, nxt = [], None
    for e in entries:
        if len(page) >= HISTORY_PAGE and e[0][0] != page[-1][0][0]:
            nxt = page[-1][0][0].isoformat()
            break
        page.append(e)
    named = set()
    for _, cam, body in page:
        named.update([cam] if cam is not None else body.get("cameras", []))
    states = state.effective_many(conn, sorted(named))
    template = draws = None

    def ref(cam: str) -> dict:
        nonlocal template, draws
        st = states.get(cam)
        if st is not None:
            pos = None if st["removed"] else lonlat(st["lines"]["position"]["value"])
            return {"camera": cam, "name": st["name"]["value"], "position": pos}
        # An undone add: its drawn name, nowhere on the map.
        if draws is None:
            gone = sorted(named - set(states))
            draws = dict(conn.execute(
                "SELECT camera_id, coalesce((payload->>'name_draw')::int, 0) FROM contributions"
                " WHERE kind = 'add' AND camera_id = ANY(%s)", (gone,)).fetchall())  # fmt: skip
            template = live.add_template(conn) or {"kind": "unknown"}
        name = state.default_name(cam, template["kind"], draws.get(cam, 0))
        return {"camera": cam, "name": name, "position": None}

    out = []
    for _, cam, body in page:
        if cam is not None:
            body = {**body, "camera": ref(cam), "count": 1}
        elif "cameras" in body:
            body = {**body, "cameras": [{"camera": c, "position": ref(c)["position"]}
                                        for c in body["cameras"]]}  # fmt: skip
        out.append(body)
    return {"area": area.answer(), "history": out, "next": nxt}


# --- route 3: the search ------------------------------------------------------------------

# Folded like participation.fold (no accents, lower case, punctuation as a space) but
# character by character, so that a match's offsets map back to the original text.
SEPARATORS = set(" -'’‐‑–—_.,/()")
LIGATURES = {"œ": "oe", "æ": "ae", "ß": "ss"}


@functools.lru_cache(maxsize=8192)
def fold_char(ch: str) -> str:
    low = ch.lower()
    if ch in SEPARATORS or ch.isspace() or not ch.isprintable():
        return " "
    if low in LIGATURES:
        return LIGATURES[low]
    return "".join(c for c in unicodedata.normalize("NFKD", low) if not unicodedata.combining(c))


def fold_text(text: str) -> str:
    return "".join(map(fold_char, text))


def fold_chars(text: str) -> tuple[str, list[int]]:
    """The folded text and, for each of its characters, the original one's offset."""
    out: list[str] = []
    where: list[int] = []
    for i, ch in enumerate(text):
        f = fold_char(ch)
        out.append(f)
        where.extend([i] * len(f))
    return "".join(out), where


def fold_query(q: str) -> str:
    return " ".join(fold_chars(q)[0].split())


# What is typed for a longer word, whole words only and never the last one, still being typed
# (« st denis » is Saint-Denis, « st » may become Strasbourg).
SHORT = {"st": "saint", "ste": "sainte", "av": "avenue", "bd": "boulevard"}
# A house number in front of a street's name: the build knows streets, not doors.
HOUSE = re.compile(r"\d{1,4} ?(?:bis|ter|quater)? (?=[a-z]{2})")
POSTCODE = re.compile(r"\d{5}")


def spelled(fq: str) -> list[str]:
    """The query, then the same with its short words in full when it has any."""
    *words, last = fq.split(" ")
    full = " ".join([*(SHORT.get(w, w) for w in words), last])
    return [fq] if full == fq else [fq, full]


def best(folded: str, queries: list[str]) -> tuple[int, int, int] | None:
    """(tier, start, length) of the first of `queries` the name matches."""
    for q in queries:
        if q in folded:
            tier, start = matched(folded, q)
            return tier, start, len(q)
    return None


def matched(folded: str, q: str) -> tuple[int, int] | None:
    """(tier, start): 0 the name starts with q, 1 a word of it does, 2 q is inside."""
    if folded.startswith(q):
        return 0, 0
    first = folded.find(q)
    if first < 0:
        return None
    pos = first
    while pos >= 0:
        if folded[pos - 1] == " ":
            return 1, pos
        pos = folded.find(q, pos + 1)
    return 2, first


def span(where: list[int], start: int, length: int) -> list[int]:
    return [where[start], where[start + length - 1] + 1]


@dataclass(frozen=True, slots=True)
class Folded:
    """A name and its folded form; the offsets are computed for the rows answered only."""

    text: str
    folded: str

    @classmethod
    def of(cls, text: str) -> Folded:
        return cls(text, fold_text(text))

    def span(self, start: int, length: int) -> list[int]:
        return span(fold_chars(self.text)[1], start, length)


@dataclass
class Index:
    """What the search and the areas need beyond the database, once per served tables:
    the units by département, the cities' arrondissements and folded names; the communes'
    and départements' names; the postal codes' communes; the
    build cameras' drawn names (grouped: many cameras share one), kinds, streets and
    places; the streets (« lieux ») by commune. Hidden, removed, renamed cameras are never
    in it: the database says them at each query."""

    tabs: gametables.Tables
    unit_names: dict[str, str] = field(default_factory=dict)
    children: dict[str, list[str]] = field(default_factory=dict)
    cities: dict[str, str] = field(default_factory=dict)
    by_dep: dict[str, list[str]] = field(default_factory=dict)
    communes: list[tuple[str, Folded]] = field(default_factory=list)
    cams: bool = False
    camera: dict[str, tuple] = field(default_factory=dict)  # id -> (kind, street, x, y, name)
    deps: list[tuple[str, Folded]] = field(default_factory=list)
    postcodes: dict[str, list[str]] = field(default_factory=dict)
    names: list[tuple[Folded, list[str]]] = field(default_factory=list)
    places: list[tuple[Folded, str, list[str]]] = field(default_factory=list)
    # Each commune's folded name from each of its words on, sorted: (« denis », its code, False).
    towns: list[tuple[str, str, bool]] = field(default_factory=list)


def base_index(tabs: gametables.Tables) -> Index:
    idx = Index(tabs)
    idx.unit_names = dict(tabs.index.get("names", {}))
    for child, parent in tabs.tables.get("parents", {}).items():
        idx.children.setdefault(parent, []).append(child)
    for kids in idx.children.values():
        kids.sort()
    for code in idx.unit_names:
        idx.by_dep.setdefault(scoring.departement(code), []).append(code)
    for units in idx.by_dep.values():
        units.sort()
    every = {**tabs.index.get("parent_names", {}), **idx.unit_names}
    idx.communes = [(code, Folded.of(name)) for code, name in sorted(every.items())]
    idx.towns = sorted(
        (f.folded[at:], code, at == 0)
        for code, f in idx.communes
        for at in (0, *(m.end() for m in re.finditer(" ", f.folded)))
    )
    idx.cities = {code: f.folded for code, f in idx.communes if code in idx.children}
    idx.deps = [(c, Folded.of(n)) for c, n in tabs.index.get("departements", {}).items()]
    idx.postcodes = tabs.index.get("postcodes", {})
    return idx


def camera_index(idx: Index, rows) -> Index:
    """The build cameras' part, from (camera id, kind, street, x, y) rows: each one's drawn
    name (state.default_name of its build kind, draw 0), grouped by name; the streets of
    each commune with their cameras."""
    by_name: dict[str, list[str]] = {}
    by_street: dict[tuple[str, str], list[str]] = {}
    commune = idx.tabs.camera_commune
    for cam, kind, street, x, y in rows:
        name = state.default_name(cam, kind or "unknown")
        idx.camera[cam] = (kind, street, x, y, name)
        by_name.setdefault(name, []).append(cam)
        code = commune.get(cam)
        if street and code:
            by_street.setdefault((street, code), []).append(cam)
    idx.names = [(Folded.of(n), sorted(ids)) for n, ids in sorted(by_name.items())]
    idx.places = [(Folded.of(s), code, sorted(ids)) for (s, code), ids in sorted(by_street.items())]
    idx.cams = True
    return idx


BUILD_CAMERAS_SQL = "SELECT camera_id, kind, street, ST_X(geom), ST_Y(geom) FROM cameras"
_lock = threading.Lock()
_index: Index | None = None


def index_of(conn, tabs: gametables.Tables | None, cameras: bool = False) -> Index | None:
    """The index of the served tables (another Tables object, another index: the tests
    rewrite theirs under one build id), its cameras' part when asked."""
    global _index
    if tabs is None:
        return None
    with _lock:
        idx = _index if _index is not None and _index.tabs is tabs else None
    if idx is None:
        idx = base_index(tabs)
    if cameras and not idx.cams:
        idx = camera_index(base_index(tabs), conn.execute(BUILD_CAMERAS_SQL))
    with _lock:
        if _index is None or _index.tabs is not tabs or (idx.cams and not _index.cams):
            _index = idx
        return _index


# The cameras whose search row is not the build's: renamed, added, reshaped, moved,
# removed (their effective state says them), hidden (absent).
TOUCHED_SQL = """
SELECT camera_id FROM contributions WHERE status = 'published'
  AND (kind IN ('add', 'move', 'shape', 'name') OR (kind = 'verify' AND answer = 'not_found'))
UNION SELECT camera_id FROM hidden_cameras
"""


def standing(conn, tabs, units, states: dict[str, dict], gone: set[str]) -> int:
    """How many cameras stand in these units now, as cameras_answer counts them, without
    reading every camera's state: the build's less the hidden and removed ones (`gone`), the
    published adds (`states`: the touched cameras') of these units."""
    communes = tabs.index.get("communes", {})
    build = {cam for u in units for cam in communes.get(u, ())}
    adds = area_cameras(conn, tabs, units).keys() - build
    return len(build - gone) + sum(1 for cam in adds if cam in states)


def ranked(cands: list[tuple], limit: int) -> list[tuple]:
    cands.sort(key=lambda c: c[0])
    return cands[:limit]


def by_postcode(idx: Index, fq: str) -> dict[str, str]:
    """The units a postal code serves, or one being typed from its third digit: unit -> code."""
    if not re.fullmatch(r"\d{3,5}", fq):
        return {}
    exact = idx.postcodes.get(fq)
    codes = [fq] if exact else [c for c in idx.postcodes if c.startswith(fq)]
    return {u: c for c in codes for u in idx.postcodes[c]}


CODE_TOWN = re.compile(r"(?P<code>\d{2,5}) (?P<town>.+)|(?P<town_>.+) (?P<code_>\d{2,5})")


def code_and_town(queries: list[str]) -> tuple[str, list[str]]:
    """« 75009 paris », « paris 75009 »: the postal code (its first digits, being typed) and the
    rest, in each spelling; ("", []) for any other query."""
    parts = [m for q in queries if (m := CODE_TOWN.fullmatch(q))]
    if not parts:
        return "", []
    return parts[0]["code"] or parts[0]["code_"], [m["town"] or m["town_"] for m in parts]


# --- the streets (« lieux ») ---------------------------------------------------------------
# Every named street of the build's extract (migration 042, lacarte_jeu.streets), and those the
# build's cameras stand by, which the index holds: the only ones when the table is empty.

# Words too common to look for alone among two million streets (their first letters too).
COMMON = ("a", "allee", "avenue", "boulevard", "chemin", "d", "de", "des", "du", "impasse", "l",
          "la", "le", "les", "place", "route", "rue", "saint", "sainte")  # fmt: skip
WORD = re.compile(r"\w+")
# At most this many words read as a street and its town, this many streets read of the table.
WORDS_MAX = 14
STREETS_READ = 200
STREETS_SQL = """
SELECT name, words, insee, x, y, metres, count(*) OVER () FROM streets
WHERE terms @@ to_tsquery('simple', %(terms)s) AND (%(loose)s OR strpos(words, %(q)s) > 0)
  AND (%(units)s::text[] IS NULL OR insee = ANY(%(units)s))
ORDER BY words <> %(q)s, NOT starts_with(words, %(q)s), metres DESC, words, insee, x, y LIMIT %(n)s
"""
SAME_STREETS_SQL = """
SELECT words, insee, x, y FROM streets
WHERE (words, insee) IN (SELECT * FROM unnest(%s::text[], %s::text[])) ORDER BY 1, 2, 3, 4
"""


@dataclass(frozen=True, slots=True)
class Asked:
    """One reading of what is typed: a street's name, the units it is looked for in (None: all of
    them), whether its words may stand apart, whether its town's name is written whole."""

    street: str
    units: frozenset[str] | None = None
    loose: bool = False
    whole_town: bool = True


def towns_named(idx: Index, town: str, typing: bool) -> list[tuple[bool, frozenset[str]]]:
    """The units of the communes of that very name (True); then, `typing`, of those whose name, or
    a word of it, begins so (False: « maisons al », « denis »)."""
    lo = bisect.bisect_left(idx.towns, (town,))
    whole, begun = set(), set()
    for name, code, start in idx.towns[lo:]:
        if not name.startswith(town):
            break
        units = idx.children.get(code, [code])
        (whole if start and name == town else begun).update(units)
    found = [(True, whole), (False, begun - whole if typing else set())]
    return [(w, frozenset(units)) for w, units in found if units]


def readings(idx: Index, queries: list[str], alone: bool) -> list[list[Asked]]:
    """What the query may ask for, the likeliest first; the first list that finds a street
    answers. As typed, with or without its house number; then, unless `alone` (a commune or a
    département is so named), a street and its town, by name, by postal code or by both, in
    either order, the longest street name first; at last its words, wherever they stand."""

    def doors(street: str) -> list[str]:
        """The name as typed (« 8 mai 1945 »), then without a house number."""
        bare = HOUSE.sub("", street, count=1) if HOUSE.match(street) else ""
        return [street, bare] if bare else [street]

    typed = list(dict.fromkeys(s for q in queries for s in doors(q)))
    out = [[Asked(s)] for s in typed]
    if alone:
        return out
    for q in reversed(queries):
        every = q.split(" ")[:WORDS_MAX]
        codes = [w for w in every if POSTCODE.fullmatch(w) and w in idx.postcodes]
        served = frozenset(u for c in codes for u in idx.postcodes[c]) if codes else None
        words = [w for w in every if w not in codes]
        if served is not None and words:
            out += [[Asked(s, served)] for s in doors(" ".join(words))]
        # The town last, then first; each cut a level, the longest street name before.
        for within in (served, None) if served is not None else (None,):
            for k in range(len(words) - 1, 0, -1):
                level = []
                for street, town, typing in (
                    (words[:k], words[k:], every[-1] == words[-1]),
                    (words[-k:], words[:-k], False),
                ):
                    names = doors(" ".join(street))
                    for whole, units in towns_named(idx, " ".join(town), typing):
                        if units := units if within is None else units & within:
                            level += [Asked(s, units, whole_town=whole) for s in names]
                out += [level] if level else []
    out += [[Asked(a.street, a.units, True, a.whole_town) for a in level] for level in out]
    return out


def telling(street: str) -> bool:
    """A word that tells a street among all of France's: not one of COMMON, nor three letters of
    one, being typed."""
    *words, last = WORD.findall(street)
    return any(w not in COMMON for w in words) or (
        len(last) >= 3 and not any(c.startswith(last) for c in COMMON)
    )


def streets_named(conn, idx: Index, ask: Asked) -> tuple[int, dict[tuple[str, str], tuple]]:
    """How many streets answer, and the first of them: (folded name, unit) -> (tier, start,
    length, name, metres, cameras). Tiers as `matched`'s, after the very name (-1); 3, its words
    apart."""
    words = WORD.findall(ask.street)
    if not words:
        return 0, {}
    found: dict[tuple[str, str], tuple] = {}

    def keep(name: Folded, code: str, metres: int, ids: list[str]) -> None:
        m = matched(name.folded, ask.street)
        if m is None and not ask.loose:
            return
        tier, start = m if m else (3, 0)
        if name.folded == ask.street:
            tier = -1
        had = found.get((name.folded, code))
        if had is None or had[4] < metres:
            found[name.folded, code] = (tier, start, len(ask.street) if m else 0, name, metres,
                                        ids or (had[5] if had else []))  # fmt: skip

    def begins(name: str) -> bool:
        have = name.split(" ")
        return all(w in have for w in words[:-1]) and any(h.startswith(words[-1]) for h in have)

    for name, code, ids in idx.places:
        if (ask.units is None or code in ask.units) and (
            ask.street in name.folded or (ask.loose and begins(name.folded))
        ):
            keep(name, code, 0, ids)
    mine, total = len(found), 0
    if ask.units is not None or telling(ask.street):
        terms = " & ".join(f"'{w}'" for w in words[:-1])
        rows = conn.execute(STREETS_SQL, {
            "terms": f"{terms} & '{words[-1]}':*" if terms else f"'{words[-1]}':*",
            "loose": ask.loose, "q": ask.street, "n": STREETS_READ,
            "units": None if ask.units is None else sorted(ask.units),
        }).fetchall()  # fmt: skip
        known = {k: v[5] for k, v in found.items()}
        for name, folded, code, _, _, metres, n in rows:
            total = n
            keep(Folded(name, folded), code, metres, known.get((folded, code), []))
    return max(total, mine, len(found) if total <= STREETS_READ else 0), found


def places_answer(conn, idx: Index, queries: list[str], alone: bool, gone: set[str],
                  limit: int) -> dict:  # fmt: skip
    """The streets that answer: name, commune, how many build cameras stand by it (0 too), where
    the map opens: the middle of its cameras, else of the street. A name two villages of a commune
    share is two streets, each with its own cameras."""
    total, best_ = 0, {}
    for level in readings(idx, queries, alone):
        for ask in level:
            n, found = streets_named(conn, idx, ask)
            total += n
            for key, row in found.items():
                rank = (not ask.whole_town, row[0])
                if key not in best_ or rank < best_[key][0]:
                    best_[key] = (rank, row)
        if best_:
            break
    hits = []
    for (folded, code), (rank, row) in best_.items():
        kept = [c for c in row[5] if c not in gone]
        if kept or row[4]:
            hits.append(((rank, -len(kept), -row[4], folded, code), row, code, kept))
        else:
            total -= 1  # known by its cameras alone, all of them gone
    hits.sort(key=lambda h: h[0])
    hits = hits[:limit]
    where: dict[tuple[str, str], list[tuple[int, int]]] = {}
    if hits:
        keys = [(row[3].folded, code) for _, row, code, _ in hits]
        for folded, code, x, y in conn.execute(
            SAME_STREETS_SQL, ([k[0] for k in keys], [k[1] for k in keys])
        ):
            where.setdefault((folded, code), []).append((x, y))
    rows = []
    for _, (_, start, length, name, _, _), code, kept in hits:
        spots = where.get((name.folded, code), [])
        near: list[list[str]] = [[] for _ in spots or [None]]
        for cam in kept:
            _, _, x, y, _ = idx.camera[cam]
            near[min(range(len(spots)), key=lambda i: math.dist(spots[i], (x, y)))
                 if spots else 0].append(cam)  # fmt: skip
        for i, cams in sorted(enumerate(near), key=lambda n: -len(n[1])):
            xs, ys = [idx.camera[c][2] for c in cams], [idx.camera[c][3] for c in cams]
            at = (sum(xs) / len(xs), sum(ys) / len(ys)) if cams else spots[i]
            rows.append({"name": name.text, "insee": code, "commune": idx.tabs.name(code),
                         "position": lonlat(at), "cameras": len(cams),
                         "match": name.span(start, length) if length else None})  # fmt: skip
    return {"total": max(total, len(rows[:limit])), "rows": rows[:limit]}


def search_answer(conn, idx: Index | None, q: str, limit: int) -> dict:
    out: dict[str, Any] = {"q": q} | {
        g: {"total": 0, "rows": []} for g in ("departements", "communes", "cameras", "places")
    }
    fq = fold_query(q)
    if len(fq) < 2 or idx is None:
        return out
    queries = spelled(fq)
    tabs = idx.tabs
    parents = tabs.tables.get("parents", {})
    filmed = tabs.index.get("communes", {})

    def rank(m: tuple, f: Folded, names: list[str], units: list[str], city: str | None) -> tuple:
        """Names found alike: the very name typed, then those with the most cameras (« toul »:
        Toulouse, « ren »: Rennes). A city's arrondissements come after the others until its own
        name is written (« par »: Paris once, not four times)."""
        late = city is not None and not any(city in q for q in names)
        cameras = sum(len(filmed.get(u, ())) for u in units)
        return m[0], f.folded not in names, late, -cameras, f.folded

    # The cameras the contributions touched, their state now; those gone.
    touched = {r[0] for r in conn.execute(TOUCHED_SQL)}
    states = {c: st for c, st in state.effective_many(conn, sorted(touched)).items()
              if not st["removed"]}  # fmt: skip
    gone = touched - set(states)
    # Départements, by number or by name.
    hits = []
    for dep, f in idx.deps:
        if fq == dep.lower():
            hits.append(((-1,), dep, f, None))
        elif m := best(f.folded, queries):
            key = rank(m, f, queries, idx.by_dep.get(dep, []), None)
            hits.append((key, dep, f, f.span(*m[1:])))
    hits.sort(key=lambda h: h[0])
    out["departements"] = {"total": len(hits), "rows": [{
        "dep": dep, "name": f.text, "match": span_,
        "cameras": standing(conn, tabs, idx.by_dep.get(dep, []), states, gone),
    } for _, dep, f, span_ in hits[:limit]]}  # fmt: skip
    # Communes, by name, by postal code or by both.
    served = by_postcode(idx, fq)

    def named(names: list[str], units: dict[str, str] | None = None) -> list[tuple]:
        """The communes so named, among `units` when given (whose postal code it is)."""
        return [((*rank(m, f, names, idx.children.get(code, [code]),
                        idx.cities.get(parents.get(code, ""))), code), code, f, f.span(*m[1:]))
                for code, f in idx.communes
                if (units is None or code in units) and (m := best(f.folded, names))]  # fmt: skip

    hits = [((-1, served[code], f.folded), code, f, None)
            for code, f in idx.communes if code in served] or named(queries)  # fmt: skip
    code, town = code_and_town(queries)
    if town and not hits:
        served = {u: c for c, us in idx.postcodes.items() if c.startswith(code) for u in us}
        hits = [h for h in named(town, served) if h[0][0] < 2]
    # The streets, with their commune only when nothing holds the whole query (« Saint-Denis » is
    # no street « saint » of Saint-Denis).
    alone = bool(out["departements"]["total"] or hits)
    out["places"] = places_answer(conn, idx, queries, alone, gone, limit)
    if POSTCODE.fullmatch(code) and not hits and not out["places"]["total"]:
        # Not this town's code: the town all the same.
        served, hits = {}, [h for h in named(town) if h[0][0] < 2]
    hits.sort(key=lambda h: h[0])
    out["communes"] = {"total": len(hits), "rows": [{
        "insee": code, "name": f.text, "dep": scoring.departement(code), "dep_name": None,
        "population": None, "postcode": served.get(code),
        "cameras": standing(conn, tabs, idx.children.get(code, [code]), states, gone),
        "parent": parents.get(code),
        "match": span_,
    } for _, code, f, span_ in hits[:limit]]}  # fmt: skip
    # Cameras: the build's drawn names, less the touched ones, and the touched ones' own.
    total, cands = 0, []
    for f, ids in idx.names:
        if fq not in f.folded:
            continue
        tier, start = matched(f.folded, fq)
        kept = [c for c in ids if c not in touched]
        total += len(kept)
        for cam in kept[:limit]:
            cands.append(((tier, f.folded, cam), cam, f, start, None))
    for cam, st in states.items():
        f = Folded.of(st["name"]["value"])
        if fq not in f.folded:
            continue
        tier, start = matched(f.folded, fq)
        total += 1
        cands.append(((tier, f.folded, cam), cam, f, start, st))
    top = ranked(cands, limit)
    where = scoring.communes(conn, tabs, [c[1] for c in top])
    rows = []
    for _, cam, f, start, st in top:
        kind, street, x, y, _ = idx.camera.get(cam, (None, None, None, None, None))
        if st is not None:
            kind, (x, y) = st["kind"], st["lines"]["position"]["value"]
        code = where.get(cam)
        rows.append({"camera": cam, "name": f.text, "kind": kind, "street": street,
                     "insee": code, "commune": tabs.name(code), "position": lonlat((x, y)),
                     "match": f.span(start, len(fq))})  # fmt: skip
    out["cameras"] = {"total": total, "rows": rows}
    return out


# --- routes --------------------------------------------------------------------------------


def install(api: ModuleType) -> None:
    """The areas' routes and the search on the API's app (lacarte.api.app calls this at its
    end)."""
    r = api.app

    def area_or_fail(conn, insee, dep) -> tuple[gametables.Tables, Area]:
        tabs = gametables.get(conn)
        area = resolve(index_of(conn, tabs), insee, dep)
        if area == 422:
            api.fail(422, "area")
        if area == 404:
            api.fail(404, "unknown_area")
        return tabs, area

    @r.get("/api/area/cameras")
    def area_cameras_route(
        request: Request,
        insee: Annotated[str | None, Query(max_length=5)] = None,
        dep: Annotated[str | None, Query(max_length=3)] = None,
        kind: Annotated[str | None, Query(max_length=32)] = None,
        sort: Annotated[str, Query(max_length=16)] = "recent",
        page: Annotated[int, Query(ge=0, le=100_000)] = 0,
    ):
        """A commune's or a département's cameras as their effective state says them: how
        many of each kind, a page of 8 (`sort` recent, rare or empty; `kind` filters the
        page), and « à faire ici » (to a signed-in reader, no « toujours là ? » on a camera
        she added). 404 an area the served tables do not know."""
        if sort not in SORTS:
            api.fail(422, "sort")
        who = api.visitor(request)  # before the connection: it takes one of its own
        reader = who.id if who else None
        with api.pool.connection() as conn:
            tabs, area = area_or_fail(conn, insee, dep)
            if kind is not None and kind not in tabs.tables.get("kinds", []):
                api.fail(422, "kind")
            return no_store(cameras_answer(conn, tabs, area, kind, sort, page, reader))

    @r.get("/api/area/history")
    def area_history_route(
        insee: Annotated[str | None, Query(max_length=5)] = None,
        dep: Annotated[str | None, Query(max_length=3)] = None,
        before: Annotated[str | None, Query(max_length=10)] = None,
    ):
        """An area's last changes, newest first, a signed author's alike grouped, the OSM
        facts by month; about 20 entries, a day never split; `next` the `before` of the
        next page. Days only; a pseudonym only when its author signs."""
        when = None
        if before is not None:
            try:
                when = date.fromisoformat(before) if DAY.fullmatch(before) else None
            except ValueError:
                when = None
            if when is None:
                api.fail(422, "before")
        with api.pool.connection() as conn:
            tabs, area = area_or_fail(conn, insee, dep)
            return no_store(history_answer(conn, tabs, area, when))

    @r.get("/api/search")
    def search_route(
        q: Annotated[str, Query(max_length=100)] = "",
        limit: Annotated[int, Query(ge=1, le=SEARCH_MAX)] = SEARCH_LIMIT,
    ):
        """Départements (also by number), communes (also by postal code), cameras (by their
        name now) and streets (« lieux », every one of the build's extract; also with their commune,
        before or after, by name or postal code)
        whose name starts with q, has a word starting with it, or holds it, accents and case
        aside, « st » for « saint »; `match` the span in the name, null when found by its
        number. Fewer than 2 characters: nothing."""
        with api.pool.connection() as conn:
            tabs = gametables.get(conn)
            idx = index_of(conn, tabs, cameras=True) if len(fold_query(q)) >= 2 else None
            return no_store(search_answer(conn, idx, q, limit))
