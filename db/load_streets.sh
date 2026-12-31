#!/usr/bin/env bash
# Load every street's name (`lacarte-jeu tables` → streets.tsv.gz, migration 042) into the
# participation database: a new table filled and indexed, then swapped in one transaction, so the
# search never sees half of them. Nothing done when the table was loaded from the same file (its
# comment holds the digest); FILE may then be absent (deploy/deploy.sh does not send it).
# Needs psql and gzip only, so it also runs on the server.
#   db/load_streets.sh FILE DIGEST [DSN]        (without DSN: the PG* environment)
set -euo pipefail
file="$1" digest="$2"
psql=(psql -X -q -v ON_ERROR_STOP=1 ${3:+"$3"})
[[ "$digest" =~ ^[0-9a-f]{64}$ ]] || { echo "streets: not a digest" >&2; exit 1; }
if [ "$("${psql[@]}" -At -c "SELECT obj_description('streets'::regclass)")" = "$digest" ]; then
  echo "streets unchanged (${digest:0:8}): table kept"
  exit 0
fi
[ -f "$file" ] || { echo "streets: the file is missing and the table is another's" >&2; exit 1; }
"${psql[@]}" <<'SQL'
SET client_min_messages = warning;
DROP TABLE IF EXISTS streets_new;
CREATE TABLE streets_new (LIKE streets INCLUDING DEFAULTS INCLUDING GENERATED);
SQL
gzip -dc "$file" | "${psql[@]}" -c "COPY streets_new (name, words, insee, x, y, metres) FROM STDIN"
"${psql[@]}" <<'SQL'
SET maintenance_work_mem = '256MB';
CREATE INDEX streets_new_insee ON streets_new (insee, words);
CREATE INDEX streets_new_terms ON streets_new USING gin (terms);
ANALYZE streets_new;
SQL
# The swap; the API's SELECT is given again (a new table has none of the old one's).
"${psql[@]}" -1 <<SQL
SET client_min_messages = warning;
DROP TABLE streets;
ALTER TABLE streets_new RENAME TO streets;
ALTER INDEX streets_new_insee RENAME TO streets_insee;
ALTER INDEX streets_new_terms RENAME TO streets_terms;
COMMENT ON TABLE streets IS '$digest';
DO \$\$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        REVOKE ALL ON streets FROM preview_api;
        GRANT SELECT ON streets TO preview_api;
    END IF;
END \$\$;
SQL
"${psql[@]}" -At -c "SELECT 'streets loaded: ' || count(*) FROM streets"
