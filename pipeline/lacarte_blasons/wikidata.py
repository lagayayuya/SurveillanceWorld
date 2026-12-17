"""Which Commons file is each place's coat of arms: Wikidata's P94 (coat of arms image).

Two SPARQL queries for the whole country, not one per place: every item with an INSEE
municipality code (P374) and an arms image, and every item with a French département number
(P2586) and one; the places are matched locally. A code can be held by several items (a
former commune, a commune déléguée) and an item can have several images: the choice is
deterministic (`choose`) and the ties are counted.
"""

from __future__ import annotations

import re
import urllib.parse
from dataclasses import dataclass

ENDPOINT = "https://query.wikidata.org/sparql"

# The commune of France class (Q484170): a code's current commune is preferred to any other
# item carrying the same code.
QUERY_COMMUNES = """
SELECT ?item ?code ?img ?end ?commune WHERE {
  ?item wdt:P374 ?code ; wdt:P94 ?img .
  OPTIONAL { ?item wdt:P576 ?end }
  BIND(EXISTS { ?item wdt:P31 wd:Q484170 } AS ?commune)
}
"""

QUERY_DEPARTEMENTS = """
SELECT ?item ?code ?img ?end ?commune WHERE {
  ?item wdt:P2586 ?code ; wdt:P94 ?img .
  OPTIONAL { ?item wdt:P576 ?end }
  BIND(EXISTS { ?item wdt:P31 wd:Q6465 } AS ?commune)
}
"""

FILEPATH = re.compile(r"^https?://commons\.wikimedia\.org/wiki/Special:FilePath/(.+)$")


@dataclass(frozen=True)
class Candidate:
    item: str  # Q-id
    code: str
    title: str  # "File:…"
    dissolved: bool
    typed: bool  # an instance of the expected class (commune, département)

    def key(self) -> tuple:
        qnum = int(self.item[1:]) if self.item[1:].isdigit() else 1 << 62
        return (
            self.dissolved,
            not self.typed,
            qnum,
            not self.title.lower().endswith(".svg"),
            self.title,
        )


def file_title(url: str) -> str | None:
    m = FILEPATH.match(url)
    if not m:
        return None
    name = urllib.parse.unquote(m.group(1)).replace("_", " ").strip()
    return "File:" + name if name else None


def parse(results: dict) -> list[Candidate]:
    out = []
    for b in results.get("results", {}).get("bindings", []):
        try:
            item = b["item"]["value"].rsplit("/", 1)[-1]
            code = b["code"]["value"].strip()
            title = file_title(b["img"]["value"])
        except KeyError:
            continue
        if not title:
            continue
        typed = b.get("commune", {}).get("value") in ("true", "1")
        out.append(Candidate(item, code, title, "end" in b, typed))
    return out


@dataclass
class Choice:
    chosen: dict[str, Candidate]
    several_items: int  # codes held by more than one item with arms
    several_images: int  # chosen items with more than one arms image


def choose(cands: list[Candidate], codes: set[str]) -> Choice:
    by_code: dict[str, list[Candidate]] = {}
    for c in cands:
        if c.code in codes:
            by_code.setdefault(c.code, []).append(c)
    chosen, items_n, images_n = {}, 0, 0
    for code, cs in by_code.items():
        best = min(cs, key=Candidate.key)
        chosen[code] = best
        items = {c.item for c in cs}
        items_n += len(items) > 1
        images_n += sum(c.item == best.item for c in cs) > 1
    return Choice(chosen, items_n, images_n)
