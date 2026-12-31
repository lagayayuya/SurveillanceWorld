"""The interface's catalogue (web/src/locales/fr.json) as the page generator reads it, at the
deploy: a text with its values, plurals included (the subset of ICU the catalogue uses)."""

from __future__ import annotations

import json
import re
from datetime import date
from functools import lru_cache
from pathlib import Path

FR = Path(__file__).parents[2] / "web" / "src" / "locales" / "fr.json"
PLURAL = re.compile(r"\{(\w+), plural, one \{([^{}]*)\} other \{([^{}]*)\}\}")
MONTHS = (
    ("janvier", "février", "mars", "avril", "mai", "juin")
    + ("juillet", "août", "septembre", "octobre", "novembre", "décembre")
)  # fmt: skip


@lru_cache(maxsize=1)
def texts() -> dict[str, str]:
    return json.loads(FR.read_text(encoding="utf-8"))


def number(value: float, digits: int = 0) -> str:
    """As the site writes one: « 5 069 », « 7,3 », « 4 »."""
    text = f"{value:,.{digits}f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text.replace(",", "\u202f").replace(".", ",")


def day(value: date) -> str:
    first = "1er" if value.day == 1 else str(value.day)
    return f"{first} {MONTHS[value.month - 1]} {value.year}"


def t(key: str, **values) -> str:
    """The text of `key`. A number is written as the site writes it, and is one thing under two
    (« 1,4 caméra »), as French counts."""
    said = {"app": texts()["app.name"], **values}

    def write(name: str) -> str:
        v = said[name]
        return number(v, 1) if isinstance(v, (int, float)) else str(v)

    def plural(m: re.Match) -> str:
        form = m[2] if abs(said[m[1]]) < 2 else m[3]
        return form.replace("#", write(m[1]))

    out = PLURAL.sub(plural, texts()[key])
    return re.sub(r"\{(\w+)\}", lambda m: write(m[1]), out)
