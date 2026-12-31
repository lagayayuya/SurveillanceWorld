"""The field a camera has on the device before the server has said it (web/src/go/modifier/
viewshed.ts): its table of figures is the rules' (`lacarte-jeu fields-json`), and its frozen cases
are camerafield.field's own (tests/fixtures/field-cases.json, read by web/tests/viewshed.test.ts).

    UPDATE_FIELD_CASES=1 uv run pytest tests/test_fields.py   # regenerate the cases
"""

import json
import os
from pathlib import Path

import pytest
import shapely
from shapely import Polygon, box

from lacarte import buildings, camerafield, optics
from lacarte.viewshed import ObstacleIndex
from lacarte_jeu import cli, fields, rules

FILE = Path(__file__).parent / "fixtures" / "field-cases.json"

# Raw footprints, as the basemap draws them: neither merged nor closed. Metres.
NORTH = [box(x, 8, x + 9.95, 18) for x in range(-60, 60, 10)]  # a row, 5 cm between houses
SOUTH = [box(x, -20, x + 12, -4) for x in range(-72, 72, 12)]  # a row, its walls shared
STREET = [*NORTH, *SOUTH]
BLOCK = [box(0, 0, 30, 40), box(60, -50, 80, 50)]
COURT = [Polygon([(-30, -30), (30, -30), (30, 30), (-30, 30)],
                 [[(-10, -10), (12, -10), (12, 14), (-10, 14)]])]  # fmt: skip
TILTED = [Polygon([(10, 0), (30, 12), (22, 25), (2, 13)]), box(-40, -30, -10, -12)]
SCENES = {"open": [], "street": STREET, "block": BLOCK, "court": COURT, "tilted": TILTED}

# scene, kind, directions, (height, tilt) or None, where, put there by hand
CASES = {
    "open_unknown": ("open", "unknown", [], None, (0, 0), True),
    "open_doorbell": ("open", "doorbell", [45.0], None, (0, 0), False),
    "open_fixed_low": ("open", "fixed", [200.0], (2.0, 10.0), (0, 0), True),
    "open_dome_steep": ("open", "dome", [], (7.0, 45.0), (0, 0), True),
    "street_fixed": ("street", "fixed", [90.0], None, (3, 7.5), False),
    "street_dome_on_the_wall": ("street", "dome", [], None, (3, 8), False),
    "street_fixed_across": ("street", "fixed", [180.0], (4.0, 25.0), (-5, 7), True),
    "street_ptz": ("street", "ptz", [90.0], None, (14, 2), True),
    "block_alpr": ("block", "alpr", [90.0], None, (31, 20), False),
    "block_behind_the_wall": ("block", "dome", [270.0], None, (2, 20), False),
    "block_two_directions": ("block", "fixed", [0.0, 180.0], None, (45, 0), True),
    "block_too_deep": ("block", "dome", [], None, (15, 20), False),
    "block_under_a_roof": ("block", "dome", [270.0], None, (3, 20), True),
    "block_deep_under_a_roof": ("block", "fixed", [], None, (15, 20), True),
    "court_multidome": ("court", "multidome", [10.0], None, (0, 0), True),
    "court_panorama": ("court", "panorama", [], (4.0, 25.0), (5, 5), False),
    "tilted_dome": ("tilted", "dome", [60.0], None, (-9, -11), True),
    "tilted_corner": ("tilted", "unknown", [], None, (10, 0), False),
}  # fmt: skip


def field(scene: str, kind: str, directions, mount, at, placed) -> dict:
    return camerafield.field(
        {
            "camera_id": "c", "geom_certainty": "default", "x": at[0], "y": at[1],
            "directions": directions, "fov_deg": optics.opening_deg(kind),
            "range_m": optics.max_reach(kind), "kind": kind, "mount": mount, "placed": placed,
        },
        ObstacleIndex(buildings.prepare(SCENES[scene])),
        with_qa=False,
    )  # fmt: skip


def rings(poly: Polygon) -> list:
    return [[[round(x, 3), round(y, 3)] for x, y in r.coords] for r in
            (poly.exterior, *poly.interiors)]  # fmt: skip


def compute() -> dict:
    shown = {name: i for i, name in enumerate(optics.DISPLAYED_LEVELS, start=1)}
    cases = {}
    for name, (scene, kind, directions, mount, at, placed) in CASES.items():
        f = field(scene, kind, directions, mount, at, placed)
        cases[name] = {
            "scene": scene, "kind": kind, "directions": directions,
            "mount": list(mount) if mount else None, "at": list(at), "placed": placed,
            "origin": [round(f["x"], 6), round(f["y"], 6)], "inside": f["inside_building"],
            "bands": [
                {"lv": shown[b["level"]], "b": b["band"], "r": optics.label_m(b["reach_m"]),
                 "polygons": [rings(p) for p in shapely.get_parts(shapely.from_wkb(b["wkb"]))]}
                for b in f["bands"]
                if b["level"] in shown and b["band"] in optics.shown_estimates()
            ],
        }  # fmt: skip
    return {"scenes": {k: [rings(p) for p in v] for k, v in SCENES.items()}, "cases": cases}


def test_the_browser_s_table_is_the_rules_own():
    assert cli.main(["fields-json", "--check"]) == 0
    table = json.loads(fields.BROWSER_JSON.read_text())
    assert set(table["kinds"]) == {*rules.game()["rarity"]["kinds"]["values"]}
    for kind, row in table["kinds"].items():
        assert sum(w for *_, w in row["samples"]) == pytest.approx(1, abs=1e-4), kind


def test_the_shared_cases_are_the_build_s_own_fields():
    expected = compute()
    if os.environ.get("UPDATE_FIELD_CASES") == "1":
        FILE.write_text(json.dumps(expected, separators=(",", ":")) + "\n")
    stored = json.loads(FILE.read_text())
    assert stored["scenes"] == json.loads(json.dumps(expected["scenes"]))
    assert list(stored["cases"]) == list(expected["cases"])
    for name, want in expected["cases"].items():
        got = stored["cases"][name]
        assert (got["origin"], got["inside"]) == (want["origin"], want["inside"]), name
        assert [(b["lv"], b["b"]) for b in got["bands"]] == [
            (b["lv"], b["b"]) for b in want["bands"]
        ], name
        for g, w in zip(got["bands"], want["bands"], strict=True):
            a, b = (shapely.MultiPolygon([Polygon(p[0], p[1:]) for p in x["polygons"]])
                    for x in (g, w))  # fmt: skip
            assert shapely.make_valid(a).symmetric_difference(shapely.make_valid(b)).area < 0.5
