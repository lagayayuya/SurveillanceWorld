"""What the browser needs of the rules to draw a camera's field by itself
(web/src/go/modifier/viewshed.ts): the optics' samples by camera shape, the levels, the shares
of the two estimates drawn, and the few distances of the geometry. Values only, from
rules/optics.yaml, rules/questions.yaml and rules/contributions.yaml, through the build's own
functions (lacarte.optics, lacarte.camerafield), so that both draw from the same figures.
Written as web/src/go/modifier/optics.json by `lacarte-jeu fields-json`; tests/test_fields.py
fails when it is out of date, and holds the frozen fields both sides draw.
"""

from __future__ import annotations

import json
from typing import Any

from lacarte import buildings, camerafield, optics, participation, viewshed
from lacarte_jeu import rules

BROWSER_JSON = rules.ROOT / "web" / "src" / "go" / "modifier" / "optics.json"


def kinds() -> list[str]:
    """Every shape a camera may have on the map, the unknown one last."""
    return sorted([*optics.rules()["distributions"], *optics.rules()["assemblies"].keys()
                   - {"id", "rationale"}]) + ["unknown"]  # fmt: skip


def browser_optics() -> dict[str, Any]:
    o = optics.rules()
    shares = list(optics.estimates().values())
    return {
        "levels_ppm": [o["levels"][name] for name in optics.DISPLAYED_LEVELS],
        "estimates": [{"b": i, "share": shares[i]} for i in optics.shown_estimates()],
        "max_range_m": o["max_range_m"],
        "aspect_ratio": o["aspect_ratio"],
        "fisheye_from_deg": optics.FISHEYE_FROM_DEG,
        "arc_step_deg": viewshed.ARC_STEP_DEG,
        "simplify_m": camerafield.BAND_SIMPLIFY_M,
        "snap_offset_m": buildings.SNAP_OFFSET_M,
        "max_snap_m": buildings.MAX_SNAP_M,
        "closing_m": buildings.CLOSING_M,
        "under_roof_m": camerafield.under_roof_m(),
        "tilt_deg": dict(participation.questions()["tilt"]["classes"]),
        "kinds": {
            k: {
                # Its lenses reach every way of what it sees: it pans, or has several.
                "around": k == "ptz" or optics.full_circle(k),
                # What it sees around each surveyed direction (none: the full circle).
                "opening_deg": round(optics.opening_deg(k), 4),
                "range_m": round(optics.max_reach(k), 3),
                # [horizontal resolution px, horizontal field of view deg, weight]
                "samples": [[r, f, round(w, 6)] for r, f, w in optics.samples(k)],
            }
            for k in kinds()
        },
    }


def fields_json(check: bool) -> int:
    text = rules.format_json(browser_optics()) + "\n"
    if check:
        same = BROWSER_JSON.exists() and json.loads(BROWSER_JSON.read_text()) == json.loads(text)
        said = "up to date" if same else "out of date, run lacarte-jeu fields-json"
        print(f"{BROWSER_JSON}: {said}")
        return 0 if same else 1
    BROWSER_JSON.write_text(text, encoding="utf-8")
    print(BROWSER_JSON)
    return 0
