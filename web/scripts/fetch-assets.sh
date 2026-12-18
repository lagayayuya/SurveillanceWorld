#!/usr/bin/env bash
# Self-host every runtime asset: basemap fonts and sprites (Protomaps basemaps-assets),
# and link the region's tiles into public/. Nothing is fetched from a third party at runtime.
set -euo pipefail
cd "$(dirname "$0")/.."
REGION="${1:-idf}"
ASSETS="https://protomaps.github.io/basemaps-assets"
PUB=public

mkdir -p "$PUB/basemap/fonts" "$PUB/basemap/sprites"
for font in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do
  mkdir -p "$PUB/basemap/fonts/$font"
  enc="${font// /%20}"
  for start in $(seq 0 256 65280); do
    range="$start-$((start + 255))"
    out="$PUB/basemap/fonts/$font/$range.pbf"
    [ -s "$out" ] || echo "$ASSETS/fonts/$enc/$range.pbf|$out"
  done
done | xargs -P 16 -I{} sh -c 'u="${1%%|*}"; o="${1#*|}"; curl -sf -o "$o" "$u" || rm -f "$o"' _ {}

for f in grayscale.json grayscale.png grayscale@2x.json grayscale@2x.png; do
  curl -sf -o "$PUB/basemap/sprites/$f" "$ASSETS/sprites/v4/$f"
done

# The region's basemap extract; small regions (CI) have a versioned one in tests/fixtures.
BASEMAP="../../../data/basemap/$REGION.pmtiles"
FIXTURE="../tests/fixtures/$REGION-basemap.pmtiles"
if [ ! -e "../data/basemap/$REGION.pmtiles" ] && [ -e "$FIXTURE" ]; then
  BASEMAP="../../../tests/fixtures/$REGION-basemap.pmtiles"
fi
ln -sfn "$BASEMAP" "$PUB/basemap/basemap.pmtiles"
ln -sfn "../../data/build/$REGION/tiles" "$PUB/tiles"
# The register's files (lacarte registre construire), served under /data/registre/, linked
# only once built: Vite copies public/ and stops on a link to nothing (CI builds no register;
# the deploy requires its files itself).
mkdir -p "$PUB/data"
if [ -d ../data/registre/site ]; then
  ln -sfn "../../../data/registre/site" "$PUB/data/registre"
else
  rm -f "$PUB/data/registre"
fi
# Surveillance Go's static files, served under /data/jeu/: the game tables and the panels'
# places/ (lacarte-jeu tables), each linked only once made. Never the folder itself: it also
# holds the API's cameras.json and units.wkb, which are not the site's.
JEU="../data/build/$REGION/jeu"
rm -rf "$PUB/data/jeu"
if [ -f "$JEU/tables.json" ]; then
  mkdir -p "$PUB/data/jeu"
  ln -sfn "../../../../data/build/$REGION/jeu/tables.json" "$PUB/data/jeu/tables.json"
  [ ! -d "$JEU/places" ] || ln -sfn "../../../../data/build/$REGION/jeu/places" "$PUB/data/jeu/places"
fi
# The coats of arms (lacarte-blasons build), served under /data/blasons/ when made; without
# them the views draw an empty shield.
if [ -f ../data/blasons/site/index.json ]; then
  ln -sfn "../../../data/blasons/site" "$PUB/data/blasons"
else
  rm -f "$PUB/data/blasons"
fi
echo "assets ready for region $REGION"
