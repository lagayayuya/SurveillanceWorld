"""Every named street, for the search: jeu/streets.tsv.gz (lacarte_jeu.streets) and its loader
(db/load_streets.sh, migration 042)."""

import gzip
import hashlib
import json
import os
import subprocess
import zlib

import geopandas as gpd
import psycopg
import pytest
import shapely
from shapely import LineString, box

from lacarte import regions
from lacarte.api import areas
from lacarte_jeu import streets

LOAD = regions.ROOT / "db" / "load_streets.sh"
X, Y = 600_000, 6_800_000
# Two communes side by side, 5 km wide each.
UNITS = [("14001", box(X, Y, X + 5000, Y + 5000)),
         ("27067", box(X + 5000, Y, X + 10_000, Y + 5000))]  # fmt: skip


def line(x, y, length=100):
    return LineString([(X + x, Y + y), (X + x + length, Y + y)])


# (way, highway, name, line)
WAYS = [
    (1, "residential", "Rue de l’Église", line(100, 100)),
    (2, "residential", "Rue de l'Eglise", line(200, 100, 300)),  # the same street, most of it
    (3, "residential", "Rue de l'Église", line(100, 4000)),  # the other village's
    (4, "tertiary", "Route  de\tCaen", line(4000, 2000, 3000)),  # runs through both
    (5, "motorway", "Autoroute des Oiseaux", line(100, 300)),
    (6, "construction", "Rue Future", line(100, 400)),
    (7, "residential", None, line(100, 500)),
    (8, "residential", "Rue du Dehors", line(-900, 100)),  # in no commune
    (9, "footway", "Sente \\ à Marie", line(100, 700)),
    (10, "residential", "Rue " + "x" * 200, line(100, 800)),  # a note, no name
]


def part(d, ways):
    d.mkdir(parents=True)
    gpd.GeoDataFrame(
        {"way_id": [w[0] for w in ways], "highway": [w[1] for w in ways],
         "name": [w[2] for w in ways]},
        geometry=[w[3] for w in ways], crs="EPSG:2154").to_parquet(d / "ways.parquet")  # fmt: skip
    return d


def index():
    rows, blobs, offset = [], [], 0
    for code, shape in UNITS:
        blob = zlib.compress(shapely.to_wkb(shape))
        rows.append([code, *(int(v) for v in shape.bounds), offset, len(blob)])
        blobs.append(blob)
        offset += len(blob)
    return {"index": rows}, b"".join(blobs)


def rows_of(out):
    text = gzip.decompress((out / "streets.tsv.gz").read_bytes()).decode()
    return [r.split("\t") for r in text.splitlines()]


def test_a_street_is_the_ways_of_one_name_in_one_commune(tmp_path):
    out = tmp_path / "jeu"
    n, size, made = streets.write_streets("b1", out, [part(tmp_path / "a", WAYS)], *index())
    rows = rows_of(out)
    assert made and n == len(rows) and size == (out / "streets.tsv.gz").stat().st_size
    assert [(r[0], r[1], r[2], int(r[5])) for r in rows] == [
        ("Route de Caen", "route de caen", "14001", 1000),
        # two villages of one commune, two streets; the name most of its metres write
        ("Rue de l'Église", "rue de l eglise", "14001", 100),
        ("Rue de l'Eglise", "rue de l eglise", "14001", 400),
        ("Sente \\\\ à Marie", "sente \\\\ a marie", "14001", 100),
        ("Route de Caen", "route de caen", "27067", 2000),
    ]
    # its middle is on it, in its own commune
    for name, _, insee, x, y, _ in rows:
        assert dict(UNITS)[insee].buffer(1).covers(shapely.Point(int(x), int(y))), name
    # folded as what is typed is
    assert all(r[1] == areas.fold_query(r[0]) for r in rows)
    head = json.loads((out / "streets.json").read_text())
    body = gzip.decompress((out / "streets.tsv.gz").read_bytes())
    assert head == {"version": streets.VERSION, "build_id": "b1", "rows": n,
                    "sha256": hashlib.sha256(body).hexdigest()}  # fmt: skip


def test_a_commune_comes_from_the_part_that_has_the_most_of_it(tmp_path):
    """A part's margin holds pieces of its neighbours' streets, the same ways again."""
    a = part(tmp_path / "a", [WAYS[0], WAYS[3]])
    b = part(tmp_path / "b", [WAYS[3], (20, "residential", "Rue Neuve", line(7000, 100, 900))])
    streets.write_streets("b1", tmp_path / "jeu", [a, b], *index())
    assert [(r[0], r[2], r[5]) for r in rows_of(tmp_path / "jeu")] == [
        ("Route de Caen", "14001", "1000"), ("Rue de l’Église", "14001", "100"),
        ("Route de Caen", "27067", "2000"), ("Rue Neuve", "27067", "900"),
    ]  # fmt: skip


def test_the_list_of_a_build_is_made_once(tmp_path):
    a, out = part(tmp_path / "a", WAYS), tmp_path / "jeu"
    n, _, made = streets.write_streets("b1", out, [a], *index())
    at = (out / "streets.tsv.gz").stat().st_mtime_ns
    assert streets.write_streets("b1", out, [a], *index())[::2] == (n, False)
    assert (out / "streets.tsv.gz").stat().st_mtime_ns == at
    assert streets.write_streets("b2", out, [a], *index())[2]
    (out / "streets.tsv.gz").unlink()
    assert streets.write_streets("b2", out, [a], *index())[2]


def load(file, digest, dsn):
    return subprocess.run([str(LOAD), str(file), digest, dsn], capture_output=True, text=True,
                          env={**os.environ})  # fmt: skip


@pytest.fixture
def emptied(pg_loaded, pg_dsn):
    """The table as migration 042 leaves it, before and after."""

    def empty():
        with psycopg.connect(pg_dsn) as conn:
            conn.execute("TRUNCATE streets")
            conn.execute("COMMENT ON TABLE streets IS NULL")

    empty()
    yield pg_dsn
    empty()


def test_the_loader_swaps_the_table_and_loads_a_file_once(emptied, tmp_path):
    out = tmp_path / "jeu"
    streets.write_streets("b1", out, [part(tmp_path / "a", WAYS)], *index())
    digest = json.loads((out / "streets.json").read_text())["sha256"]
    r = load(out / "streets.tsv.gz", digest, emptied)
    assert r.returncode == 0 and r.stdout.strip() == "streets loaded: 5", r.stderr
    with psycopg.connect(emptied) as conn:
        assert ("Sente \\ à Marie", "14001") in conn.execute(
            "SELECT name, insee FROM streets"
        ).fetchall()
        assert conn.execute("SELECT count(*) FROM streets WHERE terms @@"
                            " to_tsquery('simple', 'caen:*')").fetchone() == (2,)  # fmt: skip
        assert {r[0] for r in conn.execute(
            "SELECT indexname FROM pg_indexes WHERE tablename = 'streets'")} == {
                "streets_insee", "streets_terms"}  # fmt: skip
        if conn.execute("SELECT 1 FROM pg_roles WHERE rolname = 'preview_api'").fetchone():
            may = "SELECT has_table_privilege('preview_api', 'streets', %s)"
            assert conn.execute(may, ("SELECT",)).fetchone() == (True,)
            assert conn.execute(may, ("INSERT",)).fetchone() == (False,)
    # the same file: nothing read, the file may be absent
    r = load(tmp_path / "none", digest, emptied)
    assert r.returncode == 0 and "table kept" in r.stdout
    # another's: refused without it, the table untouched
    r = load(tmp_path / "none", "0" * 64, emptied)
    assert r.returncode == 1 and "missing" in r.stderr
    assert load(out / "streets.tsv.gz", "x'; DROP TABLE streets", emptied).returncode == 1
    with psycopg.connect(emptied) as conn:
        assert conn.execute("SELECT count(*) FROM streets").fetchone() == (5,)
