"""The map's public files name no private person (rules/names.yaml operator_persons):
meta.json's operators and each camera's index into them (lacarte.camerafilters)."""

import json

import geopandas as gpd
import pandas as pd
from shapely import Point

from lacarte import camerafilters, normalize


def test_a_person_s_name_leaves_the_operators_and_the_camera_keeps_its_class():
    ops = ["SNCF", "M. Untel", "SNCF", "Marie et Paul Untel", "Lycée Jean Moulin", None]
    rows = [
        normalize.normalize_row(f"n{i}", 1, "2026-01-01T00:00:00+00:00",
                                json.dumps({"operator": op, "operator:type": "private"}
                                           if op else {}))[0]
        for i, op in enumerate(ops)
    ]  # fmt: skip
    cams = gpd.GeoDataFrame(rows, geometry=[Point(i, 0) for i in range(len(rows))], crs=2154)
    assert "M. Untel" in set(cams.operator_norm)  # the database keeps it, for the team
    views = pd.DataFrame({"camera_id": cams.camera_id, "snapped": False,
                          "inside_building": False, "area_m2": 500.0})  # fmt: skip
    filters, lists = camerafilters.camera_filters(cams, views)
    assert sorted(lists["operators"]) == ["Lycée Jean Moulin", "SNCF"]
    named = [lists["operators"][f["op"]] if "op" in f else None for f in filters.values()]
    assert named == ["SNCF", None, "SNCF", None, "Lycée Jean Moulin", None]
    assert set(cams.operator_class[[1, 3]]) == {"private_outdoor"}
    assert "Untel" not in json.dumps([filters, lists])
