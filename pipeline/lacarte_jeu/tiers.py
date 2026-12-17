"""Tiers and their rights (rules/game.yaml `tiers`); web/src/go/game/tiers.ts is the same."""

from __future__ import annotations

from typing import Any

from lacarte_jeu import rules


def tier_of(points: int) -> dict[str, Any]:
    """The tier reached with `points` counted points (pending ones excluded): its name, its
    threshold, its own rights and all its rights (those of the tiers below too), and the
    next tier (name, threshold, its rights, the points still missing) or None at the top."""
    tiers = rules.game()["tiers"]
    i = max(j for j, t in enumerate(tiers) if j == 0 or points >= t["points"])
    t = tiers[i]
    nxt = tiers[i + 1] if i + 1 < len(tiers) else None
    return {
        "tier": t["tier"],
        "points": t["points"],
        "rights": list(t["rights"]),
        "all_rights": [r for u in tiers[: i + 1] for r in u["rights"]],
        "next": None
        if nxt is None
        else {
            "tier": nxt["tier"],
            "points": nxt["points"],
            "rights": list(nxt["rights"]),
            "missing": nxt["points"] - max(points, 0),
        },
    }


def has_right(points: int, right: str) -> bool:
    return right in tier_of(points)["all_rights"]
