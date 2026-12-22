"""The communes' outlines of the account's page (lacarte_jeu.outlines): one file per
département, the shared borders written once, a commune's neighbours always with it."""

import json

import pytest

gpd = pytest.importorskip("geopandas")
from shapely.geometry import Polygon, box  # noqa: E402

from lacarte_jeu import outlines  # noqa: E402

# Metres (Lambert-93) around Besançon: two communes of 01 side by side, one of 02 touching the
# second, one of 02 far away, an enclave in the first with its hole.
X, Y = 927_000.0, 6_685_000.0


def sq(x, y, w=4000.0, h=4000.0):
    return box(X + x, Y + y, X + x + w, Y + y + h)


@pytest.fixture(scope="module")
def units():
    enclave = sq(1500, 1500, 1000, 1000)
    first = Polygon(sq(0, 0).exterior, [enclave.exterior])
    rows = [
        ("01001", "Avant", "01", first),
        ("01002", "Enclave", "01", enclave),
        ("01003", "Après", "01", sq(4000, 0)),
        ("02001", "Voisine", "02", sq(8000, 0)),
        ("02002", "Lointaine", "02", sq(30_000, 0)),
    ]
    return gpd.GeoDataFrame(
        {k: [r[i] for r in rows] for i, k in enumerate(("code", "name", "dep"))},
        geometry=[r[3] for r in rows],
        crs=2154,
    )


def points(data, ring):
    """A ring's points as the browser rebuilds them (web/src/go/compte/outlines.ts)."""
    out = []
    for i in ring:
        flat = data["arcs"][i if i >= 0 else ~i]
        arc, x, y = [], 0, 0
        for k in range(0, len(flat), 2):
            x, y = x + flat[k], y + flat[k + 1]
            arc.append((x, y))
        if i < 0:
            arc.reverse()
        assert not out or out[-1] == arc[0], "an arc starts where the last one ended"
        out += arc[1:] if out else arc
    assert out[0] == out[-1], "the ring closes"
    return out


def test_a_departement_holds_its_communes_and_those_that_touch_them(units):
    data = outlines.outlines_of(units, "01")
    assert set(data["communes"]) == {"01001", "01002", "01003", "02001"}
    assert data["communes"]["02001"][0] == "Voisine"
    assert set(outlines.outlines_of(units, "02")["communes"]) == {"02001", "02002", "01003"}


def test_a_shared_border_is_one_arc_and_every_ring_closes(units):
    data = outlines.outlines_of(units, "01")
    rings = {c: v[3] for c, v in data["communes"].items()}
    for lists in rings.values():
        for ring in lists:
            points(data, ring)
    used = {c: {i if i >= 0 else ~i for r in rs for i in r} for c, rs in rings.items()}
    assert len(used["01001"] & used["01003"]) == 1
    # The enclave's outline is its host's hole: the same arc.
    assert len(rings["01001"]) == 2 and len(rings["01002"]) == 1
    assert used["01002"] < used["01001"]


def test_the_outline_stands_where_the_commune_is(units):
    data = outlines.outlines_of(units, "01")
    w, s, e, n = units.to_crs(4326)[units.code == "01003"].total_bounds
    got = [p for r in data["communes"]["01003"][3] for p in points(data, r)]
    k = data["scale"]
    assert min(x for x, _ in got) / k == pytest.approx(w, abs=2 / k)
    assert max(x for x, _ in got) / k == pytest.approx(e, abs=2 / k)
    assert min(y for _, y in got) / k == pytest.approx(s, abs=2 / k)
    assert max(y for _, y in got) / k == pytest.approx(n, abs=2 / k)
    _, x, y, _ = data["communes"]["01003"]
    assert w < x / k < e and s < y / k < n


def test_the_files_carry_the_build(units, tmp_path, monkeypatch):
    monkeypatch.setattr(outlines, "load_units", lambda _: units)
    n, size = outlines.write_outlines(tmp_path, "b1", tmp_path)
    files = sorted((tmp_path / "places").glob("*.json"))
    assert [f.name for f in files] == ["01-outlines.json", "02-outlines.json"] and n == 2
    assert size == sum(f.stat().st_size for f in files)
    assert {json.loads(f.read_text())["build_id"] for f in files} == {"b1"}
