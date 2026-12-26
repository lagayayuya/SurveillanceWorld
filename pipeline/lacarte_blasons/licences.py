"""Which Commons files may be shown: rules/blasons.yaml's allowlist, conservative.

A file is kept only when its machine-readable licence (extmetadata `License`) matches an
allowed family, it is not marked non-free, its restrictions are all allowed ones, and its
title names nobody. Anything missing or unknown is refused, with a reason that is counted.
The shown licence name and link come from the rule, never from the file's free text.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from pathlib import Path

import yaml

import lacarte_blasons as blasons
from lacarte_blasons import authors
from lacarte_jeu import names


@dataclass(frozen=True)
class Family:
    id: str
    codes: tuple[re.Pattern, ...]  # full-match on the lowercased `License` code
    name: str  # the short name shown, "{v}" the version when the code has one
    url: str  # the licence's deed, "{v}" the version
    render: str  # the licence the pixelated render carries ("same" or a name)
    author: bool = False  # its text asks for the author's name (authors.py)


@dataclass(frozen=True)
class Rules:
    families: tuple[Family, ...]
    restrictions: frozenset[str]
    title_refuse: tuple[re.Pattern, ...]
    unreadable: frozenset[str] = frozenset()  # files whose render was read and found blank
    redrawn: frozenset[str] = (
        frozenset()
    )  # files whose thin outlined charges need pixel's other way
    # Another drawing of a place's arms, read by eye: {"c": {code: title}, "d": {…}}
    instead: dict[str, dict[str, str]] = field(default_factory=dict)
    people: authors.Rules | None = None  # first names and particles, for a title's person


@dataclass(frozen=True)
class Verdict:
    kept: bool
    reason: str  # "ok" or why it is refused
    licence: str = ""
    licence_url: str = ""
    render: str = ""
    family: str = ""
    author: str = ""  # the name to write, where the licence asks for one


def load(path: Path = blasons.RULES) -> Rules:
    d = yaml.safe_load(path.read_text())
    fams = tuple(
        Family(
            f["id"],
            tuple(re.compile(c) for c in f["codes"]),
            f["name"],
            f["url"],
            f.get("render", "same"),
            f.get("author") == "required",
        )
        for f in d["licences"]
    )
    return Rules(
        fams,
        frozenset(d["restrictions"]["allowed"]),
        tuple(re.compile(p, re.I) for p in d["titles"]["refuse"]),
        frozenset(d["unreadable"]["files"]),
        frozenset(d["redrawn"]["files"]),
        {"c": dict(d["instead"]["communes"]), "d": dict(d["instead"]["departements"])},
        authors.load(path),
    )


# « Drawn by X », « after X », « J. Martinel »: the title says who.
BY = re.compile(r"(?i:\b(?:par|by)\s+|\bd['’]apr[èe]s\s+)(?=[A-ZÀ-ÖØ-Þ])")
INITIAL = re.compile(r"\b[A-ZÀ-ÖØ-Þ]\.\s?[A-ZÀ-ÖØ-Þ][a-zß-öø-ÿ]{2,}")
SAINTS = frozenset({"saint", "sainte", "st", "ste", "san", "santa", "sant"})


def title_names_a_person(title: str, people: authors.Rules) -> bool:
    """Whether a file's title, which the credits page writes, names someone: an author's
    signature, or a first name followed by a capitalised word (a saint's is a place)."""
    text = title.removeprefix("File:").rsplit(".", 1)[0].replace("_", " ")
    if BY.search(text) or INITIAL.search(text):
        return True
    for part in re.split(r"[()\[\],;/]| [-–—] ", text):
        words = part.split()
        for i, word in enumerate(words):
            if names.fold(word.split("-")[0]) not in people.first_names:
                continue
            if i and names.fold(words[i - 1]) in SAINTS:
                continue
            after = [w for w in words[i + 1 :] if w.lower() not in people.particles]
            if after and re.sub(r"^[dl]['’]", "", after[0])[:1].isupper():
                return True
    return False


def _truthy(v: str) -> bool:
    return v.strip().lower() in ("true", "1", "yes")


def judge(rec: dict | None, title: str, rules: Rules, author: dict | None = None) -> Verdict:
    """`author`: what authors.json holds for the title ({"author": name} or {"refused":
    reason}), read only for a licence that asks for the name."""
    if not rec:
        return Verdict(False, "no_metadata")
    if rec.get("missing"):
        return Verdict(False, "missing_file")
    meta = rec.get("meta") or {}
    code = meta.get("License", "").strip().lower()
    if not code:
        return Verdict(False, "no_licence")
    if _truthy(meta.get("NonFree", "")):
        return Verdict(False, "non_free")
    restr = {r for r in re.split(r"[|,\s]+", meta.get("Restrictions", "").lower()) if r}
    if restr - rules.restrictions:
        return Verdict(False, "restriction:" + ",".join(sorted(restr - rules.restrictions)))
    for p in rules.title_refuse:
        if p.search(title):
            return Verdict(False, "title")
    if rules.people and title_names_a_person(title, rules.people):
        return Verdict(False, "title")
    if title in rules.unreadable:
        return Verdict(False, "unreadable")
    for fam in rules.families:
        for c in fam.codes:
            m = c.fullmatch(code)
            if m:
                v = m.groupdict().get("v") or ""
                port = m.groupdict().get("port") or ""
                name = fam.name.replace("{v}", v + (" " + port.upper() if port else ""))
                url = fam.url.replace("{v}", v).replace("{port}", port + "/" if port else "")
                who = ""
                if fam.author:
                    if author is None:
                        return Verdict(False, "author:not_asked")
                    who = author.get("author", "")
                    if not who:
                        return Verdict(False, "author:" + author.get("refused", "missing"))
                return Verdict(True, "ok", name, url, expected_render(fam, name), fam.id, who)
    return Verdict(False, "licence:" + code)


def needs_author(rec: dict | None, title: str, rules: Rules) -> bool:
    """Whether the file would be kept but for its author's name."""
    return judge(rec, title, rules).reason == "author:not_asked"


def expected_render(fam: Family, name: str) -> str:
    return name if fam.render == "same" else fam.render


def family_of(name: str, rules: Rules) -> Family | None:
    """The family whose shown name this is (`check` reads the published names back)."""
    for fam in rules.families:
        # {v} as the versions the family's codes allow, nothing wider.
        versions = [m.group(1) for c in fam.codes for m in [VERSION.search(c.pattern)] if m]
        v = "(?:" + "|".join(versions) + r")(?: [A-Z]{2})?" if versions else ""
        if re.fullmatch(re.escape(fam.name).replace(re.escape("{v}"), v), name):
            return fam
    return None


VERSION = re.compile(r"\(\?P<v>([^)]*)\)")
