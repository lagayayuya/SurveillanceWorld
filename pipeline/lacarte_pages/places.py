"""A place's name in an address and in a sentence, and the site's own addresses.

One rule with the browser's (web/src/go/paths.ts; tests/fixtures/place-names.json holds both to the
same cases): the code decides, the name before it is for the reader and is never read back.
"""

from __future__ import annotations

import re
import unicodedata

COMMUNE = re.compile(r"\d{5}|2[AB]\d{3}")
# The cities the map holds by municipal arrondissement (web/src/arrondissements.ts).
CITIES = {"75056": "751", "69123": "6938", "13055": "132"}
# The pages that are neither a place nor a camera: their address, and the screen's parameters.
PAGES = {
    "projet": {"projet": ""},
    "vos-donnees": {"page": "confidentialite"},
    "mentions-legales": {"page": "mentions-legales"},
    "conditions": {"page": "conditions"},
    "sources": {"page": "sources"},
}


def slug(name: str) -> str:
    """« Saint-Étienne-du-Grès » is `saint-etienne-du-gres`."""
    text = name.lower().replace("œ", "oe").replace("æ", "ae")
    text = "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", "-", text).strip("-")


def short_name(name: str) -> str:
    """« Paris 9e Arrondissement » is « Paris 9e », as on the map (shortPlace)."""
    return re.sub(r"\s+Arrondissement$", "", name, flags=re.I)


def path(code: str, name: str) -> str:
    kind = "commune" if len(code) == 5 else "departement"
    head = slug(short_name(name))
    return f"/{kind}/{head}-{code}" if head else f"/{kind}/{code}"


def city_of(code: str) -> str:
    """An arrondissement's city; any other code is its own (parentCommune)."""
    if re.fullmatch(r"751\d\d", code):
        return "75056"
    if re.fullmatch(r"6938\d", code):
        return "69123"
    if re.fullmatch(r"132(0[1-9]|1[0-6])", code):
        return "13055"
    return code


def at_place(name: str) -> str:
    """« à Villeurbanne », « au Havre », « aux Lilas », « à La Rochelle »: the sister of
    lacarte.normalize.of_place."""
    if name.startswith("Le "):
        return f"au {name[3:]}"
    if name.startswith("Les "):
        return f"aux {name[4:]}"
    return f"à {name}"
