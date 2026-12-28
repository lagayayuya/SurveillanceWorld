"""What a browser keeps of a commune's cameras, to open their sheets without network
(web/src/offline/): GET /api/area/kept, every sheet at once, as anyone not signed in reads it.

Asked without a session and answered the same to everybody: no right, no point paid or waiting,
no « vous » in it. Nor any pseudonym: a history signed today can be anonymous tomorrow (its
author's choice, « takes effect at once »: GET /api/camera is `no-store`), which a copy kept for
weeks on other people's phones would not follow. The history stays with the network; of it, only
the month of the element's last edit in OpenStreetMap."""

from __future__ import annotations

from types import ModuleType
from typing import Annotated

from fastapi import Query, Response
from fastapi.responses import JSONResponse

from lacarte.api import areas, asked, game, gametables, state
from lacarte_jeu import points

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


def install(api: ModuleType) -> None:
    """The route on the API's app (lacarte.api.app calls this at its end)."""
    r = api.app

    @r.get("/api/area/kept")
    def area_kept_route(insee: Annotated[str, Query(max_length=5)]) -> Response:
        """The sheets of a commune's cameras and its panel's list, to be kept on a device. 404 a
        commune the served tables do not know."""
        with api.pool.connection() as conn:
            tabs = gametables.get(conn)
            area = areas.resolve(areas.index_of(conn, tabs), insee, None)
            if area == 422:
                api.fail(422, "area")
            if area == 404:
                api.fail(404, "unknown_area")
            return JSONResponse(kept_answer(conn, tabs, area),
                                headers={"Cache-Control": "no-store"})  # fmt: skip
