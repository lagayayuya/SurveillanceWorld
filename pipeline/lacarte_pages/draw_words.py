"""Every French word the share pictures write, in one place: the server that draws a camera's
picture has no web catalogue (the deploy sends `pipeline/`, not `web/`). The camera's chips are
the sheet's own words, held equal to web/src/locales/fr.json by tests/test_pages_draw.py; the
others are the boards' (2.34, 2.35).
"""

from __future__ import annotations

APP = "surveillance"
APP_GO = "go"

# 2.34, a commune or a département: {n} drawn large in the camera's green.
CAMERAS = {"none": "aucune caméra recensée", "one": "caméra recensée", "many": "caméras recensées"}
STREETS = "des rues filmées"

# 2.35, a camera.
REACH = "elle détecte jusqu’à"
ADDED_BY = "ajoutée par"
HEIGHT = "{n} m de haut"

# The sheet's words (fr.json go.fiche.kind.*, go.fiche.owner.*). A shape or an owner nobody
# knows has no chip: « inconnue » alone says nothing.
KINDS = {
    "fixed": "tube",
    "dome": "demi-boule",
    "ptz": "grosse boule",
    "multidome": "multi-boules",
    "panorama": "panoramique",
    "alpr": "LAPI",
    "doorbell": "sonnette",
}
OWNERS = {"public": "publique", "private_outdoor": "privée", "private_indoor": "privée"}
