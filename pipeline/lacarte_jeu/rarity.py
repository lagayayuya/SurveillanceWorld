"""A camera's rarity step (rules/game.yaml `rarity`): from the national frequency of its
pair (kind, owner class), one step more in a little surveyed commune, « unique » when it is
the only camera of its shape in its commune. The pair table and the communes' counts come
from the build (lacarte_jeu.tables, tables.json); web/src/go/game/rarity.ts is the same."""

from __future__ import annotations

from typing import Any

from lacarte_jeu import rules

Pairs = dict[str, dict[str, str]]  # kind -> owner class -> step


def steps() -> list[str]:
    return [s["step"] for s in rules.game()["rarity"]["steps"]["values"]]


def multiplier_pct(step: str) -> int:
    """The step's multiplier in hundredths (100 to 200)."""
    for s in rules.game()["rarity"]["steps"]["values"]:
        if s["step"] == step:
            return int(s["multiplier_pct"])
    raise ValueError(f"unknown rarity step {step!r}")


def owner_class_of_tile(code: str | None) -> str:
    """The owner class of a tile's `o` code (pub, pro, pri, unk); unknown when absent."""
    codes = rules.game()["rarity"]["owner_classes"]["tile_codes"]
    return next((cls for cls, c in codes.items() if c == code), "unknown")


def frequency_step(count: int, total: int) -> str:
    """The step of a pair with `count` cameras among `total`: courante from one in
    one_in[0], peu courante from one in one_in[1], rare from one in one_in[2], else très
    rare (whole numbers: count × one_in >= total)."""
    names = steps()
    for step, one_in in zip(names, rules.game()["rarity"]["cutoffs"]["one_in"], strict=False):
        if total > 0 and count * one_in >= total:
            return step
    return "very_rare"


def is_little_surveyed(surveyed: int, lines: int) -> bool:
    """A commune's gauge (surveyed lines over 6 × cameras) below the rule's fraction; a
    commune without a camera (no line) is little surveyed."""
    num, den = rules.game()["rarity"]["little_surveyed"]["below"]
    return lines == 0 or surveyed * den < lines * num


def rarity(
    kind: str, owner_class: str, *, shape_count: int, little_surveyed: bool, pairs: Pairs
) -> str:
    """The camera's step. `shape_count`: the cameras of its kind in its commune, itself
    included (0 or 1: it is the only one); `little_surveyed`: its commune's flag; `pairs`:
    the national table (tables.json `pairs`; a pair absent from it is très rare)."""
    r = rules.game()["rarity"]
    if shape_count <= 1 and kind not in r["unique"]["excluded_kinds"]:
        return "unique"
    names = steps()
    base = pairs.get(kind, {}).get(owner_class, "very_rare")
    ls = r["little_surveyed"]
    i = names.index(base)
    if little_surveyed:  # one step more, never past the cap, never down
        i = max(i, min(i + ls["bump"], names.index(ls["cap"])))
    return names[i]


def commune_rarity(
    kind: str, owner_class: str, commune: str | None, tables: dict[str, Any], *, counted=True
) -> str:
    """rarity() with the commune's figures from tables.json: `commune` its code (None or
    absent from the tables: a commune without a camera in the build, little surveyed);
    `counted` False for a camera the build does not hold yet (an add: one more of its
    kind)."""
    kinds = tables["kinds"]
    row = tables["communes"].get(commune) if commune else None
    count = row[3][kinds.index(kind)] if row and kind in kinds else 0
    little = bool(row[2]) if row else True
    return rarity(
        kind,
        owner_class,
        shape_count=count + (0 if counted else 1),
        little_surveyed=little,
        pairs=tables["pairs"],
    )
