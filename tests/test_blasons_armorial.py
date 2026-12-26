"""Armorial de France, read politely. The pages here are written for the tests, in the site's
shape; none is a copy of one of its pages, and no drawing of it is in the repository."""

from __future__ import annotations

import dataclasses
import io
from pathlib import Path

import pytest
from PIL import Image, ImageDraw

from lacarte_blasons import armorial, net

RULES = armorial.load()


def town_page(insee: str, name: str, notes: str = "D'azur au lion d'or.") -> str:
    return (
        f"<html><body><h1>{name}</h1><p>( Eure )</p><p>INSEE n° {insee}</p>"
        f'<p><img height="284" width="225"alt= "BLASON DE {name}" src= '
        f'"http://armorialdefrance.fr/images/blasons_x/{name.replace(" ", "_")}-27.jpg" /></p>'
        f"<p>{notes}</p><p>DOCUMENTS DIVERS</p><p>Armes de la famille Un Tel.</p></body></html>"
    )


def dept_page(entries: list[tuple[int, str, bool]]) -> str:
    cells = "".join(
        f'<td><span class="fs-small{" italic" if old else ""}">'
        f'<a href="page_blason.php?ville={i}">{name}</a></span></td>'
        for i, name, old in entries
    )
    return f"<html><body><table><tr>{cells}</tr></table></body></html>"


def drawing(field=(255, 255, 255)) -> bytes:
    im = Image.new("RGB", (447, 567), (255, 255, 255))
    d = ImageDraw.Draw(im)
    d.rectangle([9, 10, 440, 540], fill=(0, 0, 0))  # outline and shadow
    d.rectangle([13, 14, 428, 528], fill=field)
    d.rectangle([150, 150, 300, 400], fill=(30, 0, 190))
    out = io.BytesIO()
    im.save(out, "JPEG", quality=95)
    return out.getvalue()


class Site:
    def __init__(self, pages: dict[str, bytes], status: dict[str, int] | None = None):
        self.pages, self.status, self.asked, self.times = pages, status or {}, [], []
        self.clock = Clock()

    def __call__(self, url: str, headers: dict[str, str]) -> net.Response:
        path = url.removeprefix(armorial.BASE)
        self.asked.append(path)
        self.times.append(self.clock.now)
        self.agent = headers["User-Agent"]
        if path in self.status:
            return net.Response(self.status[path], {}, b"")
        if path not in self.pages:
            return net.Response(404, {}, b"")
        kind = "image/jpeg" if path.startswith("images/") else "text/html"
        return net.Response(200, {"content-type": kind}, self.pages[path])


class Clock:
    def __init__(self):
        self.now = 0.0

    def monotonic(self) -> float:
        return self.now

    def sleep(self, seconds: float) -> None:
        self.now += seconds


def reader(tmp_path, site: Site) -> armorial.Reader:
    return armorial.Reader(tmp_path / "armorial", 3.0, site, site.clock)


def small_site(**status) -> Site:
    return Site(
        {
            "departement_communes.php?dept=27": dept_page(
                [(1, "SAINT ELOI SUR EPTE", False), (2, "VIEUXBOURG", True), (3, "AILLEURS", False)]
            ).encode(),
            "page_blason.php?ville=1": town_page("27001", "SAINT ELOI SUR EPTE").encode(),
            "images/blasons_x/SAINT_ELOI_SUR_EPTE-27.jpg": drawing(),
            "page_blason.php?ville=3": town_page("27999", "AILLEURS").encode(),
        },
        status,
    )


NAMES = {"27001": "Saint-Éloi-sur-Epte", "27002": "Vieuxbourg", "27003": "Ailleurs"}


def fetch(r: armorial.Reader, missing) -> dict:
    return armorial.fetch(r, missing, NAMES, [], RULES, log=lambda *_: None)


def test_a_page_is_linked_by_the_code_it_writes_and_asked_once(tmp_path):
    site = small_site()
    counts = fetch(reader(tmp_path, site), ["27001", "27002", "27003"])
    # The former commune (italics) is not asked for; « Ailleurs » writes another code.
    assert site.asked == [
        "departement_communes.php?dept=27",
        "page_blason.php?ville=1",
        "images/blasons_x/SAINT_ELOI_SUR_EPTE-27.jpg",
        "page_blason.php?ville=3",
    ]
    assert counts["drawings"] == 1
    got = armorial.cached(tmp_path / "armorial", RULES)
    assert got[("c", "27001")].file is not None
    assert got[("c", "27001")].page == "https://armorialdefrance.fr/page_blason.php?ville=1"
    assert ("c", "27003") not in got
    # A later run asks nothing again, and its drawing is still there.
    again = small_site()
    fetch(reader(tmp_path, again), ["27001", "27002", "27003"])
    assert again.asked == []


def test_one_request_every_three_seconds_under_one_generic_agent(tmp_path):
    site = small_site()
    fetch(reader(tmp_path, site), ["27001"])
    gaps = [b - a for a, b in zip(site.times, site.times[1:], strict=False)]
    assert gaps and min(gaps) >= 3.0
    assert site.agent == net.DEFAULT_UA and "@" not in site.agent


@pytest.mark.parametrize("status", [403, 429, 302])
def test_the_first_refusal_stops_for_good(tmp_path, status):
    site = small_site(**{"page_blason.php?ville=1": status})
    with pytest.raises(armorial.Refused):
        fetch(reader(tmp_path, site), ["27001", "27003"])
    assert site.asked[-1] == "page_blason.php?ville=1"
    again = small_site()
    with pytest.raises(armorial.Refused):
        fetch(reader(tmp_path, again), ["27001", "27003"])
    assert again.asked == []


def test_a_protection_page_stops_for_good(tmp_path):
    site = small_site()
    site.pages["departement_communes.php?dept=27"] = b"<title>Just a moment...</title>"
    with pytest.raises(armorial.Refused):
        fetch(reader(tmp_path, site), ["27001"])
    assert not (tmp_path / "armorial/pages/dept-27.html").exists()


def test_a_server_fault_stops_the_run_only(tmp_path):
    site = small_site(**{"page_blason.php?ville=1": 503})
    with pytest.raises(armorial.Stop):
        fetch(reader(tmp_path, site), ["27001"])
    assert reader(tmp_path, small_site()).stopped() is None


@pytest.mark.parametrize(
    ("notes", "why"),
    [
        ("Armes de la famille Untel.", "family"),
        ("Blason des seigneurs du lieu.", "family"),
        ("Ce dessin est un logo.", "logo"),
        ("Pseudo-blason non retenu.", "pseudo"),
        ("Non héraldique.", "pseudo"),
        ("D'azur à la maison d'or.", None),
        # A family's or a lord's arms, however the page turns it. Invented names.
        ("Armes des Zorbec, premiers seigneurs au XIIe siècle.", "family"),
        ("Armes des De Zorbec.", "family"),
        ("Ces armes sont celles de Gaultier de Zorbec, seigneur du lieu.", "family"),
        ("Les Zorbec, seigneurs du lieu, portaient ces armes.", "family"),
        ("Le blason affiché est celui des Zorbec-Martinel.", "family"),
        ("Armes de l'ancienne famille des Zorbec.", "family"),
        ("La commune a relevé les armes de la seigneurie de Zorbec.", "family"),
        ("La commune a relevé les armes du maréchal de Zorbec.", "family"),
        ("C'était le blason de Pierre de Zorbec.", "family"),
        ("Armoiries de Jean d'Avorbec.", "family"),
        ("Le blason reprend ceux de quatre familles.", "family"),
        ("Armes de la maison de Zorbec.", "family"),
        ("A senestre, sont les armes de la Maison de ZORBEC.", "family"),
        ("Armes du comté de Zorbec.", None),
        ("Le poursuivant d'armes de la ville, d'une famille de peintres, l'a relevé.", None),
        ("D'azur à l'écu d'or sommé d'une couronne de comte.", None),
        ("La seigneurie de Zorbec est citée en 1100. Le blason est récent.", None),
        ("Armoiries des villes de Zorbec, M. Froger.", None),
    ],
)
def test_what_a_page_says_of_the_arms(notes, why):
    assert armorial.town(town_page("27001", "X", notes), RULES).refused == why


def test_a_commune_a_reading_found_to_bear_a_familys_arms_is_listed_by_its_code():
    rules = dataclasses.replace(RULES, by_hand=frozenset({"27001"}))
    assert armorial.town(town_page("27001", "X"), rules).refused == "family"
    assert armorial.load().by_hand >= {"42044"}


def test_a_refused_page_has_no_drawing_asked(tmp_path):
    site = small_site()
    site.pages["page_blason.php?ville=1"] = town_page(
        "27001", "SAINT ELOI SUR EPTE", "Armes de la famille Untel."
    ).encode()
    fetch(reader(tmp_path, site), ["27001"])
    assert not any(a.startswith("images/") for a in site.asked)
    assert armorial.cached(tmp_path / "armorial", RULES)[("c", "27001")].file is None


def test_the_departments_are_told_by_the_number_written(tmp_path):
    page = (
        '<img src= "https://armorialdefrance.fr//images/departements/France-dept-RL.JPG" />'
        '<img src= "images/departements/09-Ariege.jpg" />'
        '<img src= "images/departements/20-Corse.jpg" />'
    )
    assert armorial.departments(page) == {
        "09": "images/departements/09-Ariege.jpg",
        "20": "images/departements/20-Corse.jpg",
    }


def test_a_departments_drawing_is_named_as_its_file_writes_it(tmp_path):
    root = tmp_path / "armorial"
    (root / "pages").mkdir(parents=True)
    (root / "img").mkdir()
    (root / "pages/departements.html").write_text(
        '<img src= "images/departements/04-Vaux_de_Zorbe.jpg" />'
    )
    (root / "img/dept-04.jpg").write_bytes(drawing())
    assert armorial.cached(root, RULES)[("d", "04")].name == "Vaux de Zorbe"


def test_a_drawing_keeps_its_white_field_and_loses_its_shadow():
    a = armorial.raster(drawing())
    assert a[0, 0, 3] == 0  # around the shield
    assert a[300, 40, 3] == 1 and a[300, 40, :3].min() > 0.9  # the argent field
    assert a[300, 434, 3] == 0  # the shadow on the right


def test_the_readme_speaks_of_armorial_only_while_the_source_is_used():
    readme = (Path(__file__).parent.parent / "README.md").read_text()
    assert ("Armorial de France" in readme) is armorial.load().enabled
