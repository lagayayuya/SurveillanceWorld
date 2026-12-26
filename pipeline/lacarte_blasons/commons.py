"""Each file's licence and a small raster's address, from the Commons API (imageinfo).

50 titles per call; `normalized` and `redirects` mapped back to the asked titles; `continue`
followed (a batch's metadata can come in several answers); a missing file is recorded as
such and refused later. The first pass asks the licence's fields only
(`iiextmetadatafilter`). The author is asked in a second pass, only for the files whose
licence requires the name (author_params): `Artist`, and the file page's text for the files
where Commons gives no `Artist`. authors.py keeps a pseudonym; a name it refuses is not
kept, only why.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from lacarte_blasons import authors

API = "https://commons.wikimedia.org/w/api.php"
BATCH = 50
# A standard thumbnail step on Wikimedia's servers (any width is rendered, the standard ones
# are cached); about ten times the 22-point shield: enough for the cell vote.
THUMB_WIDTH = 250
META_FIELDS = (
    "License",
    "LicenseShortName",
    "LicenseUrl",
    "UsageTerms",
    "Copyrighted",
    "Restrictions",
    "NonFree",
    "AttributionRequired",
)


def params(titles: list[str]) -> dict[str, str]:
    return {
        "action": "query",
        "titles": "|".join(titles),
        "redirects": "1",
        "prop": "imageinfo",
        "iiprop": "url|extmetadata|size|mime",
        "iiurlwidth": str(THUMB_WIDTH),
        "iiextmetadatafilter": "|".join(META_FIELDS),
        "iiextmetadatalanguage": "en",
    }


def _value(field: Any) -> str:
    if isinstance(field, dict):
        v = field.get("value", "")
        return v if isinstance(v, str) else str(v)
    return ""


def record(page: dict) -> dict:
    """The kept part of one page of an answer: never an author."""
    if page.get("missing") or page.get("invalid"):
        return {"missing": True}
    infos = page.get("imageinfo") or []
    if not infos:
        return {}
    ii = infos[0]
    meta = ii.get("extmetadata") or {}
    return {
        "meta": {k: _value(meta[k]) for k in META_FIELDS if k in meta},
        "url": ii.get("url", ""),
        "thumburl": ii.get("thumburl", ""),
        "thumbwidth": ii.get("thumbwidth"),
        "thumbheight": ii.get("thumbheight"),
        "width": ii.get("width"),
        "height": ii.get("height"),
        "mime": ii.get("mime", ""),
        "page": ii.get("descriptionurl", ""),
    }


def merge(asked: Iterable[str], answers: list[dict]) -> dict[str, dict]:
    """The asked titles' records from one batch's answers (several when `continue`d)."""
    alias: dict[str, str] = {}
    pages: dict[str, dict] = {}
    for a in answers:
        q = a.get("query", {})
        for n in q.get("normalized", []) + q.get("redirects", []):
            alias[n["from"]] = n["to"]
        for p in q.get("pages", []):
            rec = record(p)
            title = p.get("title", "")
            if rec or title not in pages:
                pages[title] = rec
    out = {}
    for t in asked:
        target = t
        for _ in range(5):  # normalized, then redirected
            if target in alias:
                target = alias[target]
        rec = pages.get(target)
        if rec is None:
            rec = {"missing": True}
        if target != t and rec and not rec.get("missing"):
            rec = {**rec, "resolved": target}
        out[t] = rec
    return out


def author_params(titles: list[str]) -> dict[str, str]:
    return {
        "action": "query",
        "titles": "|".join(titles),
        "redirects": "1",
        "prop": "imageinfo|revisions",
        "iiprop": "extmetadata",
        "iiextmetadatafilter": "Artist",
        "iiextmetadatalanguage": "en",
        "rvprop": "content",
        "rvslots": "main",
    }


def merge_authors(
    asked: Iterable[str], answers: list[dict], rules: authors.Rules
) -> dict[str, dict]:
    """{"author": name} or {"refused": reason} per asked title, from one batch's answers."""
    alias: dict[str, str] = {}
    artist: dict[str, str] = {}
    text: dict[str, str] = {}
    for a in answers:
        q = a.get("query", {})
        for n in q.get("normalized", []) + q.get("redirects", []):
            alias[n["from"]] = n["to"]
        for p in q.get("pages", []):
            title = p.get("title", "")
            for ii in p.get("imageinfo") or []:
                value = _value((ii.get("extmetadata") or {}).get("Artist"))
                if value:
                    artist[title] = value
            for rev in p.get("revisions") or []:
                content = ((rev.get("slots") or {}).get("main") or {}).get("content")
                if content:
                    text[title] = content
    out = {}
    for t in asked:
        target = t
        for _ in range(5):
            target = alias.get(target, target)
        if artist.get(target):
            got = authors.from_artist(artist[target], rules)
        else:
            got = authors.from_page(text.get(target, ""), rules)
        out[t] = {"author": got.name} if got.name else {"refused": got.reason}
    return out


def batches(titles: list[str], size: int = BATCH) -> list[list[str]]:
    return [titles[i : i + size] for i in range(0, len(titles), size)]
