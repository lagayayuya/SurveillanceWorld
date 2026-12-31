"""What the cameras film that the tiles do not hold: places/streetless.json
(lacarte_jeu.streetless), and places/<département>-lanes.json (lacarte_jeu.lanes)."""

import json

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from shapely import LineString, Point, Polygon

from lacarte import tiles
from lacarte_jeu import lanes, streetless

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


def square(x, half, y=6_800_000):
    return Polygon(
        [(x - half, y - half), (x + half, y - half), (x + half, y + half), (x - half, y + half)]
    )


def field(camera, shape, bands=(1, 2), level="detection"):
    return [(camera, band, level, shape) for band in bands]


def part(
    root, cameras, portions, axis=(True, False), drawn=True, fields=None, levels=None, ways=()
):
    """`portions`: (segment, band, cameras) or, its line said, a fourth; their level 1, or that of
    `levels` by rank. `ways`: (id, tags, line), those the map measures (a segment's
    rank) or not. `fields`: 40 m around each camera in both estimates, when not given."""
    root.mkdir()
    pd.DataFrame({"axis": list(axis), "way_id": range(len(axis))}).to_parquet(
        root / "edges.parquet"
    )
    tags = ("highway", "service", *lanes.UNSEEN)
    gpd.GeoDataFrame(
        {"way_id": [w[0] for w in ways]}
        | {tag: pd.array([w[1].get(tag) for w in ways], dtype="string") for tag in tags},
        geometry=[w[2] for w in ways],
        crs=2154,
    ).to_parquet(root / "ways.parquet")
    if fields is None:
        fields = [f for c, x in cameras for f in field(c, square(600_000 + x, 20))]
    gpd.GeoDataFrame(
        {
            "camera_id": [f[0] for f in fields],
            "band": np.array([f[1] for f in fields], dtype=int),
            "level": [f[2] for f in fields],
        },
        geometry=[f[3] for f in fields],
        crs=2154,
    ).to_parquet(root / "bands.parquet")
    portions = [p if len(p) == 4 else (*p, street(p[0], p[1])) for p in portions]
    gpd.GeoDataFrame(
        {
            "e": np.array([p[0] for p in portions], dtype=int),
            "band": np.array([p[1] for p in portions], dtype=int),
            "level": np.array([(levels or {}).get(i, 1) for i in range(len(portions))], dtype=int),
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
            "indoor": [c == "n7" for c, _ in cameras],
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


DOT = [(0, None)]


def films(data, estimate):
    """Each camera's pieces in `estimate` (« s », « p »): (its level, the line in metres), or a
    dot; read as the browser does."""
    x = y = 0
    out = {}
    fine = data["scale"] * data["fine"]
    for (c, _, _), dx, dy, some in zip(
        read(data), data["x"], data["y"], data[estimate], strict=True
    ):
        x, y = x + dx, y + dy
        rows = [
            LineString(
                (np.reshape(moves, (-1, 2)).cumsum(axis=0) + np.array([x, y]) * data["fine"]) / fine
            )
            for level, *moves in some
            if level
        ]
        said = gpd.GeoSeries(rows, crs=4326).to_crs(2154)
        out[c] = DOT if some == [[0]] else list(zip([p[0] for p in some], said, strict=True))
    return out


def test_the_ways_its_field_meets_at_their_level_and_nothing_else(tmp_path):
    """n3's footpath beside a road and n4's street too short for the tiles are drawn, each where it
    is filmed; what the map draws of n1 already is not said."""
    footpath, short = street(0, 1), LineString([(600_030, 6_800_204), (600_032, 6_800_204)])
    portions = [
        (0, 1, ["n1:0"]),
        (0, 2, ["n1:0"]),
        (1, 1, ["n3:1", "n9:1"], footpath),
        (1, 2, ["n3:1"], footpath),
        (1, 2, ["n3:1"], street(3, 2)),
        (0, 1, ["n4:0"], short),
    ]
    fields = [
        *field("n3", square(600_050, 120)),
        *field("n4", square(600_031, 10, y=6_800_204), bands=(1,)),
        *field("n4", square(600_031, 10, y=6_800_300), bands=(2,)),
    ]
    build = part(tmp_path / "b", CAMERAS[:4], portions, fields=fields)
    data = streetless.streetless(build, BUILD_ID, [build], {})
    # n4's piece of 2 m is an axis no tile holds (write_tiles leaves it out).
    standard, prudent = films(data, "s"), films(data, "p")
    assert "n1" not in standard
    assert [w for w, _ in standard["n3"]] == [1]
    assert standard["n3"][0][1].hausdorff_distance(footpath) < 1.5
    assert [w for w, _ in prudent["n3"]] == [1, 1]
    assert prudent["n3"][1][1].hausdorff_distance(street(3, 2)) < 1.5
    assert [w for w, _ in standard["n4"]] == [1]
    assert standard["n4"][0][1].hausdorff_distance(short) < 1.5
    # In « Prudent » its field meets none: a dot.
    assert prudent["n4"] == DOT


def said(data):
    """A département's pieces: (class, {camera: its level}, the line in metres)."""
    x = y = n = at = 0
    ids = []
    for code in data["id"]:
        at += code if isinstance(code, int) else 0
        ids.append(f"n{at}" if isinstance(code, int) else code)
    numbers = [n := n + d for d in data["n"]]
    out = []
    for c, cams, *moves in data["l"]:
        points = np.reshape(moves, (-1, 2)).cumsum(axis=0) + [x, y]
        x, y = points[-1]
        films = {ids[v // 4]: v % 4 for v in cams}
        out.append((c, films, LineString(points / data["scale"])))
    shapes = gpd.GeoSeries([p[2] for p in out], crs=4326).to_crs(2154)
    areas = [data["areas"][a] if a >= 0 else None for a in data["a"]]
    pieces = [(*p[:2], shape) for p, shape in zip(out, shapes, strict=True)]
    return dict(zip(ids, zip(numbers, areas, strict=True), strict=True)), pieces


def write_lanes(build, out, parts=None, communes=COMMUNES):
    deps = {"14001": "14", "27067": "27"}
    found = lanes.write_lanes(build, BUILD_ID, out, parts or [build], communes, deps)
    return found, {
        p.name: json.loads(p.read_text()) for p in sorted((out / "places").glob("*-lanes*.json"))
    }


def test_the_ways_the_map_does_not_measure_where_a_field_is(tmp_path):
    """A car park's aisle, cut where the fields cut it, at the highest level reached, for a camera
    that colours another street too; not the tunnel under it, a street
    being built, what the map measures, nor what is beside the fields."""
    y = 6_800_000
    aisle = LineString([(600_010, y - 90), (600_010, y + 90)])
    ways = [
        (70, {"highway": "service", "service": "parking_aisle"}, aisle),
        (71, {"highway": "service", "tunnel": "yes"}, street(0, 1)),
        (72, {"highway": "service", "covered": "yes"}, street(0, 1)),
        (73, {"highway": "service"}, street(9, 1)),
        (74, {"highway": "construction"}, street(0, 1)),
        (0, {"highway": "residential"}, street(0, 1)),
    ]
    fields = [
        *field("n1", square(600_010, 30)),
        *field("n4", square(600_010, 10), bands=(2,), level="recognition"),
        *field("n2", square(600_010, 60), bands=(0,)),  # « certain »: not shown
    ]
    build = part(tmp_path / "b", CAMERAS, PORTIONS, fields=fields, ways=ways)
    found, files = write_lanes(build, tmp_path / "jeu")
    names = ["14-lanes.json", "14-lanes-prudent.json"]
    assert sorted(files) == sorted(names) and files[names[0]]["build_id"] == BUILD_ID
    (one, standard), (both, prudent) = (said(files[n]) for n in names)
    assert one == {"n1": (0, "14001")}
    assert both == {"n1": (0, "14001"), "n4": (3, "14001")}
    minor = lanes.CLASSES.index("minor")
    short = [[(c, films, round(g.length)) for c, films, g in some] for some in (standard, prudent)]
    assert short[0] == [(minor, {"n1": 1}, 60)]
    # n4, in the middle, films as far as « recognition »; a level of n1's own: each says its own.
    assert short[1] == [
        (minor, {"n1": 1}, 20),
        (minor, {"n1": 1, "n4": 2}, 20),
        (minor, {"n1": 1}, 20),
    ]
    assert all(g.distance(aisle) < 1.5 for *_, g in standard + prudent)
    assert found.cameras == {1: {"n1"}, 2: {"n1", "n4"}}
    west, south, east, north = found.boxes["14"]
    lon, lat = gpd.GeoSeries([aisle.centroid], crs=2154).to_crs(4326)[0].coords[0]
    assert west - 0.001 < lon < east + 0.001 and south - 0.001 < lat < north + 0.001


def test_a_way_is_cut_where_a_camera_starts_or_stops_filming_it(tmp_path):
    """Two fields end to end over one way, at the same level: with one of the cameras alone, no
    more than its own part. A camera that films a scrap of it keeps the scrap."""
    way = [(70, {"highway": "service", "service": "driveway"}, street(0, 1))]
    fields = [
        *field("n1", square(600_020, 20)),
        *field("n2", square(600_060, 21)),  # over the first by a metre
        *field("n4", square(600_090, 0.4)),
    ]
    build = part(tmp_path / "b", CAMERAS, [], drawn=False, fields=fields, ways=way)
    found, files = write_lanes(build, tmp_path / "jeu", communes={"14001": ["n1", "n2", "n4"]})
    _, pieces = said(files["14-lanes.json"])
    for camera, x, half in (("n1", 600_020, 20), ("n2", 600_060, 21), ("n4", 600_090, 0.4)):
        own = [g for _, films, g in pieces if camera in films]
        assert own and sum(g.length for g in own) == pytest.approx(2 * half, abs=2.5)
        assert all(g.distance(square(x, half)) < 1.5 for g in own)
        assert max(abs(at[0] - x) for g in own for at in g.coords) < half + 2
    assert found.cameras[1] == {"n1", "n2", "n4"}


def test_each_camera_s_own_level(tmp_path):
    """A portion's level is the best of all that film it; a camera's piece has its own."""
    portions = [(1, 1, ["n3:1", "n9:1"], street(0, 1)), (1, 2, ["n3:1"], street(0, 1))]
    fields = [
        *field("n3", square(600_050, 40)),
        *field("n3", square(600_050, 10), bands=(2,), level="recognition"),
    ]
    build = part(
        tmp_path / "b", CAMERAS[:4], portions, levels={0: 3, 1: 3}, drawn=False, fields=fields
    )
    write_tiles(build, [(0, 1, [], street(0, 1))])
    data = streetless.streetless(build, BUILD_ID, [build], {})
    assert [(lv, round(g.length)) for lv, g in films(data, "s")["n3"]] == [(1, 80)]
    assert [(lv, round(g.length)) for lv, g in films(data, "p")["n3"]] == [(1, 80), (2, 20)]


def test_the_lanes_by_departement_and_by_part(tmp_path):
    """A piece is in the file of each of its cameras' départements; a part answers for its own
    cameras only; a build whose parts lack a file has none, and loses the old ones."""
    way = [(70, {"highway": "service", "service": "driveway"}, street(0, 1))]
    fields = [*field("n1", square(600_020, 10)), *field("n2", square(600_020, 10))]
    one = part(tmp_path / "one", CAMERAS, [], drawn=False, fields=fields, ways=way)
    two = part(tmp_path / "two", CAMERAS, [], drawn=False, fields=fields, ways=way)
    whole = part(tmp_path / "whole", CAMERAS, [], drawn=False)
    owners = pd.DataFrame({"camera_id": ["n1", "n2"], "rank": [0, 1]})
    owners.to_parquet(whole / "camera_owners.parquet")
    _, files = write_lanes(whole, tmp_path / "jeu", [one, two])
    films = {k: [sorted(p[1]) for p in said(f)[1]] for k, f in files.items()}
    assert films == {
        "14-lanes.json": [["n1"]],
        "14-lanes-prudent.json": [["n1"]],
        "27-lanes.json": [["n2"]],
        "27-lanes-prudent.json": [["n2"]],
    }
    _, files = write_lanes(one, tmp_path / "jeu")
    assert [sorted(p[1]) for p in said(files["27-lanes.json"])[1]] == [["n1", "n2"]]
    (one / "ways.parquet").unlink()
    found, files = write_lanes(one, tmp_path / "jeu")
    assert files == {} and found.boxes == {}


def test_a_dot_for_a_camera_with_no_way_in_its_field(tmp_path):
    """None the map measures, none it does not. By estimate; with no field, or indoors, nothing."""
    cameras = [("n1", 0), ("n2", 10), ("n3", 20), ("n7", 30)]
    way = [(70, {"highway": "service", "service": "driveway"}, street(0, 1))]
    fields = [
        *field("n1", square(600_000, 9, y=6_800_500)),
        *field("n2", square(600_010, 9), bands=(2,)),
        *field("n7", square(600_030, 9, y=6_800_500)),
    ]
    build = part(tmp_path / "b", cameras, [], drawn=False, fields=fields, ways=way)
    write_tiles(build, [(0, 1, [], street(0, 1))])
    found, _ = write_lanes(build, tmp_path / "jeu", communes={"14001": ["n2"]})
    data = streetless.streetless(build, BUILD_ID, [build], {}, found)
    assert films(data, "s") == films(data, "p") == {"n1": DOT}
    assert list(data["lanes"]) == ["14"]


def test_no_dot_for_a_camera_that_sees_a_few_square_metres(tmp_path):
    """In a wall, or turned to its own (rules/reliability.yaml position_check): what it films is not
    known, the map says nothing of it from afar. By estimate; its levels are one field; a way in so
    small a field is coloured all the same."""
    least = streetless.min_field_m2()
    assert least > 0
    small, enough = (least * 0.98) ** 0.5 / 2, (least * 1.02) ** 0.5 / 2
    off = 6_800_500
    cameras = [(f"n{i}", 10 * i) for i in (1, 2, 3, 4, 8)]
    fields = [
        *field("n1", square(600_010, small, y=off)),
        *field("n2", square(600_020, enough, y=off)),
        *field("n3", square(600_030, small, y=off), bands=(1,)),
        *field("n3", square(600_030, 9, y=off), bands=(2,)),
        # Its two levels lie one in the other: no more ground for that.
        *field("n4", square(600_040, small, y=off)),
        *field("n4", square(600_040, small, y=off), level="recognition"),
        *field("n8", square(600_080, small)),
    ]
    scrap = LineString([(600_080 - small, 6_800_000), (600_080 + small, 6_800_000)])
    portions = [(0, b, ["n8:1"], scrap) for b in (1, 2)]
    build = part(tmp_path / "b", cameras, portions, drawn=False, fields=fields)
    # The tiles draw another street: n8's piece is not in them.
    write_tiles(build, [(0, 1, [], street(5, 1))])
    data = streetless.streetless(build, BUILD_ID, [build], {})
    standard, prudent = films(data, "s"), films(data, "p")
    assert (standard["n2"], prudent["n2"]) == (DOT, DOT)
    assert (standard["n3"], prudent["n3"]) == ([], DOT)
    assert [lv for lv, _ in standard["n8"]] == [1]
    assert {"n1", "n4"}.isdisjoint(standard)
    assert data["least"] == least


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
    point of it is not there, whatever its length (n21: 5 m, two points; n22: 2 m, one), nor is
    its camera without a dot. By estimate: n23's street is lost in « Prudent » alone."""

    def two(e, drawn):
        """A short street over the edge of two squares of z11's grid and of z12's (5 m: their
        edges are 3.3 m apart), or 2 m of it within one of each."""
        for x in 600_000 + np.arange(0, 40, 0.5):
            y = 6_800_000 + 100 * e
            line = LineString([(x, y), (x + (5 if drawn else 2), y)])
            at = np.asarray(gpd.GeoSeries([line], crs=2154).to_crs(3857)[0].coords)
            # z11's grid and z12's, both coarse: on both, or on neither.
            on = [
                (g[0] != g[1]).any()
                for z in tiles.LOW_ZOOMS
                for g in [np.round((at + WORLD / 2) / WORLD * 2**z * (1 << tiles.LOW_DETAIL))]
            ]
            if all(on) if drawn else not any(on):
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
    data = json.loads(path.read_text())
    assert (data["always"], data["build_id"], data["lanes"]) == (3, BUILD_ID, {})
    # A build without its portions or its tiles (a test's): no file, no false answer.
    (build / "tiles" / "streets.pmtiles").unlink()
    assert streetless.write_streetless(build, BUILD_ID, tmp_path / "jeu", [build], COMMUNES) is None
    assert not path.exists()
