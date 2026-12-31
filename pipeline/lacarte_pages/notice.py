"""Bing and the engines that share its notices told which addresses changed (IndexNow,
https://www.indexnow.org/documentation), after a deploy, from the machine that deployed:

    lacarte-pages prevenir --site https://<host> [--essai]

What each page said at the last notice is kept in the work folder (told.json); what it says now is
written by the pages' generator (said.json). `--essai` sends nothing and keeps nothing. The site
proves the notice is its own by a public key served at /<key>.txt: made from its address, there is
nothing to keep nor to hide.
"""

from __future__ import annotations

import hashlib
import json
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

ENDPOINT = "https://api.indexnow.org/indexnow"
MOST = 10_000  # addresses in one notice (the protocol's)


def key_of(site: str) -> str:
    return hashlib.sha256(f"indexnow {site}".encode()).hexdigest()[:32]


def _read(path: Path) -> dict:
    return json.loads(path.read_text()) if path.exists() else {}


def keep(work: Path, site: str, said: dict[str, str]) -> None:
    work.mkdir(parents=True, exist_ok=True)
    (work / "said.json").write_text(json.dumps({"site": site, "pages": said}))


def changed(work: Path, site: str) -> list[str]:
    """The addresses that say something else than at the last notice, those gone included."""
    now, told = _read(work / "said.json"), _read(work / "told.json")
    if now.get("site") != site:
        raise SystemExit(f"the pages written last are not {site}'s: lacarte-pages first")
    before = told.get("pages", {}) if told.get("site") == site else {}
    pages = now["pages"]
    return [p for p in pages if before.get(p) != pages[p]] + [p for p in before if p not in pages]


def _post(url: str, body: bytes) -> int:
    request = urllib.request.Request(
        url, data=body, headers={"Content-Type": "application/json; charset=utf-8"}
    )
    with urllib.request.urlopen(request, timeout=30) as answer:  # noqa: S310 (one address)
        return answer.status


def send(work: Path, site: str, dry: bool, post=_post) -> list[str]:
    paths = changed(work, site)
    if dry or not paths:
        return paths
    key = key_of(site)
    for i in range(0, len(paths), MOST):
        body = {
            "host": urlsplit(site).netloc,
            "key": key,
            "keyLocation": f"{site}/{key}.txt",
            "urlList": [site + p for p in paths[i : i + MOST]],
        }
        status = post(ENDPOINT, json.dumps(body).encode())
        if status not in (200, 202):
            raise SystemExit(f"IndexNow: {status}")
    (work / "told.json").write_text((work / "said.json").read_text())
    return paths
