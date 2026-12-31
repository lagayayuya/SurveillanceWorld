"""lacarte_jeu.tables on a made-up build of two communes: the pair table, the communes'
gauges, flags and counts, checked against areas.parquet as the build counts them."""

import json
import math

import geopandas as gpd
import pytest
from shapely import Point, box

from lacarte import tiles
from lacarte.camerafilters import OP_CODE
from lacarte_jeu import cli, positions, postcodes, tables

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
    # B: three unknown shapes, a LAPI of unknown owner (its tilt offered): 6 of 24 lines.
    cam(8, 651_100, "unknown", "unknown", kc="default"),
    cam(9, 651_200, "unknown", "unknown", kc="default"),
    cam(10, 651_300, "unknown", "unknown", kc="default"),
    cam(11, 651_400, "alpr", "unknown"),
]


def area(code, geom, counts, parent=None, name="Commune"):
    return {"level": "commune", "code": code, "name": name, "dep": "69", "parent": parent,
            "camera_count": sum(counts), "n_public": 0,
            "filmed_ratio_cautious": 0.1, "filmed_ratio_cautious_pub": 0.0,
            **{f"n_kind_{k}": n for k, n in zip(KINDS, counts, strict=True)},
            "geometry": geom}  # fmt: skip


def filter_table(cams):
    """tiles/cameras.json's kinds and operators' classes, by compact number."""
    order = cams.assign(n=cams.camera_id.map(tiles.compact_ids(cams.camera_id))).sort_values("n")
    ops = [OP_CODE[o] for o in order.operator_class]
    return {"kinds": KINDS, "ops": sorted(set(ops)),
            "k": [KINDS.index(k) for k in order.kind],
            "o": [sorted(set(ops)).index(o) for o in ops]}  # fmt: skip


def make_build(root, a_counts=(3, 0, 1, 0, 0, 0, 0, 1)):
    root.mkdir()
    (root / "tiles").mkdir()
    (root / "tiles" / "meta.json").write_text(json.dumps({"build_id": "ci-test-1"}))
    cams = gpd.GeoDataFrame(CAMERAS, crs="EPSG:2154")
    cams.to_parquet(root / "cameras_applied.parquet")
    (root / "tiles" / "cameras.json").write_text(json.dumps(filter_table(cams)))
    areas = [area("69381", A, a_counts, parent="69123"), area("69266", B, (0, 0, 0, 0, 0, 1, 0, 3))]
    dep = {"level": "departement", "code": "69", "name": "Rhône", "dep": "69", "parent": None,
           "camera_count": 9, "n_public": 0,
           "filmed_ratio_cautious": 0.1, "filmed_ratio_cautious_pub": 0.0,
           **{f"n_kind_{k}": 0 for k in KINDS}, "geometry": A.union(B)}  # fmt: skip
    g = gpd.GeoDataFrame([*areas, dep], crs="EPSG:2154").to_crs("EPSG:4326")
    g.to_parquet(root / "areas.parquet")
    frames = {"69": ["Rhône", "69", [4.8, 45.7, 4.9, 45.8]],
              "69381": ["Lyon 1er Arrondissement", "69", [4.8, 45.7, 4.85, 45.8]],
              "69266": ["Villeurbanne", "69", [4.85, 45.7, 4.9, 45.8]]}  # fmt: skip
    (root / "tiles" / "areas.json").write_text(json.dumps(frames))
    return root


def test_the_tables_of_a_made_up_build(tmp_path):
    t = tables.compute(make_build(tmp_path / "b"), "ci")
    assert t["build_id"] == "ci-test-1" and t["cameras"] == 9 and t["kinds"] == KINDS
    assert t["communes"] == {
        "69381": [16, 30, 0, [3, 0, 1, 0, 0, 0, 0, 1]],
        "69266": [6, 24, 1, [0, 0, 0, 0, 0, 1, 0, 3]],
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


SOURCE = {
    "communes": {
        "69123": {"nom": "Lyon", "dep": "69", "pop": 500_000, "epci": "E1"},
        "69266": {"nom": "Villeurbanne", "dep": "69", "pop": 150_000, "epci": "E1"},
        "69003": {"nom": "Albigny-sur-Saône", "dep": "69", "pop": 3000, "epci": "E1"},
        "69004": {"nom": "Alix", "dep": "69", "pop": 0, "epci": "E2"},
        "01001": {"nom": "L'Abergement-Clémenciat", "dep": "01", "pop": 860, "epci": "E3"},
    },
    "epcis": {"E1": "Métropole de Lyon", "E2": "CC Beaujolais Pierres Dorées", "E3": "CC X"},
    "departements": {"69": "Rhône", "01": "Ain"},
}


def test_the_panels_figures(tmp_path):
    build = make_build(tmp_path / "b")
    source = tmp_path / "communes.json"
    source.write_text(json.dumps(SOURCE))
    places = tables.compute_places(build, tables.compute(build, "ci"), source)
    assert set(places) == {"69"}  # only the build's départements
    p = places["69"]
    assert p["build_id"] == "ci-test-1"
    assert p["departement"] == {"code": "69", "name": "Rhône", "cameras": 9, "surveyed": 22,
                                "lines": 54, "population": 653_000, "per_1000": 0.0,
                                "rank": 1, "of": 1, "frame": [4.8, 45.7, 4.9, 45.8]}  # fmt: skip
    c = p["communes"]
    assert set(c) == {"69123", "69381", "69266", "69003", "69004"}
    # Where the map frames each (tiles/areas.json, 0.9 MB for the country); a city is its
    # arrondissements' together, a commune the map does not draw has none.
    assert c["69381"]["frame"] == [4.8, 45.7, 4.85, 45.8]
    assert c["69266"]["frame"] == [4.85, 45.7, 4.9, 45.8]
    assert not any("frame" in c[k] for k in ("69123", "69003", "69004"))
    # Lyon holds its arrondissement's figures; the arrondissement points to it.
    metro = {"code": "E1", "name": "Métropole de Lyon", "kind": "metropole"}
    assert c["69123"] == {"name": "Lyon", "cameras": 5, "surveyed": 16, "lines": 30,
                          "population": 500_000, "per_1000": 0.0,
                          "epci": {**metro, "rank": 2, "of": 3}}  # fmt: skip
    assert c["69381"]["parent"] == "69123" and c["69381"]["cameras"] == 5
    assert c["69381"]["population"] is None and c["69381"]["epci"] is None
    assert c["69266"]["epci"] == {**metro, "rank": 1, "of": 3}  # 4 / 150,000 > 5 / 500,000
    assert c["69003"]["cameras"] == 0 and c["69003"]["epci"]["rank"] == 3
    # No population: « non lu », never 0; a rank needs two members with a population.
    assert c["69004"]["population"] is None and c["69004"]["per_1000"] is None
    assert c["69004"]["epci"] == {"code": "E2", "name": "CC Beaujolais Pierres Dorées",
                                  "kind": "cc", "rank": None, "of": None}  # fmt: skip
    assert {s["licence"] for s in p["sources"]} == {"ODbL 1.0", "Licence Ouverte 2.0"}
    size = tables.write_places(places, tmp_path / "out")
    assert json.loads((tmp_path / "out" / "places" / "69.json").read_text()) == p
    assert size == (tmp_path / "out" / "places" / "69.json").stat().st_size


def test_an_arrondissement_s_population_and_its_rank_in_its_city(tmp_path):
    """Paris 9e, Lyon 1er…: the population of ADMIN EXPRESS (the register's source lists the
    city alone), the cameras per inhabitant, the rank among the city's arrondissements."""
    import geopandas as gpd
    import pandas as pd
    from shapely import box

    build = make_build(tmp_path / "b")
    areas = gpd.read_parquet(build / "areas.parquet")
    other = areas[areas.code == "69381"].assign(
        code="69382", name="Lyon 2e Arrondissement", geometry=[box(0, 0, 1, 1)]
    )
    gpd.GeoDataFrame(pd.concat([areas, other]), crs=areas.crs).to_parquet(build / "areas.parquet")
    folder = tmp_path / "root" / "data" / "src" / "admin-express-2026"
    folder.mkdir(parents=True)
    pd.DataFrame({"code_insee": ["69381", "69382"], "population": [2000, 1000]}).to_parquet(
        folder / "arrondissement_municipal.parquet"
    )
    source = tmp_path / "communes.json"
    source.write_text(json.dumps(SOURCE))
    t = {"build_id": "ci-test-1",
         "communes": {"69381": [16, 30, 0, []], "69382": [6, 24, 0, []]}}  # fmt: skip
    file = tables.arrondissements_source(tmp_path / "root")
    assert file == folder / "arrondissement_municipal.parquet"
    places = tables.compute_places(build, t, source, file)
    c = places["69"]["communes"]
    assert (c["69381"]["population"], c["69381"]["per_1000"]) == (2000, 2.5)
    assert c["69381"]["city"] == {"rank": 2, "of": 2}  # 5 / 2,000 < 4 / 1,000
    assert c["69382"]["city"] == {"rank": 1, "of": 2}
    assert c["69123"]["population"] == 500_000 and "city" not in c["69123"]
    assert places["69"]["departement"]["population"] == 653_000  # the city once
    assert len(places["69"]["sources"]) == 3
    # Without the file: « non lu », as before.
    assert tables.arrondissements_source(tmp_path / "nowhere") is None
    c = tables.compute_places(build, t, source)["69"]["communes"]
    assert c["69381"]["population"] is None and c["69381"]["city"] == {"rank": None, "of": None}


def test_per_1000_and_ranks():
    assert tables.per_1000(4, 1000) == 4.0
    assert tables.per_1000(1, 2000) == 0.5
    assert tables.per_1000(1, 20_000) == 0.1  # 0.05 rounds half up, as placedata.ts
    assert tables.per_1000(3, 0) is None and tables.per_1000(3, None) is None
    assert tables.rank_by_ratio({"a": (1, 10), "b": (2, 10), "c": (2, 10), "d": (5, 0)}) == {
        "a": (3, 3),
        "b": (1, 3),
        "c": (1, 3),
    }
    kinds = ["Métropole de Lyon", "Eurométropole de Strasbourg", "Metz Métropole", "CA X",
             "CU Y", "CC Z", "Syndicat"]  # fmt: skip
    assert [tables.epci_kind(k) for k in kinds] == [
        "metropole",
        "metropole",
        "metropole",
        "ca",
        "cu",
        "cc",
        None,
    ]


def test_the_command(tmp_path, capsys):
    build = make_build(tmp_path / "b")
    source = tmp_path / "communes.json"
    source.write_text(json.dumps(SOURCE))
    args = ["tables", "--region", "ci", "--build", str(build), "--places-source", str(source)]
    assert cli.main(args) == 0
    assert json.loads((build / "jeu" / "tables.json").read_text())["cameras"] == 9
    assert json.loads((build / "jeu" / "places" / "69.json").read_text())["communes"]
    out = capsys.readouterr().out
    assert "1 little surveyed" in out and "places: 1 départements" in out
    # This build has no streets: their table is not written, and a deploy, which asks for it, stops.
    assert "streets: no ways, not written" in out
    assert not (build / "jeu" / "streets.json").exists()
    assert (build / "jeu" / "cameras.json").exists() and (build / "jeu" / "units.wkb").exists()
    assert len(json.loads((build / "jeu/places/positions.json").read_text())["x"]) == len(CAMERAS)
    whole = json.loads((build / "jeu/places/france.json").read_text())
    assert list(whole["departements"]) == ["69"] and whole["build_id"] == "ci-test-1"
    assert cli.main(["rules-json", "--check"]) == 0


def test_the_api_s_index_places_cameras_as_the_build_does(tmp_path):
    """cameras.json: each camera's unit code (never its name, not unique nationally), every
    unit's name and the arrondissements' commune's; units.wkb: the outlines, read one at a
    time by the API to place an added camera."""
    from lacarte.api import gametables

    build = make_build(tmp_path / "b")
    t, index, shapes = tables.compute_all(build, "ci")
    assert t == tables.compute(build, "ci")
    assert index["build_id"] == "ci-test-1" and index["crs"] == 2154
    assert index["communes"] == {"69381": ["n1", "n2", "n3", "n4", "n5"],
                                 "69266": ["n10", "n11", "n8", "n9"]}  # fmt: skip
    assert index["names"] == {"69381": "Commune", "69266": "Commune"}
    assert index["parent_names"] == {"69123": "Commune"}
    assert index["departements"] == {"69": "Rhône"}
    tables.write(t, tmp_path / "jeu")
    tables.write_index(index, shapes, tmp_path / "jeu")
    loaded = gametables.read(tmp_path / "jeu")
    assert loaded.camera_commune["n4"] == "69381" and loaded.town("69381") == "69123"
    assert loaded.place(650_500, 6_860_500) == "69381"
    assert loaded.place(651_500, 6_860_500) == "69266"
    assert loaded.place(700_000, 6_860_500) is None  # beyond the rescue distance
    assert loaded.mapped("69381") and not loaded.mapped("01001")


def test_parent_names_are_the_words_the_arrondissements_share():
    import pandas as pd

    units = pd.DataFrame({
        "name": ["Lyon 1er Arrondissement", "Lyon 2e Arrondissement", "Paris 1er Arrondissement",
                 "Paris 10e Arrondissement", "Paris 2e Arrondissement", "Bron"],
        "parent": ["69123", "69123", "75056", "75056", "75056", None],
    })  # fmt: skip
    assert tables.parent_names(units) == {"69123": "Lyon", "75056": "Paris"}


def test_the_postal_codes_of_the_builds_units(tmp_path):
    """La Poste's file (Latin-1, one row per commune, code and locality) as {code: units}."""
    f = tmp_path / "codes.csv"
    f.write_bytes(
        "#Code_commune_INSEE;Nom_de_la_commune;Code_postal;Libellé_d_acheminement;Ligne_5\n"
        "69381;LYON 01;69001;LYON;\n69266;VILLEURBANNE;69100;VILLEURBANNE;\n"
        "69266;VILLEURBANNE;69100;VILLEURBANNE;CUSSET\n97101;LES ABYMES;97139;LES ABYMES;\n"
        .encode("latin-1")
    )  # fmt: skip
    assert postcodes.read(f, {"69381", "69266"}) == {"69001": ["69381"], "69100": ["69266"]}


def test_the_cameras_positions_by_their_compact_number(tmp_path):
    """places/positions.json: every camera where the build puts it, in the tiles' numbers; what
    is no camera and what is gone, apart; refused when the numbers are not the tiles'."""
    build = make_build(tmp_path / "b")
    cams = gpd.read_parquet(build / "cameras_applied.parquet")
    n = tiles.compact_ids(cams.camera_id)
    order = sorted(range(len(cams)), key=lambda i: n[cams.camera_id[i]])
    size = positions.write_positions(build, "ci-test-1", tmp_path / "jeu")
    text = (tmp_path / "jeu" / "places" / "positions.json").read_text()
    p = json.loads(text)
    assert size == len(text) and p["build_id"] == "ci-test-1"
    assert p["gone"] == [n["n6"]] and p["skip"] == [n["n7"]]
    at = cams.to_crs(4326).geometry
    x = y = 0
    for rank, i in enumerate(order):
        x, y = x + p["x"][rank], y + p["y"][rank]
        dx = (x / p["scale"] - at.x[i]) * 111_320 * math.cos(math.radians(at.y[i]))
        dy = (y / p["scale"] - at.y[i]) * 111_320
        assert math.hypot(dx, dy) < 3.4  # half a step each way, metres

    assert p["shared"] == [] and p["id"] == []  # each on a place of its own

    table = filter_table(cams)
    table["k"][0] = (table["k"][0] + 1) % len(KINDS)
    (build / "tiles" / "cameras.json").write_text(json.dumps(table))
    with pytest.raises(ValueError, match="differ at 0"):
        positions.write_positions(build, "ci-test-1", tmp_path / "jeu")


def test_the_cameras_a_place_alone_cannot_tell_have_their_ids():
    """The living layer knows a camera by its id and its place, the filters by its number: where
    a place names two cameras (the same once rounded, or a rounding apart), the file says which."""
    step = 1 / positions.SCALE
    at = [
        (2.0, 49.0),
        (2.0 + step / 5, 49.0),  # rounded to the first one's place
        (2.0 + 3 * step, 49.0),  # alone
        (2.0 + 5.5 * step, 49.0),  # half way: read as 5 or as 6…
        (2.0 + 6 * step, 49.0),  # …where this one is
        (2.0, 49.0),  # no camera: names nothing
        (2.0 + 3 * step, 49.0),  # no camera, on the lone one's place
    ]
    cameras = [True, True, True, True, True, False, False]
    assert positions.shared(at, cameras) == [0, 1, 3, 4]
    assert positions.id_steps(["n10", "n25", "w3", "n20"]) == [10, 15, "w3", -5]
