"""The cameras that colour no street of the map (lacarte_jeu.streetless): places/streetless.json."""

import json

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from shapely import LineString, Point

from lacarte import tiles
from lacarte_jeu import streetless

BUILD_ID = "ci-test-1"
#  n1 colours an axis in both estimates, n2 in « Prudent » alone, n3 a footpath beside a road
#  (no axis: not drawn from afar), n4 nothing; n5 is verified gone, n6 no camera.
CAMERAS = [
    ("n1", 0),
    ("n2", 10),
    ("n3", 20),
    ("n4", 30),
    ("n5", 40),
    ("n6", 50),
    ("c0123456789ab", 60),
]
COMMUNES = {"14001": ["n1", "n4"], "27067": ["n2", "c0123456789ab"]}
PORTIONS = [
    (0, 1, ["n1:0"]),
    (0, 2, ["n1:0", "n2:2"]),
    (1, 1, ["n3:1"]),
    (1, 2, ["n3:1"]),
    (0, 0, ["n4:0"]),  # « certain »: an estimate the map does not show
]


WORLD = 2 * 20037508.342789244


def street(e, band, length=100):
    """A portion's line: its street 30 m north of the one before, its band's end of it."""
    return LineString(
        [(600_000, 6_800_000 + 30 * e), (600_000 + length + band, 6_800_000 + 30 * e)]
    )


def varint(n):
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes([*out, n])


def message(number, data):
    return varint(number << 3 | 2) + varint(len(data)) + data


def tile(lines, z, x, y, extent):
    """A vector tile's `portions`: {band: lines in web mercator}, one property, `b`."""
    zigzag = lambda n: varint(n << 1 ^ n >> 31)  # noqa: E731
    features = b""
    for band, some in lines.items():
        for line in some:
            at = np.asarray(line.coords)
            px = np.round(((at[:, 0] + WORLD / 2) / WORLD * 2**z - x) * extent).astype(int)
            py = np.round(((WORLD / 2 - at[:, 1]) / WORLD * 2**z - y) * extent).astype(int)
            (x0, x1), (y0, y1) = px.tolist(), py.tolist()
            if (x0, y0) == (x1, y1):
                continue  # as tippecanoe: a line of one point is none
            geometry = varint(9) + zigzag(x0) + zigzag(y0) + varint(10)
            geometry += zigzag(x1 - x0) + zigzag(y1 - y0)
            tags = varint(0) + varint(band)
            features += message(2, message(2, tags) + varint(24) + varint(2) + message(4, geometry))
    values = b"".join(message(4, varint(5 << 3) + varint(b)) for b in range(3))
    head = message(1, b"portions") + features + message(3, b"b") + values
    return message(3, head + varint(5 << 3) + varint(extent) + varint(15 << 3) + varint(2))


def write_tiles(root, portions):
    """tiles/streets.pmtiles as the build's: every axis' portion, on z11's coarse grid and the
    fine one of the zooms above."""
    (root / "tiles").mkdir(exist_ok=True)
    here = gpd.GeoSeries([p[3] for p in portions], crs=2154).to_crs(3857)
    with (root / "tiles" / "streets.pmtiles").open("wb") as f:
        w = Writer(f)
        for z in tiles.MERGED_ZOOMS:
            extent = 1 << (tiles.LOW_DETAIL if z in tiles.LOW_ZOOMS else 12)
            wanted = {}
            for (_, band, _, _), line in zip(portions, here, strict=True):
                mid = line.interpolate(0.5, normalized=True)
                x = int((mid.x + WORLD / 2) / WORLD * 2**z)
                y = int((WORLD / 2 - mid.y) / WORLD * 2**z)
                wanted.setdefault((x, y), {}).setdefault(band, []).append(line)
            for (x, y), lines in sorted(wanted.items(), key=lambda t: zxy_to_tileid(z, *t[0])):
                w.write_tile(zxy_to_tileid(z, x, y), tile(lines, z, x, y, extent))
        w.finalize(
            {"tile_type": TileType.MVT, "tile_compression": Compression.NONE}
            | dict.fromkeys(("min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7"), 0)
            | dict.fromkeys(("center_zoom", "center_lon_e7", "center_lat_e7"), 0),
            {},
        )


def part(root, cameras, portions, axis=(True, False), drawn=True):
    """`portions`: (segment, band, cameras) or, its line said, a fourth."""
    root.mkdir()
    pd.DataFrame({"axis": list(axis)}).to_parquet(root / "edges.parquet")
    portions = [p if len(p) == 4 else (*p, street(p[0], p[1])) for p in portions]
    gpd.GeoDataFrame(
        {
            "e": np.array([p[0] for p in portions], dtype=int),
            "band": np.array([p[1] for p in portions], dtype=int),
            "cameras": [p[2] for p in portions],
        },
        geometry=[p[3] for p in portions],
        crs=2154,
    ).to_parquet(root / "street_portions.parquet")
    if drawn:
        write_tiles(root, [p for p in portions if axis[p[0]]])
    gpd.GeoDataFrame(
        {
            "camera_id": [c for c, _ in cameras],
            "is_camera": [c != "n6" for c, _ in cameras],
            "gone": [c == "n5" for c, _ in cameras],
        },
        geometry=[Point(600_000 + x, 6_800_000) for _, x in cameras],
        crs=2154,
    ).to_parquet(root / "cameras_applied.parquet")
    return root


def read(data):
    """(id, number, whether « Prudent » gives it a street), as the browser does."""
    n = at = 0
    out = []
    for i, (dn, code) in enumerate(zip(data["n"], data["id"], strict=True)):
        n += dn
        if isinstance(code, int):
            at += code
        out.append((f"n{at}" if isinstance(code, int) else code, n, i < data["always"]))
    return out


def test_a_camera_without_a_coloured_street_by_estimate(tmp_path):
    build = part(tmp_path / "b", CAMERAS, PORTIONS)
    data = streetless.streetless(build, BUILD_ID, [build], COMMUNES)
    assert data["build_id"] == BUILD_ID
    got = read(data)
    # The compact numbers are the tiles': by id, the added ones last.
    assert {(c, n) for c, n, _ in got} == {("n2", 1), ("n3", 2), ("n4", 3), ("c0123456789ab", 6)}
    assert {c for c, _, always in got if always} == {"n3", "n4", "c0123456789ab"}
    # n3 stands in no commune (at sea, abroad).
    areas = [data["areas"][a] if a >= 0 else None for a in data["a"]]
    assert dict(zip([c for c, _, _ in got], areas, strict=True)) == {
        "n2": "27067", "n3": None, "n4": "14001", "c0123456789ab": "27067",
    }  # fmt: skip
    x = y = 0
    here = gpd.read_parquet(build / "cameras_applied.parquet").to_crs(4326).set_index("camera_id")
    for (c, _, _), dx, dy in zip(got, data["x"], data["y"], strict=True):
        x, y = x + dx, y + dy
        assert x / data["scale"] == pytest.approx(here.geometry[c].x, abs=1 / data["scale"])
        assert y / data["scale"] == pytest.approx(here.geometry[c].y, abs=1 / data["scale"])


def test_a_part_answers_for_its_own_cameras_only(tmp_path):
    """France is built in parts that overlap: a neighbour's copy of a camera, its streets cut at
    its margin, says nothing."""
    one = part(tmp_path / "one", CAMERAS[:2], [(0, 1, ["n1:0"]), (0, 2, ["n1:0"])])
    two = part(tmp_path / "two", CAMERAS[:2], [(0, 1, ["n2:1"]), (0, 2, ["n1:2", "n2:1"])])
    whole = part(tmp_path / "whole", CAMERAS[:2], [], drawn=False)
    write_tiles(whole, [(0, 1, [], street(0, 1)), (0, 2, [], street(0, 2))])
    pd.DataFrame({"camera_id": ["n1", "n2"], "rank": [1, 0]}).to_parquet(
        whole / "camera_owners.parquet"
    )
    got = read(streetless.streetless(whole, BUILD_ID, [one, two], {}))
    assert [(c, always) for c, _, always in got] == [("n2", True), ("n1", False)]


def test_a_street_too_short_for_the_tiles_is_none(tmp_path):
    """What the map draws from z11.5 is z11's tile, on a grid of 13 m: a street that falls on one
    point of it is not there, whatever its length (n21: 2 m, two points; n22: 2 m, one), nor is
    its camera without a dot. By estimate: n23's street is lost in « Prudent » alone."""

    def two(e, drawn):
        """2 m of street, over the edge of two squares of z11's grid, or within one."""
        for x in 600_000 + np.arange(0, 40, 0.5):
            line = LineString([(x, 6_800_000 + 100 * e), (x + 2, 6_800_000 + 100 * e)])
            at = np.asarray(gpd.GeoSeries([line], crs=2154).to_crs(3857)[0].coords)
            grid = np.round((at + WORLD / 2) / WORLD * 2**11 * (1 << tiles.LOW_DETAIL))
            if (grid[0] != grid[1]).any() == drawn:
                return line

    portions = [
        (0, 1, ["n21:1"], two(0, True)),
        (0, 2, ["n21:2"], two(0, True)),
        (1, 1, ["n22:1"], two(1, False)),
        (1, 2, ["n22:2"], street(1, 2)),
        (2, 1, ["n23:1"], street(20, 1)),
        (2, 2, ["n23:2"], two(12, False)),
        (3, 1, ["n24:1"], two(16, False)),
        (3, 2, ["n24:2"], two(16, False)),
    ]
    cameras = [(f"n{i}", i) for i in (21, 22, 23, 24)]
    build = part(tmp_path / "b", cameras, portions, axis=[True] * 4)
    data = streetless.streetless(build, BUILD_ID, [build], {})
    assert [c for c, _, _ in read(data)] == ["n24", "n22", "n23"]
    assert (data["always"], data["last"]) == (1, 1)


def test_the_file(tmp_path):
    build = part(tmp_path / "b", CAMERAS, PORTIONS)
    size = streetless.write_streetless(build, BUILD_ID, tmp_path / "jeu", [build], COMMUNES)
    path = tmp_path / "jeu" / "places" / "streetless.json"
    assert size == path.stat().st_size
    assert json.loads(path.read_text())["always"] == 3
    # A build without its portions or its tiles (a test's): no file, no false answer.
    (build / "tiles" / "streets.pmtiles").unlink()
    assert streetless.write_streetless(build, BUILD_ID, tmp_path / "jeu", [build], COMMUNES) is None
    assert not path.exists()
