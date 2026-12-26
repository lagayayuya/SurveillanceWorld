"""The places that get a coat of arms: those with at least one camera in a built region.

Read-only from the region's areas.parquet (lacarte's aggregate stage). Paris, Lyon and
Marseille are split by municipal arrondissement there (`parent` holds the city's code): an
arrondissement takes its city's arms, keyed by the city's code, as the register does
(web/src/arrondissements.ts `parentCommune`).
"""

from __future__ import annotations

import json
from collections import Counter
from dataclasses import dataclass
from pathlib import Path

import pyarrow.parquet as pq

DEPARTEMENT = "departement"
COMMUNE = "commune"


@dataclass(frozen=True)
class Places:
    communes: dict[str, float]  # INSEE code -> cameras
    departements: dict[str, float]  # code -> cameras

    def ordered(self) -> list[tuple[str, str]]:
        """("d"|"c", code): départements first, then communes by cameras, most first."""
        out = [("d", c) for c in sorted(self.departements)]
        out += [("c", c) for c, _ in sorted(self.communes.items(), key=lambda kv: (-kv[1], kv[0]))]
        return out

    def as_json(self) -> dict:
        return {"communes": self.communes, "departements": self.departements}

    @classmethod
    def from_json(cls, d: dict) -> Places:
        return cls(dict(d["communes"]), dict(d["departements"]))


def names(build_dir: Path) -> dict[str, dict[str, str]]:
    """{"c": {INSEE: name}, "d": {code: name}}, as the site writes them (jeu/places/)."""
    out: dict[str, dict[str, str]] = {"c": {}, "d": {}}
    for path in (build_dir / "jeu" / "places").glob("*.json"):
        if "-" in path.stem:
            continue
        d = json.loads(path.read_text())
        for code, commune in d.get("communes", {}).items():
            out["c"][code] = commune["name"]
        if "departement" in d:
            out["d"][d["departement"]["code"]] = d["departement"]["name"]
    return out


def read(build_dir: Path) -> Places:
    path = build_dir / "areas.parquet"
    t = pq.read_table(path, columns=["level", "code", "parent", "camera_count"]).to_pylist()
    communes: Counter[str] = Counter()
    deps: Counter[str] = Counter()
    for row in t:
        n = row["camera_count"] or 0
        if n <= 0:
            continue
        if row["level"] == COMMUNE:
            communes[row["parent"] or row["code"]] += n
        elif row["level"] == DEPARTEMENT:
            deps[row["code"]] += n
    return Places(dict(communes), dict(deps))
