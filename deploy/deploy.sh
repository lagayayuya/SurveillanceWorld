#!/usr/bin/env bash
# Build the site (CNIL signal on) and publish it on the VPS, as the private preview or the
# public site (SITE_MODE, deploy/site.py):
#   1. the participation API as a timestamped release (code, rules, migrations, its own
#      venv built by uv under DEPLOY_PATH/api), a dump of the contributions, the
#      migrations, the build's tables loaded
#      (prepared here, sent compressed, swapped in one transaction there), the statuses
#      of the contributions the build applied (db/settle.sh), the test accounts' flags
#      (TEST_AUTHORS, db/test_authors.sh), the API's OpenStreetMap settings
#      (deploy/osm_env.sh: <DEPLOY_PATH>/api/osm.env, 600) and its site settings
#      (deploy/site_env.sh: <DEPLOY_PATH>/api/site.env, 600: the site's address, the identity
#      shown if given;
#      contributions and sign-ups open or not are the database's, set in /revue), the
#      journal's lines older than 12 months deleted and the counters' days older than 13
#      months folded into monthly totals (db/retention.sql), the API restarted
#      and asked for its health on 127.0.0.1 (a route that answers without a session);
#   2. the web release (built with CONTACT_EMAIL, the address « Me contacter » writes
#      to; the files the release in service holds unchanged linked, not sent), swapped in
#      atomically;
#   3. the Caddy site file, Caddy reloaded;
#   4. what answers without the password (preview: nothing but a generic 401, /api
#      included; public: the site open with its headers, /revue behind its password,
#      www.<host> redirected for good to the host, and every address the site had before
#      (OLD_HOSTS) with its www, all on SITE_IP alone, no AAAA record), and the build id of the served tiles against the database's.
# The one-time root setup is deploy/bootstrap.sh, run by the author. Nothing about the
# server is stored here. Back to the release before, tables included: deploy/rollback.sh.
# The index (the register, its drones and its graph) only with SITE_INDEX=on: then the
# register's files are required, checked, built into the page and sent, its search's rows
# loaded, and the API told (site.env); otherwise (the public default) none of it.
#   deploy/deploy.sh [--dry-run]     (environment: deploy/deploy.env.example)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DEPLOY_TARGET:?set DEPLOY_TARGET=user@host (ssh destination of the VPS)}"
: "${PREVIEW_HOST:?set PREVIEW_HOST (random subdomain)}"
# Defined, even empty (deploy.env.example): unset, the test accounts' table would be
# emptied and their contributions exported again; STAGE guards db/reset_contributions.sh.
: "${TEST_AUTHORS?set TEST_AUTHORS (the test accounts, comma-separated; empty for none)}"
: "${STAGE?set STAGE (preview for the private preview, public for the public site)}"
# « Me contacter » (asking for an account, a forgotten password): built into the page.
: "${CONTACT_EMAIL:?set CONTACT_EMAIL (the address « Me contacter » writes to)}"
# Sign in with and publish to OpenStreetMap: the live and dev clients, the write tokens' key,
# and where people publish (OSM_WRITE_SERVER, dev only: the live server is /revue's switch).
# Never printed.
deploy/osm_env.sh check
# The identity shown if given (default: none). Never printed.
deploy/site_env.sh check
# The site's mode, and in public mode the address it is served on (bootstrap.sh --bind-ip),
# which the check compares with the host's A record.
export SITE_MODE="${SITE_MODE:-preview}"
if [ "$SITE_MODE" = public ]; then
  : "${SITE_IP:?set SITE_IP (the IPv4 the site is served on, bootstrap.sh --bind-ip)}"
  ipv4='^[0-9]{1,3}(\.[0-9]{1,3}){3}$'
  [[ "$SITE_IP" =~ $ipv4 ]] || { echo "refused: SITE_IP is an IPv4 address" >&2; exit 1; }
elif [ "$SITE_MODE" != preview ]; then
  echo "refused: SITE_MODE is preview or public" >&2
  exit 1
fi
# The index: `on`, or `off` for anything else (site_env.sh writes the same for the API).
export SITE_INDEX="$([ "${SITE_INDEX:-}" = on ] && echo on || echo off)"
DEPLOY_PATH="${DEPLOY_PATH:-/srv/preview}"
CADDY_SITE="${CADDY_SITE:-/etc/caddy/sites.d/preview.caddy}"
API_PORT="${API_PORT:-8791}"
DB_DSN="${DB_DSN:-dbname=preview}"
REGION="${REGION:-france}"
KEEP="${KEEP:-3}"
DRY=""
[ "${1:-}" = "--dry-run" ] && DRY="--dry-run"
# One build, gate or deploy at a time on this machine (pipeline/lacarte/lock.py): taken, the
# deploy stops before anything is built or sent and says by whom; released at its end,
# whatever the outcome.
LOCK_TOKEN="$(uv run --quiet python -m lacarte.lock acquire --pid $$ --what "deploy/deploy.sh $*")" ||
  exit
export LACARTE_LOCK_TOKEN="$LOCK_TOKEN"
trap 'uv run --quiet python -m lacarte.lock release --token "$LOCK_TOKEN"' EXIT
# The OSM clients known to OSM (their secret refused would make every sign-in fail).
[ -n "$DRY" ] || deploy/osm_env.sh probe
API="$DEPLOY_PATH/api"

# The site file first: fails early on a missing variable (the gate's users, port; in public
# mode, REVIEW_ACCOUNTS).
SITE="$(PREVIEW_ROOT="$DEPLOY_PATH/current" API_PORT="$API_PORT" uv run python deploy/site.py render)"

# The region's tiles and basemap must exist (make build REGION=... and the basemap extract), and
# with the index the register's files and its search's rows (lacarte-registre construire).
NEEDED=("data/build/$REGION/tiles/meta.json" "data/basemap/$REGION.pmtiles")
[ "$SITE_INDEX" = on ] &&
  NEEDED+=("data/registre/site/index.json" "data/registre/recherche.tsv.gz")
for f in "${NEEDED[@]}"; do
  [ -e "$f" ] || { echo "missing $f" >&2; exit 1; }
done
# Every file of the map there and whole: a release holds what these folders hold.
uv run python deploy/whole.py "data/build/$REGION/tiles" "data/basemap/$REGION.pmtiles"
# The register built by `lacarte-registre construire` with the corrections /revue accepted,
# exported from the database at that build (not --sans-corrections), and not changed since.
if [ "$SITE_INDEX" = on ]; then
  uv run lacarte-registre verifier
fi
# The basemap made by the current code (its own id, outside the build's: basemap.py), or stop:
# strip it again (README).
uv run lacarte basemap check "data/basemap/$REGION.pmtiles"
BUILD_ID="$(uv run python -c 'import json, sys; print(json.load(open(sys.argv[1]))["build_id"])' \
  "data/build/$REGION/tiles/meta.json")"

# The build's tables, prepared here (every building of the region, as the views stage
# prepares them): same build as the tiles, or stop. France's take over ten minutes and depend
# on the build alone, whose id holds the code and the rules they are made with: prepared once
# whole (db.ready, the build's id then), they are used again by the next deploys of that build.
EXPORT="data/build/$REGION/db"
READY="data/build/$REGION/db.ready"
CODE_ID="$(uv run python -c 'import sys; from lacarte import buildinfo, regions; print(buildinfo.build_id(regions.load(sys.argv[1])))' "$REGION")"
if [ -s "$READY" ] && [ "$(cat "$READY")" = "$CODE_ID" ]; then
  echo "tables of $CODE_ID: prepared already"
else
  rm -f "$READY"
  uv run lacarte db load --region "$REGION" --to-dir "$EXPORT"
  printf '%s\n' "$CODE_ID" >"$READY"
fi
grep -q "\"build_id\": \"$BUILD_ID\"" "$EXPORT/export.json" ||
  { echo "the tables' build differs from the tiles' ($BUILD_ID): rebuild" >&2; exit 1; }
# What the build did with the validated contributions (the `apply` stage), written into the
# database after the load (db/settle.sh); none when the build applied no contribution.
rm -f "$EXPORT/contrib_outcome.json"
if [ -f "data/build/$REGION/contrib_outcome.json" ]; then
  grep -q "\"build_id\": \"$BUILD_ID\"" "data/build/$REGION/contrib_outcome.json" ||
    { echo "the contribution outcome's build differs from the tiles' ($BUILD_ID)" >&2; exit 1; }
  cp "data/build/$REGION/contrib_outcome.json" "$EXPORT/"
fi
# The register's search rows (migration 027), loaded with the build's tables
# (db/load_registre.sh): the same construire as the files verifier checked above. Without
# the index, none (nor one left by a deploy with it).
rm -f "$EXPORT/registre-recherche.tsv.gz"
if [ "$SITE_INDEX" = on ]; then
  cp data/registre/recherche.tsv.gz "$EXPORT/registre-recherche.tsv.gz"
fi
# The hidden cameras this build left out (its extract's list): settle marks them gone from
# the map with this build (migration 020, /revue's « Retraits »).
rm -f "$EXPORT/hidden-applied.txt"
if [ -f "data/build/$REGION/hidden-applied.txt" ]; then
  cp "data/build/$REGION/hidden-applied.txt" "$EXPORT/"
fi
# No test account's contribution in what the build read or applied (TEST_AUTHORS: their
# contributions never leave the database; the file has no author, the database is asked).
uv run lacarte contrib check-test --region "$REGION"
# The build read the database's current validated contributions: an older export would drop
# from the map one applied since (refused; export, then build). Cameras deleted since it was
# made stop only another build than the one online (deploy/fresh.py).
uv run python deploy/fresh.py --region "$REGION" --build "$BUILD_ID"
TEST_LIST="$(uv run python -c 'from lacarte import contrib; print(",".join(contrib.test_authors()))')"

# The game's tables of this build (rarity, each camera's commune, the communes' outlines, the
# panels' places/), before the site is built: its tables.json and places/ are served under
# /data/jeu/ (fetch-assets.sh links them), the rest goes to the API below. Same build as the
# tiles, every file, or stop.
uv run lacarte-jeu tables --region "$REGION"
JEU_FILES=("data/build/$REGION/jeu/"{tables,cameras,streets}.json)
for f in "data/build/$REGION/jeu/places/"*.json; do [ ! -e "$f" ] || JEU_FILES+=("$f"); done
[ "$(uv run python -c 'import json, sys
print(" ".join(sorted({json.load(open(f))["build_id"] for f in sys.argv[1:]})))' \
  "${JEU_FILES[@]}")" = "$BUILD_ID" ] ||
  { echo "the game's files differ from the tiles' build ($BUILD_ID)" >&2; exit 1; }
# The coats of arms (lacarte-blasons build, served under /data/blasons/ when made): checked
# (licences, attributions, authors' and titles' rules, blank shields) when the checker is there.
if [ -d data/blasons/site ] && [ -f pipeline/lacarte_blasons/cli.py ]; then
  uv run lacarte-blasons check data/blasons/site
fi

web/scripts/fetch-assets.sh "$REGION"
# The share tags' absolute addresses (og:url, og:image) from the host (vite.config.ts); the
# index or not (VITE_SITE_INDEX: without it, no register code nor public/data/registre).
VITE_SITE_INDEX="$SITE_INDEX" \
VITE_CNIL_SIGNAL=true VITE_CONTACT_EMAIL="$CONTACT_EMAIL" VITE_SITE_URL="https://$PREVIEW_HOST" \
  npm --prefix web run build
if [ "$SITE_INDEX" = on ]; then
  # The register's records' entry pages (their share tags and a page readable without
  # JavaScript, lot R3), put into the map's page as built, which the register opens over:
  # served at /registre/<ref>.
  uv run lacarte-registre pages web/dist/index.html web/dist --site "https://$PREVIEW_HOST"
  SKIP_PUBLIC=()
else
  # Nothing of the register sent: the build copied none of it (vite.config.ts), or stop.
  for f in web/dist/data/registre web/dist/registre; do
    [ ! -e "$f" ] || { echo "refused: $f in a build without the index" >&2; exit 1; }
  done
  SKIP_PUBLIC=(-path ./data/registre -prune -o)
fi
# The written pages: a page per commune of five cameras or more and per département, the pages of
# text, their pictures, the sitemap (pipeline/lacarte_pages/), put into the map's page as built.
# What takes time is kept in data/pages/, under the build's id: a second deploy redoes none of it.
VITE_SITE_INDEX="$SITE_INDEX" VITE_CONTACT_EMAIL="$CONTACT_EMAIL" \
  uv run lacarte-pages ecrire --region "$REGION" --dist web/dist --site "https://$PREVIEW_HOST"
# The API's game files never in the site (fetch-assets.sh links tables.json and places/ alone).
for f in web/dist/data/jeu/{cameras.json,units.wkb,streets.json,streets.tsv.gz}; do
  [ ! -e "$f" ] || { echo "refused: $f in the site's build" >&2; exit 1; }
done
# Vite copies public/ with the build's time: each copy gets its source's back, or rsync's
# quick check (size and time) never finds the basemap unchanged and sends it again whole.
(cd web/public && find -L . ${SKIP_PUBLIC[@]+"${SKIP_PUBLIC[@]}"} -type f -print) |
  while IFS= read -r f; do
    touch -r "web/public/$f" "web/dist/$f"
  done

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RELEASE="$DEPLOY_PATH/releases/$STAMP"
API_RELEASE="$API/releases/$STAMP"
# -L: web/public links the tiles and the basemap; send the files, not the links. A file the
# release in service holds unchanged (same size and time: the basemap, 4.5 GB for France) is
# hard-linked there, not sent again (--link-dest, rsync(1)).
rsync -azL --delete $DRY --exclude '.DS_Store' --link-dest="$DEPLOY_PATH/current/" \
  web/dist/ "$DEPLOY_TARGET:$RELEASE/"
# The API's code and what it reads: the package, the rules, the migrations and loader.
rsync -az --delete $DRY --exclude '__pycache__' --exclude '.DS_Store' \
  pipeline rules db pyproject.toml uv.lock .python-version "$DEPLOY_TARGET:$API_RELEASE/"
# The game's tables (made above): tables.json, cameras.json and units.wkb read by the API from
# its release's jeu/ (lacarte.api.gametables). Unchanged files are hard-linked from the
# release in service.
rsync -az $DRY --link-dest="$API/current/" --include '/jeu/' --include '/jeu/tables.json' \
  --include '/jeu/cameras.json' --include '/jeu/units.wkb' --exclude '*' \
  "data/build/$REGION/jeu" "$DEPLOY_TARGET:$API_RELEASE/"
# The buildings (every prepared building of the region, a few hundred MB) are sent only
# when the server's differ (their digest, meta.tsv's last column; db/load.sh keeps the
# table when it matches). Before migration 007 the column is missing: they are sent.
WANT="$(cut -f6 "$EXPORT/meta.tsv")"
HAVE="$(ssh "$DEPLOY_TARGET" "psql -XAt '$DB_DSN' -c 'SELECT buildings_sha256 FROM meta' 2>/dev/null" || true)"
SKIP=()
if [ -n "$WANT" ] && [ "$WANT" = "$HAVE" ]; then
  SKIP=(--exclude buildings.tsv.gz)
  echo "buildings unchanged on the server (${WANT:0:8}): not sent"
fi
# Every street's name for the search (migration 042, made with the game's tables above): 40 MB
# for France, sent when the server's table was loaded from another file (its comment, the digest).
STREETS="$(uv run python -c 'import json, sys; print(json.load(open(sys.argv[1]))["sha256"])' \
  "data/build/$REGION/jeu/streets.json")"
rm -f "$EXPORT/streets.tsv.gz"
if [ "$(ssh "$DEPLOY_TARGET" "psql -XAt '$DB_DSN' -c \"SELECT obj_description(to_regclass('streets'))\" 2>/dev/null" || true)" = "$STREETS" ]; then
  echo "streets unchanged on the server (${STREETS:0:8}): not sent"
else
  cp "data/build/$REGION/jeu/streets.tsv.gz" "$EXPORT/"
fi
rsync -az --delete $DRY ${SKIP[@]+"${SKIP[@]}"} "$EXPORT/" "$DEPLOY_TARGET:$API/exports/$STAMP/"
if [ -n "$DRY" ]; then
  echo "dry run: nothing changed on the server (build $BUILD_ID)"
  exit 0
fi

# 1. API: its OpenStreetMap and site settings first (read by the unit at the restart
# below); its venv (uv in the deploy user's home, Python under $API/python, never the
# system's), readable by the service user; migrations; the tables; the release swapped in; a restart
# and a health check on 127.0.0.1 (the only place it listens).
deploy/osm_env.sh write "$API/osm.env"
deploy/site_env.sh write "$API/site.env"
ssh "$DEPLOY_TARGET" "set -e
  cd '$API_RELEASE'
  UV_PYTHON_INSTALL_DIR='$API/python' UV_PROJECT_ENVIRONMENT=.venv \
    \"\$HOME/.local/bin/uv\" sync --frozen --only-group api --no-install-project --quiet
  chmod -R a+rX '$API_RELEASE' '$API/python'
  # The contributions first: a migration may change live rows. With what restores them as
  # they were before it: the test accounts (a table until 014), the migrations applied, and
  # what publishing to OSM keeps (016: the sealed write tokens, the publications, the nodes),
  # the cameras kept off the map (018), the journal and the site's settings (020), the
  # site's counters by hour, day and month (021), the register's reports (026), the
  # lifecycle's events, living fields and thresholds (028), the team page's marks (030, 031),
  # its access keys and last entries (032), the answers a rollback set aside.
  # A -t naming no table is no error while another matches (pg_dump: only none matching
  # fails). The deploy user's alone: it holds the accounts' password hashes and the tokens.
  install -d -m 700 '$API/backups' && chmod 700 '$API/backups'
  if psql -XAt '$DB_DSN' -c \"SELECT to_regclass('contributions') IS NOT NULL\" | grep -qx t; then
    ( umask 077
      pg_dump -Fc -t contributions -t accounts -t test_authors -t schema_migrations \\
        -t osm_write -t osm_publications -t osm_nodes -t hidden_cameras -t admin_log \\
        -t site_settings -t site_counters_hour -t site_counters -t site_counters_month \\
        -t registre_reports -t contribution_events -t live_fields -t site_thresholds \\
        -t suivi_dismissals -t suivi_marks -t suivi_looked \\
        -t account_keys -t team_entries -t answers_aside \\
        '$DB_DSN' \\
        -f '$API/backups/contributions-$STAMP.dump' )
  fi
  db/migrate.sh '$DB_DSN'
  # The answers a rollback set aside (deploy/rollback.sh).
  psql -X -q -At -v ON_ERROR_STOP=1 '$DB_DSN' -1 -f db/answers_back.sql
  db/test_authors.sh '$TEST_LIST' '$DB_DSN'
  db/load.sh '$API/exports/$STAMP' '$DB_DSN'
  db/load_streets.sh '$API/exports/$STAMP/streets.tsv.gz' '$STREETS' '$DB_DSN'
  if [ '$SITE_INDEX' = on ]; then
    db/load_registre.sh '$API/exports/$STAMP/registre-recherche.tsv.gz' '$DB_DSN'
  fi
  db/settle.sh '$API/exports/$STAMP' '$DB_DSN'
  psql -X -q -At -v ON_ERROR_STOP=1 '$DB_DSN' -f db/retention.sql
  # The living layer's fields, of this build's buildings and rules.
  PYTHONPATH=pipeline .venv/bin/python -m lacarte.api.fields '$DB_DSN'
  cd '$API'
  ln -sfn '$API_RELEASE' current.new
  mv -T current.new current 2>/dev/null || { ln -sfn '$API_RELEASE' current; rm -f current.new; }
  sudo -n /usr/bin/systemctl restart preview-api
  for i in \$(seq 30); do
    code=\$(curl -s -o /dev/null -w '%{http_code}' \
      'http://127.0.0.1:$API_PORT/api/proposals?bbox=2.2,48.8,2.3,48.9' || true)
    [ \"\$code\" = 200 ] && break
    sleep 1
  done
  [ \"\$code\" = 200 ] || { echo \"API health: \$code\" >&2; exit 1; }
  for d in releases exports backups; do
    cd '$API'/\$d
    n=\$(ls -1 | wc -l)
    if [ \"\$n\" -gt $KEEP ]; then ls -1 | sort | head -n \$((n - $KEEP)) | xargs rm -rf; fi
  done
  # The dumps hold accounts and tokens: none older than 14 days either, as the nightly ones
  # (the privacy page says so).
  find '$API/backups' -maxdepth 1 -name 'contributions-*.dump' -mtime +13 -delete"
echo "api published $STAMP (build $BUILD_ID)"

# 2. Web: swap `current` to the new release (atomic rename with GNU mv; plain relink
# elsewhere), then keep the last $KEEP releases.
ssh "$DEPLOY_TARGET" "set -e
  cd '$DEPLOY_PATH'
  ln -sfn '$RELEASE' current.new
  mv -T current.new current 2>/dev/null || { ln -sfn '$RELEASE' current; rm -f current.new; }
  cd releases
  n=\$(ls -1 | wc -l)
  if [ \"\$n\" -gt $KEEP ]; then ls -1 | sort | head -n \$((n - $KEEP)) | xargs rm -rf; fi"
echo "published $STAMP"

# 3. Site file, then reload: Caddy keeps its running configuration if the new one is refused.
# The previous file is kept as .bak.<stamp> (not *.caddy: `import sites.d/*.caddy` would
# load it) for a rollback: copy it back and reload.
printf '%s' "$SITE" | ssh "$DEPLOY_TARGET" "set -e
  if [ -f '$CADDY_SITE' ]; then cp '$CADDY_SITE' '$CADDY_SITE.bak.$STAMP'; fi
  cat > '$CADDY_SITE.new' && mv '$CADDY_SITE.new' '$CADDY_SITE'
  sudo -n systemctl reload caddy"
echo "caddy reloaded"

# 4. Anonymous view (the API included) and the served build against the database's. A new
# host gets its certificate a few seconds after the reload: retry for two minutes.
SERVED="$(ssh "$DEPLOY_TARGET" "grep -o '\"build_id\": \"[^\"]*\"' '$DEPLOY_PATH/current/tiles/meta.json'" |
  sed 's/.*: "\(.*\)"/\1/')"
IN_DB="$(ssh "$DEPLOY_TARGET" "psql -XAt '$DB_DSN' -c 'SELECT build_id FROM meta'")"
export SITE_PAGES=on
# A camera of the build, whose page is asked for: one that nobody changed nor took off the map
# (its page would say so, 410).
CAMERA="$(ssh "$DEPLOY_TARGET" "psql -XAt '$DB_DSN' -c 'SELECT camera_id FROM cameras c WHERE NOT EXISTS (SELECT FROM hidden_cameras h WHERE h.camera_id = c.camera_id) AND NOT EXISTS (SELECT FROM contributions k WHERE k.camera_id = c.camera_id) ORDER BY camera_id LIMIT 1'")"
for _ in $(seq 12); do
  uv run python deploy/site.py check "https://$PREVIEW_HOST" --builds "$SERVED" "$IN_DB" \
    --camera "$CAMERA" 2>/dev/null && break
  sleep 10
done
uv run python deploy/site.py check "https://$PREVIEW_HOST" --builds "$SERVED" "$IN_DB" --camera "$CAMERA"
# The engines told of the changed addresses, once the site is there: by hand, from this machine
#   uv run lacarte-pages prevenir --region <region> --site https://<host>
