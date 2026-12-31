"""lacarte_pages' share pictures: their size, weight and bytes, what a missing fact or a long
name does, and the words and fonts they share with the site. A small build written here; no
network."""

from __future__ import annotations

import gzip
import io
import json
import math
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest
import shapely
from PIL import Image
from pmtiles.tile import Compression, TileType, zxy_to_tileid
from pmtiles.writer import Writer
from pyproj import Transformer

from lacarte_pages import draw, draw_area, draw_camera, draw_data, draw_kit, draw_streets
from lacarte_pages import draw_words as words

ROOT = Path(__file__).resolve().parents[1]
LONG = "Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson"
TO_LL = Transformer.from_crs("EPSG:2154", "EPSG:4326", always_xy=True)
X, Y = 815_000.0, 6_850_000.0  # somewhere in the Marne


def lonlat(geometry):
    return shapely.transform(geometry, lambda c: np.column_stack(TO_LL.transform(*c.T)))


def square(i: float, j: float, side: float = 2000.0):
    return shapely.box(X + i * side, Y + j * side, X + (i + 1) * side, Y + (j + 1) * side)


def write_build(root: Path) -> Path:
    """data/build/ci in one piece: four communes and a city in two arrondissements, one
    département, streets across the first commune."""
    folder = root / "build" / "ci"
    folder.mkdir(parents=True)
    places = [
        ("commune", "51513", LONG, "51", 230, 0.21, square(0, 0)),
        ("commune", "51001", "Voisine", "51", 12, 0.02, square(1, 0)),
        ("commune", "51002", "Sans-Caméra", "51", 0, 0.0, square(0, 1)),
        ("commune", "51003", "La Une", "51", 1, 0.004, square(-1, 0)),
        ("commune", "75101", "Paris 1er Arrondissement", "75", 100, 0.5, square(8, 8)),
        ("commune", "75102", "Paris 2e Arrondissement", "75", 50, 0.1, square(9, 8)),
        (
            "departement",
            "51",
            "Marne",
            "51",
            243,
            0.08,
            shapely.box(X - 2000, Y, X + 4000, Y + 4000),
        ),
    ]
    level, code, name, dep, count, ratio, shapes = zip(*places, strict=True)
    pq.write_table(
        pa.table(
            {
                "level": list(level),
                "code": list(code),
                "name": list(name),
                "dep": list(dep),
                "camera_count": pa.array(count, pa.float64()),
                "road_m": [1000.0] * len(places),
                "filmed_m_cautious": [1000.0 * r for r in ratio],
                "filmed_ratio_cautious": list(ratio),
                "geometry": [shapely.to_wkb(lonlat(s)) for s in shapes],
            }
        ),
        folder / "areas.parquet",
    )
    lines = [shapely.LineString([(X, Y + d), (X + 2000, Y + d)]) for d in range(100, 2000, 100)]
    pq.write_table(
        pa.table(
            {
                "highway": pa.array(["primary", "residential"] * 9 + ["path"], pa.large_string()),
                "axis": [True] * len(lines),
                "geometry": [shapely.to_wkb(line) for line in lines],
            }
        ),
        folder / "edges.parquet",
    )
    filmed = [shapely.LineString([(X + 400, Y + d), (X + 900, Y + d)]) for d in (100, 500, 900)]
    pq.write_table(
        pa.table(
            {
                "e": [0, 4, 8],
                "band": [1, 1, 1],
                "level": [1, 2, 3],
                "geometry": [shapely.to_wkb(line) for line in filmed],
            }
        ),
        folder / "street_portions.parquet",
    )
    return folder


@pytest.fixture(scope="module")
def build(tmp_path_factory) -> Path:
    return write_build(tmp_path_factory.mktemp("pages"))


def chunk_types(data: bytes) -> list[str]:
    out, i = [], 8
    while i < len(data):
        (size,) = struct.unpack(">I", data[i : i + 4])
        out.append(data[i + 4 : i + 8].decode())
        i += 12 + size
    return out


def check_file(data: bytes) -> Image.Image:
    assert len(data) <= draw_kit.MOST_BYTES == 60_000
    assert set(chunk_types(data)) == {"IHDR", "PLTE", "IDAT", "IEND"}  # no metadata
    image = Image.open(io.BytesIO(data))
    assert image.size == (1200, 630) and image.format == "PNG" and not image.info
    return image


def colours(image: Image.Image) -> set[tuple[int, int, int]]:
    return {c for _, c in image.convert("RGB").getcolors(100_000)}


@pytest.mark.parametrize("code", ["51513", "51001", "51002", "51003", "75056"])
def test_a_commune(build, code):
    image = check_file(draw.commune(build, code))
    assert draw_kit.rgb(draw_kit.ACT) in colours(image)  # its outline


def test_a_departement(build):
    check_file(draw.departement(build, "51"))


def test_an_unknown_place(build):
    with pytest.raises(KeyError):
        draw.commune(build, "99999")
    with pytest.raises(KeyError):
        draw.departement(build, "99")


def test_the_same_data_the_same_bytes(build, tmp_path):
    first = draw.commune(build, "51513")
    again = write_build(tmp_path)  # another copy, read afresh
    draw_data.streets_of.cache_clear()
    assert draw.commune(again, "51513") == first


def test_a_city_in_arrondissements(build):
    scene = draw_data.Build(build).commune("75056")
    assert (scene.name, scene.count, scene.share) == ("Paris", 150, "30")


def test_a_coat_of_arms(build, tmp_path):
    arms = tmp_path / "c" / "51513.png"
    arms.parent.mkdir()
    Image.new("RGBA", (24, 30), (20, 30, 200, 255)).save(arms)
    image = check_file(draw.commune(build, "51513", blasons=tmp_path))
    # In its place, its own blue kept by the palette (a scanline row aside).
    assert image.convert("RGB").getpixel((64 + 34, 52 + 39)) == (20, 30, 200)


def test_without_a_camera_one_line(build):
    scene = draw_data.Build(build).commune("51002")
    assert [r.text for runs in draw_area._figures(scene) for r in runs] == [words.CAMERAS["none"]]


@pytest.mark.parametrize(
    "ratio, text",
    [
        (0.219, "21"),
        (0.01, "1"),
        (0.0099, "0,9"),
        (0.0001, "0,1"),
        (0.00004, "0"),
        (0.0, "0"),
        (math.nan, "0"),
    ],
)
def test_the_share_as_the_panel_writes_it(ratio, text):
    assert draw_data.share_text(ratio) == text


@pytest.mark.parametrize("name", [LONG, "Vaulx-en-Velin", "Y", "L'Haÿ-les-Roses"])
def test_a_title_holds_above_the_signature(name):
    below = 18 + 2 * 67.2
    style, lines = draw_area.title_of(name, below)
    assert "".join(lines).replace(" ", "") == name.upper().replace(" ", "")  # nothing cut
    assert all(draw_kit.width(line, style) <= draw_kit.COLUMN for line in lines)
    top = draw_kit.TOP + draw_kit.SHIELD_H + 22
    assert top + len(lines) * 0.9 * style.size + below <= draw_kit.COLUMN_BOTTOM


def test_many(build, tmp_path):
    codes = ["51513", "51001", "51002", "51", "75056"]
    drawn = draw.all(build, codes, tmp_path)
    assert list(drawn) == codes and len(set(drawn.values())) == len(codes)
    # Two processes at a time give the bytes one drawing gives.
    assert drawn["51513"].read_bytes() == draw.commune(build, "51513")
    assert drawn["51"].read_bytes() == draw.departement(build, "51")
    stamps = {p: p.stat().st_mtime_ns for p in drawn.values()}
    assert draw.all(build, codes, tmp_path) == drawn
    assert {p: p.stat().st_mtime_ns for p in drawn.values()} == stamps


def test_many_again_after_the_cache_is_lost(build, tmp_path):
    first = draw.all(build, ["51001"], tmp_path, workers=1)
    (tmp_path / draw.CACHE).unlink()
    stamp = first["51001"].stat().st_mtime_ns
    assert draw.all(build, ["51001"], tmp_path, workers=1) == first  # the same name
    assert first["51001"].stat().st_mtime_ns == stamp  # not drawn over


def test_a_new_coat_of_arms_draws_again(build, tmp_path):
    out, arms = tmp_path / "out", tmp_path / "arms"
    before = draw.all(build, ["51001"], out, workers=1, blasons=arms)["51001"]
    (arms / "c").mkdir(parents=True)
    Image.new("RGBA", (24, 30), (20, 30, 200, 255)).save(arms / "c" / "51001.png")
    after = draw.all(build, ["51001"], out, workers=1, blasons=arms)["51001"]
    assert after != before


# --- a camera --------------------------------------------------------------------------------

LON, LAT = 4.8335, 45.7625


def disc(metres: float):
    ring = [
        (LON + metres * math.cos(a) / 77_700, LAT + metres * math.sin(a) / 110_574)
        for a in np.linspace(0, 2 * math.pi, 40)
    ]
    ring[-1] = ring[0]
    return {"type": "Polygon", "coordinates": [ring]}


FIELD = [
    {"type": "Feature", "geometry": disc(r), "properties": {"lv": lv, "b": 1, "r": r}}
    for lv, r in ((1, 30), (2, 15), (3, 7))
]
STREETS = [
    {"type": "LineString", "coordinates": [(LON - 0.002, LAT), (LON + 0.002, LAT)]},
    {
        "type": "Feature",
        "geometry": {"type": "LineString", "coordinates": [(LON, LAT - 0.001), (LON, LAT + 0.001)]},
        "properties": {"c": "major", "filmed": True},
    },
]
FULL = {
    "name": "Caméléon Bienveillant",
    "position": (LON, LAT),
    "street": "rue de Brest",
    "town": "Lyon 2e",
    "shape": "dome",
    "owner": "public",
    "height_m": 5.0,
    "reach_m": 30.0,
    "added_by": "pixel_73",
    "field": FIELD,
    "streets": STREETS,
}
HARD = {
    **FULL,
    "name": "Anticonstitutionnellemen",  # 24 signs, no place to break
    "street": "Avenue de la Porte des Deux Rivières et du Chemin des Grandes Vignes Hautes",
    "town": "Saint-Remy-en-Bouzemont-Saint-Genest-et-Isson",
    "shape": "multidome",
    "owner": "private_outdoor",
    "height_m": 12.5,
    "added_by": "un_pseudonyme_de_trente_signes_",
}


@pytest.mark.parametrize(
    "facts",
    [
        FULL,
        HARD,
        {"name": "Œil de Lynx", "position": (LON, LAT)},  # nothing else known
        {**FULL, "height_m": None, "street": None, "added_by": None},
        {**FULL, "shape": "unknown", "owner": "unknown", "field": [], "streets": []},
    ],
    ids=["full", "hard", "bare", "missing", "unknown"],
)
def test_a_camera(facts):
    data = draw.camera(facts)
    check_file(data)
    assert draw.camera(facts) == data
    column = draw_camera.column(facts)
    assert column.bottom() <= draw_kit.COLUMN_BOTTOM


def test_a_line_without_its_fact_is_left_out():
    full = draw_camera.column(FULL)
    assert len(full.blocks) == 5  # name, place, chips, reach, added by
    for key in ("reach_m", "added_by"):
        assert len(draw_camera.column({**FULL, key: None}).blocks) == 4
    assert draw_camera.chips({**FULL, "height_m": None}) == ["DEMI-BOULE", "PUBLIQUE"]
    style = draw_kit.Style(40, draw_kit.INK)
    assert draw_camera.place_lines({**FULL, "street": None}, style) == ["Lyon 2e"]


def test_a_long_street_keeps_the_town():
    style = draw_kit.Style(40, draw_kit.INK)
    lines = draw_camera.place_lines(HARD, style)
    assert len(lines) == 2 and lines[0].startswith("Avenue de la Porte") and "…" in lines[0]
    assert lines[1].startswith("Saint-Remy")
    assert all(draw_kit.width(line, style) <= draw_kit.COLUMN for line in lines)


def test_signs_the_fonts_lack():
    assert draw_kit.clean("Ÿsengrin\u202fŁódź \U0001f4f7  x") == "Ÿsengrin\u00a0Lódź x"


def test_its_field_is_drawn():
    pixels = draw_camera.map_of(FULL).convert("RGB")
    at = (draw_camera.CAMERA_AT[0] - draw_camera.PANEL_X, draw_camera.CAMERA_AT[1])
    found = {c for _, c in pixels.getcolors(100_000)}
    assert draw_kit.rgb(draw_kit.CAM) in found and draw_kit.rgb(draw_kit.ROAD) in found
    assert pixels.getpixel(at) == draw_kit.rgb(draw_kit.CAM)  # the street under it, filmed


def test_the_servers_path_loads_no_reader():
    """A camera's picture on the server: no database, no build's readers, nothing to install
    there but Pillow."""
    code = (
        "import sys\n"
        "from lacarte_pages import draw\n"
        "draw.camera({'name': 'Hibou', 'position': (4.83, 45.76)})\n"
        "unwanted = ('pyarrow', 'geopandas', 'pyproj', 'pmtiles', 'lacarte', 'lacarte_blasons')\n"
        "print([m for m in unwanted if m in sys.modules])"
    )
    run = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, check=True)
    assert run.stdout.strip() == "[]"


def test_the_view_the_streets_must_cover():
    # The corners of the picture, the nearer the camera sees the less of them.
    assert draw_camera.view_metres(22) < 60 < draw_camera.view_metres(180)
    assert draw_camera.view_metres(None) == draw_camera.view_metres(40)


# --- the streets read from the tiles ---------------------------------------------------------


def _varint(n: int) -> bytes:
    out = bytearray()
    while True:
        out.append((n & 0x7F) | (0x80 if n > 0x7F else 0))
        n >>= 7
        if not n:
            return bytes(out)


def _message(*fields) -> bytes:
    out = b""
    for number, value in fields:
        if isinstance(value, int):
            out += _varint(number << 3) + _varint(value)
        else:
            out += _varint(number << 3 | 2) + _varint(len(value)) + value
    return out


def _layer(name: str, *lines: tuple[dict, list[tuple[int, int]]]) -> bytes:
    """A vector tile's layer of lines: each its properties and its points in tile units."""
    zig = lambda v: (v << 1) ^ (v >> 31)  # noqa: E731
    keys, values, features = [], [], []
    for props, points in lines:
        tags = []
        for key, value in props.items():
            keys.append(key) if key not in keys else None
            packed = _message((1, value.encode()) if isinstance(value, str) else (5, value))
            values.append(packed) if packed not in values else None
            tags += [keys.index(key), values.index(packed)]
        commands, x, y = [], 0, 0
        for i, (px, py) in enumerate(points):
            if i < 2:
                commands.append(9 if i == 0 else (len(points) - 1) << 3 | 2)
            commands += [zig(px - x), zig(py - y)]
            x, y = px, py
        packed_tags = b"".join(map(_varint, tags))
        packed_commands = b"".join(map(_varint, commands))
        features.append(_message((2, packed_tags), (3, 2), (4, packed_commands)))
    return _message(
        (15, 2),
        (1, name.encode()),
        *[(2, f) for f in features],
        *[(3, k.encode()) for k in keys],
        *[(4, v) for v in values],
        (5, 4096),
    )


def test_streets_around(tmp_path):
    n = 2**16
    tx = int((LON + 180) / 360 * n)
    ty = int((1 - math.asinh(math.tan(math.radians(LAT))) / math.pi) / 2 * n)
    tile = _message(
        (3, _layer("edges", ({"c": "major"}, [(0, 2000), (4096, 2000), (4096, 2100)]))),
        (
            3,
            _layer(
                "portions",
                ({"b": 1, "c": "major"}, [(0, 2000), (500, 2000)]),
                ({"b": 2, "c": "major"}, [(0, 2000), (900, 2000)]),
            ),
        ),
    )
    path = tmp_path / "streets.pmtiles"
    with path.open("wb") as f:
        writer = Writer(f)
        writer.write_tile(zxy_to_tileid(16, tx, ty), gzip.compress(tile))
        writer.finalize(
            {"tile_type": TileType.MVT, "tile_compression": Compression.GZIP},
            {},
        )
    lon, lat = (tx + 0.5) / n * 360 - 180, LAT
    found = draw_streets.around(path, lon, lat, reach_m=1000)
    assert [f["properties"] for f in found] == [
        {"c": "major", "filmed": False},
        {"c": "major", "filmed": True},  # the standard estimate only
    ]
    west = found[0]["geometry"]["coordinates"][0][0]
    assert west == pytest.approx(tx / n * 360 - 180)
    check_file(draw.camera({**FULL, "position": (lon, lat), "streets": found}))


# --- what the pictures share with the site ----------------------------------------------------


def test_the_sites_own_fonts():
    for name in ("vt323.woff2", "jetbrains-mono-400.woff2"):
        assert (draw_kit.FONTS / name).read_bytes() == (
            ROOT / "web/src/theme/fonts" / name
        ).read_bytes()


def test_the_sites_own_words():
    fr = json.loads((ROOT / "web/src/locales/fr.json").read_text(encoding="utf-8"))
    assert {k: fr[f"go.fiche.kind.{k}"] for k in words.KINDS} == words.KINDS
    assert {k: fr[f"go.fiche.owner.{k}"] for k in words.OWNERS} == words.OWNERS
    assert fr["go.commune.share"] == words.STREETS
    assert fr["go.suivi.by.add"] == words.ADDED_BY


def test_a_sticker_for_every_shape():
    for kind in [*words.KINDS, "unknown"]:
        assert (draw_kit.STICKERS / f"{kind}.png").is_file()
