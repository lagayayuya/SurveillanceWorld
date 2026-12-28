"""The country seen from afar (lacarte_jeu.france): the communes' classes, the départements, the
towns, and the land border, as the browser reads them (web/src/go/france.ts)."""

import json
import math

import pytest

gpd = pytest.importorskip("geopandas")
import shapely  # noqa: E402
from shapely.geometry import Polygon, box  # noqa: E402

from lacarte_jeu import france  # noqa: E402

BUILD_ID = "ci-test-1"
# Two départements side by side in Web Mercator metres, near Besançon: 01 and its enclave, 02.
X, Y, S = 670_000.0, 5_980_000.0, 20_000.0


def sq(x, y, w=1.0, h=1.0):
    return box(X + x * S, Y + y * S, X + (x + w) * S, Y + (y + h) * S)


#          code, dep, cameras, public, % (cautious), % public
COMMUNES = [
    ("01001", "01", 9, 4, 5.0, 4.9),
    ("01002", "01", 3, 0, 5.3, 0.0),
    ("01003", "01", 0, 0, 0.0, 0.0),
    ("02001", "02", 90, 90, 50.0, 50.0),
    ("02002", "02", 1, 1, 0.0, 0.0),
]
SHAPES = [sq(0, 0), sq(0, 1), sq(1, 0, 1, 2), sq(2, 0), sq(2, 1)]


@pytest.fixture
def build(tmp_path):
    rows = [
        {"level": "commune", "code": c, "name": c, "dep": d, "camera_count": n, "n_public": p,
         "filmed_ratio_cautious": hi / 100, "filmed_ratio_cautious_pub": hp / 100, "geometry": g}
        for (c, d, n, p, hi, hp), g in zip(COMMUNES, SHAPES, strict=True)
    ]  # fmt: skip
    for dep, name, parts in (("01", "Ain", SHAPES[:3]), ("02", "Aisne", SHAPES[3:])):
        some = [c for c in COMMUNES if c[1] == dep]
        rows.append(
            {"level": "departement", "code": dep, "name": name, "dep": dep,
             "camera_count": sum(c[2] for c in some), "n_public": sum(c[3] for c in some),
             "filmed_ratio_cautious": 0.081234, "filmed_ratio_cautious_pub": 0.02,
             "geometry": shapely.union_all(parts)}
        )  # fmt: skip
    root = tmp_path / "b"
    root.mkdir()
    gpd.GeoDataFrame(rows, crs=3857).to_crs(4326).to_parquet(root / "areas.parquet")
    return root


def numbers(text):
    """The file's texts, as the browser reads them."""
    out, v, shift = [], 0, 0
    for ch in text:
        k = ord(ch) - 63
        v |= (k & 31) << shift
        shift += 5
        if k < 32:
            out.append(~(v >> 1) if v & 1 else v >> 1)
            v = shift = 0
    return out


def shapes_of(data):
    """Its shapes, in Web Mercator metres."""
    steps, k = iter(numbers(data["arcs"])), france.WORLD / 2 ** data["bits"]
    x = y = 0
    arcs = []
    for n in numbers(data["lengths"]):
        arc = []
        for _ in range(n):
            x, y = x + next(steps), y + next(steps)
            arc.append((x * k - france.WORLD / 2, france.WORLD / 2 - y * k))
        arcs.append(arc)
    out = {}
    # As a browser reads them: the keys that are numbers first.
    for key, text in sorted(data["shapes"].items(), reverse=True):
        last, it = 0, iter(numbers(text))
        polygons = []
        for _ in range(next(it)):
            rings = []
            for _ in range(next(it)):
                ring = []
                for _ in range(next(it)):
                    last += next(it)
                    arc = arcs[last >> 1]
                    arc = arc[::-1] if last & 1 else arc
                    assert not ring or ring[-1] == arc[0], "an arc starts where the last one ended"
                    ring += arc[1:] if ring else arc
                assert ring[0] == ring[-1], "the ring closes"
                rings.append(ring)
            polygons.append(Polygon(rings[0], rings[1:]))
        out[key] = shapely.union_all(polygons)
    return out


def same(a, b):
    """The same place, to a step of the file."""
    return a.symmetric_difference(b).area < 0.05 * b.area


def written(build, tmp_path, communes=()):
    source = tmp_path / "communes.json"
    source.write_text(json.dumps({"communes": dict(communes)}))
    out = tmp_path / "jeu"
    sizes = france.write_france(build, BUILD_ID, out, source)
    files = {p.name: json.loads(p.read_text()) for p in (out / "places").iterdir()}
    assert sizes == {p.name: p.stat().st_size for p in (out / "places").iterdir()}
    return files


def test_a_commune_has_the_class_the_tiles_give_it(build, tmp_path):
    data = written(build, tmp_path)["france.json"]
    got = shapes_of(data)
    assert data["build_id"] == BUILD_ID and data["version"] == france.VERSION
    # 5 % and 5.3 %: class 2, together; 0 % with a camera: class 1; 50 %: 5; no camera: none.
    assert {k for k in got if len(k) == 1} == {"1", "2", "5"} and data["breaks"] == [5, 15, 30, 50]
    assert same(got["land"], shapely.union_all(SHAPES))
    assert same(got["2"], shapely.union_all(SHAPES[:2]))
    assert same(got["1"], SHAPES[4]) and same(got["5"], SHAPES[3])


def test_the_public_cameras_have_their_own_classes(build, tmp_path):
    got = shapes_of(written(build, tmp_path)["france-public.json"])
    assert set(got) == {"1", "5"}
    assert same(got["1"], shapely.union_all([SHAPES[0], SHAPES[4]])) and same(got["5"], SHAPES[3])


def test_a_departement_keeps_its_figures_and_its_neighbour_s_border(build, tmp_path):
    data = written(build, tmp_path)["france.json"]
    got = shapes_of(data)
    assert same(got["01"], shapely.union_all(SHAPES[:3]))
    assert same(got["02"], shapely.union_all(SHAPES[3:]))
    assert got["01"].intersection(got["02"]).area == 0
    assert got["01"].intersection(got["02"]).length > 1.9 * S, "one border for the two"
    # The tiles' own: a name, the cameras, the shares in % to two decimals.
    assert data["departements"]["01"] == {
        "nm": "Ain", "n": 12, "n_pub": 4, "hi": 8.12, "hi_pub": 2.0}  # fmt: skip


def test_the_populous_towns_come_first_a_suburb_not_at_all():
    def at(nom, pop, dx, dep="01"):
        return {"nom": nom, "dep": dep, "pop": pop, "mairie": [5.0 + dx, 46.0]}

    communes = {
        "1": at("Petite", 50_000, 0.5),
        "2": at("Grande", 500_000, 0.0),
        "3": at("Loin", 40_000, 9.0),
        "7": at("Faubourg", 80_000, 0.1),
        "4": at("Village", 900, 20.0),
        "5": at("Ailleurs", 900_000, 3.0, "971"),
        "6": {"nom": "Sans mairie", "dep": "01", "pop": 60_000},
    }
    got = france.towns(communes, {"01"})
    assert [t[0] for t in got] == ["Grande", "Petite", "Loin"]
    assert got[0][1] == round(185 / 360 * 2**france.BITS)


def test_the_country_and_its_waters_for_the_closer_zooms(build, tmp_path):
    assert "border.json" not in written(build, tmp_path), "a region is no country"
    sea = Polygon([(X - S, Y - S), (X + 3 * S, Y - S), (X + 3 * S, Y + 2 * S), (X - S, Y + 2 * S)])
    country = gpd.GeoDataFrame({"geometry": [sea]}, crs=3857).to_crs(4326)
    country.to_file(build / "country.geojson", driver="GeoJSON")
    data = written(build, tmp_path)["border.json"]
    got = shapes_of(data)["land"]
    assert got.symmetric_difference(sea).area < 0.001 * sea.area
    assert math.isclose(got.bounds[2], X + 3 * S, abs_tol=france.WORLD / 2 ** data["bits"])
    # And gone with the country.
    (build / "country.geojson").unlink()
    assert "border.json" not in written(build, tmp_path)
