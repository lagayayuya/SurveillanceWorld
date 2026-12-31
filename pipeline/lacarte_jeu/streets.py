"""Every named street of the region, for the search (GET /api/search, lacarte.api.areas): the build
only names the streets its cameras stand by, and an address typed on the first screen found
nothing (owner's feedback, 2026-12-31).

Read from what the build already took out of the OpenStreetMap extract, each part's ways
(`ways.parquet`), and from the outlines the API places a camera by (units.wkb), without computing
anything again. A street is the ways of one name in one commune, or municipal arrondissement; two
of them well apart (CELL) are two streets (the villages of a merged commune each have their « rue
de l'Église »). One row each in
<build>/jeu/streets.tsv.gz, the columns of the `streets` table (migration 042, loaded by
db/load_streets.sh):

    name, words (its name folded as the search folds what is typed), insee, x, y, metres

x, y (Lambert-93 metres) is the point of the street nearest to its middle: the map opens there.
Beside it, streets.json: {version, build_id, rows, sha256}; the deploy loads the table again only
when that digest is not the one the table was loaded from."""

from __future__ import annotations

import gzip
import hashlib
import json
import zlib
from collections.abc import Sequence
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import shapely

from lacarte.api.areas import fold_query

VERSION = 1
FILE, HEAD = "streets.tsv.gz", "streets.json"
# Not a place one lives on nor walks to: a motorway and its links, what is not built yet, a
# platform, a race track, the inside of a building.
LEFT_OUT = {
    "motorway", "motorway_link", "trunk_link", "proposed", "construction", "platform", "raceway",
    "corridor", "elevator",
}  # fmt: skip
# Where along a way its commune is asked: a street may run through two.
SAMPLES = (0.1, 0.5, 0.9)
# Pieces of one name are one street when the squares of this side they stand in touch, m: always
# within one side of each other, never from three on.
CELL = 800.0
# A name is one line of the file, and no longer than a street's.
LONGEST = 120
WORKERS = 2


def units_of(index: dict, shapes: bytes) -> tuple[np.ndarray, np.ndarray]:
    """The units' codes and outlines, as tables.camera_index wrote them."""
    rows = index["index"]
    wkb = [zlib.decompress(shapes[r[5] : r[5] + r[6]]) for r in rows]
    return np.array([r[0] for r in rows], dtype=object), shapely.from_wkb(wkb)


def pieces(ways_file: Path, codes: np.ndarray, shapes: np.ndarray) -> pd.DataFrame:
    """The named ways of a part, a row per sample that stands in a unit: way_id, at, name, insee,
    x, y, metres (its share of the way's)."""
    ways = pd.read_parquet(ways_file, columns=["way_id", "highway", "name", "geometry"])
    ways = ways[ways.name.notna() & ~ways.highway.isin(LEFT_OUT)]
    lines = shapely.from_wkb(ways.geometry.to_numpy())
    length = shapely.length(lines)
    tree = shapely.STRtree(shapes)
    out = []
    for k, at in enumerate(SAMPLES):
        points = shapely.line_interpolate_point(lines, at, normalized=True)
        i, j = tree.query(points, predicate="within")
        out.append(pd.DataFrame({
            "way_id": ways.way_id.to_numpy()[i], "at": k, "name": ways.name.to_numpy()[i],
            "insee": codes[j], "x": shapely.get_x(points)[i], "y": shapely.get_y(points)[i],
            "metres": length[i] / len(SAMPLES),
        }))  # fmt: skip
    return pd.concat(out, ignore_index=True)


def clusters(xy: np.ndarray, ways: np.ndarray) -> np.ndarray:
    """The number of the street each sample of one name in one commune is of: those in touching
    squares, from one to the next, and those of one way."""
    cells = [(int(x // CELL), int(y // CELL)) for x, y in xy]
    parent = {c: c for c in cells}

    def root(c: tuple[int, int]) -> tuple[int, int]:
        while parent[c] != c:
            parent[c] = c = parent[parent[c]]
        return c

    first: dict[int, tuple[int, int]] = {}
    for (gx, gy), way in zip(cells, ways, strict=True):
        near = [(gx + i, gy + j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
        for other in (*(c for c in near if c in parent), first.setdefault(way, (gx, gy))):
            parent[root(other)] = root((gx, gy))
    names = sorted({root(c) for c in cells})
    return np.array([names.index(root(c)) for c in cells])


def streets(found: pd.DataFrame) -> pd.DataFrame:
    """A part's samples as streets: name, words, insee, x, y, metres."""
    found = found.assign(name=found.name.map(lambda n: " ".join(n.split())))
    folded = {n: fold_query(n) for n in found.name.unique()}
    found = found.assign(words=found.name.map(folded))
    found = found[(found.words != "") & (found.name.str.len() <= LONGEST)]
    found = found.sort_values(["insee", "words", "way_id", "at"], ignore_index=True)
    group = found.groupby(["insee", "words"], sort=False)
    number = group.ngroup().to_numpy()
    span = np.hypot(
        (group.x.transform("max") - group.x.transform("min")).to_numpy(),
        (group.y.transform("max") - group.y.transform("min")).to_numpy(),
    )
    part = np.zeros(len(found), dtype=np.int64)
    wide = np.flatnonzero(span > CELL)
    xy, ways = found[["x", "y"]].to_numpy(), found.way_id.to_numpy()
    for rows in np.split(wide, np.flatnonzero(np.diff(number[wide])) + 1) if len(wide) else ():
        part[rows] = clusters(xy[rows], ways[rows])
    found = found.assign(part=part)
    keys = ["insee", "words", "part"]
    weight = found.metres.clip(lower=0.1)
    found = found.assign(w=weight, wx=weight * found.x, wy=weight * found.y)
    whole = found.groupby(keys, sort=False)[["w", "wx", "wy"]].transform("sum")
    off = np.hypot(found.x - whole.wx / whole.w, found.y - whole.wy / whole.w)
    # The name as most of its metres write it, the point nearest to the middle.
    named = found.groupby([*keys, "name"], sort=False).w.sum().reset_index()
    named = named.sort_values([*keys, "w", "name"], ascending=[True, True, True, False, True])
    named = named.drop_duplicates(keys)
    middle = found.assign(off=off).sort_values([*keys, "off", "way_id", "at"])
    middle = middle.drop_duplicates(keys)
    metres = found.groupby(keys, sort=False).metres.sum().reset_index()
    out = named[[*keys, "name"]].merge(middle[[*keys, "x", "y"]], on=keys).merge(metres, on=keys)
    for c in ("x", "y", "metres"):
        out[c] = out[c].round().astype(np.int64)
    return out[["name", "words", "insee", "x", "y", "metres"]]


def whole(parts: Sequence[pd.DataFrame]) -> pd.DataFrame:
    """Every part's streets, sorted. A commune never straddles two parts, but a part's margin
    holds pieces of its neighbours': each commune from the part that has the most of it."""
    metres = pd.concat([p.groupby("insee").metres.sum().rename(i) for i, p in enumerate(parts)],
                       axis=1).fillna(-1)  # fmt: skip
    owner = metres.idxmax(axis=1)
    kept = [p[p.insee.map(owner) == i] for i, p in enumerate(parts)]
    return pd.concat(kept).sort_values(["insee", "words", "x", "y"], ignore_index=True)


def text(rows: pd.DataFrame) -> bytes:
    """The rows as COPY reads them."""
    names = rows.name.str.replace("\\", "\\\\", regex=False)
    cols = [names, rows.words.str.replace("\\", "\\\\", regex=False), rows.insee,
            *(rows[c].astype(str) for c in ("x", "y", "metres"))]  # fmt: skip
    return "".join("\t".join(r) + "\n" for r in zip(*cols, strict=True)).encode()


def write_streets(
    build_id: str, out: Path, parts: Sequence[Path], index: dict, shapes: bytes
) -> tuple[int, int, bool]:
    """<out>/streets.tsv.gz and streets.json, unless they are this build's already. (rows, bytes,
    written). A build without its streets (no part has ways.parquet) writes neither: 0 rows, and
    a deploy, which asks for both, stops there."""
    head = out / HEAD
    try:
        had = json.loads(head.read_text())
        if (had["version"], had["build_id"]) == (VERSION, build_id):
            return had["rows"], (out / FILE).stat().st_size, False
    except (OSError, ValueError, KeyError):
        pass
    codes, outlines = units_of(index, shapes)
    files = [p / "ways.parquet" for p in parts if (p / "ways.parquet").exists()]
    if not files:
        return 0, 0, False
    with ThreadPoolExecutor(WORKERS) as pool:
        rows = whole(list(pool.map(lambda f: streets(pieces(f, codes, outlines)), files)))
    body = text(rows)
    out.mkdir(parents=True, exist_ok=True)
    (out / FILE).write_bytes(gzip.compress(body, 6, mtime=0))
    head.write_text(json.dumps({
        "version": VERSION, "build_id": build_id, "rows": len(rows),
        "sha256": hashlib.sha256(body).hexdigest(),
    }) + "\n")  # fmt: skip
    return len(rows), (out / FILE).stat().st_size, True
