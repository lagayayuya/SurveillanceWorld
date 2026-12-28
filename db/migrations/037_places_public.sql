-- The day an account chose « public » with, beside the choice, the sentence that says a public
-- profile shows where its cameras stand (2026-12-28). Empty for every account before: their
-- profile says how many, never where. Additive only, as 028: deploy/rollback.sh swaps the API
-- back but not the schema, and the API before this migration writes `public` alone.
ALTER TABLE accounts ADD COLUMN places_public_on date;

-- The day leaves with « public », whoever writes the account: the API before this migration,
-- made private then public on it, sets none, and the places stay hidden. A trigger, not a
-- check, which would refuse that API's « private ».
CREATE FUNCTION accounts_places_private() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    NEW.places_public_on := NULL;
    RETURN NEW;
END $$;
CREATE TRIGGER accounts_places_private BEFORE INSERT OR UPDATE ON accounts
    FOR EACH ROW WHEN (NOT NEW.public AND NEW.places_public_on IS NOT NULL)
    EXECUTE FUNCTION accounts_places_private();

-- The API's role: the settings write it.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        GRANT UPDATE (places_public_on) ON accounts TO preview_api;
    END IF;
END $$;
