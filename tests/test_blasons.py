"""lacarte_blasons: the licence filter, Wikidata's and Commons' answers, the pixelation and
the site folder's check. No network: the shields are drawn here, the answers written by hand
in the Wikidata and Commons shapes."""

from __future__ import annotations

import dataclasses
import io
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image, ImageDraw
from test_blasons_armorial import drawing, town_page

from lacarte_blasons import (
    armorial,
    authors,
    commons,
    fetch,
    licences,
    pixel,
    places,
    site,
    wikidata,
)

RULES = licences.load()

# ---------------------------------------------------------------------------------------------
# Drawn sources


def shield(w=250, h=280, *, alpha=True, field=(30, 60, 200), charge=(240, 200, 20), noise=0):
    """A French shield (square top, rounded point), a cross and a roundel, a black outline."""
    bg = (0, 0, 0, 0) if alpha else (255, 255, 255, 255)
    im = Image.new("RGBA", (w, h), bg)
    d = ImageDraw.Draw(im)
    right = [(w - 3, 2), (w - 3, int(h * 0.6))]
    for i in range(1, 21):
        a = i / 20
        right.append((w - 3 - a * (w / 2 - 3), h * 0.6 + np.sin(a * np.pi / 2) * (h * 0.4 - 3)))
    poly = [(2, 2)] + right + [(w - 1 - x, y) for x, y in reversed(right[1:-1])]
    d.polygon(poly, fill=(*field, 255), outline=(0, 0, 0, 255), width=3)
    d.rectangle((w * 0.45, 20, w * 0.55, h * 0.8), fill=(*charge, 255))
    d.rectangle((20, h * 0.3, w - 20, h * 0.38), fill=(*charge, 255))
    d.ellipse((30, 30, 70, 70), fill=(200, 20, 20, 255))
    a = np.asarray(im).copy()
    if noise:
        rng = np.random.default_rng(1)
        jitter = rng.integers(-noise, noise + 1, a[..., :3].shape)
        a[..., :3] = np.clip(a[..., :3].astype(int) + jitter, 0, 255)
    return a


def plain(field=(30, 60, 200)) -> np.ndarray:
    """A shield of one colour, its black outline around it."""
    im = Image.new("RGBA", (250, 280), (0, 0, 0, 0))
    ImageDraw.Draw(im).rectangle((2, 2, 247, 277), fill=(*field, 255), outline=(0, 0, 0, 255))
    return np.asarray(im).copy()


def as_png(a: np.ndarray) -> bytes:
    buf = io.BytesIO()
    Image.fromarray(a, "RGBA").save(buf, "PNG")
    return buf.getvalue()


def rainbow(w=200, h=240) -> np.ndarray:
    """A source with hundreds of colours: the palette must still be at most seven."""
    y, x = np.mgrid[0:h, 0:w]
    a = np.zeros((h, w, 4), np.uint8)
    a[..., 0] = x * 255 // w
    a[..., 1] = y * 255 // h
    a[..., 2] = (x + y) * 255 // (w + h)
    a[..., 3] = 255
    return a


# ---------------------------------------------------------------------------------------------
# Licences


def meta(code: str, **extra) -> dict:
    return {"meta": {"License": code, **extra}, "thumburl": "https://upload.example/t.png"}


@pytest.mark.parametrize(
    "code, name",
    [
        ("cc-by-sa-4.0", "CC BY-SA 4.0"),
        ("cc-by-4.0", "CC BY 4.0"),
        ("pd", "Domaine public"),
        ("cc0", "CC0 1.0"),
    ],
)
def test_free_licences_are_kept_with_the_rules_name_and_link(code, name):
    v = licences.judge(meta(code, LicenseShortName="whatever the page says"), "File:B.svg", RULES)
    assert v.kept and v.licence == name and v.licence_url.startswith("https://")
    assert v.render == name  # a render carries its source's licence


@pytest.mark.parametrize(
    "rec, reason",
    [
        # 2.0 to 3.0 require the author's name itself: without it asked, nothing.
        (meta("cc-by-sa-3.0"), "author:not_asked"),
        (meta("cc-by-3.0"), "author:not_asked"),
        (meta("cc-by-sa-1.0"), "licence:cc-by-sa-1.0"),
        (meta("fal"), "licence:fal"),
        (meta("gfdl"), "licence:gfdl"),
        (meta("cc-by-nc-sa-4.0"), "licence:cc-by-nc-sa-4.0"),
        (meta("cc-by-nd-4.0"), "licence:cc-by-nd-4.0"),
        (meta("attribution"), "licence:attribution"),
        (meta("cc-by-sa-4.0", NonFree="true"), "non_free"),
        (meta("cc-by-sa-4.0", Restrictions="trademarked"), "restriction:trademarked"),
        (meta("pd", Restrictions="insignia|personality"), "restriction:personality"),
        ({"meta": {"LicenseShortName": "CC BY-SA 4.0"}}, "no_licence"),
        ({"meta": {}}, "no_licence"),
        ({}, "no_metadata"),
        (None, "no_metadata"),
        ({"missing": True}, "missing_file"),
    ],
)
def test_anything_else_is_refused_with_its_reason(rec, reason):
    v = licences.judge(rec, "File:Blason ville fr X.svg", RULES)
    assert not v.kept and v.reason == reason


@pytest.mark.parametrize(
    "code, name, url",
    [
        ("cc-by-sa-3.0", "CC BY-SA 3.0", "https://creativecommons.org/licenses/by-sa/3.0/deed.fr"),
        ("cc-by-2.5", "CC BY 2.5", "https://creativecommons.org/licenses/by/2.5/deed.fr"),
        (
            "cc-by-sa-2.0-fr",
            "CC BY-SA 2.0 FR",
            "https://creativecommons.org/licenses/by-sa/2.0/fr/deed.fr",
        ),
    ],
)
def test_an_older_licence_is_kept_with_its_authors_name(code, name, url):
    v = licences.judge(meta(code), "File:B.svg", RULES, {"author": "Zorbeliax"})
    assert v.kept and v.licence == name and v.licence_url == url and v.author == "Zorbeliax"


def test_an_older_licence_without_a_name_that_may_be_written_is_refused():
    v = licences.judge(meta("cc-by-sa-3.0"), "File:B.svg", RULES, {"refused": "person"})
    assert not v.kept and v.reason == "author:person"
    # A 4.0 file's author stays on its Commons page, whatever is known of them.
    v = licences.judge(meta("cc-by-sa-4.0"), "File:B.svg", RULES, {"author": "Zorbeliax"})
    assert v.kept and v.author == ""


def test_the_authors_answers_keep_no_refused_name():
    asked = ["File:A.svg", "File:B.svg", "File:C.svg"]

    def page(title, artist=None, text=None):
        p = {"title": title, "imageinfo": [{"extmetadata": {}}]}
        if artist:
            p["imageinfo"][0]["extmetadata"]["Artist"] = {"value": artist}
        if text:
            p["revisions"] = [{"slots": {"main": {"content": text}}}]
        return p

    answer = {
        "query": {
            "pages": [
                page("File:A.svg", artist="<a href='x'>Zorbeliax</a>"),
                page("File:B.svg", text="{{COAInformation|artist={{U|Plumetis}}}}"),
                page("File:C.svg", text="{{COAInformation|artist=Zébulon Martinel}}"),
            ]
        }
    }
    got = commons.merge_authors(asked, [answer], authors.load())
    assert got == {
        "File:A.svg": {"author": "Zorbeliax"},
        "File:B.svg": {"author": "Plumetis"},
        "File:C.svg": {"refused": "person"},
    }
    assert "Martinel" not in json.dumps(got, ensure_ascii=False)


def test_insignia_alone_is_no_reason_to_refuse():
    assert licences.judge(meta("cc-by-sa-4.0", Restrictions="insignia"), "File:B.svg", RULES).kept


@pytest.mark.parametrize(
    "title, kept",
    [
        ("File:Blason famille fr de Pompadour.svg", False),
        ("File:Blason maison fr de Nevers.svg", False),
        ("File:Blason comtes de Rodez.svg", False),
        ("File:Blason X seigneur de Y.svg", False),
        ("File:Logo de Z.png", False),
        ("File:Blason Brie-Comte-Robert 77.svg", True),
        ("File:Blason ville fr Bar-le-Duc (Meuse).svg", True),
        ("File:Blason Maisons-Alfort 94.svg", True),
        ("File:Blason de la ville de Vic-le-Comte (Puy-de-Dôme).svg", True),
        ("File:Blason fam fr Zorbec.svg", False),
        ("File:Logozorbec.png", False),
        ("File:ZorbecLogo.png", False),
        ("File:Blason ville fr Logonna-Daoulas (Finistère).svg", True),
        ("File:Blason ville fr Plogoff (Finistère).svg", True),
        # A person named in a title, which the credits page writes. Invented names.
        ("File:Blason de Z tiré des armoiries dessinées en 1894 par Pierre de Martinel.png", False),
        ("File:Blason de Z par Martinel.svg", False),
        ("File:Blason de Z d'après Martinel.svg", False),
        ("File:Blason Pierre Martinel.svg", False),
        ("File:Blason Charles le Zorbec.svg", False),
        ("File:Blason Jean d'Avorbec.svg", False),
        ("File:Blason J. Martinel.svg", False),
        ("File:Blason Saint Pierre de Zorbec.svg", True),
        ("File:Blason ville fr Saint-Martin-de-Zorbec (Savoie).svg", True),
        ("File:Blason ville fr Pierre-Bénite (Rhône).svg", True),
    ],
)
def test_a_title_naming_a_family_or_a_lord_is_refused(title, kept):
    assert licences.judge(meta("pd"), title, RULES).kept is kept


def test_a_file_read_as_blank_once_pixelated_gives_way_to_the_initial():
    rules = licences.load()
    verdict = licences.judge(meta("pd"), "File:Blason-Meung.png", rules)
    assert (verdict.kept, verdict.reason) == (False, "unreadable")


def test_a_shield_of_one_colour_is_not_shipped(tmp_path):
    raw = raw_cache(tmp_path)
    fetch.image_path(raw, "File:Blason ville fr A.svg").write_bytes(as_png(plain()))
    site.build(raw, tmp_path / "site", log=lambda *_: None)
    index = json.loads((tmp_path / "site" / "index.json").read_text())
    assert "01004" not in index["c"]
    assert site.check(tmp_path / "site") == []


def test_check_catches_a_shield_of_one_colour(built):
    out, _ = built
    flat = pixel.pixelate(pixel.load(as_png(plain())))
    (out / "c" / "01004.png").write_bytes(pixel.png(flat))
    _fault(out, "c/01004: nothing to read")


def test_a_redrawn_file_is_one_the_rules_list():
    rules = licences.load()
    assert any("Brive-la-Gaillarde" in t for t in rules.redrawn)


def test_every_licence_rule_has_an_id_and_a_rationale():
    import yaml

    from lacarte_blasons import RULES as PATH

    d = yaml.safe_load(PATH.read_text())
    for f in d["licences"]:
        assert f["id"].startswith("rule:blasons@") and len(f["rationale"]) > 40


# ---------------------------------------------------------------------------------------------
# Wikidata and Commons answers


def binding(item, code, file, *, end=False, typed=True):
    b = {
        "item": {"type": "uri", "value": f"http://www.wikidata.org/entity/{item}"},
        "code": {"type": "literal", "value": code},
        "img": {
            "type": "uri",
            "value": "http://commons.wikimedia.org/wiki/Special:FilePath/" + file,
        },
        "commune": {"type": "literal", "value": "true" if typed else "false"},
    }
    if end:
        b["end"] = {"type": "literal", "value": "2016-01-01T00:00:00Z"}
    return b


def test_a_code_held_by_a_former_commune_takes_the_current_ones_arms():
    res = {
        "results": {
            "bindings": [
                binding("Q5", "01001", "Blason%20ancien.svg", end=True),
                binding("Q900", "01001", "Blason%20ville%20fr%20Neuve.svg"),
                binding("Q7", "01002", "B%20b.png"),
                binding("Q7", "01002", "B%20a.svg"),
                binding("Q8", "99999", "Other.svg"),
            ]
        }
    }
    ch = wikidata.choose(wikidata.parse(res), {"01001", "01002", "01003"})
    assert ch.chosen["01001"].title == "File:Blason ville fr Neuve.svg"
    assert ch.chosen["01002"].title == "File:B a.svg"  # an SVG first, then by title
    assert set(ch.chosen) == {"01001", "01002"}
    assert ch.several_items == 1 and ch.several_images == 1


def test_commons_answers_map_back_to_the_asked_titles_without_an_author():
    asked = ["File:A_b.svg", "File:Old.svg", "File:Gone.svg", "File:Cont.svg"]
    first = {
        "continue": {"iicontinue": "x", "continue": "||"},
        "query": {
            "normalized": [{"from": "File:A_b.svg", "to": "File:A b.svg"}],
            "redirects": [{"from": "File:Old.svg", "to": "File:New.svg"}],
            "pages": [
                {
                    "title": "File:A b.svg",
                    "imageinfo": [
                        {
                            "url": "https://upload.example/a.svg",
                            "thumburl": "https://upload.example/a.png",
                            "descriptionurl": "https://commons.wikimedia.org/wiki/File:A_b.svg",
                            "extmetadata": {
                                "License": {"value": "cc-by-sa-4.0"},
                                "Artist": {"value": "<a>Somebody</a>"},
                                "Credit": {"value": "Own work"},
                            },
                        }
                    ],
                },
                {"title": "File:New.svg", "imageinfo": [{"extmetadata": {}}]},
                {"title": "File:Gone.svg", "missing": True},
                {"title": "File:Cont.svg"},
            ],
        },
    }
    second = {
        "query": {
            "pages": [
                {
                    "title": "File:Cont.svg",
                    "imageinfo": [{"extmetadata": {"License": {"value": "pd"}}}],
                }
            ]
        }
    }
    recs = commons.merge(asked, [first, second])
    assert recs["File:A_b.svg"]["meta"] == {"License": "cc-by-sa-4.0"}
    assert recs["File:A_b.svg"]["resolved"] == "File:A b.svg"
    assert recs["File:Old.svg"]["resolved"] == "File:New.svg"
    assert recs["File:Gone.svg"] == {"missing": True}
    assert recs["File:Cont.svg"]["meta"] == {"License": "pd"}
    assert "Somebody" not in json.dumps(recs) and "Artist" not in json.dumps(recs)
    assert "Artist" not in commons.params(asked)["iiextmetadatafilter"]


def test_arrondissements_take_their_citys_code(tmp_path):
    import pyarrow as pa
    import pyarrow.parquet as pq

    rows = [
        ("commune", "75101", "75056", 3.0),
        ("commune", "75102", "75056", 2.0),
        ("commune", "01004", None, 5.0),
        ("commune", "01005", None, 0.0),
        ("departement", "75", None, 5.0),
        ("departement", "01", None, 5.0),
    ]
    t = pa.table(
        {k: [r[i] for r in rows] for i, k in enumerate(["level", "code", "parent", "camera_count"])}
    )
    pq.write_table(t, tmp_path / "areas.parquet")
    p = places.read(tmp_path)
    assert p.communes == {"75056": 5.0, "01004": 5.0}
    assert p.ordered() == [("d", "01"), ("d", "75"), ("c", "01004"), ("c", "75056")]


# ---------------------------------------------------------------------------------------------
# Pixelation


def test_the_mask_is_the_designs_shape():
    assert pixel.SHIELD.shape == (pixel.H, pixel.W)
    assert pixel.SHIELD.sum(axis=1).max() == 22
    assert not (pixel.SHIELD & pixel.FRAME).any()
    rows = np.nonzero(pixel.SHIELD.any(axis=1))[0]
    assert (rows.min(), rows.max()) == (1, 28)
    # The frame surrounds the shield: every shield point's four neighbours are shield or frame.
    s, f = pixel.SHIELD, pixel.FRAME
    pad = np.pad(s | f, 1)
    ys, xs = np.nonzero(s)
    for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
        assert pad[ys + 1 + dy, xs + 1 + dx].all()


@pytest.mark.parametrize(
    "src",
    [shield(), shield(alpha=False), shield(noise=6), rainbow(), shield(400, 180)],
    ids=["alpha", "white", "noisy", "rainbow", "wide"],
)
def test_a_render_is_the_shield_only_with_at_most_seven_colours(src):
    r = pixel.pixelate(pixel.load(as_png(src)))
    assert r.shape == (30, 24, 4) and r.dtype == np.uint8
    assert (r[pixel.SHIELD, 3] == 255).all() and (r[~pixel.SHIELD, 3] == 0).all()
    assert 1 <= len(pixel.colours(r)) <= pixel.MAX_COLOURS
    assert site._check_png_bytes(pixel.png(r)) == []


def test_flat_colours_stay_flat_and_the_outline_is_peeled_off():
    r = pixel.pixelate(pixel.load(as_png(shield(noise=6))))
    cols = pixel.colours(r)
    assert len(cols) == 3  # field, cross, roundel: no noise, no outline, no blend
    near = lambda c, ref: max(abs(a - b) for a, b in zip(c, ref, strict=True)) < 12  # noqa: E731
    assert any(near(c, (30, 60, 200)) for c in cols)
    assert any(near(c, (240, 200, 20)) for c in cols)
    assert not any(near(c, (0, 0, 0)) for c in cols)


def test_a_thin_charge_survives():
    a = shield(charge=(240, 200, 20))
    a[:, 120:131, :3] = (30, 60, 200)  # no vertical bar
    a[100:108, 20:230, :3] = (240, 200, 20)  # a thin horizontal one: under a cell's height
    a[shield()[..., 3] == 0] = 0
    r = pixel.pixelate(pixel.load(as_png(a)))
    rows_with_gold = {
        y
        for y in range(30)
        for x in range(24)
        if r[y, x, 3] and r[y, x, 0] > 200 and r[y, x, 1] > 150
    }
    assert rows_with_gold  # still visible


def test_a_gold_charge_drawn_with_a_heavy_outline_keeps_its_gold():
    a = shield(w=220, h=280, charge=(30, 60, 200))  # a plain blue field
    for x in (60, 110, 160):
        a[50:200, x - 6 : x + 6, :3] = 0  # the outline
        a[50:200, x - 2 : x + 2, :3] = (240, 200, 20)

    def gold(render):
        rgb = render[pixel.SHIELD][:, :3].astype(int)
        return int(((rgb[:, 0] > 180) & (rgb[:, 1] > 150) & (rgb[:, 2] < 120)).sum())

    assert gold(pixel.pixelate(pixel.load(as_png(a)), outlined=True)) >= 40


def test_the_same_source_gives_the_same_bytes():
    data = as_png(shield(noise=6))
    assert pixel.png(pixel.pixelate(pixel.load(data))) == pixel.png(
        pixel.pixelate(pixel.load(data))
    )


def test_the_frame_and_the_shield_paths_cover_their_masks():
    """Each path drawn ten times larger (even-odd: the frame is a ring), read at each point's
    centre, gives its mask back."""

    def raster(path: str) -> np.ndarray:
        acc = np.zeros((pixel.H * 10, pixel.W * 10), np.uint8)
        for ring in path.strip("Z").split("ZM"):
            pts = [tuple(int(v) * 10 for v in p.split()) for p in ring.strip("M").split("L")]
            m = Image.new("L", (pixel.W * 10, pixel.H * 10), 0)
            ImageDraw.Draw(m).polygon(pts, fill=255)
            acc ^= np.asarray(m)
        return acc[5::10, 5::10] > 0

    assert (raster(pixel.SHIELD_PATH) == pixel.SHIELD).all()
    assert (raster(pixel.FRAME_PATH) == pixel.FRAME).all()


# ---------------------------------------------------------------------------------------------
# Build and check


def raw_cache(root: Path) -> Path:
    raw = root / "raw"
    fetch.write_json(
        raw / "places.json",
        {
            "communes": {"01004": 5, "75056": 9, "01007": 1, "01008": 2, "01009": 1, "01010": 1},
            "departements": {"01": 7},
        },
    )
    fetch.write_json(
        raw / "names.json",
        {
            "c": {
                "01004": "Ambérieu-en-Bugey",
                "75056": "Paris",
                "01007": "Ambronay",
                "01008": "Ambutrix",
                "01009": "Andert-et-Condon",
                "01010": "Anglefort",
            },
            "d": {"01": "Ain"},
        },
    )
    fetch.write_json(
        raw / "wikidata-communes.json",
        {
            "results": {
                "bindings": [
                    binding("Q1", "01004", "Blason%20ville%20fr%20A.svg"),
                    binding("Q2", "75056", "Blason%20Paris.svg"),
                    binding("Q3", "01007", "Blason%20famille%20fr%20de%20X.svg"),
                    binding("Q4", "01008", "Blason%20nc.svg"),
                    binding("Q5", "01009", "Blason%20vieux.svg"),
                    binding("Q6", "01010", "Blason%20signe.svg"),
                ]
            }
        },
    )
    fetch.write_json(
        raw / "wikidata-departements.json",
        {"results": {"bindings": [binding("Q9", "01", "Blason%20Ain.svg")]}},
    )
    cc = {
        "File:Blason vieux.svg": meta("cc-by-sa-3.0"),
        "File:Blason signe.svg": meta("cc-by-sa-3.0"),
        "File:Blason ville fr A.svg": meta("cc-by-sa-4.0", Restrictions="insignia"),
        "File:Blason Paris.svg": meta("pd"),
        "File:Blason famille fr de X.svg": meta("pd"),
        "File:Blason nc.svg": meta("cc-by-nc-4.0"),
        "File:Blason Ain.svg": meta("cc-by-4.0"),
    }
    fetch.write_json(raw / "commons.json", cc)
    fetch.write_json(
        raw / "authors.json",
        {
            "File:Blason vieux.svg": {"author": "Zorbeliax"},
            "File:Blason signe.svg": {"refused": "person"},
        },
    )
    (raw / "img").mkdir()
    for i, t in enumerate(cc):
        (raw / "img" / f"{fetch.image_key(t)}.png").write_bytes(
            as_png(shield(field=(30 + 40 * i, 60, 200)))
        )
    return raw


@pytest.fixture
def built(tmp_path):
    raw = raw_cache(tmp_path)
    out = tmp_path / "site"
    report = site.build(raw, out, sheet=tmp_path / "planche.png", log=lambda *_: None)
    return out, report


def test_the_build_writes_kept_places_only(built):
    out, report = built
    index = json.loads((out / "index.json").read_text())
    assert index == {"v": 1, "c": ["01004", "01009", "75056"], "d": ["01"]}
    kept = ["01004.png", "01009.png", "75056.png"]
    assert sorted(p.name for p in (out / "c").iterdir()) == kept
    att = json.loads((out / "attributions.json").read_text())
    assert att["c"]["01004"] == {
        "file": "File:Blason ville fr A.svg",
        "place": "Ambérieu-en-Bugey",
        "page": "https://commons.wikimedia.org/wiki/File:Blason_ville_fr_A.svg",
        "licence": "CC BY-SA 4.0",
        "licence_url": "https://creativecommons.org/licenses/by-sa/4.0/deed.fr",
        "render": "CC BY-SA 4.0",
        "modification": site.MODIFICATION,
    }
    assert att["d"]["01"]["licence"] == "CC BY 4.0"
    assert att["c"]["01009"]["author"] == "Zorbeliax"
    assert att["c"]["01009"]["licence"] == "CC BY-SA 3.0"
    assert report["counts"]["c refused:author"] == 1
    assert report["counts"]["c refused:title"] == 1
    assert report["counts"]["c refused:licence"] == 1
    assert site.check(out) == []
    assert (built[0].parent / "planche.png").is_file()


def test_a_name_kept_by_an_earlier_fetch_is_judged_again_by_the_build(tmp_path):
    raw = raw_cache(tmp_path)
    fetch.write_json(
        raw / "authors.json",
        {"File:Blason vieux.svg": {"author": "Zébulon Martinel"}},
    )
    site.build(raw, tmp_path / "site", log=lambda *_: None)
    index = json.loads((tmp_path / "site" / "index.json").read_text())
    assert "01009" not in index["c"]
    assert site.check(tmp_path / "site") == []


def test_another_drawing_listed_by_the_rules_takes_the_place_of_a_refused_file(tmp_path):
    raw = raw_cache(tmp_path)
    rules = dataclasses.replace(
        licences.load(),
        instead={"c": {"01010": "File:Blason vieux.svg", "99999": "File:Blason Ain.svg"}, "d": {}},
    )
    items = fetch.selection(raw, rules)["items"]
    cand, _, verdict = items[("c", "01010")]
    assert (cand.title, verdict.kept) == ("File:Blason vieux.svg", True)
    assert ("c", "99999") not in items
    # Judged like any other: a refused one is refused again.
    rules = dataclasses.replace(rules, instead={"c": {"01010": "File:Blason nc.svg"}, "d": {}})
    assert not fetch.selection(raw, rules)["items"][("c", "01010")][2].kept


def test_each_record_says_which_place_it_is(built):
    out, _ = built
    attrib = json.loads((out / "attributions.json").read_text())
    assert attrib["c"]["01004"]["place"] == "Ambérieu-en-Bugey"
    assert attrib["d"]["01"]["place"] == "Ain"
    _edit_attrib(out, lambda d: d["c"]["01004"].pop("place"))
    _fault(out, "c/01004: empty attribution field")


def test_the_places_names_are_read_from_the_built_region(tmp_path):
    folder = tmp_path / "jeu" / "places"
    folder.mkdir(parents=True)
    (folder / "27.json").write_text(
        json.dumps(
            {
                "departement": {"code": "27", "name": "Eure"},
                "communes": {"27428": {"name": "Le Neubourg"}},
            }
        )
    )
    (folder / "27-outlines.json").write_text("{}")
    (folder / "positions.json").write_text('{"positions": []}')
    assert places.names(tmp_path) == {"c": {"27428": "Le Neubourg"}, "d": {"27": "Eure"}}


def test_an_author_is_written_only_where_the_licence_asks_for_it(built):
    out, _ = built
    for code, rec in json.loads((out / "attributions.json").read_text())["c"].items():
        keys = set(site.RECORD_KEYS) | ({"author"} if code == "01009" else set())
        assert set(rec) == keys, code


def test_check_refuses_a_persons_name_and_a_missing_one(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"]["01009"].update(author="Zébulon Martinel"))
    _fault(out, "c/01009: author")
    _edit_attrib(out, lambda d: d["c"]["01009"].pop("author"))
    _fault(out, "c/01009: attribution keys")
    _edit_attrib(out, lambda d: d["c"]["01004"].update(author="Zorbeliax"))
    _fault(out, "c/01004: attribution keys")


def test_check_reads_the_titles_and_the_blank_list_again(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"]["01004"].update(file="File:Blason par Zébulon Martinel.svg"))
    _fault(out, "c/01004: title")
    _edit_attrib(out, lambda d: d["c"]["01004"].update(file="File:Blason-Meung.png"))
    _fault(out, "c/01004: listed as unreadable")


def _fault(out: Path, needle: str) -> None:
    faults = site.check(out)
    assert any(needle in f for f in faults), faults


def armorial_cache(raw: Path, insee: str, ville: int = 7) -> None:
    pages, img = raw / "armorial/pages", raw / "armorial/img"
    pages.mkdir(parents=True)
    img.mkdir(parents=True)
    (pages / f"ville-{ville}.html").write_text(town_page(insee, "UN LIEU"))
    (img / f"ville-{ville}.jpg").write_bytes(drawing())


def test_armorial_fills_only_what_commons_leaves(tmp_path):
    raw = raw_cache(tmp_path)
    armorial_cache(raw, "01007")
    (raw / "armorial/pages/ville-8.html").write_text(town_page("01004", "DEJA LA"))
    (raw / "armorial/img/ville-8.jpg").write_bytes(drawing())
    site.build(raw, tmp_path / "site", log=lambda *_: None)
    attrib = json.loads((tmp_path / "site" / "attributions.json").read_text())
    assert attrib["c"]["01007"] == {
        "source": "armorial",
        "file": "UN LIEU",
        "place": "Ambronay",
        "page": "https://armorialdefrance.fr/page_blason.php?ville=7",
        "modification": "dessin réduit et pixellisé, usage non commercial",
    }
    assert "source" not in attrib["c"]["01004"]
    assert "Armorial de France" in (tmp_path / "site" / "SOURCES.md").read_text()
    assert site.check(tmp_path / "site") == []


def test_an_armorial_drawing_read_as_blank_is_listed_by_its_page(tmp_path, monkeypatch):
    raw = raw_cache(tmp_path)
    armorial_cache(raw, "01007")
    rules = licences.load()
    blank = frozenset({"https://armorialdefrance.fr/page_blason.php?ville=7"})
    monkeypatch.setattr(licences, "load", lambda *_: dataclasses.replace(rules, unreadable=blank))
    site.build(raw, tmp_path / "site", log=lambda *_: None)
    assert "01007" not in json.loads((tmp_path / "site" / "index.json").read_text())["c"]


def test_one_line_withdraws_the_whole_source(tmp_path, monkeypatch):
    raw = raw_cache(tmp_path)
    armorial_cache(raw, "01007")
    site.build(raw, tmp_path / "with", log=lambda *_: None)
    rules = dataclasses.replace(armorial.load(), enabled=False)
    monkeypatch.setattr(armorial, "load", lambda *_: rules)
    assert any("01007" in f for f in site.check(tmp_path / "with"))
    site.build(raw, tmp_path / "without", log=lambda *_: None)
    index = json.loads((tmp_path / "without" / "index.json").read_text())
    assert "01007" not in index["c"]
    assert site.check(tmp_path / "without") == []
    assert "Armorial" not in (tmp_path / "without" / "SOURCES.md").read_text()


def test_check_catches_a_missing_png(built):
    out, _ = built
    (out / "c" / "01004.png").unlink()
    _fault(out, "c/01004: PNG missing")


def test_check_catches_a_wrong_size(built):
    out, _ = built
    Image.new("RGBA", (22, 28)).save(out / "c" / "01004.png")
    _fault(out, "size 22x28")


def test_check_catches_too_many_colours(built):
    out, _ = built
    a = np.zeros((30, 24, 4), np.uint8)
    a[pixel.SHIELD] = [(i * 9 % 256, i * 5 % 256, 7, 255) for i in range(int(pixel.SHIELD.sum()))]
    Image.fromarray(a, "RGBA").save(out / "c" / "01004.png")
    _fault(out, "colours, more than 7")


def test_check_catches_a_point_outside_the_shield(built):
    out, _ = built
    a = np.asarray(Image.open(out / "c" / "01004.png").convert("RGBA")).copy()
    a[0, 0] = (255, 0, 0, 255)
    Image.fromarray(a, "RGBA").save(out / "c" / "01004.png")
    _fault(out, "outside the shield is not transparent")


def _edit_attrib(out: Path, fn) -> None:
    p = out / "attributions.json"
    d = json.loads(p.read_text())
    fn(d)
    p.write_text(json.dumps(d))


def test_check_catches_an_author_field(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"]["01004"].update(author="Somebody"))
    _fault(out, "attribution keys")


def test_check_catches_a_missing_attribution(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"].pop("01004"))
    _fault(out, "c/01004: no attribution")


def test_check_catches_a_licence_outside_the_rules(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"]["01004"].update(licence="CC BY-NC 4.0"))
    _fault(out, "not allowed")


def test_check_catches_a_licence_version_outside_the_rules(built):
    out, _ = built
    _edit_attrib(
        out, lambda d: d["c"]["01004"].update(licence="CC BY-SA 1.0", render="CC BY-SA 1.0")
    )
    _fault(out, "not allowed")


def test_check_catches_a_record_that_does_not_say_the_image_was_modified(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"]["01004"].update(modification="none"))
    _fault(out, "modification")


def test_check_catches_a_share_alike_render_under_another_licence(built):
    out, _ = built
    _edit_attrib(out, lambda d: d["c"]["01004"].update(render="CC0 1.0"))
    _fault(out, "render licence")


def test_check_catches_a_png_outside_the_index(built):
    out, _ = built
    (out / "c" / "01004.png").rename(out / "c" / "09999.png")
    _fault(out, "c/09999.png: not in the index")


def test_one_refused_image_is_left_for_later_and_the_rest_fetched_once(tmp_path):
    from lacarte_blasons import net

    class Clock:
        t = 0.0

        def monotonic(self):
            return self.t

        def sleep(self, s):
            self.t += s

    asked = []

    def transport(url, headers):
        asked.append(url)
        if "busy" in url:
            return net.Response(429, {"retry-after": "1"}, b"")
        if "gone" in url:
            return net.Response(404, {}, b"")
        return net.Response(200, {}, as_png(shield()))

    client = net.Polite(transport, Clock(), ua="t", tries=2, max_failures=3)
    f = fetch.Fetch(tmp_path, client, log=lambda *_: None)
    wanted = [
        ("File:A.svg", "https://up.example/a.png"),
        ("File:Busy.svg", "https://up.example/busy.png"),
        ("File:Gone.svg", "https://up.example/gone.png"),
        ("File:B.svg", "https://up.example/b.png"),
    ]
    assert f.images(wanted) == 2
    assert fetch.image_path(tmp_path, "File:B.svg") is not None
    assert fetch.read_json(tmp_path / "missing.json") == {"File:Gone.svg": 404}
    asked.clear()
    f.images(wanted)  # a second run asks only for the one left over
    assert asked == ["https://up.example/busy.png"] * 2


def test_the_apis_entities_read_like_the_querys_bindings():
    def st(value, rank="normal"):
        return {"rank": rank, "mainsnak": {"datavalue": {"value": value}}}

    entities = {
        "Q3083": {
            "claims": {
                "P2586": [st("01")],
                "P31": [st({"id": "Q6465"})],
                "P94": [
                    st("Old arms.svg", "deprecated"),
                    st("Blason Ain.svg", "preferred"),
                    st("Other.svg"),
                ],
            }
        },
        "Q99": {
            "claims": {"P2586": [st("02")], "P576": [st({"time": "+1800"})], "P94": [st("A.svg")]}
        },
        "Q7": {"claims": {"P2586": [st("03")]}},
    }
    cands = wikidata.parse(wikidata.entity_bindings(entities, "P2586", "Q6465"))
    assert [(c.item, c.code, c.title, c.dissolved, c.typed) for c in cands] == [
        ("Q3083", "01", "File:Blason Ain.svg", False, True),
        ("Q99", "02", "File:A.svg", True, False),
    ]
