"""Armorial de France (https://armorialdefrance.fr/), for the places Commons leaves without
arms: its reader, and what the build takes from its cache.

The site is one person's work, its drawings free of charge for any use but a commercial one.
Rules (rules/blasons.yaml `armorial`): one request at a time, at least `interval_s` apart, each
thing asked once (kept under raw/armorial/); the first 403, 429, redirect or protection page
ends it, and is written down so that no later run asks again. A page is linked to its place by
the Insee code written on it, never by a name: the names of the department lists only say which
pages are worth asking for.

raw/armorial/
  pages/departements.html, dept-<code>.html, ville-<id>.html
  img/dept-<code>.jpg, ville-<id>.jpg
  missing.json                what answered 404
  stopped.json                present once the site refused: nothing more is asked
"""

from __future__ import annotations

import html
import io
import json
import re
import time
import unicodedata
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import yaml
from PIL import Image, ImageDraw

import lacarte_blasons as blasons
from lacarte_blasons import net, pixel, places

HOST = "armorialdefrance.fr"
BASE = f"https://{HOST}/"
# The page of the departments' arms.
DEPARTMENTS = "blasons_departements.php"


@dataclass(frozen=True)
class Rules:
    enabled: bool
    interval_s: float
    refuse: tuple[tuple[str, re.Pattern], ...]  # (reason, pattern) on a page's notes
    by_hand: frozenset[str] = frozenset()  # Insee codes a reading refused: family arms


def load(path: Path = blasons.RULES) -> Rules:
    d = yaml.safe_load(path.read_text())["armorial"]
    return Rules(
        bool(d["enabled"]),
        float(d["interval_s"]),
        tuple(
            (reason, re.compile(p, re.I))
            for reason, found in d["refuse"].items()
            for p in ([found] if isinstance(found, str) else found)
        ),
        frozenset(d["by_hand"]),
    )


# --- the pages -------------------------------------------------------------------------------


def folded(name: str) -> str:
    """A commune's name as the site's lists write it: no accent, capitals, no hyphen."""
    s = unicodedata.normalize("NFKD", name.replace("œ", "oe").replace("Œ", "OE"))
    s = "".join(c for c in s if not unicodedata.combining(c))
    return " ".join(re.sub(r"[^A-Za-z0-9]+", " ", s).upper().split())


def _plain(fragment: str) -> str:
    """A fragment of a page as plain text, on one line."""
    fragment = re.sub(r"<(script|style)\b.*?</\1>", " ", fragment, flags=re.S | re.I)
    return " ".join(html.unescape(re.sub(r"<[^>]*>", " ", fragment)).split())


def listed(page: str) -> list[tuple[int, str]]:
    """A department's page: (id, name) of each commune it has arms for. A former commune, in
    italics there, is left out: its arms are not the ones in force."""
    former = {
        int(i)
        for i in re.findall(
            r'<span class="[^"]*\bitalic\b[^"]*">\s*<a href="page_blason\.php\?ville=(\d+)"',
            page,
        )
    }
    out: dict[int, str] = {}
    for i, name in re.findall(r'<a href="page_blason\.php\?ville=(\d+)">([^<]+)</a>', page):
        if int(i) not in former:
            out.setdefault(int(i), _plain(name))
    return sorted(out.items())


@dataclass(frozen=True)
class Town:
    insee: str
    name: str
    image: str  # the drawing's path on the site
    refused: str | None  # why it is not taken, else None


def town(page: str, rules: Rules) -> Town | None:
    """A commune's page; None when it shows no Insee code or no drawing of arms."""
    code = re.search(r"INSEE\s*n\s*(?:°|&deg;)\s*(\d{5}|2[AB]\d{3})", _plain(page))
    img = re.search(
        r'<img[^>]*?alt\s*=\s*"BLASON ([^"]*)"[^>]*?src\s*=\s*"'
        rf'(?:https?://{re.escape(HOST)}/+)?(images/blasons_[a-z]+/[^"/]+\.(?:jpe?g|png|gif))"',
        page,
        re.I,
    )
    if not code or not img or ".." in img.group(2):
        return None
    name = re.sub(r"^(DE |D['’])", "", _plain(img.group(1)))
    # The notes: from the code to the documents, the blazon and its comments.
    text = _plain(page)
    text = re.split(r"DOCUMENTS DIVERS|Les dessins des blasons", text[text.find(code.group(1)) :])[
        0
    ]
    refused = next((reason for reason, p in rules.refuse if p.search(text)), None)
    if code.group(1) in rules.by_hand:
        refused = refused or "family"
    return Town(code.group(1), name[:80], img.group(2), refused)


def departments(page: str) -> dict[str, str]:
    """The departments' page: each one's drawing, by the number written beside it."""
    out: dict[str, str] = {}
    for path in re.findall(
        r'src\s*=\s*"\s*(images/departements/(?:\d{2,3}|2[AB])-[^"/]+\.jpe?g)"', page, re.I
    ):
        if ".." not in path:
            out.setdefault(path.split("/")[-1].split("-")[0].upper(), path)
    return out


# --- the drawings ----------------------------------------------------------------------------


def raster(data: bytes) -> np.ndarray:
    """A drawing as pixel.py reads it: the white around the shield transparent (the white
    inside its outline kept), its outline and the shadow drawn to the right and below cut."""
    im = Image.open(io.BytesIO(data)).convert("RGB")
    a = np.asarray(im)
    w, h = im.size
    white = Image.new("L", (w + 2, h + 2), 255)
    white.paste(Image.fromarray(np.uint8(a.min(axis=2) > 225) * 255, "L"), (1, 1))
    ImageDraw.floodfill(white, (0, 0), 128)
    inside = np.asarray(white)[1:-1, 1:-1] != 128
    rim, shadow = max(1, round(w * 0.009)), max(1, round(w * 0.018))
    core = pixel._erode(inside, rim)
    cut = core.copy()
    cut[:, :-shadow] &= core[:, shadow:]
    cut[:-shadow, :] &= core[shadow:, :]
    rgba = np.dstack([a, np.uint8(cut) * 255]).astype(np.float64) / 255.0
    return rgba


# --- the reader ------------------------------------------------------------------------------


class Refused(RuntimeError):
    """The site said no: nothing more is asked of it."""


class Stop(RuntimeError):
    """This run cannot go on (the network, a server's fault); a later one may."""


def _transport(url: str, headers: dict[str, str]) -> net.Response:
    """One GET, redirects not followed (one may lead to a protection page)."""

    class Stay(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.build_opener(Stay).open(req, timeout=60) as r:
            return net.Response(r.status, {k.lower(): v for k, v in r.headers.items()}, r.read())
    except urllib.error.HTTPError as e:
        return net.Response(e.code, {}, b"")


PROTECTION = re.compile(
    rb"captcha|cf-chl|challenge-platform|just a moment|access denied|too many requests"
    rb"|imunify|bot verification|are you a robot",
    re.I,
)


class Reader:
    def __init__(
        self,
        root: Path,
        interval: float,
        transport: net.Transport = _transport,
        clock: net.Clock | None = None,
        ua: str | None = None,
    ):
        self.root = root  # raw/armorial
        self.interval = interval
        self.transport = transport
        self.clock = clock or net.RealClock()
        self.ua = ua or net.user_agent()
        self.last: float | None = None
        self.requests = 0
        for sub in ("pages", "img"):
            (root / sub).mkdir(parents=True, exist_ok=True)
        path = root / "missing.json"
        self.missing: list[str] = json.loads(path.read_text()) if path.is_file() else []

    def stopped(self) -> str | None:
        path = self.root / "stopped.json"
        return json.loads(path.read_text())["reason"] if path.is_file() else None

    def _refuse(self, reason: str) -> None:
        (self.root / "stopped.json").write_text(json.dumps({"reason": reason}))
        raise Refused(reason)

    def get(self, path: str, name: str) -> bytes | None:
        """What the site holds at `path`, kept as raw/armorial/<name>: asked once. None for a
        404."""
        kept = self.root / name
        if kept.is_file():
            return kept.read_bytes()
        if name in self.missing:
            return None
        if self.stopped():
            raise Refused(self.stopped())
        if self.last is not None:
            gap = self.last + self.interval - self.clock.monotonic()
            if gap > 0:
                self.clock.sleep(gap)
        self.requests += 1
        try:
            r = self.transport(BASE + path, {"User-Agent": self.ua, "Accept": "*/*"})
        except OSError as e:
            raise Stop(f"network: {e}") from e
        finally:
            self.last = self.clock.monotonic()
        if r.status == 404:
            self.missing.append(name)
            (self.root / "missing.json").write_text(json.dumps(self.missing))
            return None
        if r.status in (403, 429) or 300 <= r.status < 400:
            self._refuse(f"HTTP {r.status} on {path}")
        if r.status != 200:
            raise Stop(f"HTTP {r.status} on {path}")
        kind = r.headers.get("content-type", "")
        if name.startswith("img/"):
            if not kind.startswith("image/"):
                self._refuse(f"not an image on {path}: a protection page?")
        elif PROTECTION.search(r.body):
            self._refuse(f"a protection page on {path}")
        part = kept.with_name(kept.name + ".part")
        part.write_bytes(r.body)
        part.replace(kept)
        return r.body


def _text(data: bytes) -> str:
    return data.decode("utf-8", errors="replace")


def fetch(
    reader: Reader,
    missing: list[str],
    names: dict[str, str],
    missing_departments: list[str],
    rules: Rules,
    *,
    seconds: float | None = None,
    log: Callable[[str], None] = print,
) -> dict[str, int]:
    """Ask for the departments still without arms, then for the communes of `missing`, in that
    order (the most surveyed first), as far as `seconds` go. What it has is never asked again."""
    start = time.monotonic()
    counts = {"communes": 0, "drawings": 0, "refused": 0, "unlisted": 0}
    want = set(missing)
    have: set[str] = set()
    for path in (reader.root / "pages").glob("ville-*.html"):
        t = town(_text(path.read_bytes()), rules)
        if t:
            have.add(t.insee)
            # Already read: its drawing may still be to fetch.
            if t.insee in want and not t.refused:
                reader.get(t.image, f"img/{path.stem}.jpg")

    if missing_departments:
        page = reader.get(DEPARTMENTS, "pages/departements.html")
        arms = departments(_text(page)) if page else {}
        for code in missing_departments:
            if code in arms:
                reader.get(arms[code], f"img/dept-{code}.jpg")

    lists: dict[str, dict[str, list[int]]] = {}
    for n, insee in enumerate(missing):
        if seconds is not None and time.monotonic() - start > seconds:
            log(f"time is up after {n} of {len(missing)} communes")
            break
        if insee in have or insee not in names:
            continue
        dep = insee[:2]
        if dep not in lists:
            number = dep if dep in ("2A", "2B") else str(int(dep))
            page = reader.get(f"departement_communes.php?dept={number}", f"pages/dept-{dep}.html")
            found: dict[str, list[int]] = {}
            for i, name in listed(_text(page)) if page else []:
                found.setdefault(folded(name), []).append(i)
            lists[dep] = found
        ids = lists[dep].get(folded(names[insee]), [])
        if not ids:
            counts["unlisted"] += 1
        for i in ids:
            page = reader.get(f"page_blason.php?ville={i}", f"pages/ville-{i}.html")
            t = town(_text(page), rules) if page else None
            if t is None:
                continue
            counts["communes"] += 1
            have.add(t.insee)
            if t.insee not in want:
                continue
            if t.refused:
                counts["refused"] += 1
            elif reader.get(t.image, f"img/ville-{i}.jpg") is not None:
                counts["drawings"] += 1
            if t.insee == insee:
                break
        if n % 100 == 99:
            log(f"{n + 1} of {len(missing)} communes: {counts}")
    return counts


def run(root: Path, build_dir: Path, *, minutes: float | None, log=print) -> int:
    """`lacarte-blasons armorial`: ask for what the last built site/ lacks."""
    rules = load()
    if not rules.enabled:
        log("armorial: withdrawn by its rule, nothing asked")
        return 0
    reader = Reader(root / "raw" / "armorial", rules.interval_s)
    where = places.Places.from_json(json.loads((root / "raw" / "places.json").read_text()))
    built = json.loads((root / "site" / "index.json").read_text())
    attrib = json.loads((root / "site" / "attributions.json").read_text())
    # What Commons gave; what a drawing of this site already fills stays asked from the cache.
    commons = {
        k: {c for c in built[k] if attrib[k][c].get("source") != "armorial"} for k in ("c", "d")
    }
    # The most surveyed communes first (places.py's order).
    missing = [c for k, c in where.ordered() if k == "c" and c not in commons["c"]]
    departements = [c for k, c in where.ordered() if k == "d" and c not in commons["d"]]
    names: dict[str, str] = {}
    for path in (build_dir / "jeu" / "places").glob("*.json"):
        if "-" not in path.stem:
            for insee, commune in json.loads(path.read_text()).get("communes", {}).items():
                names[insee] = commune["name"]
    log(f"armorial: {len(missing)} communes and {len(departements)} départements without arms")
    try:
        counts = fetch(
            reader,
            missing,
            names,
            departements,
            rules,
            seconds=None if minutes is None else minutes * 60,
            log=log,
        )
    except Refused as e:
        log(f"armorial: the site refused ({e}): stopped for good")
        return 2
    except Stop as e:
        log(f"armorial: stopped, {e}; a later run resumes")
        return 1
    log(f"armorial: {counts}, {reader.requests} requests")
    return 0


# --- what the build takes --------------------------------------------------------------------


@dataclass(frozen=True)
class Drawing:
    name: str
    page: str  # its address on the site
    file: Path | None  # None when refused
    refused: str | None


def cached(root: Path, rules: Rules) -> dict[tuple[str, str], Drawing]:
    """{(kind, code): drawing} from raw/armorial/, linked by the code each page writes."""
    out: dict[tuple[str, str], Drawing] = {}
    if not rules.enabled or not root.is_dir():
        return out
    for path in sorted((root / "pages").glob("ville-*.html")):
        t = town(_text(path.read_bytes()), rules)
        if t is None:
            continue
        number = path.stem.removeprefix("ville-")
        img = root / "img" / f"{path.stem}.jpg"
        found = Drawing(
            t.name,
            f"{BASE}page_blason.php?ville={number}",
            None if t.refused or not img.is_file() else img,
            t.refused,
        )
        # Two pages may carry one code: the one with a drawing wins.
        if ("c", t.insee) not in out or out[("c", t.insee)].file is None:
            out[("c", t.insee)] = found
    page = root / "pages" / "departements.html"
    if page.is_file():
        for code, path in departments(_text(page.read_bytes())).items():
            img = root / "img" / f"dept-{code}.jpg"
            if img.is_file():
                # « 04-Vaux_de_Zorbe.jpg »: the name the credit is searched by.
                name = path.rsplit("/", 1)[-1].split("-", 1)[1].rsplit(".", 1)[0]
                out[("d", code)] = Drawing(name.replace("_", " "), BASE + DEPARTMENTS, img, None)
    return out
