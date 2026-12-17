"""Each file's licence and a small raster's address, from the Commons API (imageinfo).

50 titles per call; `normalized` and `redirects` mapped back to the asked titles; `continue`
followed (a batch's metadata can come in several answers); a missing file is recorded as
such and refused later. Only the licence's fields are asked (`iiextmetadatafilter`): the
author's (Artist, Credit) never reach this program.
"""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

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


def batches(titles: list[str], size: int = BATCH) -> list[list[str]]:
    return [titles[i : i + size] for i in range(0, len(titles), size)]
