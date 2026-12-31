"""Tiers (rules/game.yaml `tiers`): titles, no right; web/src/go/game/tiers.ts is the same."""

from __future__ import annotations

from typing import Any

from lacarte_jeu import rules


def tier_of(points: int) -> dict[str, Any]:
    """The tier reached with `points`: its name, its threshold, and the next one (name,
    threshold, the points still missing) or None at the top."""
    tiers = rules.game()["tiers"]
    i = max(j for j, t in enumerate(tiers) if j == 0 or points >= t["points"])
    nxt = tiers[i + 1] if i + 1 < len(tiers) else None
    return {
        "tier": tiers[i]["tier"],
        "points": tiers[i]["points"],
        "next": None
        if nxt is None
        else {
            "tier": nxt["tier"],
            "points": nxt["points"],
            "missing": nxt["points"] - max(points, 0),
        },
    }
