"""Surveillance Go's rules layer: the values of rules/game.yaml and rules/names.yaml and the
pure functions computed from them — a camera's drawn name, its rarity, a contribution's
points, tiers and badges. No database, no I/O beyond loading the rules (and `tables`, which
reads a build). The browser has the same functions (web/src/go/game/), proven equal on
tests/fixtures/game-cases.json."""
