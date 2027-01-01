"""A camera's page and its picture, for a link shown in a message (GET /camera/<id>, GET
/camera/<id>/image.png; board 2.35): the map's own page with that camera's title, words and
picture in its head.

The same for everyone: no account, no cookie, nothing read of who asks. It says what the camera's
sheet says to a stranger, from the same functions (lacarte.api.state): its name (never one held for
the team or refused), its place, its shape, its owner's class (never an operator's name), its height
when surveyed, how far it detects in the standard estimate, and who added it only when that person
signs. Nothing read here tells a private account, a held name or a request to take the camera off
the map: there is nothing to guess from an answer nor from the time it takes. No engine lists
it (`noindex`, in the page and in the header). Off the map: 410, as GET /api/camera, with the map's
page and no word of the camera.

The page and the streets are the served release's (SITE_ROOT, written by deploy/site_env.sh), read
again when it changes. The service writes nowhere: a bounded number of pictures is kept in memory,
under what each one says, so a change of the camera draws it again. AT_ONCE requests are worked
on at a time (each holds a database connection and may draw), QUEUE more wait at most WAIT_S; past
that the answer is 503 with Retry-After (the page: the map's own, saying nothing of the camera), and
the rest of the API keeps its threads.
"""

from __future__ import annotations

import hashlib
import json
import logging
import os
import threading
from collections import OrderedDict
from contextlib import contextmanager
from pathlib import Path
from types import ModuleType

from fastapi import Request
from fastapi.responses import HTMLResponse, Response

from lacarte.api import gametables, hidden, live, places, state
from lacarte.regions import CAMERA_ID
from lacarte_pages import draw_words as words
from lacarte_pages import shell
from lacarte_pages.places import short_name

log = logging.getLogger("lacarte.api")

STANDARD = 1  # the estimate the sheet opens on
DETECTS = 1  # the level « détecte » (shown_bands' lv)
AT_ONCE = 2
QUEUE = 12
WAIT_S = 4.0
PICTURES = 200  # kept, about 40 KB each
FIELDS = 500
RETRY_S = "5"
# The words of fr.json the page writes itself (tests/test_camera_page.py holds them equal): the
# server has no web catalogue.
APP = "Surveillance Go"
OPEN_MAP = "Ouvrir la carte"
CAMERA = "caméra"
NOINDEX = {"X-Robots-Tag": "noindex"}

# Who added it: her pseudonym only when she signs (state.WHO, the history's own rule), and the
# camera's own add, not one a merge brought.
ADDED_SQL = f"""
SELECT {state.WHO} FROM contributions c JOIN accounts a ON a.id = c.author_id
WHERE c.camera_id = %s AND c.kind = 'add' AND NOT a.test AND c.merged_from IS NULL
  AND c.status IN ('published', 'validated', 'applied', 'superseded')
ORDER BY c.published_seq NULLS LAST, c.day LIMIT 1
"""


class Busy(Exception):
    """More to draw than is drawn at a time: asked again in a moment."""


class Gate:
    """AT_ONCE at a time, QUEUE waiting, the others sent back at once."""

    def __init__(self, at_once: int, queue: int, wait_s: float) -> None:
        self.turns = threading.BoundedSemaphore(at_once)
        self.places = threading.BoundedSemaphore(at_once + queue)
        self.wait_s = wait_s

    @contextmanager
    def turn(self):
        if not self.places.acquire(blocking=False):
            raise Busy
        try:
            if not self.turns.acquire(timeout=self.wait_s):
                raise Busy
            try:
                yield
            finally:
                self.turns.release()
        finally:
            self.places.release()


class Kept:
    """The last `most` values, by key, for any thread."""

    def __init__(self, most: int) -> None:
        self.most, self.of, self.lock = most, OrderedDict(), threading.Lock()

    def get(self, key):
        with self.lock:
            if key in self.of:
                self.of.move_to_end(key)
            return self.of.get(key)

    def put(self, key, value) -> None:
        with self.lock:
            self.of[key] = value
            self.of.move_to_end(key)
            while len(self.of) > self.most:
                self.of.popitem(last=False)


class Release:
    """The served release (SITE_ROOT): its page, read again when it is another."""

    def __init__(self, root: str | None) -> None:
        self.root = Path(root) if root else None
        self._read: tuple[tuple[int, int], str] | None = None

    def page(self) -> str | None:
        try:
            at = (self.root / "index.html") if self.root else None
            if at is None:
                return None
            stat = at.stat()
            stamp = (stat.st_ino, stat.st_mtime_ns)
            if self._read is None or self._read[0] != stamp:
                self._read = (stamp, at.read_text(encoding="utf-8"))
            return self._read[1]
        except OSError:
            log.warning("a camera's page: the release's page cannot be read")
            return None

    def streets(self, lon: float, lat: float, reach_m: float | None) -> list[dict]:
        from lacarte_pages import draw_streets

        if self.root is None:
            return []
        try:
            return draw_streets.around(self.root / "tiles" / "streets.pmtiles", lon, lat, reach_m)
        except (OSError, ValueError):
            log.warning("a camera's picture: the release's streets cannot be read")
            return []


def facts_of(conn, st: dict, bands: dict) -> dict:
    """What the page and the picture say of a camera (lacarte_pages.draw_camera's `facts`),
    without the streets around."""
    cam = st["camera"]
    ln = st["lines"]
    lon, lat = live.to_lonlat(*ln["position"]["value"])
    tabs = gametables.get(conn)
    place = places.of(conn, [cam]).get(cam)
    code = places.communes(conn, tabs, [cam]).get(cam)
    town = (tabs.name(code) if tabs is not None else None) or (place.commune if place else None)
    # In a wall, or turned to its own: the sheet says no reach, and nothing is drawn.
    read = STANDARD not in live.unread(bands)
    field = [f for f in bands["features"] if f["properties"]["b"] == STANDARD] if read else []
    reaches = [f["properties"]["r"] for f in field if f["properties"]["lv"] == DETECTS]
    height = ln["height"]
    by = conn.execute(ADDED_SQL, (cam,)).fetchone()
    return {
        "name": st["name"]["value"],
        "position": (lon, lat),
        "street": place.street if place else None,
        "town": short_name(town) if town else None,
        "shape": st["kind"],
        "owner": ln["owner"]["value"],
        "height_m": height["value"] if height["status"] == state.SURVEYED else None,
        "reach_m": max(reaches, default=None),
        "added_by": by[0] if by else None,
        "field": field,
    }


def place_words(facts: dict) -> str:
    return ", ".join(t for t in (facts["street"], facts["town"]) if t)


def said(facts: dict) -> str:
    """The camera in one line: what its picture says."""
    height, reach = facts["height_m"], facts["reach_m"]
    parts = [
        place_words(facts),
        words.KINDS.get(facts["shape"] or ""),
        words.OWNERS.get(facts["owner"] or ""),
        words.HEIGHT.format(n=f"{height:g}".replace(".", ",")) if height else None,
        f"{words.REACH} {round(reach)} m" if reach else None,
        f"{words.ADDED_BY} {facts['added_by']}" if facts["added_by"] else None,
    ]
    return " · ".join(p for p in parts if p)


def version(facts: dict) -> str:
    """What the picture draws, told apart: another as soon as a word or the field changes."""
    text = json.dumps(facts, sort_keys=True, ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def written(page: str, site: str, camera: str, facts: dict | None) -> str:
    """The map's page for this camera; `facts` None: it is not on the map, and nothing is said."""
    path = f"/camera/{camera}"
    name = facts["name"] if facts else CAMERA.capitalize()
    line = said(facts) if facts else ""
    image = None
    if facts:
        picture = f"{path}/image.png?v={version(facts)}"
        alt = ", ".join(t for t in (name, place_words(facts)) if t)
        image = (picture, 1200, 630, "image/png", alt)
    text = f"<p>{shell.esc(line)}</p>\n" if line else ""
    return shell.page(
        page, site=site, path=path, at=path, title=f"{name} · {APP}",
        description=line or APP, image=image, hidden=True,
        body=f'<h1>{shell.esc(name)}</h1>\n{text}<p><a href="/">{OPEN_MAP}</a></p>',
    )  # fmt: skip


def install(api: ModuleType) -> None:
    """The two routes on the API's app (lacarte.api.app calls this at its end)."""
    r = api.app
    release = Release(os.environ.get("SITE_ROOT"))
    pictures, fields = Kept(PICTURES), Kept(FIELDS)
    gate = Gate(AT_ONCE, QUEUE, WAIT_S)

    def bands_of(conn, st: dict) -> dict:
        """The field the map draws: the living layer's, else the build's, worked out here."""
        if st["geometry"] and (kept := state.stored_bands(conn, [st["camera"]])):
            return kept[st["camera"]]
        cam = state.effective_camera(conn, st)
        if cam is None:
            return {"features": []}
        build = conn.execute("SELECT build_id FROM meta").fetchone()[0]
        key = (st["camera"], state.drawn_from(build, cam))
        if (bands := fields.get(key)) is None:
            bands = state.field_bands(conn, cam)
            fields.put(key, bands)
        return bands

    def read(camera: str) -> tuple[int, dict | None]:
        """(status, what is said): 404 unknown, 410 off the map."""
        if not CAMERA_ID.fullmatch(camera):
            return 404, None
        with api.pool.connection() as conn:
            st = state.effective(conn, camera)
            if st is None:
                return (410 if hidden.gone(conn, camera) else 404), None
            if st["removed"]:
                return 410, None
            return 200, facts_of(conn, st, bands_of(conn, st))

    def bare(status: int, **more: str) -> Response:
        return Response(
            status_code=status, headers={"Cache-Control": "no-store", **NOINDEX, **more}
        )

    def later() -> Response:
        return bare(503, **{"Retry-After": RETRY_S})

    @r.api_route("/camera/{camera}", methods=["GET", "HEAD"])
    def camera_page(camera: str):
        """The page. A camera off the map has it too, with its status: the map opens and its
        sheet says so."""
        page = release.page()
        if page is None:
            return later()
        more = {}
        try:
            with gate.turn():
                status, facts = read(camera)
        except Busy:  # the map opens all the same, and its sheet asks again
            status, facts, more = 503, None, {"Retry-After": RETRY_S}
        known = camera if CAMERA_ID.fullmatch(camera) else ""
        site = api.settings.origin or "http://localhost"
        return HTMLResponse(
            written(page, site, known, facts),
            status_code=status,
            headers={"Cache-Control": "no-store", **NOINDEX, **more},
        )

    @r.api_route("/camera/{camera}/image.png", methods=["GET", "HEAD"])
    def camera_picture(camera: str, request: Request):
        """The picture as the camera is now, whatever version is asked. A short life: who
        signs may stop."""
        try:
            with gate.turn():
                status, facts = read(camera)
                if facts is None:
                    return bare(status)
                key = version(facts)
                head = {"Cache-Control": "public, max-age=300", "ETag": f'"{key}"', **NOINDEX}
                if request.headers.get("if-none-match") == head["ETag"]:
                    return Response(status_code=304, headers=head)
                if (data := pictures.get(key)) is None:
                    data = drawn(release, facts)
                    pictures.put(key, data)
        except Busy:
            return later()
        return Response(data, media_type="image/png", headers=head)


def drawn(release: Release, facts: dict) -> bytes:
    from lacarte_pages import draw

    return draw.camera({**facts, "streets": release.streets(*facts["position"], facts["reach_m"])})


def warm() -> None:
    """The fonts and the drawing's code read before the first visitor's picture."""
    try:
        drawn(Release(None), {"name": APP, "position": (2.35, 48.85), "shape": "dome",
                              "owner": "public", "reach_m": 20.0})  # fmt: skip
    except Exception:  # a picture is never a reason not to start
        log.exception("a camera's picture cannot be drawn")
