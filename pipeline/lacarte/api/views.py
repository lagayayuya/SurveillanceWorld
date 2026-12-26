"""A camera as the team page draws it: where it stands, what it looks like, what it films —
the public map's own field — now, or as it was before and after some changes, or as one side
of a disagreement would have it.

A state is folded from the changes one asks for (states()), not only those in force: an undone
add, a removed or a hidden camera are drawn too. Its field is the one the map draws
(lacarte.api.state.field_bands: the batch's own computation at the served position), computed
here and kept: a sheet opened twice, or two sides that film the same, computes it once.
Nothing here changes a row."""

from __future__ import annotations

import json
import threading
from collections import OrderedDict, defaultdict
from dataclasses import astuple

from lacarte.api import live, state, written

KEPT = 400  # fields kept in memory, as text: 30 kB each at most
_fields: OrderedDict[tuple, str] = OrderedDict()
_lock = threading.Lock()

ROWS_SQL = (
    "SELECT c.camera_id, c.uuid::text, c.kind, c.answer, c.direction_deg, c.operator_name,"
    f" c.dome_count, ST_X(c.geom), ST_Y(c.geom), {written.ADD_NAME},"
    " (c.payload->>'name_draw')::int,"
    " coalesce(c.published_seq, 0), c.status FROM contributions c WHERE c.camera_id = ANY(%s)"
    " AND (c.status = 'published' OR c.uuid = ANY(%s::uuid[]))"
    f" ORDER BY c.camera_id, {written.APPLIED}"
)


def states(conn, asked: dict[str, dict]) -> dict:
    """key -> a camera's state, for each asked {camera, with: changes counted whatever their
    status, without: changes left out, before: only what was published before this number
    (`with` apart), take: changes of the camera `from` it would have too, last}; None for a
    camera that is not there then."""
    extra = sorted({u for a in asked.values() for u in a.get("with", ())})
    rows = defaultdict(list)
    cameras = {a[k] for a in asked.values() for k in ("camera", "from") if k in a}
    for cam, *r in conn.execute(ROWS_SQL, (sorted(cameras), extra)):
        rows[cam].append(tuple(r))
    out = {}
    for key, a in asked.items():
        plus, minus = set(a.get("with", ())), set(a.get("without", ()))
        until = a.get("before")
        kept = [
            r[:10]
            for r in rows[a["camera"]]
            if r[0] in plus
            or (r[11] == "published" and r[0] not in minus and (until is None or r[10] < until))
        ]
        if a.get("take"):
            kept += [r[:10] for r in rows[a["from"]] if r[0] in set(a["take"])]
        out[key] = state.made_of(conn, {a["camera"]: kept}).get(a["camera"])
    return out


def field(conn, st: dict) -> dict | None:
    """What the camera films in this state, as the map draws it: a FeatureCollection of its
    bands (`lv` 1 to 3, `b`, `r` metres), empty for an indoor one."""
    cam = state.effective_camera(conn, st)
    if cam is None:
        return None
    build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
    # All that draws it, but which camera it is.
    key = (build, repr(astuple(cam)[5:]), cam.osm_type is None)
    with _lock:
        if key in _fields:
            _fields.move_to_end(key)
            return json.loads(_fields[key])
    bands = state.field_bands(conn, cam)
    with _lock:
        _fields[key] = json.dumps(bands)
        while len(_fields) > KEPT:
            _fields.popitem(last=False)
    return bands


def forget() -> None:
    with _lock:
        _fields.clear()


def flags(conn, camera_ids) -> dict[str, dict]:
    """What a state does not say: hidden from the map (018), indoor (nothing is drawn)."""
    ids = sorted(set(camera_ids))
    hidden = {c for (c,) in conn.execute(
        "SELECT camera_id FROM hidden_cameras WHERE camera_id = ANY(%s)", (ids,))}  # fmt: skip
    indoor = {c for (c,) in conn.execute(
        "SELECT camera_id FROM cameras WHERE indoor AND camera_id = ANY(%s)", (ids,))}  # fmt: skip
    return {c: {"hidden": c in hidden, "indoor": c in indoor} for c in ids}


def view(conn, st: dict | None, *, drawn: bool = True) -> dict | None:
    """A state as the page draws it: `at` [lon, lat], `kind`, `name`, the six `lines` (value,
    status, `changed`: said by a change here and not by the base), `surveyed` {n, of}, and its
    field: `bands`, or null and why not in `no_field` (indoor, removed)."""
    if st is None:
        return None
    flag = flags(conn, [st["camera"]])[st["camera"]]
    p = state.public(st)
    out = {k: p[k] for k in ("camera", "name", "kind", "lines", "surveyed", "added", "moved",
                             "removed", "osm")}  # fmt: skip
    out |= {"at": list(live.to_lonlat(*st["lines"]["position"]["value"])),
            "osm_month": st["osm_month"], **flag}  # fmt: skip
    if drawn:
        why = "removed" if st["removed"] else "indoor" if flag["indoor"] else None
        out |= {"bands": None if why else field(conn, st), "no_field": why}
    return out
