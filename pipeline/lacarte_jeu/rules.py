"""Loads and checks rules/game.yaml and rules/names.yaml, and gives the browser's copy
(web/src/go/game/rules.json): the values only, without the rationales."""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parents[2]
RULES_DIR = ROOT / "rules"
BROWSER_JSON = ROOT / "web" / "src" / "go" / "game" / "rules.json"
INFOS = ("position", "shape", "owner", "height", "direction", "tilt")
STEPS = ("common", "uncommon", "rare", "very_rare", "unique")
REASONS = ("link", "number", "characters", "too_short", "too_long", "word")


class RulesError(ValueError):
    """A rules file that breaks its own constraints."""


def _check(cond: bool, message: str) -> None:
    if not cond:
        raise RulesError(message)


def _increasing(values: list, what: str) -> None:
    _check(all(a < b for a, b in zip(values, values[1:], strict=False)), f"{what} not increasing")


def load_yaml(name: str, rules_dir: Path = RULES_DIR) -> dict:
    return yaml.safe_load((rules_dir / name).read_text(encoding="utf-8"))


def check_game(g: dict) -> dict:
    """Raise RulesError unless rules/game.yaml holds what the functions need."""
    _check(tuple(g["infos"]["order"]) == INFOS, "infos.order")
    undecided = g["offered"]["undecided_kinds"]
    _check(set(undecided) <= set(g["rarity"]["kinds"]["values"]), "offered.undecided_kinds")
    for key in ("empty", "surveyed", "offered", "still_there", "own_add"):
        _check(isinstance(g["points"][key]["value"], int), f"points.{key}")
    _check(g["points"]["rounding"]["value"] == "half_up", "points.rounding")
    _check(g["asked_again"]["days"] > 0, "asked_again")
    _check(g["leaderboard"]["from_accounts"] > 0, "leaderboard")
    asks = g["removal_requests"]
    _check(0 < asks["alert_over"] < asks["per_day"], "removal_requests")
    tiers = g["tiers"]
    _check(tiers[0]["points"] == 0, "the first tier starts at 0")
    _increasing([t["points"] for t in tiers], "tiers")
    r = g["rarity"]
    _check(tuple(s["step"] for s in r["steps"]["values"]) == STEPS, "rarity.steps")
    _increasing([s["multiplier_pct"] for s in r["steps"]["values"]], "rarity multipliers")
    _check(len(r["cutoffs"]["one_in"]) == len(STEPS) - 2, "rarity.cutoffs: four pair steps")
    _increasing(r["cutoffs"]["one_in"], "rarity.cutoffs")
    classes = r["owner_classes"]
    _check(set(classes["tile_codes"]) == set(classes["values"]), "owner tile codes")
    ls = r["little_surveyed"]
    _check(ls["cap"] in STEPS[:-1] and ls["bump"] >= 0, "little_surveyed")
    _check(set(r["unique"]["excluded_kinds"]) <= set(r["kinds"]["values"]), "unique kinds")
    for b in g["badges"]:
        _check(len(b["thresholds"]) == 3, f"{b['family']}: three levels")
        _increasing(b["thresholds"], f"{b['family']} thresholds")
    shapes = next(b for b in g["badges"] if b["family"] == "cameraphile")["shapes"]
    _check(set(shapes) <= set(r["kinds"]["values"]), "cameraphile shapes")
    return g


def check_names(n: dict, kinds: list[str]) -> dict:
    """Raise RulesError unless rules/names.yaml holds what the functions need."""
    by_kind = n["creatures"]["by_kind"]
    _check(set(by_kind) == set(kinds), "creatures for every kind, no other")
    figures = [c for three in by_kind.values() for c in three]
    _check(all(len(three) == 3 for three in by_kind.values()), "three creatures a kind")
    _check(all(c["gender"] in ("m", "f") for c in figures), "creature genders")
    _check(len({c["word"] for c in figures}) == len(figures), "creatures unique")
    adjectives = n["adjectives"]["values"]
    _check(len(adjectives) >= 2, "at least two adjectives")
    _check(all(len(a) == 2 for a in adjectives), "adjectives: [masculine, feminine]")
    _check(len({a[0] for a in adjectives}) == len(adjectives), "adjectives unique")
    v = n["validation"]
    _check(0 < v["min_signs"] <= v["max_signs"], "validation bounds")
    for lo, hi in [*v["letters"], *v["whitespace"]]:
        _check(0 <= lo <= hi, "code point ranges")
    reserved = n["reserved_pseudonyms"]
    _check(
        all(w.isascii() and w.isalpha() and w == w.lower()
            for k in ("values", "prefixes", "titles", "attached") for w in reserved[k]),
        "reserved pseudonyms: folded (lower case, no sign)",
    )  # fmt: skip
    return n


@cache
def game() -> dict:
    return check_game(load_yaml("game.yaml"))


@cache
def names() -> dict:
    return check_names(load_yaml("names.yaml"), game()["rarity"]["kinds"]["values"])


def offered_by_kind(
    g: dict | None = None, direction: dict | None = None, questions: dict | None = None
) -> dict[str, list[str]]:
    """Per kind, the lines it never asks (rules/game.yaml `offered`), in the infos' order:
    as web/src/participate/questions.ts editorParts applies the question rules, read from
    rules/direction.yaml (`unknown_direction.kinds`: the kinds asked a direction) and
    rules/questions.yaml (`height.modify_excludes`: never a height; `tilt.kinds`: a tilt,
    when a height is asked). An undecided kind (the unknown shape) offers nothing."""
    g = g or game()
    direction = direction or load_yaml("direction.yaml")
    questions = questions or load_yaml("questions.yaml")
    asks_direction = set(direction["unknown_direction"]["kinds"])
    no_height = set(questions["height"]["modify_excludes"])
    tilt_kinds = set(questions["tilt"]["kinds"])
    out = {}
    for kind in g["rarity"]["kinds"]["values"]:
        if kind in g["offered"]["undecided_kinds"]:
            out[kind] = []
            continue
        asked = {"position", "shape", "owner"}
        if kind in asks_direction:
            asked.add("direction")
        if kind not in no_height:
            asked.add("height")
            if kind in tilt_kinds:
                asked.add("tilt")
        out[kind] = [i for i in INFOS if i not in asked]
    return out


@cache
def offered() -> dict[str, list[str]]:
    return offered_by_kind()


def browser_rules(g: dict | None = None, n: dict | None = None) -> dict[str, Any]:
    """What the browser's functions read (web/src/go/game/rules.ts): the values, no
    rationale. Written as web/src/go/game/rules.json by `lacarte-jeu rules-json`."""
    g = g or game()
    n = n or names()
    r = g["rarity"]
    return {
        "infos": list(g["infos"]["order"]),
        "offered": offered_by_kind(g),
        "points": {
            k: g["points"][k]["value"] for k in ("empty", "surveyed", "offered", "still_there")
        },
        "asked_again": {"days": g["asked_again"]["days"]},
        "tiers": [{"tier": t["tier"], "points": t["points"]} for t in g["tiers"]],
        "rarity": {
            "kinds": list(r["kinds"]["values"]),
            "owner_classes": list(r["owner_classes"]["values"]),
            "tile_codes": dict(r["owner_classes"]["tile_codes"]),
            "owner_answers": {
                a: c["class"] for a, c in load_yaml("questions.yaml")["operator"]["classes"].items()
            },
            "steps": [
                {"step": s["step"], "multiplier_pct": s["multiplier_pct"]}
                for s in r["steps"]["values"]
            ],
            "one_in": list(r["cutoffs"]["one_in"]),
            "little_surveyed": {
                "below": list(r["little_surveyed"]["below"]),
                "bump": r["little_surveyed"]["bump"],
                "cap": r["little_surveyed"]["cap"],
            },
            "unique_excluded_kinds": list(r["unique"]["excluded_kinds"]),
        },
        "badges": [
            {"family": b["family"], "counter": b["counter"], "thresholds": list(b["thresholds"])}
            for b in g["badges"]
        ],
        "cameraphile_shapes": list(
            next(b for b in g["badges"] if b["family"] == "cameraphile")["shapes"]
        ),
        "names": {
            "creatures": {
                k: [{"word": c["word"], "gender": c["gender"]} for c in three]
                for k, three in n["creatures"]["by_kind"].items()
            },
            "adjectives": [list(a) for a in n["adjectives"]["values"]],
            "min_signs": n["validation"]["min_signs"],
            "max_signs": n["validation"]["max_signs"],
            "letters": [list(x) for x in n["validation"]["letters"]],
            "others": list(n["validation"]["others"]),
            "whitespace": [list(x) for x in n["validation"]["whitespace"]],
            "refused_words": list(n["refused_words"]["values"]),
            "refused_alone": list(n["refused_words"]["alone"]),
            "first_names": list(n["first_names"]["values"]),
            "civilities": list(n["operator_persons"]["civilities"]),
            "particles": list(n["operator_persons"]["particles"]),
            "particles_not_after": list(n["operator_persons"]["particles_not_after"]),
        },
    }


def format_json(value: Any, indent: int = 0, column: int = 0, width: int = 100) -> str:
    """JSON as the web's formatter (Biome) writes it: an object one member per line, an
    array on one line when it fits in `width` from `column` (its comma included), else one
    element per line; two spaces per level."""
    pad = "  " * indent
    inner = "  " * (indent + 1)
    if isinstance(value, dict):
        if not value:
            return "{}"
        members = []
        for k, v in value.items():
            key = f"{inner}{json.dumps(k, ensure_ascii=False)}: "
            members.append(key + format_json(v, indent + 1, len(key), width))
        return "{\n" + ",\n".join(members) + "\n" + pad + "}"
    if isinstance(value, list):
        if not value:
            return "[]"
        flat = "[" + ", ".join(format_json(v, 0, 0, 10**9) for v in value) + "]"
        if "\n" not in flat and column + len(flat) + 1 <= width:
            return flat
        items = [inner + format_json(v, indent + 1, len(inner), width) for v in value]
        return "[\n" + ",\n".join(items) + "\n" + pad + "]"
    return json.dumps(value, ensure_ascii=False)
