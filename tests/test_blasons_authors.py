"""Who drew a coat of arms, for the licences that ask for the author's name (CC BY and BY-SA
2.0 to 3.0): read from Commons' `Artist` or the file page, a pseudonym kept, anything that
reads as a person's name refused, and in doubt refused. Every name here is invented."""

from __future__ import annotations

import pytest

from lacarte_blasons import authors

RULES = authors.load()


@pytest.mark.parametrize(
    "name",
    [
        "Zorbeliax",
        "Plumetis",
        "Quartz67",
        "Jeannot12 dit le Grand",
        "Z.Q-2013",
        "BlazonXXI",
        "QXR",
        "Jacques63",  # a first name and a number: no family name
        "Ssorbel",
        "Tzorbel",
        "Chzorbel",
    ],
)
def test_a_pseudonym_passes(name):
    assert authors.judge_name(name, RULES) is None, name


@pytest.mark.parametrize(
    "name",
    [
        "Jean Dupont",
        "jean dupont",
        "Dupont Jean",
        "Zébulon Martinel",  # two capitalised words: a name, whatever the list holds
        "Z. Martinel",
        "Nicolas C",
        "JeanDupont",
        "jeandupont",
        "Jean-Dupont",
        "dupont.jean",
        "Jean_Dupont75",
        "PierreMartinel",
        "ZébulonMartinel",
        "RMartinel",
        "J.Martinel",
        "M. Dupont",
        "Madame Plume",
        "Alex erson",
        "Le Martinel",
        "Frédéric",  # a first name alone: in doubt
        "Flying kettle",  # two words: nothing tells a common word from a first name in small letters
        "zorbec zébulon",  # a family name then a first name no list holds
        "Zorbec zébulon",
        "Azorbel",  # an initial stuck to a name, a vowel as much as a consonant
        "Ozorbel",
        "Kraznov 16",
        "ZorbelM",  # a word and an initial
        "Mzorbel",  # an initial stuck to a name, in small letters
        "Yrzorbel",
        "Al.zorbel",
        "Jeanzorb69",  # a number does not hide a first name stuck to another
        "F9ZZZ",  # an amateur radio callsign names its holder in a public register
        "Zébulon Martinel 1984",
        "Jeannot Martinel (talk)",
    ],
)
def test_what_reads_as_a_persons_name_is_refused(name):
    assert authors.judge_name(name, RULES) is not None, name


@pytest.mark.parametrize("name", ["", "  ", "Unknown", "moi même", "Own work", "Anonyme", "?"])
def test_no_author_is_a_missing_one(name):
    assert authors.judge_name(name, RULES) == "missing"


@pytest.mark.parametrize(
    "value, credit",
    [
        ("Zorbeliax", "Zorbeliax"),
        (
            '<a href="//commons.wikimedia.org/wiki/User:Zorbeliax" title="x">Zorbeliax</a>',
            "Zorbeliax",
        ),
        ("<span>Zorbeliax</span> (<a href='#'>talk</a>)", "Zorbeliax"),
        ("fr:User:Quartz67", "Quartz67"),
        ("Zorbeliax , Plumetis and Quartz67", "Zorbeliax, Plumetis, Quartz67"),
        ("<style>.x{}</style>Zorbeliax<script>alert(1)</script>", "Zorbeliax"),
        ("&lt;img src=x onerror=alert(1)&gt;", None),
        ("Zorbeliax derivative work: Plumetis", None),
        ("This drawing was made by Zorbeliax. Please credit it.", None),
        ("Zorbeliax , Jean Dupont", None),
    ],
)
def test_the_artist_field_is_read_as_text_only(value, credit):
    got = authors.from_artist(value, RULES)
    assert got.name == credit, (value, got)


@pytest.mark.parametrize(
    "value, credit",
    [
        ("{{Uwt|Zorbeliax}}", "Zorbeliax"),
        ("{{U|Zorbeliax}} 28/09/2007", "Zorbeliax"),
        ("{{u|Zorbeliax|Plumetis}}", "Plumetis"),
        ("{{U|Kettle42||fr}}", "Kettle42"),
        ("[[User:Zorbeliax|Zorbeliax]] le 16/12/2006", "Zorbeliax"),
        ("[[:fr:Utilisateur:Quartz67|quartz67]]", "quartz67"),
        ("[[user:Plumetis]]", "Plumetis"),
        ("{{Wf|Utilisateur:Quartz67|quartz67}}", "quartz67"),
        ("Zorbeliax", "Zorbeliax"),
        ("{{U|Zorbeliax}}, {{U|Plumetis}}", "Zorbeliax, Plumetis"),
        ("{{U|Zorbeliax|Zébulon Martinel}}", None),  # the label is a name
        ("{{U|Zébulon Martinel|Zorbeliax}}", None),  # the account is one
        ("[[user:-Zorb-|''Zébulon MARTINEL'']]", None),
        ("{{U|Zorbeliax}}, the grapes by Zébulon Martinel", None),
        ("{{Creator:Zébulon Martinel}}", None),
        ("{{User:Zorbeliax/credit}}", None),
        ("", None),
    ],
)
def test_the_file_pages_author_field_is_read_when_commons_gives_none(value, credit):
    page = "{{COAInformation\n |blazon of = x\n |artist    = " + value + "\n |source = {{Own}}\n}}"
    assert authors.from_page(page, RULES).name == credit, value


def test_a_page_without_an_author_field_or_with_a_refused_one_gives_none():
    assert authors.from_page("{{self|cc-by-sa-3.0}}", RULES).reason == "missing"
    two = "{{Information|author={{U|Zorbeliax}}}}\n{{Information|author=Zébulon Martinel}}"
    assert authors.from_page(two, RULES).name is None


def test_a_name_found_to_be_a_persons_by_reading_is_refused_by_its_digest():
    import dataclasses
    import hashlib

    digest = hashlib.sha256(b"zorbeliax").hexdigest()
    rules = dataclasses.replace(RULES, doubts=frozenset({digest}))
    assert authors.judge_name("Zorbeliax", rules) == "doubt"


def test_the_operators_rule_is_unchanged():
    from lacarte_jeu import names

    assert names.person_operator("Jean Michel")
    assert not names.person_operator("Lycée Jean Moulin")
    assert not names.person_operator("Jean Dupont")  # narrow, on purpose: operators only
