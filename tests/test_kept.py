"""lacarte_jeu.kept: the tiles a commune kept on a device holds and what they weigh, against the
archives read tile by tile, and the same tiles as the browser's own copy of the rule
(web/tests/offline-cover.test.ts, on the same fixture)."""

import json
from pathlib import Path

from pmtiles.reader import MmapSource, Reader

from lacarte import regions
from lacarte_jeu import cli, kept

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = json.loads((ROOT / "tests" / "fixtures" / "kept-cover.json").read_text())
BASEMAP = ROOT / "tests" / "fixtures" / "ci-basemap.pmtiles"


def test_the_tiles_of_a_frame_are_those_the_browser_takes():
    assert {k: list(v) for k, v in kept.ZOOMS.items()} == FIXTURE["zooms"]
    for case in FIXTURE["frames"]:
        for z, (x0, y0, x1, y1) in case["tiles"].items():
            got = set(kept.cover(tuple(case["frame"]), int(z)))
            want = {(int(z), x, y) for x in range(x0, x1 + 1) for y in range(y0, y1 + 1)}
            assert got == want, (case["name"], z)


def test_a_frame_s_weight_is_that_of_its_tiles_read_one_by_one():
    """The directories give every tile of the zooms asked, where it is and how long."""
    zmin, zmax = kept.ZOOMS["basemap"]
    held = kept.tiles_of(BASEMAP, zmin, zmax)
    with BASEMAP.open("rb") as f:
        get = MmapSource(f)
        reader = Reader(get)
        start = reader.header()["tile_data_offset"]
        h = reader.header()
        frame = tuple(h[k] / 1e7 for k in ("min_lon_e7", "min_lat_e7", "max_lon_e7", "max_lat_e7"))
        asked = [t for z in range(zmin, zmax + 1) for t in kept.cover(frame, z)]
        read = {t: reader.get(*t) for t in asked}
        there = {t for t, tile in read.items() if tile}
        assert there and there == {t for t in asked if t in held}
        for t in there:
            offset, length = held[t]
            assert get(start + offset, length) == read[t]
    # A tile the archive stores once (the sea, a field without a road) is counted once.
    one = {name: {} for name in kept.ZOOMS}
    one["basemap"] = {(10, 516, 352): (0, 7), (10, 517, 352): (0, 7), (11, 1033, 704): (7, 5)}
    assert kept.tile_bytes(one, (1.5, 48.8, 2.1, 48.85)) == 12


def test_a_city_is_its_arrondissements_together():
    communes = {
        "75056": {"cameras": 3, "frame": None},
        "75101": {"parent": "75056", "frame": [2.32, 48.85, 2.35, 48.87]},
        "75102": {"parent": "75056", "frame": [2.33, 48.86, 2.36, 48.88]},
        "75999": {"cameras": 0},
    }
    assert kept.frame_of("75056", communes) == (2.32, 48.85, 2.36, 48.88)
    assert kept.frame_of("75101", communes) == (2.32, 48.85, 2.35, 48.87)
    assert kept.frame_of("75999", communes) is None


def test_the_command_weighs_every_commune_the_map_draws(tmp_path, capsys):
    build = regions.load("ci").build_dir
    if not (build / "tiles" / "streets.pmtiles").exists():
        import pytest

        pytest.skip("no CI build here")
    source = tmp_path / "communes.json"
    source.write_text(json.dumps({
        "departements": {}, "epcis": {},
        "communes": {"92026": {"nom": "Courbevoie", "dep": "92", "pop": 82000, "epci": None}},
    }))  # fmt: skip
    assert cli.tables("ci", None, tmp_path / "jeu", source) == 0
    assert "communes weighed" in capsys.readouterr().out
    place = json.loads((tmp_path / "jeu" / "places" / "92.json").read_text())
    framed = {c: v for c, v in place["communes"].items() if v.get("frame")}
    assert framed and all(v["kept_kb"] > 50 for v in framed.values())
    assert all("kept_kb" not in v for c, v in place["communes"].items() if c not in framed)
