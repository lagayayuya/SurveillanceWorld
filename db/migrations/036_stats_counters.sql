-- The site's counters widened (2026-12-28, « statistiques »): beside `map`, `welcome` and
-- `signin` (021), and in the same three tables, so that their retention
-- (lacarte_retention(), 023), their backups and their grants cover them as they are:
-- - `phone`, `computer`: the map loads, by what loaded them;
-- - `from:…`: where the visit comes from: `from:direct`, `from:search`, `from:other`, or a
--   site of rules/stats.yaml's short list (the page chooses: an unlisted site's name never
--   leaves the device);
-- - `sheet`, `add`, `sent`: a camera's sheet opened, « + ajouter » pressed, an add sent,
--   each once per page load at most;
-- - `dep:…`: a département's panel opened, once per page load and département. Never a
--   commune.
-- Each is a total of its own: no row holds two of them, none an account, an address or a
-- device. The version before still writes and reads its three.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['site_counters_hour', 'site_counters', 'site_counters_month'] LOOP
        EXECUTE format(
            'ALTER TABLE %1$I DROP CONSTRAINT %2$I, ADD CONSTRAINT %2$I CHECK (counter ~ %3$L)',
            t, t || '_counter',
            '^(map|welcome|signin|phone|computer|sheet|add|sent|from:[a-z0-9.-]{1,40}'
            || '|dep:(0[1-9]|1[0-9]|2[AB1-9]|[3-8][0-9]|9[0-5]|97[12346]))$');
    END LOOP;
END $$;
