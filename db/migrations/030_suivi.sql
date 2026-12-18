-- The « suivi », Surveillance Go's team page (2026-12-17): what the team needs to watch a
-- site where nothing is reviewed before it shows (lacarte.api.suivi). Additive only, as 028:
-- deploy/rollback.sh swaps the API back but not the schema; the API in production before
-- 028 reads nothing added here (tests/test_lifecycle_rehearsal.py), and nothing here
-- touches cameras, meta or buildings.
--
-- Its alerts are computed on read from the thresholds (site_thresholds, 028); « c'est
-- normal » dismisses one. Only days, never a time of day (DECISIONS 2026-10-16).

-- A dismissed alert: its type, its subject (an account's id for a burst, `camera:line` for a
-- disagreement, the two cameras' ids `a|b` for a duplicate, a contribution's uuid for a
-- name) and the alert's own day (the burst's day, the latest disputed change's, the newer
-- add's, the name's: never the day of the click). An alert is hidden while a dismissal of its
-- type and subject has a day on or after its own: the same alert does not come back, a new
-- burst (another day) or a new change does.
CREATE TABLE suivi_dismissals (
    alert text NOT NULL CONSTRAINT suivi_dismissals_alert
        CHECK (alert IN ('burst', 'disagreement', 'duplicate', 'name')),
    subject text NOT NULL CONSTRAINT suivi_dismissals_subject
        CHECK (char_length(subject) BETWEEN 1 AND 80),
    day date NOT NULL,
    dismissed_on date NOT NULL DEFAULT current_date,
    PRIMARY KEY (alert, subject, day)
);

-- « Noms : retenir ce qui ressemble à un nom de personne » (0 or 1, on by default; the
-- game's module reads the same key) — another lot may create it too.
INSERT INTO site_thresholds (key, value) VALUES ('names_hold', 1) ON CONFLICT DO NOTHING;

-- « L'e-mail du matin »: a switch kept with the site's (off). Sending it needs a mail relay
-- the server does not have: the digest is a route of the API; nothing is sent.
ALTER TABLE site_settings
    DROP CONSTRAINT site_settings_key,
    ADD CONSTRAINT site_settings_key CHECK (key IN ('contributions_open', 'signups_open',
        'osm_sync', 'osm_write_live', 'morning_mail'));
INSERT INTO site_settings (key, value) VALUES ('morning_mail', false) ON CONFLICT DO NOTHING;

-- The journal (020, 026, 028) gains the suivi's gestures: an account's changes swept, a
-- disagreement settled, two duplicates merged, a name refused or kept, a daily limit, an
-- alert dismissed, a threshold changed, a gesture reversed from the journal.
ALTER TABLE admin_log DROP CONSTRAINT admin_log_action;
ALTER TABLE admin_log ADD CONSTRAINT admin_log_action CHECK (action IN (
    'decide', 'undo', 'on_site', 'role', 'disable', 'enable', 'cut', 'reset', 'delete',
    'export_account', 'export_csv', 'suspend', 'hide', 'unhide', 'setting', 'signin_refused',
    'registre_accept', 'registre_refuse', 'publish', 'refuse', 'revert', 'restore',
    'sweep', 'settle', 'merge', 'name', 'limit', 'dismiss', 'threshold', 'reverse'));

-- The reads of the suivi (header, « à regarder », journal) over the last days: by the day a
-- change was received (the phone's for the rows before 028), and the published rows by day.
CREATE INDEX contributions_seen_on ON contributions ((coalesce(received_on, day)));
CREATE INDEX contributions_published_on ON contributions (published_on)
    WHERE status = 'published';

-- The API's role: it reads and writes the dismissals (a dismissal reversed from the journal
-- is deleted); the thresholds, the settings, the accounts' cap and the journal it already
-- may write (020, 028).
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        REVOKE ALL ON suivi_dismissals FROM preview_api;
        GRANT SELECT, INSERT, DELETE ON suivi_dismissals TO preview_api;
    END IF;
END $$;
