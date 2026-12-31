"""The share pictures: 1200 x 630 palette PNG of at most 60 kB, without metadata, the same
bytes for the same data.

- `commune(build_dir, insee)` and `departement(build_dir, dep)`: one place of the build in place
  (board 2.34), read from its files, nothing computed again;
- `all(build_dir, codes, out)`: many of them, in parallel, each file named by the digest of what
  it shows; a second run with the same build draws nothing;
- `camera(facts)`: one camera (board 2.35), from what it is given (draw_camera.py says what):
  for the server, which has neither the build nor these readers.

`build_dir` is a built region (data/build/france); the coats of arms are looked for in
data/blasons/site beside it unless `blasons` says where.
"""

from __future__ import annotations

import hashlib
import json
import os
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache
from pathlib import Path

from lacarte_pages import draw_kit as kit

MOST_WORKERS = 4
CACHE = ".drawn.json"  # beside the pictures: what the last run drew, from which files
CHUNK = 40  # places a worker takes at once, all of one part


def camera(facts: dict) -> bytes:
    from lacarte_pages import draw_camera

    return draw_camera.encoded(facts)


# --- one place -------------------------------------------------------------------------------


@lru_cache(maxsize=1)
def _build(build_dir: Path, blasons: Path | None, stamp: int):
    from lacarte_pages.draw_data import Build

    return Build(build_dir, blasons)


def _open(build_dir, blasons=None):
    build_dir = Path(build_dir)
    stamp = (build_dir / "areas.parquet").stat().st_mtime_ns
    return _build(build_dir, Path(blasons) if blasons else None, stamp)


def commune(build_dir, insee: str, blasons=None) -> bytes:
    from lacarte_pages import draw_area

    return draw_area.encoded(_open(build_dir, blasons).commune(insee))


def departement(build_dir, dep: str, blasons=None) -> bytes:
    from lacarte_pages import draw_area

    return draw_area.encoded(_open(build_dir, blasons).departement(dep))


# --- many ------------------------------------------------------------------------------------


def _kind(code: str) -> str:
    """A commune's INSEE code has five signs, a département's two or three."""
    return "c" if len(code) == 5 else "d"


def _digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def _code_digest() -> str:
    """Of what draws a place's picture: its sources, fonts and mark. Changed, all is drawn again
    (the camera's drawing is none of them)."""
    h = hashlib.sha256()
    here = kit.HERE
    sources = [here / f"draw_{n}.py" for n in ("area", "data", "kit", "words")]
    for path in [*sources, *sorted([*here.glob("fonts/*"), *here.glob("images/*")])]:
        h.update(path.name.encode() + _digest(path).encode())
    return h.hexdigest()


def _sources_digest(build_dir: Path) -> str:
    """Of the build's files the pictures are read from, and of the rules of their classes."""
    from lacarte import admin

    files = [build_dir / "areas.parquet", build_dir / "owners.parquet"]
    parts = [build_dir]
    if (build_dir / "owners.parquet").exists():
        import pyarrow.parquet as pq

        names = pq.read_table(build_dir / "owners.parquet", columns=["part"])["part"]
        parts += [build_dir.parent / name for name in names.to_pylist()]
    for part in parts:
        files += [part / "edges.parquet", part / "street_portions.parquet"]
    h = hashlib.sha256(repr(admin.class_breaks()).encode())
    for path in files:
        if path.exists():
            h.update(path.parent.name.encode() + path.name.encode() + _digest(path).encode())
    return h.hexdigest()


def _write(path: Path, data: bytes) -> None:
    """Whole or not at all: a run stopped half-way leaves no half picture."""
    tmp = path.with_name(f".{path.name}.{os.getpid()}")
    tmp.write_bytes(data)
    tmp.replace(path)


def _draw(build, code: str, out: Path, drawing: str) -> str:
    from lacarte_pages import draw_area

    scene = build.commune(code) if _kind(code) == "c" else build.departement(code)
    digest = hashlib.sha256(f"{drawing}{scene.digest()}".encode()).hexdigest()
    name = f"{digest[:20]}.{kit.EXTENSION}"
    if not (out / name).exists():
        _write(out / name, draw_area.encoded(scene))
    return name


def _chunk(args: tuple) -> list[tuple[str, str]]:
    build_dir, blasons, codes, out, drawing = args
    build = _open(build_dir, blasons)
    return [(code, _draw(build, code, out, drawing)) for code in codes]


def _chunks(build, codes: list[str]) -> list[list[str]]:
    """The codes by the part their streets are in, so that a worker reads a part once."""
    groups: dict[str, list[str]] = {}
    for code in codes:
        if _kind(code) == "c":
            row = build.commune_rows(code)[0]
            groups.setdefault(build.part_of(build.metres(row)).name, []).append(code)
        else:
            groups.setdefault("", []).append(code)  # no streets to read
    ordered = sorted(groups.values(), key=len, reverse=True)
    return [group[i : i + CHUNK] for group in ordered for i in range(0, len(group), CHUNK)]


def every(build_dir, codes, out, workers: int = MOST_WORKERS, blasons=None) -> dict[str, Path]:
    """{code: its picture's file in `out`} for every commune (five signs) and département of
    `codes`, drawn `workers` at a time (four at most). What exists is not drawn again, and a run
    on the same build, code and coats of arms reads no street."""
    build_dir, out = Path(build_dir), Path(out)
    out.mkdir(parents=True, exist_ok=True)
    codes = list(dict.fromkeys(codes))
    blasons = Path(blasons) if blasons else build_dir.resolve().parent.parent / "blasons" / "site"
    drawing = _code_digest()
    sources = f"{drawing}:{_sources_digest(build_dir)}"
    cache = out / CACHE
    known = json.loads(cache.read_text()) if cache.exists() else {}
    known = known.get("names", {}) if known.get("sources") == sources else {}

    def arms(code: str) -> str:
        path = blasons / _kind(code) / f"{code}.{kit.EXTENSION}"
        return _digest(path) if path.is_file() else ""

    shields = {code: arms(code) for code in codes}
    names = {
        code: known[code][1]
        for code in codes
        if code in known and known[code][0] == shields[code] and (out / known[code][1]).exists()
    }
    todo = [code for code in codes if code not in names]
    workers = max(1, min(workers, MOST_WORKERS))
    if todo and workers == 1:
        names.update(_chunk((build_dir, blasons, todo, out, drawing)))
    elif todo:
        chunks = _chunks(_open(build_dir, blasons), todo)
        _build.cache_clear()  # the workers read their own: nothing kept twice
        jobs = [(build_dir, blasons, chunk, out, drawing) for chunk in chunks]
        with ProcessPoolExecutor(min(workers, len(jobs))) as pool:
            for drawn in pool.map(_chunk, jobs):
                names.update(drawn)
    known.update({code: [shields[code], names[code]] for code in codes})
    _write(cache, json.dumps({"sources": sources, "names": known}, sort_keys=True).encode())
    return {code: out / names[code] for code in codes}


all = every  # the name 6a calls: `draw.all(build_dir, codes, out)`
