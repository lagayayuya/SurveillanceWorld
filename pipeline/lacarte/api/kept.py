"""What a browser keeps of a commune's cameras, to open their sheets without network
(web/src/offline/): GET /api/area/kept, every sheet at once, as anyone not signed in reads it.

Asked without a session and answered the same to everybody: no right, no point paid or waiting,
no « vous » in it. Nor any pseudonym: a history signed today can be anonymous tomorrow (its
author's choice, « takes effect at once »: GET /api/camera is `no-store`), which a copy kept for
weeks on other people's phones would not follow. The history stays with the network; of it, only
the month of the element's last edit in OpenStreetMap.

A copy outlives what it copies: at each visit with network the device asks which of these cameras
are still on the map (GET /api/area/shown), and reads no longer those that are not; and the names
people wrote that are in force, all others being drawn. Told of the cameras that are there, never
of one that left: neither that it did, nor how, nor why (lacarte.api.hidden, « outside the team
nothing tells one way of leaving from another »); nor of a name that is no longer: a camera whose
name was refused is as one nobody named (lacarte.api.written)."""

from __future__ import annotations

import gzip
import hashlib
import json
import re
from types import ModuleType
from typing import Annotated

from fastapi import Query, Request, Response
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from lacarte import participation
from lacarte.api import areas, asked, game, gametables, hidden, state, written
from lacarte.api.registre import Slots
from lacarte_jeu import points

LIMITS = participation.rules()["limits"]["kept"]
# Whose turn it is to have a commune worked out: one at a time, the others wait holding nothing.
turns = Slots(LIMITS["concurrent"], LIMITS["waiting"], float(LIMITS["wait_s"]))

OSM_SQL = """
SELECT camera_id, to_char(osm_timestamp, 'YYYY-MM'), coalesce(osm_version, 1) > 1 FROM cameras
WHERE camera_id = ANY(%s) AND osm_type IS NOT NULL
"""


def sheets(conn, tabs, area: areas.Area) -> dict[str, dict]:
    """camera id -> its sheet, as GET /api/camera answers it to nobody in particular
    (state.public and game.camera_extras, camera by camera there), its history left out."""
    where = areas.area_cameras(conn, tabs, area.units)
    states = {c: st for c, st in state.effective_many(conn, sorted(where)).items()
              if not st["removed"]}  # fmt: skip
    ids = sorted(states)
    bands = state.stored_bands(conn, [c for c in ids if states[c]["geometry"]])
    recent = asked.recent(conn, ids)
    osm = {c: (month, edited) for c, month, edited in conn.execute(OSM_SQL, (ids,))}
    out = {}
    for cam in ids:
        st = states[cam]
        step = game.step_of(tabs, st, where[cam])
        lines = points.line_states(game.kind_of(st), game.known(st))
        history = []
        if cam in osm:
            history = [{"what": "osm", "month": osm[cam][0], "edited": osm[cam][1]}]
        out[cam] = {
            **state.public(st, bands.get(cam)),
            "rarity": game.rarity_answer(step),
            "commune": game.place_answer(tabs, where[cam]),
            "points": points.sheet_points(lines, step or game.COMMON),
            "paid": [], "rights": None, "pending_points": None, "asked": [],
            # « vous la voyez aussi ? » depends on the day and on who reads: with the network.
            "still": None if cam in recent else "still",
            "history": history,
            "participants": {"signed": [], "profiles": [], "anonymous": 0, "osm": cam in osm},
        }  # fmt: skip
    return out


def kept_answer(conn, tabs, area: areas.Area) -> dict:
    cameras = sheets(conn, tabs, area)
    return {
        "area": area.answer(),
        "build_id": tabs.tables.get("build_id"),
        # The panel's list, whole (GET /api/area/cameras gives it by 8).
        "list": areas.cameras_answer(conn, tabs, area, None, "recent", 0, per_page=len(cameras)),
        "cameras": cameras,
    }


# In a box: the build's cameras, and those a published change put there.
IN_BOX_SQL = f"""
SELECT k.camera_id FROM cameras k WHERE k.geom && {state.ENVELOPE}
UNION SELECT c.camera_id FROM contributions c
WHERE c.status = 'published' AND c.kind IN ('add', 'move') AND c.geom && {state.ENVELOPE}
"""
ON_MAP_SQL = f"SELECT c FROM unnest(%s::text[]) c WHERE {hidden.ON_MAP.format(c='c')} ORDER BY 1"
MARK = 8  # hex digits
KNOWN = re.compile(rf"[0-9a-fn]:[0-9a-f]{{{MARK}}}(,[0-9a-fn]:[0-9a-f]{{{MARK}}})*")
NAMED_SQL = f"""
SELECT DISTINCT c.camera_id FROM contributions c
WHERE c.camera_id = ANY(%s) AND c.status = 'published' AND {written.BEARS}
"""


def mark(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:MARK]


def names_of(conn, ids: list[str]) -> dict[str, list[str]]:
    """camera id -> [its name, the one drawn for it], of those that bear a written one."""
    named = [c for (c,) in conn.execute(NAMED_SQL, (ids,))]
    states = state.effective_many(conn, named)
    names = {c: [st["name"]["value"], st["name"]["drawn"]] for c, st in sorted(states.items())}
    return {c: pair for c, pair in names.items() if pair[0] != pair[1]}


def shown_answer(conn, tabs, area: areas.Area | None, box: tuple, known: dict[str, str]) -> dict:
    """The cameras on the map now, in `box` (the tiles kept draw them) or in `area` (the sheets
    kept), in parts by the last sign of their id: each part's mark, and the ids of those whose
    mark is not `known`. A camera added or gone changes one part of ten or sixteen: Paris is
    then said in a few KB, and in a few hundred bytes when nothing changed. `names`, whole, those
    people wrote (names_of), under one mark, `named` (« n » in `known`)."""
    ids = {c for (c,) in conn.execute(IN_BOX_SQL, (*box, *box))}
    if area:
        ids |= areas.area_cameras(conn, tabs, area.units).keys()
    parts: dict[str, list[str]] = {}
    for (cam,) in conn.execute(ON_MAP_SQL, (sorted(ids),)):
        parts.setdefault(cam[-1], []).append(cam)
    marks = {k: mark(" ".join(cams)) for k, cams in sorted(parts.items())}
    names = names_of(conn, sorted(c for cams in parts.values() for c in cams))
    named = mark(json.dumps(names, ensure_ascii=False))
    return {
        "marks": marks,
        "cameras": {k: parts[k] for k in marks if known.get(k) != marks[k]},
        "named": named,
        **({"names": names} if known.get("n") != named else {}),
    }


def packed(request: Request, body: dict) -> Response:
    """`body` in JSON, compressed where the reader takes it: nothing before the API does it."""
    raw = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode()
    headers = {"Cache-Control": "no-store", "Vary": "Accept-Encoding"}
    if len(raw) > 1000 and "gzip" in request.headers.get("accept-encoding", ""):
        raw = gzip.compress(raw, 5, mtime=0)
        headers["Content-Encoding"] = "gzip"
    return Response(raw, media_type="application/json", headers=headers)


def install(api: ModuleType) -> None:
    """The routes on the API's app (lacarte.api.app calls this at its end)."""
    r = api.app

    @r.get("/api/area/shown")
    def area_shown_route(
        request: Request,
        insee: Annotated[str, Query(max_length=5)],
        bbox: Annotated[str, Query(max_length=100)],
        known: Annotated[str, Query(max_length=300)] = "",
    ) -> Response:
        """Which cameras a kept commune's copy may still show: `marks`, a mark for each part of
        them, and `cameras`, the parts whose mark is not in `known` (« 0:1a2b3c4d,1:… »);
        `named` and `names`, the same of their written names (« n:… »). A commune the served
        tables do not know (merged since): those of the box."""
        box = state.bbox_of(bbox, api.BBOX_MAX_DEG2)
        if box is None:
            api.fail(422, "bbox")
        with api.pool.connection() as conn:
            tabs = gametables.get(conn)
            area = areas.resolve(areas.index_of(conn, tabs), insee, None)
            if area == 422:
                api.fail(422, "area")
            marks = dict(p.split(":") for p in known.split(",")) if KNOWN.fullmatch(known) else {}
            body = shown_answer(conn, tabs, None if area == 404 else area, box, marks)
        return packed(request, body)

    def worked_out(request: Request, insee: str) -> Response:
        with api.pool.connection() as conn:
            tabs = gametables.get(conn)
            area = areas.resolve(areas.index_of(conn, tabs), insee, None)
            if area == 422:
                api.fail(422, "area")
            if area == 404:
                api.fail(404, "unknown_area")
            body = kept_answer(conn, tabs, area)
        return packed(request, body)

    @r.get("/api/area/kept")
    async def area_kept_route(
        request: Request, insee: Annotated[str, Query(max_length=5)]
    ) -> Response:
        """The sheets of a commune's cameras and its panel's list, to be kept on a device. 404 a
        commune the served tables do not know. 503 busy: too many are asked for at once."""
        if not await turns.enter():
            wait = {"Cache-Control": "no-store", "Retry-After": str(LIMITS["retry_after_s"])}
            return JSONResponse({"error": "busy"}, status_code=503, headers=wait)
        try:
            return await run_in_threadpool(worked_out, request, insee)
        finally:
            turns.leave()
