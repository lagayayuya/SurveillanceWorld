-- The site's counters widened (2026-12-28, « statistiques »), kept by the Paris day ONLY:
-- in site_counters and, folded, in site_counters_month. site_counters_hour is left as it
-- was (`map`, `welcome`, `signin`): an hour on any other counter would give back the hour
-- of its author's contribution, dated by the day alone (« le jour, jamais l'heure »,
-- DECISIONS 2026-10-16), in the base as in its backups.
-- - `phone`, `computer`: the map loads, by what loaded them;
-- - `from:…`: where the visit comes from: `from:direct`, `from:search`, `from:other`, or a
--   site of rules/stats.yaml's short list (the page chooses: an unlisted site's name never
--   leaves the device);
-- - `sheet`, `add`: a camera's sheet opened, « + ajouter » pressed, each once per page load
--   at most;
-- - `dep:…`: a département's panel opened, once per page load and département. Never a
--   commune.
-- Each is a total of its own: no row holds two of them, none an account, an address or a
-- device. An add sent is not counted: the screen reads the adds received in the
-- contributions. `signin` is written by the day from now on; the hours kept before fold into
-- their days as they did. The same retention (lacarte_retention(), 023) and backups cover
-- them. The version before still writes and reads its three.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['site_counters', 'site_counters_month'] LOOP
        EXECUTE format(
            'ALTER TABLE %1$I DROP CONSTRAINT %2$I, ADD CONSTRAINT %2$I CHECK (counter ~ %3$L)',
            t, t || '_counter',
            '^(map|welcome|signin|phone|computer|sheet|add|from:[a-z0-9.-]{1,40}'
            || '|dep:(0[1-9]|1[0-9]|2[AB1-9]|[3-8][0-9]|9[0-5]|97[12346]))$');
    END LOOP;
    -- The API adds to a day now, as to an hour (021); it still folds and deletes nothing.
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        GRANT INSERT ON site_counters TO preview_api;
        GRANT UPDATE (n) ON site_counters TO preview_api;
    END IF;
END $$;
