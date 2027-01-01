#!/usr/bin/env bash
# The local gate (`make smoke`), before any push: CI's full matrix (workflow_dispatch) on
# the CI extract — the map on a desktop, the phone and participation in WebKit and
# Chromium, the map on every screen format (Chromium, WebKit and Firefox), the theme's
# test, the chips' and the account screen's, the leaderboard (with axe-core) in both
# engines, and the other journeys below. One interface since 2026-10-23: the classique and
# its pixel-for-pixel comparison with the code before the redesign are gone.
#   web/scripts/gate.sh [STEP...]   (a step runs when its name starts with one of the
#                                    arguments; none: every step)
# It builds in build/gate/ (ignored by git), never in web/dist nor web/public, which keep
# the developer's region:
#   current/web       the working tree's web files (tracked and new, not ignored), built as the
#                     public site is: without the index (SITE_INDEX off: no register, drones
#                     nor graph); every step runs on it but the register's;
#   index/web         the same files built with the index (VITE_SITE_INDEX=on), for the
#                     register's steps alone (index_step below);
#   logs/<step>.log   each step's output;
#   status/<step>     each step's summary line (the steps run in two lanes at once, below).
# The build serves the CI extract (data/build/ci/tiles, the versioned basemap), which must
# be built from the CI fixture as CI's `prepare` job does (checked: the build id).
# Exits 2 when something is missing, 1 when a step failed, 3 when the machine's lock is taken.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)" || exit 2
# Every rm -rf below is under $GATE: never let an empty or odd root reach it.
[ -n "$ROOT" ] && [ -f "$ROOT/Makefile" ] && [ -d "$ROOT/web" ] || { echo "gate: no repository root" >&2; exit 2; }
WEB="$ROOT/web"
GATE="${GATE_DIR:-$ROOT/build/gate}"
case "$GATE" in /*/build/gate* | /*/gate*) ;; *) echo "gate: odd GATE_DIR $GATE" >&2; exit 2 ;; esac
CI_TILES="$ROOT/data/build/ci/tiles"
BASEMAP="$ROOT/tests/fixtures/ci-basemap.pmtiles" # as fetch-assets.sh: data/basemap first
[ -e "$ROOT/data/basemap/ci.pmtiles" ] && BASEMAP="$ROOT/data/basemap/ci.pmtiles"
LOGS="$GATE/logs"
REBUILD="mkdir -p data/contrib && cp tests/fixtures/contrib-ci.jsonl data/contrib/ci.jsonl && make build REGION=ci"
ONLY=("$@")

# One build, gate or deploy at a time on this machine (pipeline/lacarte/lock.py): taken, the
# gate stops at once and says by whom; released at its end, whatever the outcome.
LOCK_TOKEN="$(cd "$ROOT" && uv run --quiet python -m lacarte.lock acquire --pid $$ --what "make smoke $*")" ||
  exit
export LACARTE_LOCK_TOKEN="$LOCK_TOKEN"
# The browsers' own files in an empty home: Firefox does not start where macOS keeps the user's
# from the shell that runs this.
export CFFIXED_USER_HOME="${CFFIXED_USER_HOME:-$(mktemp -d)}"
trap '(cd "$ROOT" && uv run --quiet python -m lacarte.lock release --token "$LOCK_TOKEN")' EXIT

missing() {
  echo "gate: $*" >&2
  exit 2
}

# --- what the gate needs --------------------------------------------------------------------
[ -f "$CI_TILES/meta.json" ] || missing "no CI extract in data/build/ci; build it: $REBUILD"
cmp -s "$ROOT/tests/fixtures/contrib-ci.jsonl" "$ROOT/data/contrib/ci.jsonl" ||
  missing "data/contrib/ci.jsonl is not tests/fixtures/contrib-ci.jsonl (CI builds with it): $REBUILD"
built="$(cd "$ROOT" && uv run --quiet python -c 'import json, sys
print(json.load(open(sys.argv[1]))["build_id"])' "$CI_TILES/meta.json")"
expected="$(cd "$ROOT" && uv run --quiet python -c 'from lacarte import buildinfo, regions
print(buildinfo.build_id(regions.load("ci")))')"
[ "$built" = "$expected" ] ||
  missing "the CI extract is stale (tiles $built, the code and rules give $expected): $REBUILD"
for f in "fonts/Noto Sans Regular" sprites/grayscale.json; do
  [ -e "$WEB/public/basemap/$f" ] ||
    missing "no basemap fonts and sprites in web/public/basemap: web/scripts/fetch-assets.sh <region> once"
done
[ ! -f "$ROOT/data/build/ci/jeu/tables.json" ] || { [ -f "$ROOT/data/build/ci/jeu/places/france.json" ] &&
  [ -f "$ROOT/data/build/ci/jeu/places/streetless.json" ]; } ||
  missing "no country nor cameras without a street to draw from afar: uv run lacarte-jeu tables --region ci"
[ ! -f "$ROOT/data/build/ci/jeu/places/92.json" ] ||
  grep -q '"kept_kb"' "$ROOT/data/build/ci/jeu/places/92.json" ||
  missing "no commune weighed, none to keep without network: uv run lacarte-jeu tables --region ci"
[ -d "$WEB/node_modules" ] || missing "no web/node_modules: npm --prefix web ci"

mkdir -p "$LOGS"

# --- builds -----------------------------------------------------------------------------------
# public/ of a gate build: its own files (the icons, copied with the rest of web/), and the
# basemap's fonts and sprites linked (the build copies them); the tiles go into dist after it
# (put_data).
link_public() {
  rm -rf "$1/public/basemap" "$1/public/tiles" && mkdir -p "$1/public/basemap"
  ln -s "$WEB/public/basemap/fonts" "$1/public/basemap/fonts"
  ln -s "$WEB/public/basemap/sprites" "$1/public/basemap/sprites"
  ln -sfn "$WEB/node_modules" "$1/node_modules"
}

# The CI extract's tiles and basemap, copied (small; vite preview and Caddy serve files); its
# game tables and places (/data/jeu/: never the API's cameras.json nor units.wkb beside them),
# and the coats of arms (/data/blasons/) when made, as fetch-assets.sh links them.
put_data() {
  local jeu="$ROOT/data/build/ci/jeu" blasons="$ROOT/data/blasons/site"
  rm -rf "$1/tiles" "$1/basemap/basemap.pmtiles" "$1/data/jeu" "$1/data/blasons"
  cp -R "$CI_TILES/" "$1/tiles" || return 1
  cp "$BASEMAP" "$1/basemap/basemap.pmtiles" || return 1
  if [ -f "$jeu/tables.json" ]; then
    mkdir -p "$1/data/jeu" && cp "$jeu/tables.json" "$1/data/jeu/" || return 1
    if [ -d "$jeu/places" ]; then cp -R "$jeu/places" "$1/data/jeu/places" || return 1; fi
  fi
  if [ -f "$blasons/index.json" ]; then
    mkdir -p "$1/data" && cp -R "$blasons" "$1/data/blasons" || return 1
  fi
  return 0
}

# build_web NAME INDEX: the working tree's web files built in $GATE/NAME/web, with the index
# when INDEX is `on` (VITE_SITE_INDEX, vite.config.ts), without it otherwise.
build_web() {
  local w="$GATE/$1/web"
  rm -rf "${GATE:?}/$1" && mkdir -p "$w"
  # What git sees in web/: tracked files that still exist, and new files it does not ignore.
  (cd "$ROOT" && git ls-files -co --exclude-standard -- web) |
    sed -n 's#^web/##p' | grep -v -e '^node_modules$' -e '^public/basemap/' -e '^public/tiles' |
    while IFS= read -r f; do [ -f "$WEB/$f" ] && printf '%s\n' "$f"; done |
    (cd "$WEB" && tar -cf - -T -) | (cd "$w" && tar -xf -) || return 1
  [ -f "$w/package.json" ] && [ -f "$w/index.html" ] || return 1
  link_public "$w"
  (cd "$w" && VITE_SITE_INDEX="$2" npm run --silent build -- --logLevel warn) || return 1
  put_data "$w/dist" || return 1
  # A commune's page, a département's, the texts': as a deploy writes them (deploy/deploy.sh).
  (cd "$ROOT" && uv run --quiet lacarte-pages ecrire --region ci --site https://surveillance.example \
    --dist "$w/dist" --work "$GATE/$1/pages") || return 1
}
# The public site's build (no index), every step's but the register's.
build_current() { build_web current off; }
# The build with the index, the register's steps'.
build_index() { build_web index on; }

# --- steps ------------------------------------------------------------------------------------
# The steps run in two lanes at once (the machine had the room: one lane used 2.4 cores of
# 8), a lane's steps one after another, then the `last` lane alone (the prefetch's throttled
# timing). Two steps of one bench script share its ports (the states' harness its three:
# score, formats-add, editor, suivi), so all of a script's steps are in one lane.
# Each step keeps its log; the summary lists them in the order below, whatever order they
# ended in.
# GATE_SERIAL=1 runs the lanes one after the other.
STATUS="$GATE/status"
PHASE=""  # run:<lane>: run that lane's steps; summary: print every step's line
LANE=""

selected() {
  [ ${#ONLY[@]} -eq 0 ] && return 0
  local p
  for p in "${ONLY[@]}"; do [[ "$1" == "$p"* ]] && return 0; done
  return 1
}

# lane NAME: the steps below it run in that lane.
lane() { LANE="$1"; }

# step NAME DIR COMMAND...: run COMMAND in DIR against the current build (the public one,
# without the index), log it, count its "ok" and "FAIL" lines (its summary line in
# $STATUS/NAME). index_step: the same against the build with the index (build/gate/index).
STEP_DIST=""
index_step() {
  STEP_DIST="$GATE/index/web/dist"
  step "$@"
  STEP_DIST=""
}
step() {
  local name="$1" dir="$2"
  shift 2
  selected "$name" || return 0
  if [ "$PHASE" = summary ]; then
    if [ -f "$STATUS/$name" ]; then cat "$STATUS/$name"
    else printf '%-34s exit %-3s (did not run)\n' "$name" "-"; fi
    return 0
  fi
  [ "$PHASE" = "run:$LANE" ] || return 0
  local log="$LOGS/$name.log" t0=$SECONDS code
  echo "== $name: $*"
  (cd "$dir" && LACARTE_DIST="${STEP_DIST:-$GATE/current/web/dist}" "$@") >"$log" 2>&1
  code=$?
  local ok fail
  ok=$(grep -c '^ok' "$log")
  fail=$(grep -c '^FAIL' "$log")
  grep '^FAIL' "$log" | sed 's/^/   /' | cut -c1-240
  [ "$code" -ne 0 ] && [ "$fail" -eq 0 ] && tail -5 "$log" | sed 's/^/   /'
  printf '%-34s exit %-3s ok %-4s FAIL %-3s %4ss\n' "$name" "$code" "$ok" "$fail" $((SECONDS - t0)) >"$STATUS/$name"
}

steps() {
  B="$WEB"
  lane map
  step "map-desktop" "$B" node bench/smoke.mjs --region ci
  for engine in webkit chromium; do
    step "phone-$engine" "$B" node bench/smoke-mobile.mjs --region ci --browser "$engine"
  done
  # Lot M (2026-10-17): the map's floating controls apart, inside the screen and the
  # floating buttons at the bottom, from 320 to 1920 px wide, phones upright and sideways,
  # light and dark, in the three engines (Firefox: an Android phone's other browser family).
  for engine in chromium webkit firefox; do
    step "formats-$engine" "$B" node bench/smoke-formats.mjs --region ci --browser "$engine"
  done
  lane contribute
  for engine in webkit chromium; do
    step "participate-$engine" "$B" node bench/smoke-participate.mjs --browser "$engine"
  done
  lane map
  # smoke-theme.mjs serves the build of its working directory (`vite preview`, no
  # LACARTE_DIST): it runs from the current build's own web folder.
  for engine in webkit chromium; do
    step "theme-$engine" "$GATE/current/web" node "$WEB/bench/smoke-theme.mjs" --region ci --browser "$engine"
  done
  lane contribute
  # The camera's sheet (go/fiche: G-Fiche, histo, rare, the pending box), the API mocked, axe-core.
  for engine in webkit chromium; do
    step "fiche-$engine" "$B" node bench/smoke-fiche.mjs --browser "$engine"
  done
  # « Modifier » inside the sheet (go/modifier: G-Modifier, G-Modif-*), the API mocked, axe-core.
  for engine in webkit chromium; do
    step "modifier-$engine" "$B" node bench/smoke-modifier.mjs --browser "$engine"
  done
  # « + ajouter » on the new screens (go/ajouter: G-Ajouter, G-Ajouter-infos, G-Noms): the place, « déjà sur
  # la carte ? », what is seen, the name, the send, the rename; the API mocked, axe-core.
  for engine in webkit chromium; do
    step "ajouter-$engine" "$B" node bench/smoke-ajouter.mjs --browser "$engine"
  done
  # Lot of 2026-10-11: the welcome panel (28a), and the phone keyboard and gestures (WebKit
  # only: an iPhone's).
  for engine in webkit chromium; do
    step "welcome-$engine" "$B" node bench/smoke-welcome.mjs --browser "$engine"
  done
  # Lot V (2026-10-23): the formats of smoke-formats after « ＋ Ajouter » chained, the
  # points' scene watched, cut short and turned (the budget per engine is in the script's
  # header); on the states' servers, as score.
  for engine in webkit chromium firefox; do
    step "formats-add-$engine" "$B" node bench/smoke-formats-add.mjs --browser "$engine"
  done
  lane map
  step "keyboard-webkit" "$B" node bench/smoke-keyboard.mjs
  lane contribute
  # 2026-12: the add's and the move's pin and crosshair on their point and the send carrying it,
  # on a phone, plain and under an iPhone's zoomed page (its rects injected; Chromium also
  # really zoomed); on the states' servers.
  for engine in webkit chromium; do
    step "overlay-$engine" "$B" node bench/smoke-overlay.mjs --browser "$engine"
  done
  lane map
  # Surveillance Go's shell (2026-12-18): the top bar, the map's controls, the router's steps
  # and deep links; WebKit on a phone, Chromium on a wide screen, axe-core.
  for engine in webkit chromium; do
    step "shell-$engine" "$B" node bench/smoke-shell.mjs --browser "$engine"
  done
  # Signing in (C-Connexion, C-Pseudo, 2026-12-18): the window, every return from OpenStreetMap,
  # a first sign-in, the password form; the API simulated, axe-core.
  for engine in webkit chromium; do
    step "connexion-$engine" "$B" node bench/smoke-connexion.mjs --browser "$engine"
  done
  # The account's page (G-Compte, its rights and badges as dialogs), the API simulated.
  for engine in webkit chromium; do
    step "compte-$engine" "$B" node bench/smoke-compte.mjs --browser "$engine"
  done
  # Lot C's screens (G-Commune, C-Histo, G-Departement, C-Recherche, C-Filtres) in both
  # modes, the API simulated, axe-core.
  for engine in webkit chromium; do
    step "territoires-$engine" "$B" node bench/smoke-territoires.mjs --browser "$engine"
  done
  # Where things stand (2026-12-22): the logo, the coats of arms, the framed stickers, the
  # inactive add, the breadcrumb, measured in CSS px in both modes, the API simulated.
  for engine in webkit chromium; do
    step "pose-$engine" "$B" node bench/smoke-pose.mjs --browser "$engine"
  done
  # « mode léger », changed both ways over an open sheet and an add under way, kept, « auto »; then
  # a browser without WebGL 2: the search, the sheets and an add by the position, the API simulated.
  for engine in webkit chromium; do
    step "leger-$engine" "$B" node bench/smoke-leger.mjs --browser "$engine"
  done
  # Without network: a commune kept, cut, taken up again, opened with the server gone or mute, made
  # again, removed; a new build at the next visit; the emergency stop, by its own command, in a
  # browser that had the program (its own ports: 4694, 4695).
  for engine in webkit chromium; do
    step "horsligne-$engine" "$B" node bench/smoke-horsligne.mjs --browser "$engine"
  done
  # The map at rest draws nothing: a commune by its link, a click or the search, a département, a
  # sheet, a filter, a camera added, moved or taken away since the build; whole and light.
  for engine in webkit chromium; do
    step "rest-$engine" "$B" node bench/smoke-rest.mjs --browser "$engine"
  done
  # « Chargement » (board 2c) over punk's first load, and the return from OpenStreetMap.
  for engine in webkit chromium; do
    step "loading-$engine" "$B" node bench/smoke-loading.mjs --browser "$engine"
  done
  lane contribute
  # /revue, the suivi: every sheet of its four tabs (both modes, both sizes, axe), its gestures
  # and their undoing from « changements », the password asked, on the API run live.
  step "suivi" "$B" node bench/smoke-suivi.mjs
  # The site's Content-Security-Policy (2026-12-26): every screen, the sign-in with a fake
  # OpenStreetMap and /revue behind a real Caddy with the deploy's site file, no violation; a
  # name that is markup does nothing (its own ports: 4750, 4751, 8850).
  for engine in webkit chromium; do
    step "policy-$engine" "$B" node bench/smoke-policy.mjs --browser "$engine"
  done
  # The team's access keys, behind a real Caddy: the first key, the entry in two steps, a grave
  # gesture, two tabs, an answer sent twice, the last key removed, with Chromium's virtual
  # authenticator; without a key, and on a device that knows none, WebKit too (the same ports).
  for engine in webkit chromium; do
    step "keys-$engine" "$B" node bench/smoke-keys.mjs --browser "$engine"
  done
  # The living layer (lot V): a published add, move, shape and removal on another visitor's map
  # after a pan, the tiles' camera masked, a tap opening it, then undone; Chromium and WebKit,
  # wide and phone, on the API run live (its own ports: 4580, 4581, 4881).
  step "live" "$B" node bench/smoke-live.mjs
  # The journeys (bench/parcours/): stories played as a person plays them, with a mouse
  # and a finger, on the API run live (its own ports: 4690, 4691, 8890). PARCOURS_PARALLELE:
  # how many at once, half of them here as the other lane runs beside.
  for format in ordi tel; do
    step "parcours-$format" "$B" node bench/smoke-parcours.mjs --format "$format" \
      --parallele "${PARCOURS_PARALLELE:-6}"
  done
  # The page never zooms on a phone (DECISIONS 2026-10-23): every route of the registry
  # (src/go/views.ts) walked, selector-free checks; on the states' servers (4500, 4501, 4827).
  for engine in webkit chromium; do
    step "zoom-$engine" "$B" node bench/smoke-zoom.mjs --browser "$engine"
  done
  # The launch: the legal pages, the closed contributions, publishing as /api/config says, the
  # data download (mocked API), and the account's deletion against the real API.
  for engine in webkit chromium; do
    step "launch-$engine" "$B" node bench/smoke-launch.mjs --browser "$engine"
    step "delete-$engine" "$B" node bench/smoke-delete.mjs --browser "$engine"
    step "export-$engine" "$B" node bench/smoke-export.mjs --browser "$engine"
  done
  lane map
  # v2.1 (2026-10-30): the register's frame, one modal at a time (A9), its tables' edges (A6) and
  # its back button (A4), and the map's sheets' « manque » block and doors; its data from
  # web/public/data/registre (a build has none: ignored by git). On the build with the index.
  for engine in chromium webkit; do
    index_step "registre-$engine" "$B" node bench/smoke-registre.mjs --region ci --browser "$engine"
  done
  lane contribute
  # v2.3 (2026-10-31): the register's words proofread on 30 fiches at random across the country and
  # every list (bench/relecture-registre.mjs), its own port; the lane with the room. On the build
  # with the index.
  index_step "relecture-chromium" "$B" node bench/relecture-registre.mjs --browser chromium
  lane last
  # The tiles prefetched while the map rests (src/prefetch.ts, off in the other benches: a
  # browser driven by tests), on a throttled 4G phone in Chromium: alone, its timing its own.
  step "prefetch" "$B" node bench/latency.mjs --profile phone4g --check
}

echo "== build: current web, without the index (CI extract $built)"
build_current >"$LOGS/build.log" 2>&1 || { tail -20 "$LOGS/build.log"; missing "the current build failed"; }
echo "== build: current web, with the index"
build_index >"$LOGS/build-index.log" 2>&1 ||
  { tail -20 "$LOGS/build-index.log"; missing "the build with the index failed"; }

rm -rf "$STATUS" && mkdir -p "$STATUS"
if [ -n "${GATE_SERIAL:-}" ]; then
  PHASE=run:map steps
  PHASE=run:contribute steps
else
  PHASE=run:map steps &
  map=$!
  PHASE=run:contribute steps &
  contribute=$!
  wait "$map" "$contribute"
fi
PHASE=run:last steps

echo
echo "== summary (logs in $LOGS)"
summary="$(PHASE=summary steps)"
[ -n "$summary" ] && printf '%s\n' "$summary"
failed=0
printf '%s\n' "$summary" | awk 'NF && $3 != "0" { bad = 1 } END { exit bad }' || failed=1
[ "$failed" -eq 0 ] && echo "gate: green" || echo "gate: FAILED"
exit "$failed"
