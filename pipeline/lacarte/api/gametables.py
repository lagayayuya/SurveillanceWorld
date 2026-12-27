"""The game's tables at run time (Surveillance Go, rules/game.yaml `rarity`): what a camera's
rarity and its commune need beyond the database, written by `lacarte-jeu tables` from the
served build (lacarte_jeu.tables): jeu/tables.json (the pairs' steps, the communes' counts
and flags, the arrondissements' communes), jeu/cameras.json (each tiles' camera's commune
code, the units' names, the outlines' index) and jeu/units.wkb (the outlines, to place an
added camera).

Found in the API's own release (`<release>/jeu/`, which deploy/deploy.sh sends with the
code, so that a rollback takes back the tables of the release it brings back), else in a
checkout's data/build/*/jeu/ (make try, the benches): the first whose build is the
database's (`meta.build_id`). None found: the game runs without rarity (every camera ×1,
`rarity` null) and without communes, never a 5xx; said once in the log.
"""

from __future__ import annotations

import json
import logging
import threading
import time
import zlib
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

import numpy as np
import shapely
from shapely import Point

from lacarte import regions

log = logging.getLogger("lacarte.api")

# Where the tables are looked for, in this order (the tests put their own first).
DIRS: list[Path] = [regions.ROOT / "jeu"]
RETRY_S = 60.0  # how long a missing table is taken as missing before looking again


def candidates() -> list[Path]:
    return [*DIRS, *sorted((regions.ROOT / "data" / "build").glob("*/jeu"))]


@dataclass
class Tables:
    dir: Path
    tables: dict
    index: dict
    camera_commune: dict[str, str] = field(default_factory=dict)
    boxes: np.ndarray | None = None

    def __post_init__(self) -> None:
        self.camera_commune = {
            cam: code for code, ids in self.index.get("communes", {}).items() for cam in ids
        }
        rows = self.index.get("index", [])
        self.boxes = np.array([r[1:5] for r in rows], dtype=float).reshape(-1, 4)
        self.shape = lru_cache(maxsize=512)(self._shape)
        self.placed: dict[str, str] = {}  # cameras of no list, once placed (lacarte.api.places)

    @property
    def build_id(self) -> str:
        return self.tables["build_id"]

    def _shape(self, i: int):
        _, *_, offset, length = self.index["index"][i]
        with open(self.dir / "units.wkb", "rb") as f:
            f.seek(offset)
            return shapely.from_wkb(zlib.decompress(f.read(length)))

    def place(self, x: float, y: float) -> str | None:
        """The unit a point (Lambert-93 metres) stands in, as the build places a camera: the
        first unit that covers it, else the nearest within the build's rescue distance."""
        if self.boxes is None or not len(self.boxes):
            return None
        b, pt, rows = self.boxes, Point(x, y), self.index["index"]
        inside = np.flatnonzero((b[:, 0] <= x) & (x <= b[:, 2]) & (b[:, 1] <= y) & (y <= b[:, 3]))
        for i in inside:
            if self.shape(int(i)).covers(pt):
                return rows[i][0]
        r = float(self.index.get("rescue_m") or 0.0)
        near = np.flatnonzero(
            (b[:, 0] - r <= x) & (x <= b[:, 2] + r) & (b[:, 1] - r <= y) & (y <= b[:, 3] + r)
        )
        best = min(((self.shape(int(i)).distance(pt), int(i)) for i in near), default=None)
        return rows[best[1]][0] if best is not None and best[0] <= r else None

    def off_land(self, x: float, y: float, within: float) -> float | None:
        """Metres from a point (Lambert-93) to the nearest unit's outline, 0 inside one; None
        farther than `within` from all."""
        b, pt, best = self.boxes, Point(x, y), None
        near = np.flatnonzero(
            (b[:, 0] - within <= x) & (x <= b[:, 2] + within)
            & (b[:, 1] - within <= y) & (y <= b[:, 3] + within)
        )  # fmt: skip
        for i in near:
            d = self.shape(int(i)).distance(pt)
            if d == 0:
                return 0.0
            if d <= within and (best is None or d < best):
                best = d
        return best

    def town(self, code: str | None) -> str | None:
        """A unit's town: the commune of an arrondissement (Paris, Lyon, Marseille), else the
        unit itself."""
        return None if code is None else self.tables.get("parents", {}).get(code, code)

    def name(self, code: str | None) -> str | None:
        if code is None:
            return None
        return self.index.get("names", {}).get(code) or self.index.get("parent_names", {}).get(code)

    def mapped(self, code: str | None) -> bool:
        """Whether the served build has a camera in this unit (tables.json `communes`)."""
        return code is not None and code in self.tables.get("communes", {})


def read(d: Path) -> Tables | None:
    try:
        tables = json.loads((d / "tables.json").read_text())
        index = json.loads((d / "cameras.json").read_text())
    except (OSError, ValueError):
        return None
    if index.get("build_id") != tables.get("build_id"):
        return None
    return Tables(d, tables, index)


_lock = threading.Lock()
_found: dict[str, Tables] = {}
_missing: dict[str, float] = {}


def for_build(build_id: str | None) -> Tables | None:
    """The tables of this build, read once; None when no candidate holds them."""
    if build_id is None:
        return None
    with _lock:
        if build_id in _found:
            return _found[build_id]
        if time.monotonic() - _missing.get(build_id, -RETRY_S * 2) < RETRY_S:
            return None
    for d in candidates():
        if not (d / "tables.json").exists():
            continue
        t = read(d)
        if t is not None and t.build_id == build_id:
            with _lock:
                _found[build_id] = t
            return t
    with _lock:
        if build_id not in _missing:
            log.warning("game tables: none for the served build, rarity off")
        _missing[build_id] = time.monotonic()
    return None


def get(conn) -> Tables | None:
    row = conn.execute("SELECT build_id FROM meta").fetchone()
    return for_build(row[0] if row else None)


def forget() -> None:
    """Read again at the next call (the tests, after writing their own)."""
    with _lock:
        _found.clear()
        _missing.clear()
