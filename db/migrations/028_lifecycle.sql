-- Surveillance Go's lifecycle (2026-12-17): an add or a change is published at once, a
-- deletion stays a request, and the team (or the author) undoes any change afterwards, the
-- undo staying in the camera's history. Additive only: deploy/rollback.sh swaps the API
-- back but not the schema, so the API in production before this migration must still run
-- on it (tests/test_lifecycle_rehearsal.py), and nothing here touches cameras, meta or
-- buildings.
--
-- Two statuses join the review's: `published` (visible at once, unreviewed) and `undone`
-- (cancelled after the fact). Neither is exported to the build (db/export_contributions.sql
-- reads validated, applied and superseded only), so `lacarte contrib check-fresh` and the
-- deploy's guard see nothing new; neither ever leaves for OpenStreetMap
-- (lacarte.api.publish.selection: published_on IS NULL). The legacy statuses keep their
-- meaning and their paths: the old review queue's pending rows stay pending until the team
-- publishes or rejects them.
--
-- One kind joins: `name` (a camera's name, its text in `answer`), only ever published or
-- undone — never pending, never a review's status: the API in production before this
-- migration fails on a pending row of a kind it does not know (its review queue orders a
-- camera's pieces by kind), and the build never reads a name. A deletion request is not a
-- kind of its own for the same reason: a `verify` `not_found` (« toujours là ? non »),
-- pending, the explicit request marked in its payload (`request`: `remove`).
--
-- Only days, never a time of day (DECISIONS 2026-10-16): the day received, the day
-- published, the day undone.

ALTER TABLE contributions
    DROP CONSTRAINT contributions_status,
    DROP CONSTRAINT contributions_kind,
    DROP CONSTRAINT contributions_answer;

-- Existing rows keep NULL where a day was never recorded: received_on gets its default
-- after the column exists (ADD COLUMN ... DEFAULT would date every old row today).
ALTER TABLE contributions
    ADD COLUMN received_on date,               -- the server's day (`day`: the phone's)
    ADD COLUMN published_on date,              -- first published: the trigger's, then fixed
    ADD COLUMN published_seq bigint,           -- the living layer's order, likewise
    ADD COLUMN undone_on date,
    ADD COLUMN undone_by_id uuid REFERENCES accounts ON DELETE SET NULL,
    ADD COLUMN undone_why text,
    ADD COLUMN prior jsonb,                    -- the effective value this change replaced
    ADD COLUMN points integer;                 -- its worth (the game); NULL: a legacy row
ALTER TABLE contributions ALTER COLUMN received_on SET DEFAULT current_date;

ALTER TABLE contributions
    ADD CONSTRAINT contributions_status CHECK (status IN (
        'pending', 'validated', 'rejected', 'applied', 'superseded', 'conflict', 'withdrawn',
        'published', 'undone')),
    ADD CONSTRAINT contributions_kind CHECK (kind IN (
        'verify', 'move', 'agree', 'disagree', 'shape', 'direction', 'operator', 'add',
        'height', 'tilt', 'name')),
    -- 025's, with a name's text (the API checks it further).
    ADD CONSTRAINT contributions_answer CHECK (CASE kind
        WHEN 'verify' THEN answer IS NOT NULL AND answer IN ('present', 'not_found', 'unsure')
        WHEN 'shape' THEN answer IS NOT NULL
            AND answer IN ('dome', 'bullet', 'ptz', 'multi', 'multidome', 'unknown')
        WHEN 'direction' THEN (answer IS NULL AND direction_deg IS NOT NULL)
            OR (answer IS NOT NULL AND answer = 'not_visible' AND direction_deg IS NULL)
        WHEN 'operator' THEN answer IS NOT NULL
            AND answer IN ('public', 'business', 'household', 'unknown')
        WHEN 'height' THEN answer IS NOT NULL
            AND answer IN ('ground', 'first', 'upper', 'unknown')
        WHEN 'tilt' THEN answer IS NOT NULL
            AND answer IN ('horizon', 'slight', 'steep', 'unknown')
        WHEN 'name' THEN answer IS NOT NULL AND char_length(answer) BETWEEN 1 AND 120
        ELSE answer IS NULL END),
    -- A name is published or undone, nothing else (above).
    ADD CONSTRAINT contributions_name CHECK (kind <> 'name' OR status IN ('published', 'undone')),
    -- Published once: its day and its number, together; a published or undone row has them.
    ADD CONSTRAINT contributions_published CHECK (
        (published_on IS NULL) = (published_seq IS NULL)
        AND (status NOT IN ('published', 'undone') OR published_on IS NOT NULL)),
    -- Undone: its day and why, exactly while undone (who: the account, NULL once deleted).
    ADD CONSTRAINT contributions_undone CHECK (
        (status = 'undone') = (undone_on IS NOT NULL)
        AND (status = 'undone') = (undone_why IS NOT NULL)
        AND (undone_by_id IS NULL OR status = 'undone')),
    ADD CONSTRAINT contributions_undone_why CHECK (
        undone_why IS NULL OR undone_why IN ('author', 'team', 'account_sweep', 'alert'));

CREATE SEQUENCE contributions_published_seq AS bigint;
CREATE INDEX contributions_published ON contributions (camera_id, published_seq)
    WHERE published_seq IS NOT NULL;
CREATE INDEX contributions_received ON contributions (author_id, received_on);

-- On insert, for the API's role (its INSERT grant is the whole table's): received pending
-- or published, the day the server's, nothing published or undone written by hand. For
-- every role: a row inserted published gets its day and number here.
CREATE FUNCTION contributions_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owner boolean := pg_has_role(current_user,
                                 (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER');
BEGIN
    IF NOT owner THEN
        IF NEW.status NOT IN ('pending', 'published') THEN
            RAISE EXCEPTION 'a contribution is received pending or published'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
        NEW.received_on := current_date;
        NEW.published_on := NULL;
        NEW.published_seq := NULL;
    END IF;
    IF NEW.status = 'published' AND NEW.published_on IS NULL THEN
        NEW.published_on := current_date;
        NEW.published_seq := nextval('contributions_published_seq');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER contributions_receipt BEFORE INSERT ON contributions
    FOR EACH ROW EXECUTE FUNCTION contributions_receipt();

-- The guard (005, 008, 011, 014) with the lifecycle's transitions. For the API's role:
-- pending -> published (the team: a decider who reviews), published -> undone (its author,
-- or a reviewer, with the day and why), undone -> published (the undo cleared); once
-- published a row stays published or undone; published_on and published_seq never change
-- once written. Every rule of 014 stays (the deploy's statuses, the withdrawal, the
-- decisions' numbers).
CREATE OR REPLACE FUNCTION contributions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owner boolean := pg_has_role(current_user,
                                 (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER');
    -- Only names went away (an account deleted): nothing was decided.
    forgotten boolean := NEW.status IS NOT DISTINCT FROM OLD.status
        AND NEW.decided_on IS NOT DISTINCT FROM OLD.decided_on
        AND (NEW.decided_by_id IS NULL OR NEW.decided_by_id IS NOT DISTINCT FROM OLD.decided_by_id)
        AND (NEW.author_id IS NULL OR NEW.author_id IS NOT DISTINCT FROM OLD.author_id);
    reviews boolean;
BEGIN
    IF NEW.status IS DISTINCT FROM OLD.status
       AND NEW.status IN ('applied', 'superseded', 'conflict') AND NOT owner THEN
        RAISE EXCEPTION 'status % is written by the deploy only', NEW.status
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD.status = 'withdrawn' AND NOT owner AND NOT forgotten
       AND (NEW.status, NEW.decided_by_id, NEW.decided_on)
           IS DISTINCT FROM (OLD.status, OLD.decided_by_id, OLD.decided_on) THEN
        RAISE EXCEPTION 'a withdrawn contribution does not change'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.status = 'withdrawn' AND OLD.status IS DISTINCT FROM 'withdrawn' THEN
        IF OLD.status <> 'pending' THEN
            RAISE EXCEPTION 'only a pending contribution is withdrawn'
                USING ERRCODE = 'check_violation';
        END IF;
        IF NEW.decided_by_id IS NULL OR NEW.decided_by_id IS DISTINCT FROM OLD.author_id
           OR NEW.decided_on IS NULL THEN
            RAISE EXCEPTION 'a contribution is withdrawn by its author only'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;
    -- 028: published once, its day and number are fixed (the OSM guard reads the day).
    IF OLD.published_on IS NOT NULL AND NOT owner
       AND (NEW.published_on, NEW.published_seq)
           IS DISTINCT FROM (OLD.published_on, OLD.published_seq) THEN
        RAISE EXCEPTION 'published_on and published_seq do not change'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT owner AND OLD.published_on IS NOT NULL
       AND NEW.status NOT IN ('published', 'undone') THEN
        RAISE EXCEPTION 'a published contribution is only undone or published again'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT owner AND NEW.status IS DISTINCT FROM OLD.status THEN
        IF NEW.status = 'published' THEN
            IF OLD.status = 'pending' THEN
                SELECT role IN ('reviewer', 'admin') INTO reviews FROM accounts
                WHERE id = NEW.decided_by_id;
                IF NOT coalesce(reviews, false) OR NEW.decided_on IS NULL THEN
                    RAISE EXCEPTION 'a pending contribution is published by the team only'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            ELSIF OLD.status = 'undone' THEN
                IF NEW.undone_on IS NOT NULL OR NEW.undone_by_id IS NOT NULL
                   OR NEW.undone_why IS NOT NULL THEN
                    RAISE EXCEPTION 'a contribution published again forgets its undo'
                        USING ERRCODE = 'check_violation';
                END IF;
            ELSE
                RAISE EXCEPTION 'only a pending or undone contribution is published'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
        ELSIF NEW.status = 'undone' THEN
            IF OLD.status <> 'published' THEN
                RAISE EXCEPTION 'only a published contribution is undone'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            IF NEW.undone_by_id IS NULL OR NEW.undone_on IS NULL OR NEW.undone_why IS NULL THEN
                RAISE EXCEPTION 'an undo says who, when and why'
                    USING ERRCODE = 'check_violation';
            END IF;
            IF NEW.undone_why = 'author' THEN
                IF NEW.undone_by_id IS DISTINCT FROM OLD.author_id THEN
                    RAISE EXCEPTION 'an undo by its author is its author''s'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            ELSE
                SELECT role IN ('reviewer', 'admin') INTO reviews FROM accounts
                WHERE id = NEW.undone_by_id;
                IF NOT coalesce(reviews, false) THEN
                    RAISE EXCEPTION 'an undo by the team is a reviewer''s'
                        USING ERRCODE = 'insufficient_privilege';
                END IF;
            END IF;
        ELSIF OLD.status = 'undone' THEN
            RAISE EXCEPTION 'an undone contribution is only published again'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
    END IF;
    -- An undo is written with its status; only its account may go (deleted, 014's SET NULL).
    IF NOT owner AND NEW.status IS NOT DISTINCT FROM OLD.status
       AND ((NEW.undone_on, NEW.undone_why) IS DISTINCT FROM (OLD.undone_on, OLD.undone_why)
            OR (NEW.undone_by_id IS NOT NULL
                AND NEW.undone_by_id IS DISTINCT FROM OLD.undone_by_id)) THEN
        RAISE EXCEPTION 'an undo is written with its status'
            USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW.status = 'published' AND NEW.published_on IS NULL THEN
        NEW.published_on := current_date;
        NEW.published_seq := nextval('contributions_published_seq');
    END IF;
    -- A decision is numbered when its status or day changes, or when another reviewer
    -- takes it again; not when the deploy (owner) sets validated back on an applied or
    -- superseded row (011), nor when a name is filled in or forgotten.
    IF NEW.status IN ('validated', 'rejected') AND NEW.decided_on IS NOT NULL
       AND NOT (owner AND NEW.status = 'validated'
                AND OLD.status IN ('applied', 'superseded')
                AND NEW.decided_on IS NOT DISTINCT FROM OLD.decided_on
                AND NEW.decided_by_id IS NOT DISTINCT FROM OLD.decided_by_id)
       AND (NEW.status IS DISTINCT FROM OLD.status
            OR NEW.decided_on IS DISTINCT FROM OLD.decided_on
            OR (NEW.decided_by_id IS DISTINCT FROM OLD.decided_by_id
                AND NEW.decided_by_id IS NOT NULL AND OLD.decided_by_id IS NOT NULL)) THEN
        NEW.decision_seq := (SELECT coalesce(max(decision_seq), 0) + 1 FROM contributions
                             WHERE camera_id = NEW.camera_id);
    END IF;
    RETURN NEW;
END $$;

-- Every undo and every « rétablir », in order: the row keeps only its current undo, the
-- camera's history keeps them all (an undo is an entry of its own, never a deletion of the
-- entry it undoes). The day only; `by_team` tells the team's from the author's.
CREATE TABLE contribution_events (
    seq bigserial PRIMARY KEY,
    uuid uuid NOT NULL REFERENCES contributions ON DELETE CASCADE,
    day date NOT NULL DEFAULT current_date,
    action text NOT NULL CONSTRAINT contribution_events_action
        CHECK (action IN ('undo', 'restore')),
    by_team boolean NOT NULL,
    why text CONSTRAINT contribution_events_why
        CHECK (why IS NULL OR why IN ('author', 'team', 'account_sweep', 'alert')),
    CONSTRAINT contribution_events_undo_why CHECK ((action = 'undo') = (why IS NOT NULL))
);
CREATE INDEX contribution_events_uuid ON contribution_events (uuid);

-- The living layer's field: for a camera whose drawn field differs from the tiles' (added,
-- moved, reshaped, re-aimed, its height or tilt changed), the bands its effective state
-- gives, computed when a change is published, undone or published again (never on read).
-- No row: the tiles' field.
CREATE TABLE live_fields (
    camera_id text PRIMARY KEY,
    bands jsonb NOT NULL,
    changed_on date NOT NULL DEFAULT current_date
);

-- The team's integer thresholds (the switches stay in site_settings): the brake on young
-- accounts and the alerts' thresholds, read by the API, changed from the team's page.
CREATE TABLE site_thresholds (
    key text PRIMARY KEY,
    value integer NOT NULL CONSTRAINT site_thresholds_value CHECK (value >= 0),
    changed_on date
);
INSERT INTO site_thresholds (key, value) VALUES
    ('brake_per_day', 50),          -- « frein »: an account under 7 days, changes a day
    ('burst_per_day', 20),          -- « rafale »: the alert on a young account
    ('disagreement_changes', 3),    -- « désaccord »: one information changed so often in 7 days
    ('duplicate_m', 5);             -- « doublon »: two cameras this close

-- Accounts: the day created (NULL: before this migration, an old account), the team's own
-- daily cap on one account, and the public profile's switch (every existing account
-- private).
ALTER TABLE accounts
    ADD COLUMN created_on date,
    ADD COLUMN daily_limit integer CONSTRAINT accounts_daily_limit
        CHECK (daily_limit IS NULL OR daily_limit >= 0),
    ADD COLUMN public boolean NOT NULL DEFAULT false;
ALTER TABLE accounts ALTER COLUMN created_on SET DEFAULT current_date;

-- The journal (020, 026) gains the team's lifecycle actions: a pending row published or
-- refused, a change undone or published again.
ALTER TABLE admin_log DROP CONSTRAINT admin_log_action;
ALTER TABLE admin_log ADD CONSTRAINT admin_log_action CHECK (action IN (
    'decide', 'undo', 'on_site', 'role', 'disable', 'enable', 'cut', 'reset', 'delete',
    'export_account', 'export_csv', 'suspend', 'hide', 'unhide', 'setting', 'signin_refused',
    'registre_accept', 'registre_refuse', 'publish', 'refuse', 'revert', 'restore'));

-- The API's role: it writes an undo (its three columns; the status it already has), draws
-- the published numbers through the trigger, sets an account's public switch and daily
-- cap, reads and changes the thresholds (never adds nor removes one), keeps the living
-- layer's fields, and writes the events (never changes nor deletes one).
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        GRANT UPDATE (undone_on, undone_by_id, undone_why) ON contributions TO preview_api;
        GRANT USAGE ON SEQUENCE contributions_published_seq TO preview_api;
        GRANT UPDATE (public, daily_limit) ON accounts TO preview_api;
        REVOKE ALL ON site_thresholds FROM preview_api;
        GRANT SELECT ON site_thresholds TO preview_api;
        GRANT UPDATE (value, changed_on) ON site_thresholds TO preview_api;
        REVOKE ALL ON live_fields FROM preview_api;
        GRANT SELECT, INSERT, UPDATE, DELETE ON live_fields TO preview_api;
        REVOKE ALL ON contribution_events FROM preview_api;
        GRANT SELECT, INSERT ON contribution_events TO preview_api;
        GRANT USAGE ON SEQUENCE contribution_events_seq_seq TO preview_api;
    END IF;
END $$;
