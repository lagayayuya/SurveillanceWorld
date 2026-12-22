"""The postal codes the search knows (cameras.json's `postcodes`, the API's): each code, the
communes and municipal arrondissements it serves.

Source: La Poste, « Base officielle des codes postaux » (Licence Ouverte 2.0, its producer and
date cited on the site's sources page): https://data.laposte.fr/datasets/laposte-hexasmal, the CSV
file of https://data.laposte.fr/data-fair/api/v1/datasets/laposte-hexasmal/raw put by hand at
SOURCE, never versioned. Without it, no postal code is found and the site does not offer them."""

from __future__ import annotations

import csv
from collections.abc import Collection
from pathlib import Path

SOURCE = "data/src/laposte-hexasmal/laposte-hexasmal.csv"


def read(path: Path, known: Collection[str]) -> dict[str, list[str]]:
    """Postal code -> INSEE codes, those of `known` (the build's units) only."""
    out: dict[str, set[str]] = {}
    with path.open(encoding="latin-1", newline="") as f:
        rows = csv.reader(f, delimiter=";")
        head = next(rows)
        insee, code = head.index("#Code_commune_INSEE"), head.index("Code_postal")
        for row in rows:
            if row[insee] in known:
                out.setdefault(row[code], set()).add(row[insee])
    return {c: sorted(units) for c, units in sorted(out.items())}
