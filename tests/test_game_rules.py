"""The game's rules files (rules/game.yaml, rules/names.yaml) and the browser's copy
(web/src/go/game/rules.json); the board values the functions must give."""

import copy
import json
import re
from collections import Counter

import pytest

from lacarte import camerafilters, regions
from lacarte.api import state
from lacarte_jeu import badges, names, points, rarity, rules, tiers

ID = re.compile(r"rule:(game@1|names@[12]):[a-z_.]+")


def entries(node, path=""):
    """Every mapping of a rules file that carries an id or a rationale, with its path."""
    if isinstance(node, dict):
        if "id" in node or "rationale" in node:
            yield path, node
        for k, v in node.items():
            yield from entries(v, f"{path}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from entries(v, f"{path}[{i}]")


@pytest.mark.parametrize("name", ["game.yaml", "names.yaml"])
def test_every_entry_has_an_id_and_a_rationale(name):
    doc = rules.load_yaml(name)
    found = list(entries(doc))
    for path, e in found:
        assert ID.fullmatch(str(e.get("id", ""))), path
        assert len(str(e.get("rationale", "")).split()) >= 5, path
    ids = [e["id"] for _, e in found]
    assert len(ids) == len(set(ids))
    # Every top-level value but the version is, or holds, entries.
    for key in doc:
        assert key == "version" or any(p.startswith(f".{key}") for p, _ in found), key
    expected = {"game.yaml": 28, "names.yaml": 8}[name]
    assert len(found) == expected


def test_the_checks_refuse_broken_rules():
    good = rules.load_yaml("game.yaml")
    rules.check_game(copy.deepcopy(good))
    breakages = [
        lambda g: g["tiers"][2].update(points=50),
        lambda g: g["tiers"][0].update(points=10),
        lambda g: g["badges"][0].update(thresholds=[10, 10, 250]),
        lambda g: g["badges"][3].update(thresholds=[5, 20]),
        lambda g: g["rarity"]["cutoffs"].update(one_in=[100, 20, 1000]),
        lambda g: g["rarity"]["steps"]["values"][1].update(multiplier_pct=100),
        lambda g: g["infos"].update(order=["shape", "position", "owner", "height", "direction",
                                           "tilt"]),
        lambda g: g["offered"].update(undecided_kinds=["satellite"]),
        lambda g: g["badges"][6].update(shapes=["dome", "satellite"]),
    ]  # fmt: skip
    for breakage in breakages:
        g = copy.deepcopy(good)
        breakage(g)
        with pytest.raises(rules.RulesError):
            rules.check_game(g)
    kinds = good["rarity"]["kinds"]["values"]
    n = rules.load_yaml("names.yaml")
    rules.check_names(copy.deepcopy(n), kinds)
    for breakage in [
        lambda n: n["creatures"]["by_kind"].pop("doorbell"),
        lambda n: n["adjectives"]["values"].append(["bavard", "bavarde"]),
        lambda n: n["creatures"]["by_kind"]["dome"][0].update(gender="n"),
        lambda n: n["creatures"]["by_kind"]["dome"].pop(),
        lambda n: n["creatures"]["by_kind"]["dome"][1].update(word="gargouille"),
    ]:
        m = copy.deepcopy(n)
        breakage(m)
        with pytest.raises(rules.RulesError):
            rules.check_names(m, kinds)


def test_every_kind_of_the_build_and_the_web_has_three_creatures():
    kinds = rules.game()["rarity"]["kinds"]["values"]
    assert kinds == camerafilters.KIND_ORDER
    icons = (regions.ROOT / "web" / "src" / "icons.ts").read_text()
    body = icons[icons.index("export const KINDS = [") :]
    web = re.findall(r'"([a-z_]+)"', body[: body.index("]")])
    assert web == kinds
    by_kind = rules.names()["creatures"]["by_kind"]
    assert set(by_kind) == set(kinds)
    assert len({c["word"] for three in by_kind.values() for c in three}) == 3 * len(kinds)


def test_the_creatures_of_the_board():
    """Board 3.10."""
    words = {k: [c["word"] for c in t] for k, t in rules.names()["creatures"]["by_kind"].items()}
    assert words == {
        "fixed": ["gargouille", "héron", "basilic"], "dome": ["caméléon", "gecko", "araignée"],
        "ptz": ["cyclope", "faucon", "girouette"], "multidome": ["hydre", "pieuvre", "cerbère"],
        "panorama": ["chouette", "mouche", "argus"], "alpr": ["douanier", "pie", "limier"],
        "doorbell": ["concierge", "portier", "perroquet"],
        "unknown": ["fantôme", "sphinx", "ombre"],
    }  # fmt: skip


def test_each_creature_of_a_shape_comes_as_often():
    """The creature is drawn on the id, whatever the adjective: a third each, and 219 names a
    shape."""
    ids = [f"n{i * 7919}" for i in range(30_000)]
    drawn = Counter(names.camera_name(c, "dome").creature for c in ids)
    assert set(drawn) == {"caméléon", "gecko", "araignée"}
    assert all(9_600 < n < 10_400 for n in drawn.values()), drawn
    assert len({names.camera_name(c, "dome").text for c in ids}) == 219
    assert {names.camera_name("n1", "dome", n).creature for n in range(80)} == {
        names.camera_name("n1", "dome").creature
    }


def test_the_lines_each_kind_offers():
    """The lines a kind's questions never ask (questions.ts editorParts, read from
    rules/direction.yaml and rules/questions.yaml): offered."""
    assert rules.offered() == {
        "dome": [], "fixed": [], "unknown": [],
        "multidome": ["direction", "tilt"], "panorama": ["direction", "tilt"],
        "doorbell": ["direction", "tilt"], "alpr": ["tilt"],
        "ptz": ["height", "direction", "tilt"],
    }  # fmt: skip
    web = (regions.ROOT / "web" / "src" / "participate" / "questions.ts").read_text()
    assert "const height = !(q.height_excluded_kinds ?? []).includes(kind);" in web
    assert "tilt: height && (q.editor_tilt_kinds ?? q.tilt_kinds).includes(kind)" in web


def test_adjectives_are_the_board_s():
    adjs = rules.names()["adjectives"]["values"]
    assert len(adjs) == 73
    for form in (0, 1):
        assert len({a[form] for a in adjs}) == len(adjs), form
    masculine = {a[0] for a in adjs}
    assert {"bavard", "indiscret", "fureteur", "tapi", "prévenant", "grognon"} <= masculine
    # They judge who put the camera there, or were taken off by the owner.
    assert not masculine & {"envahissant", "soupçonneux", "jaloux", "intrusif", "fidèle",
                            "aventureux", "nostalgique", "inventif", "orientable"}  # fmt: skip


def test_no_name_list_entry_is_a_first_name():
    n = rules.names()
    first = {names.fold(f) for f in n["first_names"]["values"]}
    assert len(first) == len(n["first_names"]["values"])  # no duplicate
    words = {names.fold(w) for a in n["adjectives"]["values"] for w in a}
    words |= {names.fold(c["word"]) for t in n["creatures"]["by_kind"].values() for c in t}
    assert not words & first, words & first
    for left_out in ("clement", "constant", "modeste", "placide", "candide"):
        assert left_out not in words
    # First names that are also common words, traits or objects raise no alert.
    words_too = ["rose", "pierre", "olivier", "olive", "claire", "marine", "jade", "ambre",
                 "oceane", "charlotte", "martin", "marc", "pascal", "romain", "julien",
                 "maxime", "clement", "benjamin", "isabelle", "veronique", "sylvain",
                 "violette", "marguerite", "clementine", "prudence", "constance", "victoire",
                 "aime", "modeste", "parfait", "fidele", "placide", "felicite"]  # fmt: skip
    assert not set(words_too) & first, set(words_too) & first


def test_every_drawn_name_is_clean():
    """Every creature with every adjective of its gender: no alert, and it passes the check
    of a hand-written one, its length included: it is kept as a chosen name as it is drawn
    (« Gargouille Imperturbable », 24 signs of 24)."""
    n = rules.names()
    for c in [c for three in n["creatures"]["by_kind"].values() for c in three]:
        for forms in n["adjectives"]["values"]:
            adjective = forms[0 if c["gender"] == "m" else 1]
            text = names.capitalised(f"{c['word']} {adjective}")
            check = names.check_name(text)
            assert not check.maybe_person, text
            assert check.ok and check.name == text, (text, check.reason)


def test_the_boards_names_can_be_drawn():
    texts = {
        names.capitalised(f"{c['word']} {a[0 if c['gender'] == 'm' else 1]}")
        for three in rules.names()["creatures"]["by_kind"].values()
        for c in three
        for a in rules.names()["adjectives"]["values"]
    }
    assert len(texts) == 24 * 73
    assert {"Gargouille Tapie", "Araignée Patiente", "Pie Grognonne", "Ombre Furtive",
            "Concierge Insomniaque", "Cerbère Prévenant"} <= texts  # fmt: skip


@pytest.mark.parametrize("text", [
    "Connard", "gros connard", "Sale Con", "LA PUTE", "Enculé-Perché", "encule", "L'Enculé",
    "Salaud Tapi", "NÈGRE", "Gros-Connard", "Fuck Zoom", "Quel con’",
])  # fmt: skip
def test_an_insult_is_refused_whatever_its_accents_and_case(text):
    check = names.check_name(text)
    assert (check.ok, check.reason) == (False, "word"), text


@pytest.mark.parametrize("text", [
    "Bitche", "Constance", "Le Député", "Réputé", "Condom", "Pussy", "Conne-de-Labarde",
    "Cons-la-Grandville", "Bosc-Bordel", "Pique-Nique", "Salopette", "Concierge", "Nazaire",
    "Biterrois", "Putanges", "Merdrignac", "Chatte Grise", "Cul-de-Sac", "Rue du Bâtard",
    "Condé-sur-Noireau", "Négreville", "Pédernec", "Bicot", "Nazelles-Négron", "La Couillarde",
])  # fmt: skip
def test_a_word_that_only_holds_one_passes(text):
    assert names.check_name(text).ok, text


def test_a_redraw_never_repeats_until_every_adjective_came():
    count = len(rules.names()["adjectives"]["values"])
    for cid in ("n1", "c0123456789ab", "w456", "n30317092"):
        drawn = [names.adjective_index(cid, n) for n in range(count)]
        assert sorted(drawn) == list(range(count))
        assert names.adjective_index(cid, count) == drawn[0]
    with pytest.raises(ValueError):
        names.adjective_index("n1", -1)


def test_the_boards_names_are_checked_as_the_board_says():
    assert names.check_name("Sainte Vigilance") == names.NameCheck(
        True, None, "Sainte Vigilance", False
    )
    assert names.check_name("Madame Coupole") == names.NameCheck(
        True, None, "Madame Coupole", False
    )
    assert not names.check_name("Hydre Rose").maybe_person
    alert = names.check_name("Jean-Michel Œil")  # the board's alert: ok, held by the team
    assert alert.ok and alert.maybe_person
    assert names.check_name("jean dupont").maybe_person
    assert not names.maybe_person("Michel-Ange")  # a compound is matched whole


@pytest.mark.parametrize(
    ("operator", "person"),
    [
        ("M. Untel", True),
        ("Mme de Quelque-Part", True),
        ("monsieur Untel", True),
        ("Alice Camille", True),
        ("Jean-Paul Alice Louise", True),
        ("Untel et Alice Quelque-Part", True),
        ("Camille de Quelque-Part", True),
        ("Alice du Bois Quelconque", True),
        ("Fruits et légumes", False),
        ("Untel et Louise", False),
        ("Fleurs et jardins de France", False),
        # Public figures' schools, shops, brands, networks: named as they are.
        ("Lycée Jean Moulin", False),
        ("Bijouterie Jean", False),
        ("Jeanne d'Arc", False),
        ("Marie de Quelque-Part", False),  # a town hall mistyped
        ("Lycée Camille de Quelque-Part", False),
        ("Hugo Marque", False),
        ("M TAG", False),
        ("Marie", False),
        ("Ville de Courbevoie", False),
        ("", False),
    ],
)
def test_an_operator_that_reads_as_a_private_person(operator, person):
    assert names.person_operator(operator) is person


def test_a_private_persons_name_is_not_served_as_an_operator():
    row = (None, "node", 0, 0, "dome", "identified", "private_outdoor", "M. Untel", 3.0,
           "default", [], None, None, "2026-01")  # fmt: skip
    owner = state.build_lines(row)["owner"]
    assert (owner["value"], owner["name"]) == ("private_outdoor", None)
    shop = state.build_lines((*row[:7], "Bijouterie Jean", *row[8:]))["owner"]
    assert shop["name"] == "Bijouterie Jean"


@pytest.mark.parametrize("name", [
    "admin", "ADMIN", "admin_2", "admin1", "Admin-officiel", "officiel_admin",
    "les_admins", "equipe-go", "l_equipe", "team.go", "La_Team_2026", "moderateur.rice",
    "OpenStreetMap_2", "osm_1234567", "osm-france", "Surveillance_Go", "surveillance-go-fan",
    "compte_officiel", "Mod\u00e9ratrice", "\u00c9quipe Surveillance",
    # A title first or last, whatever the rest.
    "Admin_ivo", "ivo_admin", "AdminIvo", "ivo.modo", "modos-ivo", "officiel_ivo",
    "ivo-official", "Moderateur.rice_ivo", "ivo_administrateur-rice", "admin2ivo",
    "2_admin_ivo", "Mod\u00e9rateur Ivo",
])  # fmt: skip
def test_the_teams_names_are_nobodys_with_digits_signs_and_the_likes_attached(name):
    assert names.reserved(name)


@pytest.mark.parametrize("name", [
    "administree", "adminette", "team_rocket", "supporter", "contactez", "osmose", "moderato",
    "systeme_d", "staffie", "go", "gogo", "france_2", "surveillante", "compte_12",
    "la_vigie", "dan_2", "2026", "Administree", "administree_ivo", "badminton", "Modoki",
    "ivo_osm", "contact_ivo", "officieux", "komodo",
])  # fmt: skip
def test_a_name_that_only_begins_like_one_is_free(name):
    assert not names.reserved(name)


def test_the_browser_rules_are_the_yaml_s():
    """web/src/go/game/rules.json, written by `lacarte-jeu rules-json`: the same values,
    in the layout the web's formatter keeps (Biome)."""
    path = rules.BROWSER_JSON
    want = rules.browser_rules()
    assert json.loads(path.read_text()) == want, "run uv run lacarte-jeu rules-json"
    assert path.read_text() == rules.format_json(want) + "\n"


def test_the_sheets_of_the_boards():
    """Board « Fiche » (Méduse Patiente, courante, 3 / 6) and « Fiche rare » (Douanier Zélé,
    très rare, 4 / 6), « Modif · multi-boules » (5 / 6)."""
    meduse = points.line_states("dome", {"shape": True, "owner": True})
    assert points.surveyed_count(meduse) == 3
    assert points.sheet_points(meduse, "common") == {
        "position": 5, "shape": 5, "owner": 5, "height": 20, "direction": 20, "tilt": 20,
        "still_there": 5,
    }  # fmt: skip
    # A LAPI is asked no tilt (rules/questions.yaml tilt.kinds): its tilt is offered, where
    # board « Fiche rare » draws it « non relevée +35 » and « 4 / 6 ».
    douanier = points.line_states("alpr", {"shape": True, "owner": True, "direction": True})
    assert points.surveyed_count(douanier) == 5
    assert points.sheet_points(douanier, "very_rare") == {
        "position": 9, "shape": 9, "owner": 9, "height": 35, "direction": 9, "tilt": 0,
        "still_there": 9,
    }  # fmt: skip
    hydre = points.line_states("multidome", {"shape": True, "owner": True})
    assert points.surveyed_count(hydre) == 5
    assert hydre["direction"] == hydre["tilt"] == "offered"
    assert points.line_points("offered", "unique") == 0
    # Board 2.9: a small dome (position, shape, owner surveyed) answered a multi-dome:
    # « 1 modification +45 » = shape +5, direction +20, tilt +20 (offered, empty before).
    known = {"shape": True, "owner": True}
    got = points.contribution_points("dome", "multidome", known, ["shape"], "common")
    assert got == {"position": 0, "shape": 5, "owner": 0, "height": 0, "direction": 20,
                   "tilt": 20}  # fmt: skip
    assert sum(got.values()) == 45
    # A direction already surveyed earns nothing when it becomes offered; once offered, a
    # line answered is worth 0.
    known_dir = {**known, "direction": True}
    got = points.contribution_points("dome", "multidome", known_dir, ["shape"], "common")
    assert (got["direction"], got["tilt"]) == (0, 20)
    got = points.contribution_points("multidome", "multidome", known, ["tilt"], "unique")
    assert sum(got.values()) == 0
    # An add of a PTZ: its height, direction and tilt offered, +20 each with the shape.
    got = points.contribution_points(
        "unknown", "ptz", {}, ["position", "shape", "owner"], "common", new=True
    )
    assert sum(got.values()) == 6 * 20
    # Board « Ajouter · infos »: a tube being added, position, shape and owner given: 3 / 6,
    # every line +20, « 3 infos +60 ».
    added = points.line_states("fixed", {"shape": True, "owner": True}, new=True)
    assert set(added.values()) == {"empty"}
    assert sum(points.line_points(added[i], "common") for i in ("position", "shape", "owner")) == 60
    new_hydre = points.line_states("multidome", {}, new=True)
    assert new_hydre["position"] == "empty" and new_hydre["tilt"] == "offered"
    # « Cyclope Distrait +12 »: two corrections at ×1.25, rounded line by line.
    assert 2 * points.line_points("surveyed", "uncommon") == 12
    assert [points.multiply(5, s) for s in rules.STEPS] == [5, 6, 8, 9, 10]
    assert [points.multiply(20, s) for s in rules.STEPS] == [20, 25, 30, 35, 40]


def test_tiers_and_badges_of_the_boards():
    t = tiers.tier_of(200)
    assert (t["tier"], t["next"]["tier"], t["next"]["points"]) == ("repereur", "arpenteur", 300)
    assert t["next"]["missing"] == 100 and tiers.tier_of(1000)["next"] is None
    assert "rights" not in t  # titles (2026-12-31)
    b = badges.badges({"cameras_added": 41, "cameras_updated": 137, "public_cameras_added": 12,
                       "towns_discovered": 7, "cameras_confirmed": 264,
                       "communes_pioneered": 2, "shapes_met": 5})  # fmt: skip
    assert {f: (x["level"], x["next"]) for f, x in b.items()} == {
        "voyeur": (1, 50), "contestataire": (2, 250), "fonctionnaire": (1, 50),
        "pelerin": (1, 20), "fact_checker": (3, None), "pionnier": (1, 5),
        "cameraphile": (2, 6),
    }  # fmt: skip
    assert badges.earned({"cameras_added": 41, "shapes_met": 6}) == 2
    assert badges.counters() == ["cameras_added", "cameras_updated", "public_cameras_added",
                                 "towns_discovered", "cameras_confirmed",
                                 "communes_pioneered", "shapes_met"]  # fmt: skip


def test_rarity_steps_and_cutoffs():
    assert [rarity.multiplier_pct(s) for s in rules.STEPS] == [100, 125, 150, 175, 200]
    total = 76_987
    assert rarity.frequency_step(7516, total) == "common"  # small dome, private: 9.8 %
    assert rarity.frequency_step(618, total) == "rare"  # LAPI, public: 0.8 %
    assert rarity.frequency_step(47, total) == "very_rare"  # multi-dome, public
    assert rarity.frequency_step(0, total) == "very_rare"
    pairs = {"alpr": {"public": "rare"}}
    assert rarity.rarity("alpr", "public", shape_count=3, little_surveyed=True, pairs=pairs) == (
        "very_rare"
    )
    assert rarity.rarity("alpr", "public", shape_count=1, little_surveyed=False, pairs=pairs) == (
        "unique"
    )
    assert rarity.rarity("unknown", "unknown", shape_count=1, little_surveyed=False,
                         pairs={"unknown": {"unknown": "common"}}) == "common"  # fmt: skip
