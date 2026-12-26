"""`build` writes data/blasons/site/ from the cache; `check` verifies such a folder.

site/
  c/<insee>.png, d/<code>.png   the renders (pixel.py: 24 x 30, frame left transparent)
  index.json                    {"v": 1, "c": [INSEE…], "d": [codes…]}: which places have one
  attributions.json             {"v": 1, "c": {INSEE: record}, "d": {code: record}}
  SOURCES.md                    where they come from, how they are made

A record: `file` (the Commons title), `page` (its Commons page, where its author is
credited), `licence` and `licence_url` (the source file's, from rules/blasons.yaml) and
`render` (the licence the pixelated render carries), `modification` (what was changed: the
same sentence for all), and `author`, only where the licence asks for the name (authors.py:
a pseudonym). `check` refuses any other key, an author where none is asked, and a name that
reads as a person's.
"""

from __future__ import annotations

import io
import json
import os
import re
import shutil
import urllib.parse
from collections import Counter
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image

from lacarte_blasons import armorial, authors, fetch, licences, pixel

RECORD_KEYS = ("file", "place", "page", "licence", "licence_url", "render", "modification")
# Every render is a modified copy (CC BY 4.0 § 3(a)(1)(B): indicate the modification).
MODIFICATION = "image modifiée : réduite à 22 points de large et pixelisée, 7 couleurs au plus"
KINDS = ("c", "d")
# Armorial de France (armorial.py): no licence of ours, its own record and words.
ARMORIAL_KEYS = ("source", "file", "place", "page", "modification")
ARMORIAL_MODIFICATION = "dessin réduit et pixellisé, usage non commercial"

SOURCES = """# Blasons

Les blasons des communes et des départements viennent de Wikimedia Commons : pour chaque lieu,
le fichier que Wikidata donne comme son blason (propriété P94), retenu seulement sous une
licence libre de la liste (domaine public, CC0, CC BY et CC BY-SA 2.0 à 4.0 ; raisons dans
rules/blasons.yaml). Sous les versions 2.0 à 3.0, qui demandent le nom ou le pseudonyme de
l'auteur, il est écrit dans attributions.json ; un fichier dont l'auteur se lit comme le nom
d'une personne, ou manque, n'est pas repris.

Chaque image est une version modifiée de l'original : réduite à 22 points de large et
pixelisée, 7 couleurs au plus, par lacarte-blasons. L'original, son auteur et sa licence sont
sur la page Commons du fichier, donnée pour chaque lieu dans attributions.json. Une image tirée
d'un fichier sous CC BY-SA est diffusée sous la même licence.

{counts}
"""

ARMORIAL = """
## Armorial de France

Là où Wikimedia Commons ne donne rien : les dessins d'Armorial de France
(https://armorialdefrance.fr/), chaque lieu lié à sa page par le code Insee qu'elle porte.
Dessins réduits et pixellisés, usage non commercial. Ils ne sont ni sous ODbL, ni sous licence
Creative Commons, ni sous AGPL : leur auteur les réserve à un usage non commercial, et ils ne
sont ni dans le dépôt du code, ni dans un export de données.

{counts}
"""


def commons_page(title: str) -> str:
    return "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(
        title.replace(" ", "_"), safe=":/()_,-."
    )


def _write_json(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True))


def build(raw: Path, out: Path, *, sheet: Path | None = None, log=print) -> dict:
    rules = licences.load()
    sel = fetch.selection(raw, rules)
    named = json.loads((raw / "names.json").read_text())  # the places' names (places.py)
    tmp = out.with_name(out.name + ".part")
    if tmp.exists():
        shutil.rmtree(tmp)
    for k in KINDS:
        (tmp / k).mkdir(parents=True)
    index: dict[str, list[str]] = {k: [] for k in KINDS}
    attrib: dict[str, dict] = {k: {} for k in KINDS}
    counts: Counter[str] = Counter()
    cache: dict[str, bytes] = {}
    renders = []
    for (kind, code), (cand, rec, verdict) in sel["items"].items():
        if verdict is None:
            counts[f"{kind} refused:not_fetched"] += 1
            continue
        if not verdict.kept:
            counts[f"{kind} refused:{verdict.reason.split(':')[0]}"] += 1
            continue
        src = fetch.image_path(raw, cand.title)
        if src is None:
            counts[f"{kind} kept:no_image_yet"] += 1
            continue
        if cand.title not in cache:
            try:
                render = pixel.pixelate(
                    pixel.load(src.read_bytes()), outlined=cand.title in rules.redrawn
                )
            except (OSError, ValueError) as e:
                log(f"unreadable {cand.title}: {e}")
                counts[f"{kind} refused:unreadable"] += 1
                continue
            if pixel.blank(render):
                counts[f"{kind} refused:unreadable"] += 1
                continue
            cache[cand.title] = pixel.png(render)
            renders.append((f"{kind}/{code}", render))
        (tmp / kind / f"{code}.png").write_bytes(cache[cand.title])
        index[kind].append(code)
        attrib[kind][code] = {
            "file": cand.title,
            "place": named[kind].get(code, ""),
            "page": commons_page(rec.get("resolved") or cand.title),
            "licence": verdict.licence,
            "licence_url": verdict.licence_url,
            "render": verdict.render,
            "modification": MODIFICATION,
        }
        if verdict.author:
            attrib[kind][code]["author"] = verdict.author
        counts[f"{kind} shown:{verdict.family}"] += 1
    drawings = armorial.cached(raw / "armorial", armorial.load())
    for (kind, code), found in sorted(drawings.items()):
        # Only what Commons left without arms, among the places with cameras.
        here = sel["places"].communes if kind == "c" else sel["places"].departements
        if code not in here or code in index[kind]:
            continue
        if found.file is None:
            counts[f"{kind} armorial:{found.refused or 'no_drawing'}"] += 1
            continue
        if found.page in rules.unreadable:
            counts[f"{kind} armorial:unreadable"] += 1
            continue
        try:
            render = pixel.pixelate(armorial.raster(found.file.read_bytes()))
        except (OSError, ValueError) as e:
            log(f"unreadable {found.page}: {e}")
            counts[f"{kind} armorial:unreadable"] += 1
            continue
        if pixel.blank(render):
            counts[f"{kind} armorial:unreadable"] += 1
            continue
        renders.append((f"{kind}/{code}", render))
        (tmp / kind / f"{code}.png").write_bytes(pixel.png(render))
        index[kind].append(code)
        attrib[kind][code] = {
            "source": "armorial",
            "file": found.name,
            "place": named[kind].get(code, ""),
            "page": found.page,
            "modification": ARMORIAL_MODIFICATION,
        }
        counts[f"{kind} shown:armorial"] += 1
    for k in KINDS:
        index[k].sort()
    _write_json(tmp / "index.json", {"v": 1, **index})
    _write_json(tmp / "attributions.json", {"v": 1, **attrib})
    theirs = {k: sum("source" in r for r in attrib[k].values()) for k in KINDS}
    lines = [
        f"- {len(index['c']) - theirs['c']} communes et {len(index['d']) - theirs['d']}"
        " départements ont un blason de Wikimedia Commons.",
    ]
    text = SOURCES.format(counts="\n".join(lines))
    if any(theirs.values()):
        text += ARMORIAL.format(counts=f"- {theirs['c']} communes et {theirs['d']} départements.")
    (tmp / "SOURCES.md").write_text(text)
    if out.exists():
        shutil.rmtree(out)
    os.replace(tmp, out)
    if sheet is not None and renders:
        contact_sheet(renders[:400], sheet)
    report = {
        "counts": dict(sorted(counts.items())),
        "places": {"c": len(sel["places"].communes), "d": len(sel["places"].departements)},
        "wikidata": {k: len(v.chosen) for k, v in sel["wd"].items()},
        "several_items": {k: v.several_items for k, v in sel["wd"].items()},
        "several_images": {k: v.several_images for k, v in sel["wd"].items()},
    }
    log(json.dumps(report, ensure_ascii=False, indent=1))
    return report


def contact_sheet(
    renders: list[tuple[str, np.ndarray]],
    path: Path,
    scale: int = 8,
    cols: int = 12,
    frame=(228, 60, 255),
    bg=(30, 30, 36),
) -> None:
    """The renders at x scale on a dark ground, with the frame tinted as the dark mode."""
    rows = (len(renders) + cols - 1) // cols
    cw, ch = (pixel.W + 2) * scale, (pixel.H + 2) * scale
    sheet = Image.new("RGB", (cols * cw, rows * ch), bg)
    for i, (_, r) in enumerate(renders):
        im = r.copy()
        im[pixel.FRAME, :3] = frame
        im[pixel.FRAME, 3] = 255
        tile = Image.fromarray(im, "RGBA").resize(
            (pixel.W * scale, pixel.H * scale), Image.Resampling.NEAREST
        )
        x, y = (i % cols) * cw + scale, (i // cols) * ch + scale
        sheet.paste(tile, (x, y), tile)
    path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(path)


def check(site: Path) -> list[str]:
    """Every fault of a site folder; none means the deploy may ship it."""
    faults: list[str] = []
    rules = licences.load()
    who = authors.load()
    try:
        index = json.loads((site / "index.json").read_text())
        attrib = json.loads((site / "attributions.json").read_text())
    except (OSError, ValueError) as e:
        return [f"unreadable index or attributions: {e}"]
    if not (site / "SOURCES.md").is_file():
        faults.append("SOURCES.md missing")
    for name, d in (("index.json", index), ("attributions.json", attrib)):
        if not isinstance(d, dict) or set(d) != {"v", *KINDS}:
            return faults + [f"{name}: keys {sorted(d) if isinstance(d, dict) else d!r}"]
    for k in KINDS:
        codes = index.get(k)
        if not isinstance(codes, list):
            faults.append(f"index.json: no list {k!r}")
            continue
        recs = attrib.get(k) or {}
        files = {p.stem for p in (site / k).glob("*.png")} if (site / k).is_dir() else set()
        for extra in sorted(files - set(codes)):
            faults.append(f"{k}/{extra}.png: not in the index")
        for extra in sorted(set(recs) - set(codes)):
            faults.append(f"attributions {k}/{extra}: not in the index")
        for code in codes:
            faults += _check_png(site / k / f"{code}.png", f"{k}/{code}")
            rec = recs.get(code)
            if not isinstance(rec, dict):
                faults.append(f"{k}/{code}: no attribution")
                continue
            listed = rec.get("page") if "source" in rec else rec.get("file")
            if listed in rules.unreadable:
                faults.append(f"{k}/{code}: listed as unreadable")
            if "source" in rec:
                faults += [f"{k}/{code}: {f}" for f in _check_armorial(rec)]
                continue
            if any(not isinstance(rec.get(x), str) or not rec.get(x) for x in RECORD_KEYS):
                faults.append(f"{k}/{code}: empty attribution field")
                continue
            fam = licences.family_of(rec["licence"], rules)
            title = rec["file"]
            if any(p.search(title) for p in rules.title_refuse) or (
                rules.people and licences.title_names_a_person(title, rules.people)
            ):
                faults.append(f"{k}/{code}: title names a person, a family or a logo")
            keys = set(RECORD_KEYS) | ({"author"} if fam and fam.author else set())
            if set(rec) != keys:
                faults.append(f"{k}/{code}: attribution keys {sorted(rec)}")
            elif fam and fam.author:
                written = str(rec["author"]).split(", ")
                if any(authors.judge_name(name, who) for name in written):
                    faults.append(f"{k}/{code}: author reads as a person's name or is none")
            if fam is None:
                faults.append(f"{k}/{code}: licence {rec['licence']!r} not allowed")
            elif rec["render"] != licences.expected_render(fam, rec["licence"]):
                faults.append(f"{k}/{code}: render licence {rec['render']!r}")
            if rec["modification"] != MODIFICATION:
                faults.append(f"{k}/{code}: modification {rec['modification']!r}")
            if not rec["page"].startswith("https://commons.wikimedia.org/wiki/File:"):
                faults.append(f"{k}/{code}: page {rec['page']!r} is not a Commons file page")
    return faults


def _check_armorial(rec: dict) -> list[str]:
    if rec["source"] != "armorial" or not armorial.load().enabled:
        return [f"source {rec['source']!r} not allowed"]
    if set(rec) != set(ARMORIAL_KEYS):
        return [f"attribution keys {sorted(rec)}"]
    if any(not isinstance(rec[x], str) or not rec[x] for x in ARMORIAL_KEYS):
        return ["empty attribution field"]
    out = []
    if rec["modification"] != ARMORIAL_MODIFICATION:
        out.append(f"modification {rec['modification']!r}")
    if not re.fullmatch(
        re.escape(armorial.BASE) + r"(page_blason\.php\?ville=\d+|blasons_departements\.php)",
        rec["page"],
    ):
        out.append(f"page {rec['page']!r} is not a page of the site")
    return out


def _check_png(path: Path, label: str) -> list[str]:
    if not path.is_file():
        return [f"{label}: PNG missing"]
    return [f"{label}: {f}" for f in _check_png_bytes(path.read_bytes())]


def _check_png_bytes(data: bytes) -> list[str]:
    try:
        with Image.open(io.BytesIO(data)) as im:
            im.load()
            if im.format != "PNG":
                return ["not a PNG"]
            a = np.asarray(im.convert("RGBA"))
    except OSError as e:
        return [f"unreadable ({e})"]
    if a.shape != (pixel.H, pixel.W, 4):
        return [f"size {a.shape[1]}x{a.shape[0]}, not {pixel.W}x{pixel.H}"]
    out = []
    if pixel.blank(a):
        out.append("nothing to read")
    if (a[pixel.SHIELD, 3] != 255).any():
        out.append("a shield point is not opaque")
    if (a[~pixel.SHIELD, 3] != 0).any():
        out.append("a point outside the shield is not transparent")
    n = len(pixel.colours(a))
    if n > pixel.MAX_COLOURS:
        out.append(f"{n} colours, more than {pixel.MAX_COLOURS}")
    return out
