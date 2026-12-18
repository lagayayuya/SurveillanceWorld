"""Which Commons file is each place's coat of arms: Wikidata's P94 (coat of arms image).

Whole-country answers, not one request per place: one SPARQL query for every item with an
INSEE municipality code (P374) and an arms image, the API for the items with a French
département number (P2586); the places are matched locally. A code can be held by several items (a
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

# The départements (P2586, the département class Q6465) through the Wikidata API instead: a
# search for the items with the property, then their claims, 50 items a call. The query
# service may rate-limit a client for a long time (an outage rule held ours over an hour on
# 2026-12-17); the API is another service.
API = "https://www.wikidata.org/w/api.php"
FILEPATH_PREFIX = "http://commons.wikimedia.org/wiki/Special:FilePath/"


def search_params(prop: str) -> dict[str, str]:
    return {
        "action": "query",
        "list": "search",
        "srsearch": f"haswbstatement:{prop}",
        "srnamespace": "0",
        "srlimit": "500",
        "srprop": "",
    }


def entities_params(ids: list[str]) -> dict[str, str]:
    return {"action": "wbgetentities", "ids": "|".join(ids), "props": "claims"}


def _values(claims: dict, prop: str, best: bool = False) -> list:
    out = []
    statements = [s for s in claims.get(prop, []) if s.get("rank") != "deprecated"]
    if best and any(s.get("rank") == "preferred" for s in statements):
        statements = [s for s in statements if s.get("rank") == "preferred"]
    for s in statements:
        v = s.get("mainsnak", {}).get("datavalue", {}).get("value")
        if v is not None:
            out.append(v)
    return out


def entity_bindings(entities: dict, code_prop: str, cls: str) -> dict:
    """wbgetentities' answer in the SPARQL query's shape (parse() reads both): the best-rank
    P94 values only, as the query's wdt: prefix gives them."""
    rows = []
    for qid, e in sorted(entities.items()):
        claims = e.get("claims") or {}
        typed = any(v.get("id") == cls for v in _values(claims, "P31") if isinstance(v, dict))
        ended = bool(_values(claims, "P576"))
        for code in _values(claims, code_prop, best=True):
            for img in _values(claims, "P94", best=True):
                b = {
                    "item": {"value": f"http://www.wikidata.org/entity/{qid}"},
                    "code": {"value": str(code)},
                    "img": {"value": FILEPATH_PREFIX + urllib.parse.quote(str(img))},
                    "commune": {"value": "true" if typed else "false"},
                }
                if ended:
                    b["end"] = {"value": "1"}
                rows.append(b)
    return {"results": {"bindings": rows}}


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
