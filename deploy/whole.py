"""Whether the map's files are all there and whole (deploy/deploy.sh), before anything is sent.

    python deploy/whole.py TILES_DIR BASEMAP

A release holds what the folder holds: without its streets' archive, or with one cut by an
interrupted copy, the site would go online with no street drawn (2026-12-28). An archive says
in its header (PMTiles v3) where its last byte is: its size must say the same.
"""

from __future__ import annotations

import struct
import sys
from pathlib import Path

TILES = ("streets.pmtiles", "detail.pmtiles", "admin.pmtiles", "admin7.pmtiles")
TABLES = ("areas.json", "cameras.json", "meta.json")
HEADER = struct.Struct("<7sB8Q")  # magic, version, then (offset, length) of the four sections


def end(path: Path) -> int | None:
    """Where the archive ends by its own header; None when it has none."""
    with path.open("rb") as f:
        head = f.read(HEADER.size)
    if len(head) < HEADER.size:
        return None
    magic, version, *at = HEADER.unpack(head)
    if magic != b"PMTiles" or version != 3:
        return None
    return max(offset + length for offset, length in zip(at[::2], at[1::2], strict=True))


def wrong(tiles: Path, basemap: Path) -> list[str]:
    """What is missing or cut, in words; nothing when all may be sent."""
    out = []
    for path in [*(tiles / n for n in (*TILES, *TABLES)), basemap]:
        size = path.stat().st_size if path.is_file() else 0
        if not size:
            out.append(f"missing {path}")
        elif path.suffix == ".pmtiles" and size != (said := end(path)):
            out.append(f"not whole {path}: {size} bytes, its header says {said}")
    return out


if __name__ == "__main__":
    if found := wrong(Path(sys.argv[1]), Path(sys.argv[2])):
        sys.exit("\n".join(found))
