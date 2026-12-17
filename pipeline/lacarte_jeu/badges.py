"""Badges: seven families, three levels (rules/game.yaml `badges`, board « Badges »). The
API counts each family's counter per account; web/src/go/game/badges.ts is the same."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from lacarte_jeu import rules


def counters() -> list[str]:
    """The counters the API provides, one per family, in the board's order."""
    return [b["counter"] for b in rules.game()["badges"]]


def badges(counts: Mapping[str, int]) -> dict[str, dict[str, Any]]:
    """Per family, in the board's order: its level (0: none yet, 1 to 3), its count (a
    missing counter is 0) and the next threshold (None at level 3) — « 41 / 100 »."""
    out = {}
    for b in rules.game()["badges"]:
        n = max(int(counts.get(b["counter"], 0) or 0), 0)
        level = sum(1 for t in b["thresholds"] if n >= t)
        out[b["family"]] = {
            "level": level,
            "count": n,
            "next": b["thresholds"][level] if level < len(b["thresholds"]) else None,
        }
    return out


def earned(counts: Mapping[str, int]) -> int:
    """How many families have at least level 1 (« badges · 6 sur 7 »)."""
    return sum(1 for b in badges(counts).values() if b["level"] > 0)
