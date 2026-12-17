"""lacarte_jeu.tables on a made-up build of two communes: the pair table, the communes'
gauges, flags and counts, checked against areas.parquet as the build counts them."""

import json

import geopandas as gpd
import pytest
from shapely import Point, box

from lacarte import regions
from lacarte_jeu import cli, tables

KINDS = ["dome", "multidome", "fixed", "ptz", "panorama", "alpr", "doorbell", "unknown"]
A = box(650_000, 6_860_000, 651_000, 6_861_000)
B = box(651_000, 6_860_000, 652_000, 6_861_000)


def cam(i, x, kind, op, *, kc="estimated", hc="default", dc="default", tilt=None, **extra):
    row = {"camera_id": f"n{i}", "kind": kind, "kind_certainty": kc, "operator_class": op,
           "height_certainty": hc, "direction_certainty": dc, "tilt_deg": tilt,
           "is_camera": True, "gone": False, "geometry": Point(x, 6_860_500)}  # fmt: skip
    return row | extra


CAMERAS = [
    # A: 3 small domes (one fully surveyed), a tube, an unknown shape: 16 of 30 lines.
    cam(1, 650_100, "dome", "public", hc="estimated", dc="estimated", tilt=30.0),
    cam(2, 650_200, "dome", "public"),
    cam(3, 650_300, "dome", "public"),
    cam(4, 650_400, "fixed", "private_outdoor"),
    cam(5, 650_500, "unknown", "unknown", kc="default"),
    cam(6, 650_600, "dome", "public", gone=True),  # verified gone: not counted
    cam(7, 650_700, "dome", "public", is_camera=False),  # not a camera
    # B: three unknown shapes and a LAPI of unknown owner: 5 of 24 lines, little surveyed.
    cam(8, 651_100, "unknown", "unknown", kc="default"),
    cam(9, 651_200, "unknown", "unknown", kc="default"),
    cam(10, 651_300, "unknown", "unknown", kc="default"),
    cam(11, 651_400, "alpr", "unknown"),
]


def area(code, geom, counts, parent=None):
    return {"level": "commune", "code": code, "parent": parent, "camera_count": sum(counts),
            **{f"n_kind_{k}": n for k, n in zip(KINDS, counts, strict=True)},
            "geometry": geom}  # fmt: skip


def make_build(root, a_counts=(3, 0, 1, 0, 0, 0, 0, 1)):
    root.mkdir()
    (root / "tiles").mkdir()
    (root / "tiles" / "meta.json").write_text(json.dumps({"build_id": "ci-test-1"}))
    gpd.GeoDataFrame(CAMERAS, crs="EPSG:2154").to_parquet(root / "cameras_applied.parquet")
    areas = [area("69381", A, a_counts, parent="69123"), area("69382", B, (0, 0, 0, 0, 0, 1, 0, 3))]
    dep = {"level": "departement", "code": "69", "parent": None, "camera_count": 9,
           **{f"n_kind_{k}": 0 for k in KINDS}, "geometry": A.union(B)}  # fmt: skip
    g = gpd.GeoDataFrame([*areas, dep], crs="EPSG:2154").to_crs("EPSG:4326")
    g.to_parquet(root / "areas.parquet")
    return root


def test_the_tables_of_a_made_up_build(tmp_path):
    t = tables.compute(make_build(tmp_path / "b"), "ci")
    assert t["build_id"] == "ci-test-1" and t["cameras"] == 9 and t["kinds"] == KINDS
    assert t["communes"] == {
        "69381": [16, 30, 0, [3, 0, 1, 0, 0, 0, 0, 1]],
        "69382": [5, 24, 1, [0, 0, 0, 0, 0, 1, 0, 3]],
    }
    assert t["parents"] == {"69381": "69123"}
    assert t["pair_counts"]["dome"]["public"] == 3 and t["pairs"]["dome"]["public"] == "common"
    assert t["pairs"]["multidome"]["public"] == "very_rare"  # no camera: très rare
    assert set(t["pairs"]) == set(KINDS) and all(len(v) == 4 for v in t["pairs"].values())
    s = t["summary"]
    assert s["communes_little_surveyed"] == 1 and s["cameras_in_little_surveyed"] == 4
    # Domes and A's unknown shape common, the tube and the LAPI unique (alone of their
    # shape), B's unknown shapes one step up.
    assert s["cameras_per_step"] == {"common": 4, "uncommon": 3, "rare": 0, "very_rare": 0,
                                     "unique": 2}  # fmt: skip
    path = tables.write(t, tmp_path / "out")
    assert json.loads(path.read_text()) == t


def test_counts_that_differ_from_the_build_s_stop(tmp_path):
    with pytest.raises(ValueError, match="69381"):
        tables.compute(make_build(tmp_path / "b", a_counts=(2, 0, 1, 0, 0, 0, 0, 1)), "ci")


def test_the_command(tmp_path, capsys):
    build = make_build(tmp_path / "b")
    assert cli.main(["tables", "--region", "ci", "--build", str(build)]) == 0
    assert json.loads((build / "jeu" / "tables.json").read_text())["cameras"] == 9
    assert "1 little surveyed" in capsys.readouterr().out
    assert cli.main(["rules-json", "--check"]) == 0


@pytest.mark.skipif(
    not (regions.BUILD_ROOT / "ci" / "areas.parquet").exists(), reason="no CI build here"
)
def test_the_ci_build_s_tables():
    t = tables.compute(regions.BUILD_ROOT / "ci", "ci")
    assert t["cameras"] > 0 and t["summary"]["unplaced"] == 0
    assert sum(t["summary"]["cameras_per_step"].values()) == t["cameras"]
