#!/usr/bin/env bash
# The site without network (web/sw/sw.js), taken away from every browser that has it, or given
# back. The program stays installed in people's browsers: this is how a wrong one leaves them.
#   deploy/offline.sh stop     /sw.js is the stopping version (web/sw/off.js) from now on: at its
#                              next visit with network, a browser empties the shell and the communes
#                              it kept and removes the program. What waits to be sent and the
#                              settings stay (neither is opened). « garder hors ligne » says it is
#                              not possible for now.
#   deploy/offline.sh start    /sw.js is the release's again.
#   deploy/offline.sh status   which one is served.
# Nothing is built nor deployed, nothing restarted: one file, written beside, renamed once its size
# and its checksum are those of the one sent (cut on its way, nothing changes: run it again), in
# <DEPLOY_PATH>/offline-stop, which Caddy looks at on every request (deploy/preview.caddy) before
# the release. Deploys and rollbacks leave it as it is: stopped, it stays stopped until `start`.
# The site file must be one that knows it (deployed once since 2026-12-28).
#   (environment: deploy/deploy.env.example)
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DEPLOY_TARGET:?set DEPLOY_TARGET=user@host (ssh destination of the VPS)}"
: "${PREVIEW_HOST:?set PREVIEW_HOST}"
STOP="${DEPLOY_PATH:-/srv/preview}/offline-stop"
case "$PREVIEW_HOST" in *://*) URL="$PREVIEW_HOST/sw.js" ;; *) URL="https://$PREVIEW_HOST/sw.js" ;; esac

# What a browser gets now: stopped, running, or why it cannot be told from here.
served() {
  local got code
  got="$(mktemp)"
  code="$(curl -s -o "$got" -w '%{http_code}' -H 'Cache-Control: no-cache' "$URL" || true)"
  if [ "$code" = 401 ]; then echo "behind the password: open $URL to see"
  elif [ "$code" != 200 ]; then echo "no answer to /sw.js (status $code)"
  elif cmp -s "$got" web/sw/off.js; then echo stopped
  elif grep -q '^const VERSION = "[0-9a-f]*";' "$got"; then echo running
  else echo "/sw.js is neither version"; fi
  rm -f "$got"
}
want() {
  local now
  now="$(served)"
  echo "without network: $now"
  case "$now" in "$1" | "behind the password"*) ;; *) exit 1 ;; esac
}

case "${1:-}" in
  stop)
    whole="$(cksum <web/sw/off.js)"
    ssh "$DEPLOY_TARGET" "set -e
      mkdir -p '$STOP' && chmod a+rx '$STOP'
      cat > '$STOP/sw.js.new' && chmod a+r '$STOP/sw.js.new'
      if [ \"\$(cksum <'$STOP/sw.js.new')\" != '$whole' ]; then
        rm -f '$STOP/sw.js.new'
        echo 'the stopping version did not arrive whole: nothing changed, run it again' >&2
        exit 1
      fi
      mv '$STOP/sw.js.new' '$STOP/sw.js'" <web/sw/off.js
    want stopped
    ;;
  start)
    ssh "$DEPLOY_TARGET" "rm -f '$STOP/sw.js'"
    want running
    ;;
  status) echo "without network: $(served)" ;;
  *)
    sed -n '4,11p' "$0" >&2
    exit 2
    ;;
esac
