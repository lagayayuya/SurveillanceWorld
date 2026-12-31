"""The site's written pages (lacarte_pages): what a commune's and a département's page says from the
build, its address, its head; the sitemap, robots.txt; the notice of the changes. A small build
written here; no network."""

from __future__ import annotations

import json
import re
import shutil
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from lacarte_pages import catalogue, facts, notice, pages, places, shell, text
from tests.test_pages_draw import LONG, write_build

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://site.test"
SHELL = """<!doctype html>
<html lang="fr"><head>
    <title>Surveillance Go</title>
    <meta name="description" content="La carte" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="La carte" />
    <link rel="canonical" href="https://site.test/" />
    <meta property="og:url" content="https://site.test/" />
    <meta property="og:image" content="https://site.test/og.jpg" />
    <meta property="og:image:width" content="1200" />
    <script type="module" src="/assets/main-0123.js"></script></head>
<body><div id="map"></div>
<main id="texte" class="txt" data-at="/"><h1>Accueil</h1></main></body></html>
"""


@pytest.fixture(scope="module")
def build(tmp_path_factory) -> Path:
    """The pictures' small build, with what the texts read: owners, shapes, streets' names and
    cameras, the panels' figures."""
    folder = write_build(tmp_path_factory.mktemp("pages"))
    areas = pq.read_table(folder / "areas.parquet")
    count = areas["camera_count"].to_pylist()
    split = {"n_public": 0.5, "n_private_outdoor": 0.25, "n_private_indoor": 0, "n_unknown": 0.25,
             "n_kind_fixed": 0.5, "n_kind_dome": 0.25, "n_kind_unknown": 0.25}  # fmt: skip
    for name in (*facts.NUMBERS,):
        if name not in areas.column_names:
            share = split.get(name, 0)
            areas = areas.append_column(name, pa.array([float(int(c * share)) for c in count]))
    pq.write_table(areas, folder / "areas.parquet")
    edges = pq.read_table(folder / "edges.parquet")
    n = edges.num_rows
    names = ["Rue A", "Rue A", "Rue B", None, "Rue C", "Rue D", "Rue É", "Rue F"]
    names += [None] * (n - len(names))
    # Camera 1 films Rue A twice, camera 3 in the cautious estimate alone.
    bands = [["n1:0", "n2:1"], ["n1:1"], ["n1:1"], ["n9:0"], ["n3:2"], ["n1:0", "n2:0", "n4:1"]]
    bands += [["n5:1"], ["n6:0"]] + [[] for _ in range(n - 8)]
    edges = edges.append_column("name", pa.array(names, pa.large_string()))
    edges = edges.append_column("camera_bands", pa.array(bands, pa.list_(pa.string())))
    edges = edges.append_column("camera_count", pa.array([len(b) for b in bands]))
    pq.write_table(edges, folder / "edges.parquet")
    (folder / "tiles").mkdir()
    (folder / "tiles" / "meta.json").write_text('{"build_id": "ci-1"}')
    (folder / "data_date.txt").write_text("2026-10-01\n")
    (folder / "jeu" / "places").mkdir(parents=True)
    rows = areas.to_pylist()
    for dep in ("51",):
        own = {r["code"]: {"name": r["name"], "per_1000": 7.3 if r["code"] == "51513" else None}
               for r in rows if r["level"] == "commune" and r["dep"] == dep}  # fmt: skip
        (folder / "jeu" / "places" / f"{dep}.json").write_text(
            json.dumps(
                {"build_id": "ci-1", "departement": {"name": "Marne", "per_1000": 1.0},
                 "communes": own}
            )
        )  # fmt: skip
    return folder


@pytest.fixture(scope="module")
def small(build, tmp_path_factory) -> Path:
    """The same, without Paris, whose département the build does not hold."""
    folder = tmp_path_factory.mktemp("small") / "ci"
    shutil.copytree(build, folder)
    areas = pq.read_table(folder / "areas.parquet")
    pq.write_table(areas.filter(pa.compute.equal(areas["dep"], "51")), folder / "areas.parquet")
    return folder


@pytest.fixture(scope="module")
def it(small) -> dict:
    return facts.read(small)


def test_a_name_in_an_address_the_browser_s_rule():
    cases = json.loads((ROOT / "tests" / "fixtures" / "place-names.json").read_text())["cases"]
    for code, name, path in cases:
        assert places.path(code, name) == path


@pytest.mark.parametrize(
    ("name", "said"),
    [
        ("Villeurbanne", "à Villeurbanne"),
        ("Le Havre", "au Havre"),
        ("Les Lilas", "aux Lilas"),
        ("La Rochelle", "à La Rochelle"),
        ("L'Haÿ-les-Roses", "à L'Haÿ-les-Roses"),
        ("Lesquin", "à Lesquin"),
        ("Paris 9e", "à Paris 9e"),
    ],
)
def test_at_a_place(name, said):
    assert places.at_place(name) == said


def test_every_departement_has_its_words_and_its_name_is_the_same():
    """« le Rhône », « dans le Rhône »: 96 of each, no more; what web/vite.config.ts links to from
    the welcome is the page's own address."""
    said = catalogue.texts()
    codes = {k[len("lieu.dep.") :] for k in said if k.startswith("lieu.dep.")}
    assert codes == {k[len("lieu.in.") :] for k in said if k.startswith("lieu.in.")}
    assert len(codes) == 96 and "20" not in codes
    for code in codes:
        name = re.sub(r"^(l’|(le|la|les) )", "", said[f"lieu.dep.{code}"])
        where = said[f"lieu.in.{code}"]
        assert where.endswith(name) and re.match(r"(dans (le |la |les |l’)|en |à )", where), code


def test_numbers_and_days_as_the_site_writes_them():
    assert [catalogue.number(5069), catalogue.number(4.0, 1), catalogue.number(7.3, 1)] == [
        "5\u202f069", "4", "7,3"]  # fmt: skip
    assert catalogue.day(date(2026, 10, 15)) == "15 octobre 2026"
    assert catalogue.day(date(2027, 1, 1)) == "1er janvier 2027"


def test_one_thing_under_two():
    said = lambda n: catalogue.t("lieu.count", n=n, where="à Brou", date="1er mai 2026")  # noqa: E731
    assert said(1) == "1 caméra est recensée à Brou, au 1er mai 2026."
    assert said(2).startswith("2 caméras sont recensées")
    assert catalogue.t("lieu.per_1000", n=1.4) == "Cela fait 1,4 caméra pour 1\xa0000\xa0habitants."


def test_the_streets_most_filmed_in_the_standard_estimate(it):
    """A camera counts once a street, one that films it in the cautious estimate alone does not;
    two of the same count by name, five at most."""
    assert it["communes"]["51513"]["streets"] == [
        ["Rue D", 3], ["Rue A", 2], ["Rue B", 1], ["Rue É", 1], ["Rue F", 1]]  # fmt: skip


def test_the_neighbours_with_cameras(it):
    assert [n for n, _, _ in it["communes"]["51513"]["around"]] == ["51001", "51003"]
    assert it["communes"]["51001"]["around"][0][:2] == ["51513", 230]


def test_which_places_have_a_page(it, small):
    assert list(it["communes"]) == ["51001", "51513"] and list(it["departements"]) == ["51"]
    assert set(it["names"]) == {"51001", "51002", "51003", "51513"}
    assert facts.with_page(small) == ["51", "51001", "51513"]


def test_a_city_in_arrondissements_is_a_place_too(build):
    assert facts.with_page(build)[-3:] == ["75056", "75101", "75102"]


class _Read(HTMLParser):
    def __init__(self):
        super().__init__()
        self.words, self.links, self.open = [], [], []

    def handle_starttag(self, tag, attrs):
        self.open.append(tag)
        if tag == "a":
            self.links.append(dict(attrs)["href"])

    def handle_endtag(self, tag):
        assert self.open.pop() == tag

    def handle_data(self, data):
        self.words.append(data)


def test_a_commune_s_text(it):
    read = _Read()
    read.feed(text.commune(it, "51513"))
    said = "|".join(read.words)
    assert not read.open
    assert said.startswith(f"Caméras de surveillance à {LONG}|")
    assert (
        f"230 caméras sont recensées à {LONG}, dans la Marne, au 1er octobre 2026. Cela fait "
        "7,3 caméras pour 1\xa0000\xa0habitants. Ensemble, elles filment 21\xa0% de la longueur "
        "des rues."
    ) in said
    assert "Publiques|Privées|Inconnu|115|57|57" in said
    assert "Tube\xa0115 · demi-boule\xa057 · inconnue\xa057" in said
    assert "Rue D, 3|Rue A, 2" in said.replace("\n", "")
    assert "Commune|Caméras|Pour 1\xa0000\xa0habitants|Voisine|12|" in said
    assert read.links[-3:] == ["/?ajouter#15/" + read.links[-4].split("/", 2)[2],
                               "/departement/marne-51", "/sources"]  # fmt: skip


def test_a_departement_lists_its_communes_with_a_page(it):
    read = _Read()
    read.feed(text.departement(it, "51"))
    assert "Caméras de surveillance dans la Marne" in read.words
    assert [x for x in read.links if x.startswith("/commune/")] == [
        places.path("51513", LONG), "/commune/voisine-51001"]  # fmt: skip


def test_a_page_says_its_own_and_nothing_of_the_map_s():
    page = shell.page(SHELL, site=SITE, path="/commune/x-51513", at="/commune/51513",
                      title='A "b" <c>', description="d & e", body="<h1>h</h1>",
                      crumbs=shell.breadcrumb(SITE, [("</script><b>", "/")]))  # fmt: skip
    assert page.count("<title>") == page.count('rel="canonical"') == page.count("og:url") == 1
    assert '<link rel="canonical" href="https://site.test/commune/x-51513" />' in page
    assert "<title>A &quot;b&quot; &lt;c&gt;</title>" in page and "La carte" not in page
    assert "og:image" not in page and "og:type" in page and "/assets/main-0123.js" in page
    assert '<main id="texte" class="txt" data-at="/commune/51513">\n<h1>h</h1>\n</main>' in page
    data = re.search(r'<script type="application/ld\+json">(.*?)</script>', page)[1]
    assert json.loads(data)["itemListElement"][0]["name"] == "</script><b>"
    with pytest.raises(ValueError, match="main"):
        shell.page("<title>x</title>", site=SITE, path="/", at="/", title="", description="",
                   body="")  # fmt: skip


@pytest.mark.skipif(shutil.which("node") is None, reason="node writes the pages of text")
def test_the_whole_site(small, tmp_path):
    """Every address of the sitemap has its file, its canonical address and its own title; a commune
    without a page its mark; a second run changes nothing."""
    dist, work = tmp_path / "dist", tmp_path / "work"
    dist.mkdir()
    (dist / "index.html").write_text(SHELL)
    done = pages.run(small, dist, SITE, work)
    assert (done["communes"], done["departements"], done["without"], done["texts"]) == (2, 1, 2, 5)
    listed = re.findall(r"<loc>https://site.test(.*?)</loc>", (dist / "sitemap.xml").read_text())
    assert len(listed) == 1 + 1 + 2 + 5 and "/vos-donnees" in listed
    titles = set()
    for path in listed[1:]:
        code = re.fullmatch(r"/(commune|departement)/.*-(\w+)", path)
        file = dist / (f"{code[1]}/{code[2]}.html" if code else f"{path[1:]}.html")
        page = file.read_text()
        assert f'<link rel="canonical" href="{SITE}{path}" />' in page
        titles.add(re.search("<title>(.*?)</title>", page)[1])
        picture = re.search(rf'og:image" content="{SITE}(.*?)"', page)[1]
        assert code is None or (dist / picture[1:]).read_bytes()[:4] == b"\x89PNG"
        assert not re.search(r'\sstyle="|<style|onclick=|\{\w+\}', page.split("<body>")[1])
    assert len(titles) == len(listed) - 1
    assert sorted(p.name for p in (dist / "commune").glob("*.none")) == ["51002.none", "51003.none"]
    robots = (dist / "robots.txt").read_text()
    assert robots.count("Disallow") == 1 and "Disallow: /api/" in robots and "revue" not in robots
    before = {p: p.read_bytes() for p in dist.rglob("*") if p.is_file()}
    pages.run(small, dist, SITE, work)
    assert {p: p.read_bytes() for p in dist.rglob("*") if p.is_file()} == before


def test_the_notice_names_the_changed_addresses_alone(tmp_path):
    sent = []

    def post(url, body):
        sent.append((url, json.loads(body)))
        return 202

    notice.keep(tmp_path, SITE, {"/a": "1", "/b": "1"})
    assert notice.send(tmp_path, SITE, dry=True, post=post) == ["/a", "/b"] and not sent
    assert notice.send(tmp_path, SITE, dry=False, post=post) == ["/a", "/b"]
    ((url, body),) = sent
    assert url == notice.ENDPOINT and body["host"] == "site.test"
    assert body["keyLocation"] == f"{SITE}/{body['key']}.txt" and len(body["key"]) == 32
    notice.keep(tmp_path, SITE, {"/a": "2", "/c": "1"})
    assert notice.send(tmp_path, SITE, dry=False, post=post) == ["/a", "/c", "/b"]
    assert notice.send(tmp_path, SITE, dry=False, post=post) == [] and len(sent) == 2
    with pytest.raises(SystemExit):
        notice.changed(tmp_path, "https://other.test")
