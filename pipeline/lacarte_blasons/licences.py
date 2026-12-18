"""Which Commons files may be shown: rules/blasons.yaml's allowlist, conservative.

A file is kept only when its machine-readable licence (extmetadata `License`) matches an
allowed family, it is not marked non-free, its restrictions are all allowed ones, and its
title names nobody. Anything missing or unknown is refused, with a reason that is counted.
The shown licence name and link come from the rule, never from the file's free text.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import yaml

import lacarte_blasons as blasons


@dataclass(frozen=True)
class Family:
    id: str
    codes: tuple[re.Pattern, ...]  # full-match on the lowercased `License` code
    name: str  # the short name shown, "{v}" the version when the code has one
    url: str  # the licence's deed, "{v}" the version
    render: str  # the licence the pixelated render carries ("same" or a name)


@dataclass(frozen=True)
class Rules:
    families: tuple[Family, ...]
    restrictions: frozenset[str]
    title_refuse: tuple[re.Pattern, ...]


@dataclass(frozen=True)
class Verdict:
    kept: bool
    reason: str  # "ok" or why it is refused
    licence: str = ""
    licence_url: str = ""
    render: str = ""
    family: str = ""


def load(path: Path = blasons.RULES) -> Rules:
    d = yaml.safe_load(path.read_text())
    fams = tuple(
        Family(
            f["id"],
            tuple(re.compile(c) for c in f["codes"]),
            f["name"],
            f["url"],
            f.get("render", "same"),
        )
        for f in d["licences"]
    )
    return Rules(
        fams,
        frozenset(d["restrictions"]["allowed"]),
        tuple(re.compile(p, re.I) for p in d["titles"]["refuse"]),
    )


def _truthy(v: str) -> bool:
    return v.strip().lower() in ("true", "1", "yes")


def judge(rec: dict | None, title: str, rules: Rules) -> Verdict:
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
    for fam in rules.families:
        for c in fam.codes:
            m = c.fullmatch(code)
            if m:
                v = m.groupdict().get("v") or ""
                port = m.groupdict().get("port") or ""
                name = fam.name.replace("{v}", v + (" " + port.upper() if port else ""))
                url = fam.url.replace("{v}", v).replace("{port}", port + "/" if port else "")
                return Verdict(True, "ok", name, url, expected_render(fam, name), fam.id)
    return Verdict(False, "licence:" + code)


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
