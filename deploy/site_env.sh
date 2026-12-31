#!/usr/bin/env bash
# The API's site settings, for deploy/deploy.sh: the site's address (ALLOWED_ORIGIN, from
# PREVIEW_HOST: the only one writes are accepted from, the one OpenStreetMap sends people back
# to, and the one an access key belongs to; it replaces the one bootstrap.sh wrote in
# /etc/preview-api.env, read before), the identity the site shows when one is
# given, and whether the site holds the index (SITE_INDEX: `on`, or `off` for anything else
# or nothing, the public value; the API installs the register's routes only when on, as the
# deploy builds and ships the register only then), and where the served release is (SITE_ROOT, from
# DEPLOY_PATH: a camera's page is the release's own with that camera's words, its picture shows
# the release's streets; read only). Never prints a value. Whether
# contributions and sign-ups are open is no longer the deploy's (lot 2): the database's
# (migration 020), changed in /revue's « Réglages »; CONTRIBUTIONS_OPEN, still set in a
# deploy's environment, is said to be ignored.
#   deploy/site_env.sh check         the settings are there and safe to write, or exit 1
#   deploy/site_env.sh write PATH    check, then write them to PATH on DEPLOY_TARGET (ssh):
#                                    through ssh's stdin, umask 077, mode 600, the deploy
#                                    user's; replaced in one rename.
# The unit reads PATH (<DEPLOY_PATH>/api/site.env) as root before it starts the API
# (bootstrap.sh: EnvironmentFile=-…). The deploy user may change it on the server and
# restart the API (`sudo systemctl restart preview-api`): no build, no deploy; the next
# deploy writes it again from its own environment.
set -euo pipefail

PUBLISHER_IDENTITY="${PUBLISHER_IDENTITY:-}"
SITE_INDEX="$([ "${SITE_INDEX:-}" = on ] && echo on || echo off)"
DEPLOY_PATH="${DEPLOY_PATH:-/srv/preview}"

check() {
  if [ -n "${CONTRIBUTIONS_OPEN+set}" ]; then
    echo "note: CONTRIBUTIONS_OPEN is ignored; contributions open and close in /revue" >&2
  fi
  # Written as is, between https:// and the end of the line: a bare host name, nothing else.
  if ! [[ "${PREVIEW_HOST:?set PREVIEW_HOST}" =~ ^[a-z0-9-]+(\.[a-z0-9-]+)+$ ]]; then
    echo "refused: PREVIEW_HOST is a bare host name (no scheme, no path)" >&2
    exit 1
  fi
  # SITE_ROOT: an absolute path, of plain signs.
  if ! [[ "$DEPLOY_PATH" =~ ^/[A-Za-z0-9._/-]+$ ]]; then
    echo "refused: DEPLOY_PATH is an absolute path of plain signs" >&2
    exit 1
  fi
  # Free text on one line: no control character (a newline would start another setting).
  if [[ "$PUBLISHER_IDENTITY" =~ [[:cntrl:]] ]]; then
    echo "refused: PUBLISHER_IDENTITY holds a control character (one line, no tab)" >&2
    exit 1
  fi
  # The API's own bound (pipeline/lacarte/api/app.py PUBLISHER_MAX): longer, it shows none.
  if [ "${#PUBLISHER_IDENTITY}" -gt 200 ]; then
    echo "refused: PUBLISHER_IDENTITY is longer than 200 characters" >&2
    exit 1
  fi
}

# systemd.exec(5), EnvironmentFile=: a double-quoted value takes the escapes of a POSIX
# shell's double quotes and nothing else (no expansion): \ " $ ` escaped, read back as is.
# (sed, not ${v//…}: bash 5.2 changed how a replacement's backslashes read; the value
# reaches sed through a pipe, never its command line.)
quoted() {
  printf '"%s"' "$(printf '%s' "$1" | sed 's/[\\"$`]/\\&/g')"
}

lines() { # printf is a builtin: the values never reach a command line
  printf 'ALLOWED_ORIGIN=https://%s\n' "$PREVIEW_HOST"
  printf 'PUBLISHER_IDENTITY=%s\n' "$(quoted "$PUBLISHER_IDENTITY")"
  printf 'SITE_INDEX=%s\n' "$SITE_INDEX"
  printf 'SITE_ROOT=%s/current\n' "$DEPLOY_PATH"
}

case "${1:-}" in
  check) check ;;
  write)
    dest="${2:?usage: deploy/site_env.sh write PATH}"
    : "${DEPLOY_TARGET:?set DEPLOY_TARGET=user@host (ssh destination of the VPS)}"
    check
    lines | ssh "$DEPLOY_TARGET" "set -e
      umask 077
      cat > '$dest.new'
      chmod 600 '$dest.new'
      mv -f '$dest.new' '$dest'"
    echo "site.env written (values not shown)"
    ;;
  *) echo "usage: deploy/site_env.sh check | write PATH" >&2; exit 2 ;;
esac
