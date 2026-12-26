#!/usr/bin/env bash
# Restore a dump of the participation database into a fresh one, then migrate it: the
# accounts, the contributions, what publishing to OSM keeps (write tokens, publications,
# nodes), the hidden cameras, the journal, the settings, the site's counters (021, by hour,
# day and month), the lifecycle's events, living fields and thresholds (028), the team's
# access keys and last entries (032), and
# the meta row (its region: `lacarte contrib export` reads it before any deploy) — never
# the sessions nor the cameras and buildings, which the next deploy loads (db/load.sh, the
# buildings whatever their digest) and settles (db/settle.sh).
#   db/restore.sh DUMP [DSN]       (without DSN: the PG* environment)
# DUMP: pg_dump -Fc of the database, whole or with -t (the nightly backup, the deploy's).
# As the tables' owner (on the server the deploy user, over the local socket), on a
# database where the postgis extension exists and nothing else (bootstrap.sh makes it so,
# before the first deploy): it refuses a database already migrated.
# How: the migrations up to the dump's own last one, the dump's rows (data only, the
# owner's triggers off while they load: each row was checked when it was written), then
# the migrations after it, as a deploy would. Owners and grants are the migrations' own,
# whatever role owned the dumped tables.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
dump="${1:?usage: db/restore.sh DUMP [DSN]}"
dsn="${2:-}"
[ -f "$dump" ] || { echo "no dump at $dump" >&2; exit 1; }
export PGOPTIONS="-c client_min_messages=warning"
psql=(psql -X -q -v ON_ERROR_STOP=1 ${dsn:+"$dsn"})

if [ "$("${psql[@]}" -At -c "SELECT to_regclass('schema_migrations') IS NOT NULL")" = t ]; then
  echo "refused: this database is not fresh (schema_migrations exists)" >&2
  exit 1
fi
# The dump's last migration: its schema_migrations rows (COPY text, one version a line).
version="$(pg_restore -a -t schema_migrations -f - "$dump" |
  awk '/^COPY /{on=1; next} /^\\\.$/{on=0} on{print $1}' | sort | tail -n 1)"
if [ -z "$version" ] || [ ! -f "$here/migrations/$version.sql" ]; then
  echo "refused: the dump's last migration (${version:-none}) is not one of db/migrations" >&2
  exit 1
fi
echo "dump at $version"
MIGRATE_UNTIL="$version" "$here/migrate.sh" ${dsn:+"$dsn"}

# Its rows: every table's but the cameras', buildings', sessions' and the migrations' list; the
# tables others point at first (accounts, then contributions), each table whole in one COPY.
# Only the tables the migrations made: a whole dump also holds what the deploys load beside
# them (cameras_prev, meta_prev, buildings_prev, one build back: db/load.sh), which the next
# deploy makes again.
list="$(mktemp)"
trap 'rm -f "$list"' EXIT
known="$("${psql[@]}" -At -c "SELECT string_agg(tablename, ' ') FROM pg_tables
  WHERE schemaname = 'public'")"
pg_restore -l "$dump" |
  awk -v known="$known" 'BEGIN { n = split(known, k, " "); for (i = 1; i <= n; i++) made[k[i]] = 1 }
       $4 == "TABLE" && $5 == "DATA" && $6 == "public" && ($7 in made) &&
       $7 !~ /^(buildings|cameras|sessions|schema_migrations|spatial_ref_sys)$/ {
         print ($7 == "accounts" ? 0 : $7 == "contributions" ? 1 : 2) "\t" $0 }' |
  sort -s -t "$(printf '\t')" -k1,1n | cut -f2- >"$list"
tables="$(awk '{print $7}' "$list")"
[ -n "$tables" ] || { echo "refused: the dump holds no rows to restore" >&2; exit 1; }
# A migration may seed a table (020: the site's settings): the dump's rows replace what the
# migrations wrote, in the same transaction (the database is fresh: nothing else is there).
{
  for t in $tables; do echo "ALTER TABLE public.$t DISABLE TRIGGER USER;"; done
  for t in $tables; do echo "DELETE FROM public.$t;"; done
  pg_restore -a -L "$list" -f - "$dump"
  for t in $tables; do echo "ALTER TABLE public.$t ENABLE TRIGGER USER;"; done
} | "${psql[@]}" -1 >/dev/null  # pg_restore's own set_config() answers a row
echo "restored: $(echo $tables)"
"$here/migrate.sh" ${dsn:+"$dsn"}
# Only the tables' rows were restored, not their sequences' positions: each serial column
# continues after its largest restored value (020: the journal's numbers; 028: the published
# changes' order and the lifecycle's events).
"${psql[@]}" -c "SELECT setval('admin_log_seq_seq', coalesce(max(seq), 0) + 1, false)
  FROM admin_log" >/dev/null
"${psql[@]}" -c "SELECT setval('contributions_published_seq',
  coalesce(max(published_seq), 0) + 1, false) FROM contributions" >/dev/null
"${psql[@]}" -c "SELECT setval('contribution_events_seq_seq', coalesce(max(seq), 0) + 1, false)
  FROM contribution_events" >/dev/null
"${psql[@]}" -c "SELECT setval('account_keys_seq_seq', coalesce(max(seq), 0) + 1, false)
  FROM account_keys" >/dev/null
"${psql[@]}" -c "SELECT setval('team_entries_seq', coalesce(max(seq), 0) + 1, false)
  FROM team_entries" >/dev/null
# The buildings were not restored: the next deploy must load them, whatever its digest.
"${psql[@]}" -c "UPDATE meta SET buildings_sha256 = NULL"

"${psql[@]}" -At -c "SELECT 'last migration: ' || max(version) FROM schema_migrations"
for t in accounts contributions osm_write osm_publications osm_nodes hidden_cameras \
  admin_log site_settings site_counters_hour site_counters site_counters_month \
  registre_reports contribution_events live_fields site_thresholds \
  suivi_dismissals suivi_marks suivi_looked account_keys team_entries meta; do
  "${psql[@]}" -At -c "SELECT '$t: ' || count(*) FROM $t"
done
# An access key that did not come back leaves its account open to its password alone: said, with
# whose it was as far as the journal tells (more keys added than removed since the last time all
# were forgotten; it goes back 12 months).
echo "$tables" | grep -qx account_keys ||
  echo "WARNING: this dump holds no access keys: every member of the team enters with the password" \
    "alone, whoever had a key must add one again (/revue, « réglages »)"
lost="$("${psql[@]}" -At -c "SELECT string_agg(a.pseudonym, ', ' ORDER BY a.pseudonym)
  FROM accounts a WHERE NOT EXISTS (SELECT FROM account_keys k WHERE k.account_id = a.id)
    AND (SELECT count(*) FILTER (WHERE l.action = 'key_add')
              > count(*) FILTER (WHERE l.action = 'key_remove')
         FROM admin_log l WHERE l.target_account = a.id
           AND l.seq > coalesce((SELECT max(f.seq) FROM admin_log f
             WHERE f.target_account = a.id AND f.action = 'keys_forget'), 0))")"
[ -z "$lost" ] || echo "WARNING: without the access key it had: $lost"
echo "next: the contributions export reads it; a deploy then loads the build and settles them"
