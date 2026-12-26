"""Coats of arms for the commune and département panels, pixelated at build time.

An offline step of its own, never run by the map's build (`lacarte-blasons`, cli.py):
- `fetch` lists the places that have a camera in a built region (places.py), finds each
  one's coat-of-arms image on Wikidata (wikidata.py), reads its licence on Wikimedia Commons
  and keeps only the free ones `rules/blasons.yaml` allows (commons.py, licences.py), then
  downloads a small raster of each kept file; everything under data/blasons/raw/ (net.py: one
  request at a time, paced per host);
- `armorial` asks Armorial de France for what the built site/ lacks (armorial.py: non-commercial
  drawings, under none of the project's licences, a page every 3 s), under raw/armorial/;
- `build` pixelates each kept raster into the shared shield mask (pixel.py) and writes
  data/blasons/site/: one PNG per place, the index the browser reads, the attributions;
- `check` verifies such a folder (site.py), as the deploy does before shipping it.

The attribution is the file's title, its Commons page, where its author is credited, and its
licence. An author is kept only where the licence asks for the name (CC BY and BY-SA 2.0 to
3.0), and only when it reads as a pseudonym (authors.py): no natural person is named.
"""

from __future__ import annotations

from lacarte import regions

ROOT = regions.ROOT / "data" / "blasons"
RULES = regions.ROOT / "rules" / "blasons.yaml"
