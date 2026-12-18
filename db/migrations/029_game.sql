-- Surveillance Go's game on the server (2026-12-17): points written at publish
-- (contributions.points, 028; their split, rarity step and commune in payload.game), pending
-- and counted computed on read from days, names checked and, perhaps a person's, held for
-- the team. Additive only, as 028: deploy/rollback.sh swaps the API back but not the
-- schema, and the API in production before 028 must still run on it
-- (tests/test_lifecycle_rehearsal.py); nothing here touches cameras, meta or buildings,
-- nor writes a status the build reads.

-- The team's « noms » switch: on (1), a name that may be a person's waits for the team;
-- off (0), it is published and only flagged (payload.name_alert). An integer as the
-- other thresholds; the team page's migration makes the same row (whichever runs first).
INSERT INTO site_thresholds (key, value) VALUES ('names_hold', 1) ON CONFLICT DO NOTHING;

-- A held name is a `name` row not in force, inside what 028 allows a name (published or
-- undone; the API before 028 fails on a pending row of a kind it does not know): received
-- undone, why `alert`, by no one (no gesture of anyone's: no event), `payload.held`. The
-- team keeps it (restored: published, the camera bears it) or refuses it (an undo event of
-- the team's; it stays undone). 028's receipt lets the API's role insert only pending or
-- published rows: the same function, with this one row more.
CREATE OR REPLACE FUNCTION contributions_receipt() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    owner boolean := pg_has_role(current_user,
                                 (SELECT relowner FROM pg_class WHERE oid = TG_RELID), 'MEMBER');
    held boolean := NEW.kind = 'name' AND NEW.status = 'undone'
        AND NEW.undone_why = 'alert' AND NEW.undone_by_id IS NULL
        AND coalesce(NEW.payload->>'held', '') = 'true';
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
    END IF;
    IF (NEW.status = 'published' OR held) AND NEW.published_on IS NULL THEN
        NEW.published_on := current_date;
        NEW.published_seq := nextval('contributions_published_seq');
    END IF;
    RETURN NEW;
END $$;

-- The game's reads: an account's rows that earn (its dashboard), and a camera's published
-- rows of a kind by day (a row's confirmation and contest, counted on read).
CREATE INDEX contributions_earning ON contributions (author_id, published_seq)
    WHERE points > 0;
CREATE INDEX contributions_camera_kind_published ON contributions (camera_id, kind, published_on)
    WHERE status = 'published';
CREATE INDEX contributions_removal_waiting ON contributions (camera_id)
    WHERE status = 'pending' AND kind = 'verify' AND answer = 'not_found';

-- The API's role: a pseudonym changed by its owner (« réglages »: the history reads the
-- account, so a signed camera shows the new one at once).
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        GRANT UPDATE (pseudonym) ON accounts TO preview_api;
    END IF;
END $$;
