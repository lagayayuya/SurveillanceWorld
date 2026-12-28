"""A camera's effective state: the living layer over the tiles (Surveillance Go, spec
section 2, migration 028).

The tiles stay the base. A camera's effective state is the served build's row (or, for a
camera no build has, its published add) with every `published` contribution applied in
publication order (`published_seq`); undone, pending, rejected and withdrawn rows say
nothing. Legacy accepted rows (validated, applied, superseded) are the build's business: a
build already drew the applied ones, the others wait for the next build.

Six informations, each `{value, status, by}` — `status`: `surveyed` (observed: OSM tagged
it, a build applied an answer, or a published change says it), `assumed` (a default the
build guessed), `empty` (nothing), `offered` (the kind has none to ask: a multi-dome's
direction and tilt, a PTZ's; counted as surveyed); `by`: the published change that set it,
None for the build's. « Relevés » n/6 counts surveyed and offered.

The field the living layer draws is computed when a change is published, undone or
published again (store_field, in that action's transaction), kept in `live_fields`, and
never computed on read.

Routes (install(), as lacarte.api.registre's): GET /api/camera, GET /api/camera/history,
GET /api/live — for everyone, signed in or not; never a hidden camera (018), never an
author's name unless she chose to sign (024), never a uuid nor a time of day.
"""

import hashlib
import math
from collections import defaultdict
from dataclasses import astuple, replace
from functools import lru_cache
from types import ModuleType
from typing import Annotated

from fastapi import Depends, Query
from fastapi.responses import JSONResponse
from psycopg.types.json import Jsonb

from lacarte import direction, participation
from lacarte.api import auth, game, live, written
from lacarte.regions import CAMERA_ID
from lacarte_jeu import names, rules

LINES = ("position", "shape", "owner", "height", "direction", "tilt")
# The lines that change the drawn field.
GEOMETRY_LINES = ("position", "shape", "height", "direction", "tilt")
# The line a published contribution of a kind sets (a name, an add, a sighting and a
# deletion are not lines).
LINE_OF = {"move": "position", "shape": "shape", "operator": "owner", "height": "height",
           "direction": "direction", "tilt": "tilt"}  # fmt: skip
# Kinds whose publication, undo or restoration may change the drawn field (store_field).
GEOMETRY_KINDS = ("add", "move", "shape", "direction", "height", "tilt")
SURVEYED, ASSUMED, EMPTY, OFFERED = "surveyed", "assumed", "empty", "offered"
COUNTED = (SURVEYED, OFFERED)
HISTORY_MAX = 200
NO_ANSWER = ("unknown", "not_visible")


# Who films, in the tiles' code (lacarte.camerafilters.OP_CODE, which the API cannot import:
# it loads the build's heavy libraries; tests/test_lifecycle_api.py holds the two equal).
OP_CODE = {"public": "pub", "private_outdoor": "pro", "private_indoor": "pri", "unknown": "unk"}


def removal(kind: str, answer: str | None) -> bool:
    """A deletion signal (« toujours là ? non », or the explicit request: the same row, its
    payload says `request: remove`); published, the camera is removed."""
    return kind == "verify" and answer == "not_found"


def default_name(camera_id: str, kind: str = "unknown", n: int = 0) -> str:
    """A camera's name when nobody wrote one: the draw `n` of rules/names.yaml for its id
    and the creature of `kind` (fold's name_kind: never changed by a later correction)."""
    return names.camera_name(camera_id, kind, max(int(n or 0), 0)).text


# --- the effective state (pure) -------------------------------------------------------------


def line(value, status: str, by: str | None = None, **extra) -> dict:
    return {"value": value, "status": status, "by": by, **extra}


def build_lines(row: tuple) -> dict:
    """The six lines of a camera of the served build (`cameras`, BASE_SQL's row)."""
    (_, _, x, y, kind, kind_cert, op_class, op_name, height_m, height_cert, dirs, dir_cert,
     tilt, _) = row  # fmt: skip
    return {
        "position": line((x, y), SURVEYED),
        "shape": line(kind, EMPTY if kind == "unknown"
                      else ASSUMED if kind_cert == "default" else SURVEYED),
        "owner": line(op_class, EMPTY if op_class in (None, "unknown") else SURVEYED,
                      name=None if op_name and names.person_operator(op_name) else op_name),
        "height": line(height_m, ASSUMED if height_cert == "default" else SURVEYED),
        "direction": line(list(dirs or []), EMPTY if not dirs
                          else ASSUMED if dir_cert == "default" else SURVEYED),
        "tilt": line(tilt, EMPTY if tilt is None else SURVEYED),
    }  # fmt: skip


def added_lines(template: dict, x: float, y: float, add_uuid: str) -> dict:
    """The six lines of a camera no build has, from its published add: placed by it, the
    rest the add's default camera (meta.add_camera)."""
    kind, dirs, tilt = template["kind"], template["directions"], template["tilt_deg"]
    return {
        "position": line((x, y), SURVEYED, add_uuid),
        "shape": line(kind, EMPTY if kind == "unknown" else ASSUMED),
        "owner": line("unknown", EMPTY, name=None),
        "height": line(template["height_m"], ASSUMED),
        "direction": line(list(dirs or []), ASSUMED if dirs else EMPTY),
        "tilt": line(tilt, EMPTY if tilt is None else ASSUMED),
    }


def offered(ln: dict) -> dict:
    return {**ln, "status": OFFERED, "under": ln["status"]}


def asked(kind: str, name: str) -> bool:
    """Whether a camera of this kind is asked this line; one it is never asked is offered,
    counted (rules/game.yaml `offered`: the PTZ's height too, as
    lacarte_jeu.points.line_states has it). A shape not known yet offers no direction nor
    tilt: they wait for it (`undecided_kinds`)."""
    if name == "height":
        return kind not in participation.questions()["height"]["modify_excludes"]
    if name in ("direction", "tilt"):
        kinds = direction.kinds() if name == "direction" else participation.tilt_kinds()
        return kind in rules.game()["offered"]["undecided_kinds"] or kind in kinds
    return True


def fold(camera_id: str, lines: dict, changes: list[tuple], *, osm: bool, added: bool,
         osm_month: str | None = None) -> dict:  # fmt: skip
    """The effective state: `lines` (the base) with `changes` applied in publication order —
    (uuid, kind, answer, direction_deg, operator_name, dome_count, x, y, payload name)."""
    q = participation.questions()
    lines = {k: dict(v) for k, v in lines.items()}
    name = {"value": None, "by": None}
    removed = moved = None
    # The kind a drawn name's creature is: the build's (a tiles' camera), or the first shape
    # surveyed when the build's is unknown or the camera is added (« when a shape is
    # surveyed, a fantôme becomes what it is », rules/names.yaml creatures); a later
    # correction never renames the camera.
    base_kind, first_shape, draw = lines["shape"]["value"], None, 0
    for uid, kind, answer, deg, op_name, domes, x, y, given, *rest in changes:
        if kind == "add":
            draw = rest[0] if rest and rest[0] else 0
            if given:
                name = {"value": given, "by": uid}
        elif kind == "move":
            lines["position"] = line((x, y), SURVEYED, uid)
            moved = uid
        elif kind == "shape" and answer not in NO_ANSWER:
            lines["shape"] = line(q["shape"]["kinds"][answer], SURVEYED, uid,
                                  **({"dome_count": domes} if domes else {}))  # fmt: skip
            if first_shape is None and lines["shape"]["value"] != "unknown":
                first_shape = lines["shape"]["value"]
        elif kind == "direction" and deg is not None:
            lines["direction"] = line([float(deg)], SURVEYED, uid)
        elif kind == "operator" and answer not in NO_ANSWER:
            cls = q["operator"]["classes"][answer]["class"]
            lines["owner"] = line(cls, SURVEYED, uid, answer=answer, name=op_name)
        elif kind == "height" and answer not in NO_ANSWER:
            lines["height"] = line(float(q["height"]["classes"][answer]), SURVEYED, uid,
                                   **{"class": answer})  # fmt: skip
        elif kind == "tilt" and answer not in NO_ANSWER:
            lines["tilt"] = line(float(q["tilt"]["classes"][answer]), SURVEYED, uid,
                                 **{"class": answer})  # fmt: skip
        elif kind == "name":
            name = {"value": answer, "by": uid}
        elif removal(kind, answer):
            removed = uid
    if name["value"] is None:
        name_kind = (first_shape or base_kind) if added or base_kind == "unknown" else base_kind
        name["value"] = default_name(camera_id, name_kind, draw)
    final = lines["shape"]["value"]
    # `under`: what a line the kind is never asked is without it, and is again with a shape
    # that asks it.
    lines = {k: ln if asked(final, k) else offered(ln) for k, ln in lines.items()}
    changed = [k for k in GEOMETRY_LINES if lines[k]["by"] is not None]
    return {
        "camera": camera_id,
        "osm": osm,
        "added": added,
        "moved": moved is not None,
        "reshaped": any(k != "position" for k in changed),
        "removed": removed is not None,
        "removed_by": removed,
        "geometry": added or bool(changed),
        "lines": lines,
        "name": name,
        "kind": final,
        "surveyed": sum(lines[k]["status"] in COUNTED for k in LINES),
        "osm_month": osm_month,
    }


def answered_camera(
    cam: live.Camera,
    kind: str | None = None,
    bearing: float | None = None,
    height_m: float | None = None,
    tilt_deg: float | None = None,
) -> live.Camera:
    """The camera as answers make it, as `apply` would (app.modified_camera's rules, with
    values instead of answers): the bearing for a final kind under the direction rule, the
    tilt for a kind that takes one with a height at least estimated."""
    final = kind or cam.kind
    if final not in direction.kinds():
        bearing = None
    has_height = height_m is not None or cam.height_certainty != "default"
    if not (final in participation.tilt_kinds() and has_height):
        tilt_deg = None
    return live.answered(cam, kind, bearing, height_m, tilt_deg)


def public_value(name: str, ln: dict):
    """A line's value as the API says it: a position in longitude / latitude."""
    if name == "position":
        return list(live.to_lonlat(*ln["value"]))
    return ln["value"]


def public(st: dict, bands: dict | None = None) -> dict:
    """The state as GET /api/camera answers it (no uuid: `by` says whether a published
    change set the line, `changed`)."""
    lines = {}
    for k in LINES:
        ln = st["lines"][k]
        extra = {e: v for e, v in ln.items() if e not in ("value", "status", "by")}
        lines[k] = {"value": public_value(k, ln), "status": ln["status"],
                    "changed": ln["by"] is not None, **extra}  # fmt: skip
    return {
        "camera": st["camera"], "kind": st["kind"], "name": st["name"]["value"],
        "lines": lines, "surveyed": {"n": st["surveyed"], "of": len(LINES)},
        "added": st["added"], "moved": st["moved"], "reshaped": st["reshaped"],
        "removed": st["removed"], "osm": st["osm"],
        "bands": bands if st["geometry"] and not st["removed"] else None,
    }  # fmt: skip


# --- reading the database ------------------------------------------------------------------

BASE_SQL = (
    "SELECT camera_id, osm_type, ST_X(geom), ST_Y(geom), kind, kind_certainty,"
    " operator_class, operator_norm, height_m, height_certainty, directions,"
    " direction_certainty, tilt_deg, to_char(osm_timestamp, 'YYYY-MM')"
    " FROM cameras WHERE camera_id = ANY(%s)"
)
CHANGES_SQL = (
    "SELECT c.camera_id, c.uuid::text, c.kind, c.answer, c.direction_deg, c.operator_name,"
    f" c.dome_count, ST_X(c.geom), ST_Y(c.geom), {written.ADD_NAME}, (c.payload->>'name_draw')::int"
    " FROM contributions c WHERE c.camera_id = ANY(%s) AND c.status = 'published'"
    f" ORDER BY c.camera_id, {written.APPLIED}"
)


def name_in(row: tuple) -> str | None:
    """The written name a change bears (CHANGES_SQL's columns): a rename's, an add's own."""
    return row[2] if row[1] == "name" else row[8]


def unrefused(rows: list[tuple], texts: written.Written) -> list[tuple]:
    """The changes in force without the names the team refused on the camera
    (lacarte.api.written): a rename left out, an add without its own."""
    out = []
    for r in rows:
        if (text := name_in(r)) is None or not texts.refused(text):
            out.append(r)
        elif r[1] == "add":
            out.append((*r[:8], None, *r[9:]))
    return out


def effective_many(conn, camera_ids: list[str]) -> dict[str, dict]:
    """camera id -> effective state, for the cameras that exist: in the served build, or
    added and published; never a hidden one."""
    ids = sorted(set(camera_ids))
    if not ids:
        return {}
    hidden = {r[0] for r in conn.execute(
        "SELECT camera_id FROM hidden_cameras WHERE camera_id = ANY(%s)", (ids,))}  # fmt: skip
    changes: dict[str, list[tuple]] = defaultdict(list)
    for cam, *r in conn.execute(CHANGES_SQL, (ids,)):
        changes[cam].append(tuple(r))
    return made_of(conn, {c: changes.get(c, []) for c in ids if c not in hidden})


def made_of(conn, changes: dict[str, list[tuple]]) -> dict[str, dict]:
    """camera id -> its state with these changes (CHANGES_SQL's columns, in the order they
    apply), a name the team refused left out; none for a camera neither in the build nor
    added by one of them."""
    ids = sorted(changes)
    bases = {r[0]: r for r in conn.execute(BASE_SQL, (ids,))}
    texts = written.of_many(conn, [c for c, rs in changes.items() if any(map(name_in, rs))])
    template = None
    out = {}
    for cam in ids:
        rows = unrefused(changes[cam], texts[cam]) if cam in texts else changes[cam]
        if cam in bases:
            row = bases[cam]
            out[cam] = fold(cam, build_lines(row), rows, osm=row[1] is not None,
                            added=False, osm_month=row[13])  # fmt: skip
            continue
        add = next((r for r in rows if r[1] == "add"), None)
        if add is None:
            continue
        if template is None:
            template = live.add_template(conn)
            if template is None:
                continue
        out[cam] = fold(cam, added_lines(template, add[6], add[7], add[0]), rows, osm=False,
                        added=True)  # fmt: skip
    return out


def effective(conn, camera_id: str) -> dict | None:
    return effective_many(conn, [camera_id]).get(camera_id)


def effective_camera(conn, st: dict) -> live.Camera | None:
    """The live.Camera the effective state draws: the build's (or the add's default camera)
    moved and answered."""
    return effective_cameras(conn, [st]).get(st["camera"])


def effective_cameras(conn, states: list[dict]) -> dict[str, live.Camera]:
    """camera id -> effective_camera of each of these states, read together."""
    built = live.cameras(conn, [st["camera"] for st in states])
    template = None
    if any(st["camera"] not in built for st in states):
        template = live.add_template(conn)
    out = {}
    for st in states:
        cam, lines = built.get(st["camera"]), st["lines"]
        x, y = lines["position"]["value"]
        if cam is None:
            if template is None:
                continue
            cam = live.added(template, st["camera"], x, y)
        given = {k: ln["value"] for k, ln in lines.items() if ln["by"] is not None}
        bearing = given.get("direction")
        new = answered_camera(cam, given.get("shape"), bearing[0] if bearing else None,
                              given.get("height"), given.get("tilt"))  # fmt: skip
        if st["moved"]:
            new = replace(new, x=x, y=y, position_source="contribution")
        out[st["camera"]] = new
    return out


def field_bands(conn, cam: live.Camera) -> dict:
    polys = live.buildings_near(conn, cam.x, cam.y, live.fetch_radius(cam))
    return {"type": "FeatureCollection",
            "features": live.shown_bands(live.field(cam, cam.x, cam.y, polys))}  # fmt: skip


def drawn_from(build: str, cam: live.Camera) -> str:
    """What a field was computed from, told apart: the build (its buildings, its rules) and
    the camera as it stood and looked."""
    return hashlib.sha256(repr((build, astuple(cam))).encode()).hexdigest()[:16]


def store_field(conn, camera_id: str) -> None:
    store_fields(conn, [camera_id])


def store_fields(conn, camera_ids) -> None:
    """The living layer's fields of these cameras, as their effective state now draws them, kept
    in live_fields (in the caller's transaction). Called by every action that publishes, undoes
    or publishes again a GEOMETRY_KINDS row.

    Removed when the tiles' field is the right one (nothing published changes its geometry, or
    the camera is hidden). Left when the camera is off the map (removed, its add undone), where
    nothing reads it: a field takes 40 ms to compute, and an account's 400 adds undone, then
    put back, must not take half a minute. `of` (drawn_from) says what it was computed from:
    one that is still right is not computed again."""
    ids = sorted(set(camera_ids))
    if not ids:
        return
    states = effective_many(conn, ids)
    hidden = {c for (c,) in conn.execute(
        "SELECT camera_id FROM hidden_cameras WHERE camera_id = ANY(%s)", (ids,))}  # fmt: skip
    off = {c for c in ids if c not in hidden and (c not in states or states[c]["removed"])}
    cams = effective_cameras(conn, [st for c, st in sorted(states.items())
                                    if st["geometry"] and c not in off])  # fmt: skip
    conn.execute("DELETE FROM live_fields WHERE camera_id = ANY(%s)",
                 (sorted(set(ids) - off - set(cams)),))  # fmt: skip
    if not cams:
        return
    build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
    had = dict(conn.execute("SELECT camera_id, bands->>'of' FROM live_fields"
                            " WHERE camera_id = ANY(%s)", (sorted(cams),)).fetchall())  # fmt: skip
    for camera_id, cam in cams.items():
        of = drawn_from(build, cam)
        if had.get(camera_id) == of:
            continue
        conn.execute(
            "INSERT INTO live_fields (camera_id, bands) VALUES (%s, %s) ON CONFLICT (camera_id)"
            " DO UPDATE SET bands = EXCLUDED.bands, changed_on = current_date",
            (camera_id, Jsonb({**field_bands(conn, cam), "of": of})),
        )


def stored_bands(conn, camera_ids: list[str]) -> dict[str, dict]:
    return dict(conn.execute(
        "SELECT camera_id, bands - 'of' FROM live_fields WHERE camera_id = ANY(%s)",
        (sorted(set(camera_ids)),)).fetchall())  # fmt: skip


def prior(st: dict | None, kind: str) -> dict | None:
    """What a change of `kind` replaces in the effective state `st` (written at insert, the
    history's « avant »): {line, value, status}, a name's also whether it was `drawn`
    (nobody's writing: said for good); None for what replaces nothing (an add, a sighting, a
    deletion signal, an opinion)."""
    if st is None:
        return None
    if kind == "name":
        return {"line": "name", "value": st["name"]["value"], "status": None,
                "drawn": st["name"]["by"] is None}  # fmt: skip
    k = LINE_OF.get(kind)
    if k is None:
        return None
    ln = st["lines"][k]
    return {"line": k, "value": public_value(k, ln), "status": ln["status"]}


# --- the living layer ----------------------------------------------------------------------

LIVE_SQL = """
SELECT DISTINCT c.camera_id
FROM contributions c LEFT JOIN cameras k ON k.camera_id = c.camera_id
WHERE c.status = 'published'
  AND (c.kind IN ('add', 'move', 'shape', 'direction', 'height', 'tilt')
       OR (c.kind = 'verify' AND c.answer = 'not_found'))
  AND (c.geom && {env} OR k.geom && {env})
  AND c.camera_id NOT IN (SELECT camera_id FROM hidden_cameras)
ORDER BY 1
LIMIT %s
"""
ENVELOPE = "ST_Transform(ST_MakeEnvelope(%s, %s, %s, %s, 4326), 2154)"


# The deleted cameras (018) the tiles still draw, until the next build leaves them out.
DELETED_SQL = """
SELECT k.camera_id, ST_X(k.geom), ST_Y(k.geom), k.kind
FROM hidden_cameras h JOIN cameras k ON k.camera_id = h.camera_id
WHERE k.geom && {env}
ORDER BY 1
LIMIT %s
"""


def is_deleted(conn, camera_id: str) -> bool:
    """On the hidden list (018), of a camera there is: one of the build, or a published add."""
    return conn.execute(
        "SELECT EXISTS (SELECT FROM hidden_cameras WHERE camera_id = %(c)s) AND"
        " (EXISTS (SELECT FROM cameras WHERE camera_id = %(c)s) OR EXISTS (SELECT FROM"
        " contributions WHERE camera_id = %(c)s AND kind = 'add' AND status = 'published'))",
        {"c": camera_id}).fetchone()[0]  # fmt: skip


def live_features(
    conn, bbox: tuple[float, float, float, float], limit: int, points: bool = False
) -> list[dict]:
    """The cameras in `bbox` whose drawn appearance differs from the tiles': added (kind,
    position, name), moved (the new position, `from` the tiles'), reshaped (their pictogram
    or field), removed (deleted by the team too, of which nothing else is said); with who films
    (`o`, the tiles' code) and the stored field (`bands`) when it is drawn, unless `points` asks
    for the places alone (the map from afar, where no field is drawn). The client masks the
    tiles' feature by id and draws this one."""
    w, s, e, n = bbox
    ids = [r[0] for r in conn.execute(LIVE_SQL.format(env=ENVELOPE),
                                      (w, s, e, n, w, s, e, n, limit))]  # fmt: skip
    states = effective_many(conn, ids)
    bands = {} if points else stored_bands(
        conn, [c for c, st in states.items() if st["geometry"]])  # fmt: skip
    tiles = {r[0]: (r[1], r[2]) for r in conn.execute(
        "SELECT camera_id, ST_X(geom), ST_Y(geom) FROM cameras WHERE camera_id = ANY(%s)",
        (sorted(states),))}  # fmt: skip
    out = []
    for cam, st in sorted(states.items()):
        if not (st["added"] or st["moved"] or st["reshaped"] or st["removed"]):
            continue
        lon, lat = live.to_lonlat(*st["lines"]["position"]["value"])
        props = {"c": cam, "k": st["kind"], "added": st["added"], "moved": st["moved"],
                 "reshaped": st["reshaped"], "removed": st["removed"],
                 "name": st["name"]["value"],
                 # Who films, in the tiles' code (`o`): the map's filters place an added or
                 # changed camera as its published answers say, not as unknown.
                 "o": OP_CODE.get(st["lines"]["owner"]["value"] or "unknown", "unk")}  # fmt: skip
        if st["moved"] and cam in tiles:
            props["from"] = list(live.to_lonlat(*tiles[cam]))
        if not st["removed"] and cam in bands:
            props["bands"] = bands[cam]
        out.append({"type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": props})  # fmt: skip
    for cam, x, y, kind in conn.execute(DELETED_SQL.format(env=ENVELOPE), (w, s, e, n, limit)):
        out.append({"type": "Feature",
                    "geometry": {"type": "Point", "coordinates": list(live.to_lonlat(x, y))},
                    "properties": {"c": cam, "k": kind, "added": False, "moved": False,
                                   "reshaped": False, "removed": True, "name": None,
                                   "o": "unk"}})  # fmt: skip
    return out


# --- the history ---------------------------------------------------------------------------

# What a change is, in the board's words (the web says them in French), as /api/history's
# HISTORY_WHAT and: a name, a removal.
WHAT = {"move": "moved", "add": "added", "name": "named", "shape": "shape",
        "direction": "direction", "operator": "operator", "height": "height",
        "tilt": "tilt"}  # fmt: skip
# The author's pseudonym, only when she chose to sign (migration 024) and her account is a
# claimed one in use; else NULL, « anonyme ».
WHO = f"CASE WHEN a.history_pseudonym AND NOT a.disabled AND {auth.CLAIMED} THEN a.pseudonym END"
HISTORY_SQL = f"""
SELECT c.uuid::text, c.kind, c.answer, c.direction_deg, c.operator_name, c.dome_count,
       c.status, c.prior, coalesce(c.published_on, c.day), c.published_seq,
       c.decision_seq, c.decided_on, c.on_site IS TRUE, {WHO},
       coalesce({auth.PUBLIC}, false),
       coalesce(c.author_id::text, 'gone:' || c.uuid::text), {written.ADD_NAME}, c.payload ? 'name',
       c.payload ? 'held', ST_X(c.geom), ST_Y(c.geom), c.received_on IS NOT NULL,
       coalesce(c.payload->>'request' = 'remove', false)
FROM contributions c LEFT JOIN accounts a ON a.id = c.author_id
WHERE c.camera_id = %s
  AND NOT coalesce(a.test, false)
  AND c.kind NOT IN ('agree', 'disagree')
  AND NOT (c.kind = 'verify' AND coalesce(c.answer, '') NOT IN ('present', 'not_found'))
  AND coalesce(c.answer, '') NOT IN ('unknown', 'not_visible')
  AND (c.status IN ('published', 'undone', 'validated', 'applied', 'superseded')
       OR (c.status = 'rejected' AND c.kind = 'verify' AND c.answer = 'not_found'))
  -- A name held for the team (migration 029), never in force: in no history (once kept,
  -- restored, an ordinary name).
  AND NOT (c.kind = 'name' AND c.payload ? 'team')  -- nobody's name: its add's entry says it
  -- What a merge brought here and took back with it (migration 031): said on its own camera.
  AND (c.merged_from IS NULL OR c.undone_why IS DISTINCT FROM 'merge')
  AND NOT (c.kind = 'name' AND c.status = 'undone' AND c.payload ? 'held'
           AND NOT EXISTS (SELECT FROM contribution_events e WHERE e.uuid = c.uuid
                           AND e.action = 'restore'))
"""
EVENTS_SQL = """
SELECT e.uuid::text, e.seq, e.day, e.action, e.by_team
FROM contribution_events e JOIN contributions c ON c.uuid = e.uuid
WHERE c.camera_id = %s
  -- Put back to decide, by no one (lacarte.api.lifecycle.wait): the team's own business.
  AND NOT (e.action = 'undo' AND NOT e.by_team AND e.why = 'alert')
ORDER BY e.seq
"""


def signature(who: str | None, public: bool = False) -> dict:
    """Who made a change, for a history: `by`, and `profile` when she signs and her profile is
    public (the page's link to it). Of a private one nothing, not even a « false »: neither
    the history nor /api/profile tells a private profile from none."""
    return {"by": who, "profile": True} if who and public else {"by": who}


@lru_cache(maxsize=4096)
def drawn_names(camera_id: str) -> frozenset[str]:
    """The names the draw gives a camera whatever its kind: for a « avant » written before
    it said `drawn` (2026-12-23)."""
    kinds = {"unknown", *rules.game()["rarity"]["kinds"]["values"]}
    return frozenset(default_name(camera_id, k) for k in kinds)


class Names:
    """Which names of a camera its public history may write: the drawn ones, and a written
    one only while a row of that text stands and the team did not refuse it here
    (lacarte.api.written). A name undone, by the team or its author, or never kept is written
    nowhere in public: neither as a value, nor as the « avant » of a later change, nor with
    its add (DECISIONS 2026-12-23)."""

    def __init__(self, camera_id: str, texts: written.Written) -> None:
        self.camera, self.shown = camera_id, texts.shown

    def says(self, text: str | None) -> bool:
        return text in self.shown or text in drawn_names(self.camera)

    def value(self, text) -> dict:
        """An entry's `value`, or its absence said (`withdrawn`: « nom retiré »)."""
        return {"value": text} if self.says(text) else {"value": None, "withdrawn": True}

    def prior(self, before: dict | None) -> dict:
        text = (before or {}).get("value")
        if text is None or (before or {}).get("drawn") or self.says(text):
            return {"prior": text}
        return {"prior": None, "prior_withdrawn": True}


def told(events: list[tuple], held: set[str]) -> list[tuple]:
    """The undos and « rétablir » a public history tells: those that changed what stands. Not
    the team's putting back to decide of what is undone already (lifecycle.wait), nor its
    refusal then. `events`: (uuid, seq, day, action, by_team) in order; `held`: the names
    received held, undone from the start."""
    out, stands = [], {}
    for e in events:
        uid, action = e[0], e[3]
        now = action == "restore"
        if stands.get(uid, uid not in held) != now:
            stands[uid] = now
            out.append(e)
    return out


def change_value(kind, answer, deg, op_name, x, y) -> tuple[str | None, object]:
    """(line, value) a change says, as the state says it."""
    q = participation.questions()
    if kind == "move" or kind == "add":
        return "position", list(live.to_lonlat(x, y))
    if kind == "shape":
        return "shape", q["shape"]["kinds"][answer]
    if kind == "direction":
        return "direction", [float(deg)]
    if kind == "operator":
        return "owner", {"class": q["operator"]["classes"][answer]["class"], "answer": answer,
                         "name": op_name}  # fmt: skip
    if kind == "height":
        return "height", float(q["height"]["classes"][answer])
    if kind == "tilt":
        return "tilt", float(q["tilt"]["classes"][answer])
    if kind == "name":
        return "name", answer
    return None, None


def history(conn, camera_id: str) -> dict:
    """A camera's history, newest first: one entry per published, undone or accepted change
    (`what`, `line`, `prior` → `value`, whether what it replaced was surveyed or only
    assumed (`prior_status`), the day, made on site, who: the pseudonym only when its author
    signs, else null, « anonyme »; `profile` with it: signature), one per undo and per
    « rétablir » (`undone`, `restored`: by the team or by its author, never a deletion of the
    entry it undoes), one per deletion the team refused (`kept`; `request` on what was asked for
    as wrong or a duplicate, and not said gone; who asked is named only while it stands); the
    build's OSM fact closes it
    (`osm`, the month of the element's last OSM edit). And the participants: signed pseudonyms,
    those of them whose profile is public (`profiles`), how many anonymous, whether OSM is one. A
    written name undone keeps its entry without its text (`withdrawn`, `prior_withdrawn`: Names).
    Never a uuid, a time of day nor a reviewer's name."""
    rows = conn.execute(HISTORY_SQL, (camera_id,)).fetchall()
    events = conn.execute(EVENTS_SQL, (camera_id,)).fetchall()
    texts = Names(camera_id, written.of(conn, camera_id))
    what_of: dict[str, tuple] = {}
    entries: list[tuple] = []
    signed, profiles, anonymous, held = set(), set(), set(), set()
    for (uid, kind, answer, deg, op_name, _domes, status, prior_, day, pub_seq, dec_seq,
         decided_on, on_site, who, public, author_key, given, named, was_held, x, y,
         recent, request) in rows:  # fmt: skip
        # « fausse ou en double » is not « disparue »: said apart.
        worded = {"request": True} if request else {}
        if status == "rejected":
            if recent and decided_on is not None:
                entries.append(((decided_on, 0, dec_seq or 0),
                                {"what": "kept", "day": decided_on.isoformat(),
                                 "by_team": True, **worded}))  # fmt: skip
            continue
        if was_held:
            held.add(uid)
        what = "removed" if removal(kind, answer) else "seen" if kind == "verify" else WHAT[kind]
        ln, value = change_value(kind, answer, deg, op_name, x, y)
        said = {"value": value}
        if kind == "add" and named:
            own = given if given and texts.says(given) else None
            said = ({"value": {"position": value, "name": own}} if own
                    else {"value": value, "withdrawn": True})  # fmt: skip
        elif kind == "name":
            said = texts.value(answer)
        before = texts.prior(prior_) if kind == "name" else {"prior": (prior_ or {}).get("value")}
        # A deletion asked for and given up is told without a name, as a refused one: the camera
        # may have come back after someone asked to take it off (lacarte.api.hidden).
        if what == "removed" and status == "undone":
            who = None
        by = signature(who, public)
        what_of[uid] = (what, ln, said | worded, by)
        if who:
            signed.add(who)
            if public:
                profiles.add(who)
        else:
            anonymous.add(author_key)
        entries.append(((day, 0, pub_seq or dec_seq or 0), {
            "what": what, "line": ln, **before,
            "prior_status": (prior_ or {}).get("status"), **said, **worded,
            "day": day.isoformat(), "on_site": on_site, **by,
            "status": status if status in ("published", "undone") else "accepted",
        }))  # fmt: skip
    for uid, seq, day, action, by_team in told(events, held):
        if uid not in what_of:
            continue
        what, ln, said, author = what_of[uid]
        entries.append(((day, 1, seq), {
            "what": "undone" if action == "undo" else "restored", "of": what, "line": ln,
            **said, "day": day.isoformat(), "by_team": by_team,
            **(signature(None) if by_team else author),
        }))  # fmt: skip
    entries.sort(key=lambda e: e[0], reverse=True)
    out = [e for _, e in entries[:HISTORY_MAX]]
    osm = conn.execute(
        "SELECT to_char(osm_timestamp, 'YYYY-MM'), osm_type IS NOT NULL,"
        " coalesce(osm_version, 1) > 1 FROM cameras"
        " WHERE camera_id = %s", (camera_id,)).fetchone()  # fmt: skip
    if osm and osm[1]:
        # The month is the element's last edit: an addition only while it has one version.
        out.append({"what": "osm", "month": osm[0], "edited": osm[2]})
    return {"history": out,
            "participants": {"signed": sorted(signed), "profiles": sorted(profiles),
                             "anonymous": len(anonymous), "osm": bool(osm and osm[1])}}  # fmt: skip


# --- routes --------------------------------------------------------------------------------


def bbox_of(raw: str, max_deg2: float) -> tuple[float, float, float, float] | None:
    try:
        w, s, e, n = (float(v) for v in raw.split(","))
    except ValueError:
        return None
    if not all(map(math.isfinite, (w, s, e, n))) or not (w < e and s < n):
        return None
    return (w, s, e, n) if (e - w) * (n - s) <= max_deg2 else None


def install(api: ModuleType) -> None:
    """The living layer's routes on the API's app (lacarte.api.app calls this at its end),
    with its pool, guards and bounds (as /api/proposals: BBOX_MAX_DEG2, BBOX_MAX_FEATURES)."""
    r = api.app

    def known(camera: str) -> str:
        if not CAMERA_ID.fullmatch(camera):
            api.fail(422, "camera")
        return camera

    @r.get("/api/camera")
    def camera_state(camera: Annotated[str, Query(max_length=32)],
                     who: Annotated[object, Depends(api.visitor)]):  # fmt: skip
        """A camera's effective state (lines, relevés, name, the stored field when it
        differs from the tiles'), what the game adds for its reader, and its history. 404
        unknown, 410 removed (or deleted by the team). `no-store`: a signature choice takes
        effect at once."""
        known(camera)
        with api.pool.connection() as conn:
            st = effective(conn, camera)
            if st is None and not is_deleted(conn, camera):
                api.fail(404, "unknown_camera")
            if st is None or st["removed"]:
                return JSONResponse({"error": "removed", "camera": camera}, status_code=410,
                                    headers={"Cache-Control": "no-store"})  # fmt: skip
            bands = stored_bands(conn, [camera]).get(camera)
            body = {**public(st, bands), **game.camera_extras(conn, camera, st, who),
                    **history(conn, camera)}  # fmt: skip
        return JSONResponse(body, headers={"Cache-Control": "no-store"})

    @r.get("/api/camera/history")
    def camera_history(camera: Annotated[str, Query(max_length=32)]):
        """The history alone (also for a removed camera); empty for a hidden one."""
        known(camera)
        with api.pool.connection() as conn:
            hidden = conn.execute("SELECT EXISTS (SELECT FROM hidden_cameras WHERE"
                                  " camera_id = %s)", (camera,)).fetchone()[0]  # fmt: skip
            body = ({"history": [], "participants": {"signed": [], "profiles": [], "anonymous": 0,
                                     "osm": False}}
                    if hidden else history(conn, camera))  # fmt: skip
        return JSONResponse({"camera": camera, **body}, headers={"Cache-Control": "no-store"})

    @r.get("/api/live")
    def living_layer(bbox: Annotated[str, Query(max_length=100)], points: bool = False):
        """The living layer in a view (the map from the proposals' zoom): a FeatureCollection
        of the cameras whose drawn appearance differs from the tiles'; `points`: without their
        fields (from the zoom where a camera is a dot)."""
        box = bbox_of(bbox, api.BBOX_MAX_DEG2)
        if box is None:
            api.fail(422, "bbox")
        with api.pool.connection() as conn:
            features = live_features(conn, box, api.BBOX_MAX_FEATURES, points)
        return JSONResponse({"type": "FeatureCollection", "features": features},
                            headers={"Cache-Control": "no-store"})  # fmt: skip
