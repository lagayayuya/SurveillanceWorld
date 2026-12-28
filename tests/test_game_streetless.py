"""The cameras that colour no street of the map (lacarte_jeu.streetless): places/streetless.json."""

import json

import geopandas as gpd
import pandas as pd
import pytest
from shapely import Point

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


def part(root, cameras, portions, axis=(True, False)):
    root.mkdir()
    pd.DataFrame({"axis": list(axis)}).to_parquet(root / "edges.parquet")
    pd.DataFrame(portions, columns=["e", "band", "cameras"]).to_parquet(
        root / "street_portions.parquet"
    )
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
    whole = part(tmp_path / "whole", CAMERAS[:2], [])
    pd.DataFrame({"camera_id": ["n1", "n2"], "rank": [1, 0]}).to_parquet(
        whole / "camera_owners.parquet"
    )
    got = read(streetless.streetless(whole, BUILD_ID, [one, two], {}))
    assert [(c, always) for c, _, always in got] == [("n2", True), ("n1", False)]


def test_the_file(tmp_path):
    build = part(tmp_path / "b", CAMERAS, PORTIONS)
    size = streetless.write_streetless(build, BUILD_ID, tmp_path / "jeu", [build], COMMUNES)
    path = tmp_path / "jeu" / "places" / "streetless.json"
    assert size == path.stat().st_size
    assert json.loads(path.read_text())["always"] == 3
    # A build without its portions (a test's): no file, no false answer.
    (build / "street_portions.parquet").unlink()
    assert streetless.write_streetless(build, BUILD_ID, tmp_path / "jeu", [build], COMMUNES) is None
    assert not path.exists()
