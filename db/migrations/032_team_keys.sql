-- The team's access keys (2026-12-26): passkeys (WebAuthn) for /revue, and the last entries
-- of each member. Additive only, as 028: deploy/rollback.sh swaps the API back but not the
-- schema; the API before this migration reads nothing added here (tests/test_team_keys.py):
-- back on it, the password alone opens /revue again, keys or not.

-- What a key is checked with, and nothing of the hardware: the name is the person's own word.
-- `sign_count`: the authenticator's counter at its last use (0 for a synchronised passkey,
-- which has none). Days, never a time.
CREATE TABLE account_keys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    credential_id bytea NOT NULL UNIQUE CHECK (octet_length(credential_id) BETWEEN 1 AND 1023),
    public_key bytea NOT NULL,
    sign_count bigint NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
    added_on date NOT NULL DEFAULT current_date,
    used_on date,
    -- The order they were added in (a day holds several).
    seq bigint GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX account_keys_account ON account_keys (account_id);

-- « Dernières entrées »: one row per member, day, means (`how`) and outcome, with how many
-- times (`n`); `seq`, drawn again at each time, orders them. Neither an address, nor an hour,
-- nor the device: the key's name when a key was used (none once it is removed). `no_key`: the
-- right password, and no key after it (what a stolen password looks like). Kept 12
-- months, as the journal (lacarte.api.team_keys.entered deletes the older ones).
CREATE SEQUENCE team_entries_seq;
CREATE TABLE team_entries (
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    day date NOT NULL DEFAULT current_date,
    how text NOT NULL CHECK (how IN ('password', 'key', 'no_key')),
    ok boolean NOT NULL,
    key_id uuid REFERENCES account_keys ON DELETE SET NULL,
    n integer NOT NULL DEFAULT 1 CHECK (n > 0),
    seq bigint NOT NULL DEFAULT nextval('team_entries_seq')
);
ALTER SEQUENCE team_entries_seq OWNED BY team_entries.seq;
CREATE INDEX team_entries_account ON team_entries (account_id, seq DESC);
CREATE INDEX team_entries_key ON team_entries (key_id);

-- The journal gains the keys' gestures: added, removed, all forgotten from the server.
ALTER TABLE admin_log DROP CONSTRAINT admin_log_action;
ALTER TABLE admin_log ADD CONSTRAINT admin_log_action CHECK (action IN (
    'decide', 'undo', 'on_site', 'role', 'disable', 'enable', 'cut', 'reset', 'delete',
    'export_account', 'export_csv', 'suspend', 'hide', 'unhide', 'setting', 'signin_refused',
    'registre_accept', 'registre_refuse', 'publish', 'refuse', 'revert', 'restore',
    'sweep', 'settle', 'merge', 'name', 'limit', 'dismiss', 'threshold', 'reverse',
    'removal', 'key_add', 'key_remove', 'keys_forget'));

-- The API's role: it adds, uses and removes a key, and writes the entries.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        REVOKE ALL ON account_keys, team_entries FROM preview_api;
        GRANT SELECT, INSERT, DELETE ON account_keys TO preview_api;
        GRANT UPDATE (sign_count, used_on) ON account_keys TO preview_api;
        GRANT SELECT, INSERT, DELETE ON team_entries TO preview_api;
        GRANT UPDATE (n, seq) ON team_entries TO preview_api;
        GRANT USAGE ON SEQUENCE team_entries_seq TO preview_api;
    END IF;
END $$;
