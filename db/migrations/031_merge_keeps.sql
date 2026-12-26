-- The team's page, second version (2026-12-26): a merge keeps what was surveyed, a team
-- member finds what came since her last visit, a deletion request is « removed » or
-- « kept ». Additive only, as 028: deploy/rollback.sh swaps the API back but not the schema;
-- the API before this migration reads nothing added here and still writes what it wrote
-- (tests/test_lifecycle_rehearsal.py). Nothing here touches cameras, meta or buildings.

-- A merge of two duplicates takes to the camera kept the lines it lacks: a copy of the row
-- that says them, on that camera, the copied row undone. `merged_from`: that row, always
-- the one its author sent (a copy copied again points at the first). One information, one
-- place: of a row and its copies, one at most is published (lacarte.api.merging).
ALTER TABLE contributions ADD COLUMN merged_from uuid REFERENCES contributions ON DELETE CASCADE;
ALTER TABLE contributions ADD CONSTRAINT contributions_merged CHECK (merged_from IS NULL
    OR (kind IN ('shape', 'direction', 'operator', 'height', 'tilt')
        AND status IN ('published', 'undone') AND merged_from <> uuid));
CREATE INDEX contributions_merged_from ON contributions (merged_from)
    WHERE merged_from IS NOT NULL;
-- Held to it here, whatever the code does: published twice, it would be read on two cameras
-- and pay twice. No row in place has a copy: each is alone under its own number. (The API
-- before this migration, back after a merge, is refused when it reverses one: see
-- deploy/rollback.sh.)
CREATE UNIQUE INDEX contributions_one_place ON contributions ((coalesce(merged_from, uuid)))
    WHERE status = 'published';

-- Why a row is undone gains `merge`: its camera was the other one. A verdict on nothing it
-- says (its information may be read on the camera kept), a written name included
-- (lacarte.api.written). Nor is the merge undone one on what it publishes again: that event
-- says `merge` too, the only « rétablir » with a reason.
ALTER TABLE contributions DROP CONSTRAINT contributions_undone_why;
ALTER TABLE contributions ADD CONSTRAINT contributions_undone_why CHECK (undone_why IS NULL
    OR undone_why IN ('author', 'team', 'account_sweep', 'alert', 'merge'));
ALTER TABLE contribution_events DROP CONSTRAINT contribution_events_why;
ALTER TABLE contribution_events ADD CONSTRAINT contribution_events_why CHECK (why IS NULL
    OR why IN ('author', 'team', 'account_sweep', 'alert', 'merge'));
ALTER TABLE contribution_events DROP CONSTRAINT contribution_events_undo_why;
ALTER TABLE contribution_events ADD CONSTRAINT contribution_events_undo_why
    CHECK ((action = 'undo') = (why IS NOT NULL) OR (action = 'restore' AND why = 'merge'));

-- A copy has its row's author, or none when the account is gone since.
CREATE OR REPLACE FUNCTION contributions_author_required() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.author_id IS NULL AND NEW.merged_from IS NULL THEN
        RAISE EXCEPTION 'a contribution has an author' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;

-- 029's receipt, with one row more for the API's role: a copy. It says what its row says —
-- author, answer, on site, days, never more points — and its row is undone; its number alone
-- is new (it applies after what the kept camera had).
CREATE OR REPLACE FUNCTION contributions_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owner boolean := pg_has_role(current_user,
                                 (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER');
    held boolean := NEW.kind = 'name' AND NEW.status = 'undone'
        AND NEW.undone_why = 'alert' AND NEW.undone_by_id IS NULL
        AND coalesce(NEW.payload->>'held', '') = 'true';
    source contributions%ROWTYPE;
BEGIN
    IF NOT owner THEN
        IF NEW.status NOT IN ('pending', 'published') AND NOT held THEN
            RAISE EXCEPTION 'a contribution is received pending or published'
                USING ERRCODE = 'insufficient_privilege';
        END IF;
        NEW.received_on := current_date;
        NEW.published_on := NULL;
        NEW.published_seq := NULL;
        IF held THEN
            NEW.undone_on := current_date;
        END IF;
        IF NEW.merged_from IS NOT NULL THEN
            SELECT * INTO source FROM contributions WHERE uuid = NEW.merged_from;
            IF NOT FOUND OR source.status <> 'undone' OR source.merged_from IS NOT NULL
               OR (source.kind, source.author_id, source.day, source.on_site, source.answer,
                   source.direction_deg, source.operator_name, source.dome_count)
                  IS DISTINCT FROM (NEW.kind, NEW.author_id, NEW.day, NEW.on_site, NEW.answer,
                   NEW.direction_deg, NEW.operator_name, NEW.dome_count)
               OR coalesce(NEW.points, 0) > coalesce(source.points, 0) THEN
                RAISE EXCEPTION 'a merged contribution says what the undone one says'
                    USING ERRCODE = 'insufficient_privilege';
            END IF;
            NEW.received_on := source.received_on;
            NEW.published_on := source.published_on;
        END IF;
    END IF;
    IF (NEW.status = 'published' OR held) AND NEW.published_seq IS NULL THEN
        NEW.published_on := coalesce(NEW.published_on, current_date);
        NEW.published_seq := nextval('contributions_published_seq');
    END IF;
    RETURN NEW;
END $$;

-- « Depuis votre passage »: where each member of the team has got to, in numbers, never a
-- time (DECISIONS 2026-10-16): everything up to these is seen — the changes' published
-- number, the journal's. Above them, what she opened one by one, and the last number she saw
-- of it: a line of « changements » (its author, or none; a camera and a day), or one of the
-- team's (« t » and a number). The author is an account, not a text: deleted, its lines go
-- with it, and nothing left here, nor in a dump, tells whose its changes were.
CREATE TABLE suivi_marks (
    account_id uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
    published bigint NOT NULL CHECK (published >= 0),
    gesture bigint NOT NULL CHECK (gesture >= 0)
);
CREATE TABLE suivi_looked (
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    author_id uuid REFERENCES accounts ON DELETE CASCADE,
    line text NOT NULL CHECK (line ~ '^(t[0-9]+|[a-z][0-9a-f]+:[0-9]{4}-[0-9]{2}-[0-9]{2})$'),
    published bigint NOT NULL
);
CREATE UNIQUE INDEX suivi_looked_once ON suivi_looked
    (account_id, (coalesce(author_id, '00000000-0000-0000-0000-000000000000')), line);
CREATE INDEX suivi_looked_author ON suivi_looked (author_id) WHERE author_id IS NOT NULL;

-- The page's list of changes, the newest first, one line per author, camera and day.
CREATE INDEX contributions_by_line ON contributions
    ((coalesce(received_on, day)) DESC, camera_id, author_id);

-- The journal (020, 026, 028, 030) gains one line for a deletion request decided: `removal`,
-- `remove` or `keep` (before: a `publish` or a `refuse` per signal, still read).
ALTER TABLE admin_log DROP CONSTRAINT admin_log_action;
ALTER TABLE admin_log ADD CONSTRAINT admin_log_action CHECK (action IN (
    'decide', 'undo', 'on_site', 'role', 'disable', 'enable', 'cut', 'reset', 'delete',
    'export_account', 'export_csv', 'suspend', 'hide', 'unhide', 'setting', 'signin_refused',
    'registre_accept', 'registre_refuse', 'publish', 'refuse', 'revert', 'restore',
    'sweep', 'settle', 'merge', 'name', 'limit', 'dismiss', 'threshold', 'reverse',
    'removal'));

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        REVOKE ALL ON suivi_marks, suivi_looked FROM preview_api;
        GRANT SELECT, INSERT, UPDATE ON suivi_marks TO preview_api;
        GRANT SELECT, INSERT, UPDATE, DELETE ON suivi_looked TO preview_api;
    END IF;
END $$;
