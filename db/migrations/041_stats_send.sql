-- One more of the page's counters: `send`, « envoyer » pressed without an account, once per
-- page load at most. By the Paris day only, as 036's: site_counters_hour is left as it was.
-- `from:assistant` (a visit an AI assistant sends) is a `from:` word 036 already takes. The
-- same retention and backups cover them; the version before writes and reads its own.
DO $$
DECLARE
    t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['site_counters', 'site_counters_month'] LOOP
        EXECUTE format(
            'ALTER TABLE %1$I DROP CONSTRAINT %2$I, ADD CONSTRAINT %2$I CHECK (counter ~ %3$L)',
            t, t || '_counter',
            '^(map|welcome|signin|phone|computer|sheet|add|send|from:[a-z0-9.-]{1,40}'
            || '|dep:(0[1-9]|1[0-9]|2[AB1-9]|[3-8][0-9]|9[0-5]|97[12346]))$');
    END LOOP;
END $$;
