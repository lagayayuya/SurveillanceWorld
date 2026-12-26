"""`lacarte-blasons fetch`: everything the build needs, cached under data/blasons/raw/.

Stages, each resumed from its cache (a re-run asks nothing twice):
1. places.json: the region's places with a camera (places.py), written once per run;
2. wikidata-communes.json, wikidata-departements.json: the two SPARQL answers as received;
3. commons.json: each chosen file's imageinfo record (commons.py), written after each batch,
   then authors.json: the author's name (or why it is refused) of each file whose licence
   requires it (authors.py);
4. img/<key>.<ext>: the raster of each file the licence rules keep (licences.py), in the
   places' order (départements, then communes by cameras); a 404 is recorded in
   missing.json and not asked again.
Network totals accumulate in stats.json. On GiveUp the run stops with what it has.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from pathlib import Path
from typing import Any

from lacarte_blasons import authors, commons, licences, net, places, wikidata


def write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".part")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True))
    os.replace(tmp, path)


def read_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text()) if path.is_file() else default


def image_key(title: str) -> str:
    return hashlib.sha256(title.encode()).hexdigest()[:20]


def image_path(raw: Path, title: str) -> Path | None:
    for p in (raw / "img").glob(image_key(title) + ".*"):
        if not p.name.endswith(".part"):
            return p
    return None


def _ext(url: str) -> str:
    tail = url.rsplit("/", 1)[-1].rsplit(".", 1)
    ext = tail[-1].lower() if len(tail) == 2 else "bin"
    return ext if ext in ("png", "jpg", "jpeg", "gif", "webp") else "bin"


class Fetch:
    def __init__(self, raw: Path, client: net.Polite, log=print):
        self.raw = raw
        self.client = client
        self.log = log

    # 1
    def places(self, build_dir: Path) -> places.Places:
        p = places.read(build_dir)
        write_json(self.raw / "places.json", p.as_json())
        write_json(self.raw / "names.json", places.names(build_dir))
        self.log(f"places: {len(p.departements)} départements, {len(p.communes)} communes")
        return p

    # 2
    def wikidata(self) -> dict[str, dict]:
        out = {}
        path = self.raw / "wikidata-communes.json"
        if not path.is_file():
            self.log("wikidata: communes…")
            q = {"query": wikidata.QUERY_COMMUNES}
            write_json(path, self.client.get_json(wikidata.ENDPOINT, q, api=False))
        out["communes"] = read_json(path)
        path = self.raw / "wikidata-departements.json"
        if not path.is_file():
            self.log("wikidata: départements…")
            found = self.client.get_json(wikidata.API, wikidata.search_params("P2586"))
            ids = sorted(r["title"] for r in found.get("query", {}).get("search", []))
            entities: dict = {}
            for i in range(0, len(ids), 50):
                got = self.client.get_json(wikidata.API, wikidata.entities_params(ids[i : i + 50]))
                entities.update(got.get("entities") or {})
            write_json(path, wikidata.entity_bindings(entities, "P2586", "Q6465"))
        out["departements"] = read_json(path)
        return out

    # 3
    def commons(self, titles: list[str]) -> dict[str, dict]:
        path = self.raw / "commons.json"
        have: dict[str, dict] = read_json(path, {})
        todo = sorted({t for t in titles if t not in have})
        for i, batch in enumerate(commons.batches(todo)):
            answers, cont = [], {}
            while True:
                answer = self.client.get_json(commons.API, {**commons.params(batch), **cont})
                answers.append(answer)
                cont = answer.get("continue") or {}
                if not cont:
                    break
            have.update(commons.merge(batch, answers))
            write_json(path, have)
            self.log(f"commons: batch {i + 1}, {len(have)} files known")
        return have

    def authors(self, titles: list[str]) -> dict[str, dict]:
        path = self.raw / "authors.json"
        have: dict[str, dict] = read_json(path, {})
        todo = sorted({t for t in titles if t not in have})
        rules = authors.load()
        for i, batch in enumerate(commons.batches(todo)):
            answers, cont = [], {}
            while True:
                query = {**commons.author_params(batch), **cont}
                answer = self.client.get_json(commons.API, query)
                answers.append(answer)
                cont = answer.get("continue") or {}
                if not cont:
                    break
            have.update(commons.merge_authors(batch, answers, rules))
            write_json(path, have)
            self.log(f"authors: batch {i + 1}, {len(have)} files known")
        return have

    # 4
    def images(self, wanted: list[tuple[str, str]], deadline: float | None = None) -> int:
        """Download (title, thumburl) pairs not cached yet; how many were fetched."""
        missing_path = self.raw / "missing.json"
        missing: dict[str, int] = read_json(missing_path, {})
        n = 0
        for title, url in wanted:
            if deadline is not None and time.monotonic() > deadline:
                break
            if not url or title in missing or image_path(self.raw, title):
                continue
            try:
                r = self.client.get(url, accept="image/png,image/*")
            except net.GiveUp:
                # One file refused after its tries is left for the next run; refusals in a
                # row stop the run (the client raises before asking again).
                if self.client.failures >= self.client.max_failures:
                    raise
                self.log(f"images: {title} left for a later run")
                continue
            if r.status == 404:
                missing[title] = 404
                write_json(missing_path, missing)
                continue
            dest = self.raw / "img" / f"{image_key(title)}.{_ext(url)}"
            dest.parent.mkdir(parents=True, exist_ok=True)
            part = dest.with_name(dest.name + ".part")
            part.write_bytes(r.body)
            os.replace(part, dest)
            n += 1
            if n % 100 == 0:
                self.log(f"images: {n} fetched this run")
                self.save_stats()
        return n

    def save_stats(self) -> None:
        path = self.raw / "stats.json"
        old = read_json(path, {"runs": []})
        runs = [r for r in old["runs"] if r.get("id") != getattr(self, "run_id", None)]
        self.run_id = getattr(self, "run_id", time.strftime("%Y%m%dT%H%M%S"))
        runs.append({"id": self.run_id, **self.client.stats.as_dict()})
        write_json(path, {"runs": runs})


def selection(raw: Path, rules: licences.Rules) -> dict:
    """From the cache: each place's chosen file and whether its licence is kept."""
    p = places.Places.from_json(read_json(raw / "places.json"))
    wd = {
        "c": wikidata.choose(
            wikidata.parse(read_json(raw / "wikidata-communes.json", {})), set(p.communes)
        ),
        "d": wikidata.choose(
            wikidata.parse(read_json(raw / "wikidata-departements.json", {})),
            set(p.departements),
        ),
    }
    meta: dict[str, dict] = read_json(raw / "commons.json", {})
    who: dict[str, dict] = read_json(raw / "authors.json", {})
    names = authors.load()
    out: dict[str, Any] = {"places": p, "wd": wd, "items": {}}

    def judged(cand: wikidata.Candidate) -> tuple:
        rec = meta.get(cand.title)
        if rec is None:
            return cand, None, None
        author = authors.again(who.get(cand.title), names)
        return cand, rec, licences.judge(rec, cand.title, rules, author)

    for kind, code in p.ordered():
        cand = wd[kind].chosen.get(code)
        item = judged(cand) if cand else None
        other = rules.instead.get(kind, {}).get(code)
        if other and not (item and item[2] and item[2].kept):
            item = judged(wikidata.Candidate("", code, other, False, True))
        if item:
            out["items"][(kind, code)] = item
    return out


def run(
    raw: Path,
    build_dir: Path,
    client: net.Polite,
    *,
    images: bool = True,
    hours: float | None = None,
    log=print,
) -> int:
    f = Fetch(raw, client, log)
    rules = licences.load()
    try:
        p = f.places(build_dir)
        wd = f.wikidata()
        titles = set()
        for name, codes in (("communes", p.communes), ("departements", p.departements)):
            ch = wikidata.choose(wikidata.parse(wd[name]), set(codes))
            titles |= {c.title for c in ch.chosen.values()}
            titles |= {t for c, t in rules.instead.get(name[0], {}).items() if c in codes}
        meta = f.commons(sorted(titles))
        f.authors([t for t in titles if licences.needs_author(meta.get(t), t, rules)])
        if images:
            sel = selection(raw, rules)
            wanted, seen = [], set()
            for cand, rec, verdict in sel["items"].values():
                if verdict and verdict.kept and cand.title not in seen:
                    seen.add(cand.title)
                    wanted.append((cand.title, rec.get("thumburl") or ""))
            log(f"images: {len(wanted)} kept files")
            deadline = time.monotonic() + hours * 3600 if hours else None
            n = f.images(wanted, deadline)
            log(f"images: {n} fetched this run")
    except net.GiveUp as e:
        log(f"stopped: {e} (the cache is kept; run again to resume)")
        f.save_stats()
        return 2
    f.save_stats()
    return 0
