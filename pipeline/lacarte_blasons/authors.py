"""Who drew a coat of arms, for the licences that ask for the author's name (CC BY and BY-SA
2.0 to 3.0, rules/blasons.yaml): a pseudonym is kept, what reads as a person's name is
refused, and in doubt the file is refused. The site names no natural person.

Two places are read, both text written by strangers: Commons' `Artist` metadata (HTML, of
which only the text is kept) and, for the many files where Commons gives none, the
`artist` / `author` field of the file page's own information template. Only the user
references those fields are made of are read; anything else is refused.

The person rule extends rules/names.yaml `operator_persons` (its civilities) and
`first_names` for this use alone, in rules/blasons.yaml `authors`: the operators' rule is
unchanged.
"""

from __future__ import annotations

import hashlib
import html
import re
import unicodedata
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path

import yaml

import lacarte_blasons as blasons
from lacarte_jeu import names
from lacarte_jeu import rules as game_rules


@dataclass(frozen=True)
class Rules:
    civilities: frozenset[str]
    first_names: frozenset[str]  # folded
    particles: frozenset[str]
    nobody: frozenset[str]  # folded words that name no author
    doubts: frozenset[str]  # sha256 of a folded name a read refused
    max_signs: int


@dataclass(frozen=True)
class Author:
    name: str | None  # the credit, None when refused
    reason: str = ""  # "missing", "person", "first_name", "doubt", "unreadable"


def load(path: Path = blasons.RULES) -> Rules:
    d = yaml.safe_load(path.read_text())["authors"]
    n = game_rules.names()
    first = set(names.first_names()) | {names.fold(x) for x in d["more_first_names"]}
    return Rules(
        frozenset(n["operator_persons"]["civilities"]),
        frozenset(first),
        frozenset(d["particles"]),
        frozenset(names.fold(x) for x in d["nobody"]),
        frozenset(d.get("doubts") or ()),
        d["max_signs"],
    )


def _clean(text: str) -> str:
    text = unicodedata.normalize("NFKC", text)
    text = "".join(" " if unicodedata.category(c).startswith(("C", "Z")) else c for c in text)
    return " ".join(text.split())


CAPITAL = "A-ZÀ-ÖØ-Þ"
SMALL = "a-zß-öø-ÿœ"
# The runs of letters of a name written in one word: « JeanDupont », « dupont.jean ».
RUNS = re.compile(rf"[{CAPITAL}]+(?![{SMALL}])|[{CAPITAL}]?[{SMALL}]+")
# An initial stuck to a name (« J.Martinel », « RMartinel », « Al.martinel »), or a word
# followed by one (« MartinelZ »).
INITIAL_AND_NAME = re.compile(
    rf"^(?:[{CAPITAL}]\.?-?[{CAPITAL}][{SMALL}]{{2,}}|[{CAPITAL}{SMALL}]{{1,2}}\.\s?[{CAPITAL}{SMALL}]{{3,}}"
    rf"|[{CAPITAL}][{SMALL}]{{2,}}[{CAPITAL}]$)"
)
# An amateur radio callsign: its holder's name stands beside it in a public register.
CALLSIGN = re.compile(r"^F\d[A-Z]{2,3}$")
# « Mmartinel »: a word of five letters or more whose first two no word starts with is an
# initial and a name. The pairs words do start with, beside a vowel or a doubled letter:
_PAIRS = """
    bh bl br bz ch cl cr cz dh dj dr dw dz fl fr gh gl gn gr gw kh kl kn kr kv mn ng ph pl pn
    pr ps rh sc sh sk sl sm sn sp sq sr st sv sw sz th tr ts tv tw tz vl vr wh wr zh zw
"""
ONSETS = frozenset(_PAIRS.split())
VOWELS = frozenset("aeiouàâäéèêëîïôöùûü")
FORBIDDEN = re.compile(r"[:@/\\<>\[\]{}=|&;#\"]|https?|www\.")
# A username with a number, then « dit » and a nickname: a signature no family name reads in.
SIGNATURE = re.compile(r"^(?=\S*\d)(?=\S*[^\W\d_])\S+ dit \S.*$")


def judge_name(name: str, rules: Rules) -> str | None:
    """Why this name may not be written, or None when it reads as a pseudonym."""
    name = _clean(name)
    folded = names.fold(name)
    if not folded.strip(" ?.-*_") or folded in rules.nobody:
        return "missing"
    if hashlib.sha256(folded.encode()).hexdigest() in rules.doubts:
        return "doubt"
    if len(name) > rules.max_signs or FORBIDDEN.search(name):
        return "doubt"
    words = [w for w in re.split(r"[\s_]+", name) if w]
    first = rules.first_names
    runs = RUNS.findall(name)
    if len(words) > 1:
        if names.fold(words[0]) in rules.civilities:
            return "person"
        if SIGNATURE.match(name):
            return None
        # Two words or more read as a first and a family name, unless there are two, none a
        # first name, the second written as a common word (« Flying kettle »).
        if any(names.fold(r) in first for r in runs):
            return "person"
        nick = (
            len(words) == 2
            and words[1].isalpha()
            and words[1].islower()
            and len(words[1]) > 2
            and words[1] not in rules.particles
        )
        return None if nick else "person"
    if INITIAL_AND_NAME.match(name):
        return "person"
    if CALLSIGN.match(name):
        return "doubt"
    if len(runs) > 1 and any(len(r) > 1 and names.fold(r) in first for r in runs):
        return "person"
    if len([r for r in runs if len(r) >= 3 and r[0].isupper() and r[1:].islower()]) > 1:
        return "person"  # « ZébulonMartinel »: two capitalised words stuck together
    if len(runs) != 1:
        return None
    if folded in first:
        return "first_name"
    stem = re.sub(r"\d", "", folded)
    if any(len(f) >= 4 and stem.startswith(f) and len(stem) - len(f) >= 4 for f in first):
        return "person"  # « jeandupont », « jeandupont69 »
    a, b = stem[:1], stem[1:2]
    if (
        len(runs[0]) >= 5
        and runs[0].istitle()
        and a != b
        and a not in VOWELS
        and b not in VOWELS | {"y"}
        and a + b not in ONSETS
    ):
        return "person"
    return None


# Between two authors.
SEPARATOR = r"(?:\s*[,+]\s*|\s+(?:et|and|&)\s+)"
TALK = re.compile(r"\s*\(\s*(?:talk|d|discussion|contribs?)\s*(?:[·|]\s*\w+\s*)?\)", re.I)
NAMESPACE = re.compile(r"^(?:[a-z]{2,3}:)?(?:user|utilisateur)\s*:\s*", re.I)


def _credit(found: list[tuple[str, ...]], rules: Rules) -> Author:
    """Each author is (credit, other names it goes by): every one must pass."""
    out: list[str] = []
    for forms in found:
        for form in forms:
            reason = judge_name(form, rules)
            if reason:
                return Author(None, reason)
        credit = _clean(forms[0])
        if credit not in out:
            out.append(credit)
    return Author(", ".join(out)) if out else Author(None, "missing")


def again(entry: dict | None, rules: Rules) -> dict | None:
    """authors.json's entry judged by today's rules: a name kept by an earlier fetch is
    refused as soon as a rule says so, without asking Commons again."""
    if not entry or "author" not in entry:
        return entry
    for name in entry["author"].split(", "):
        reason = judge_name(name, rules)
        if reason:
            return {"refused": reason}
    return entry


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style"):
            self.skip += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style"):
            self.skip = max(0, self.skip - 1)

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def text_of(value: str) -> str:
    """The text of a piece of HTML, nothing else."""
    parser = _Text()
    parser.feed(value)
    parser.close()
    return _clean("".join(parser.parts))


def from_artist(value: str, rules: Rules) -> Author:
    """The credit of Commons' `Artist` field."""
    text = TALK.sub("", text_of(value)).strip()
    if not text:
        return Author(None, "missing")
    found = [(NAMESPACE.sub("", p).strip(),) for p in re.split(SEPARATOR, text) if p.strip()]
    return _credit(found, rules)


FIELD = re.compile(r"\|\s*(?:artist|author|auteur)\s*=", re.I)
COMMENT = re.compile(r"<!--.*?-->", re.S)


def _field_values(page: str) -> list[str]:
    """Each `artist =` or `author =` value of the page's templates, up to the next
    parameter or the template's end."""
    out = []
    for m in FIELD.finditer(page):
        i, depth = m.end(), 0
        while i < len(page):
            two = page[i : i + 2]
            if two in ("{{", "[["):
                depth, i = depth + 1, i + 2
            elif two in ("}}", "]]"):
                if depth == 0:
                    break
                depth, i = depth - 1, i + 2
            elif page[i] == "|" and depth == 0:
                break
            else:
                i += 1
        out.append(page[m.end() : i].strip())
    return out


# The only forms a field is read in; a capital or not, « User » or « Utilisateur ».
USER_TEMPLATE = re.compile(
    r"\{\{\s*(?:u|ut|uw|uwt)\s*\|([^|{}\[\]]+)(?:\|([^|{}\[\]]*))?(?:\|[a-z]{0,3})?\}\}", re.I
)
WF_TEMPLATE = re.compile(
    r"\{\{\s*wf\s*\|\s*(?:user|utilisateur):([^|{}\[\]]+)\|([^|{}\[\]]*)\}\}", re.I
)
USER_LINK = re.compile(
    r"\[\[\s*:?(?:[a-z]{2,3}:)?(?:user|utilisateur)\s*:([^|\[\]{}/#]+)(?:\|([^\[\]{}|]*))?\]\]",
    re.I,
)
# A name written as such: only when it is the whole field.
PLAIN = re.compile(r"[^\[\]{}<>|=,+:/]+\Z")
DATE = re.compile(r"\s*(?:\ble\s+)?\(?\b\d{1,2}[/.]\d{1,2}[/.](?:19|20)\d\d\)?\s*$")


def _value_authors(value: str) -> list[tuple[str, ...]] | None:
    """The user references a value is made of, or None when anything else is in it."""
    rest = DATE.sub("", value).strip()
    if rest.endswith("}}]"):
        rest = rest[:-1]
    out: list[tuple[str, ...]] = []
    while rest:
        for pattern in (USER_TEMPLATE, WF_TEMPLATE, USER_LINK, *(() if out else (PLAIN,))):
            m = pattern.match(rest)
            if m:
                break
        else:
            return None
        if pattern is PLAIN:
            forms = (m.group(0),)
        else:
            account, label = m.group(1), m.group(2)
            forms = tuple(x for x in (label, account) if x and x.strip())
        forms = tuple(html.unescape(f).replace("''", "").strip() for f in forms)
        out.append(forms)
        rest = DATE.sub("", rest[m.end() :]).strip()
        if rest:
            sep = re.match(r"(?:[,+&]|(?:et|and)\s)\s*", rest)
            if not sep:
                return None
            rest = rest[sep.end() :]
    return out


def from_page(page: str, rules: Rules) -> Author:
    """The credit of a file page's author field(s): every one of them must pass."""
    values = [v for v in _field_values(COMMENT.sub("", page)) if v]
    if not values:
        return Author(None, "missing")
    found: list[tuple[str, ...]] = []
    for v in values:
        authors = _value_authors(v)
        if authors is None:
            return Author(None, "unreadable")
        found += authors
    return _credit(found, rules)
