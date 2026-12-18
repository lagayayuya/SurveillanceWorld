-- Surveillance Go's game on the server (2026-12-17): points written at publish
-- (contributions.points, 028; their split, rarity step and commune in payload.game), pending
-- and counted computed on read from days, names checked and, perhaps a person's, held for
-- the team. Additive only, as 028: deploy/rollback.sh swaps the API back but not the
-- schema, and the API in production before 028 must still run on it
-- (tests/test_lifecycle_rehearsal.py); nothing here touches cameras, meta or buildings,
-- nor writes a status the build reads.
--
-- A held name is not a contribution: 028 lets a `name` row be published or undone only
-- (the API before 028 fails on a pending row of a kind it does not know). It waits here
-- until the team accepts it — a published `name` row is then written with this uuid, its
-- author's — or refuses it. Only days, never a time of day.
CREATE TABLE name_holds (
    uuid uuid PRIMARY KEY,                     -- the name's contribution once accepted
    camera_id text NOT NULL,
    author_id uuid REFERENCES accounts ON DELETE SET NULL,
    name text NOT NULL CONSTRAINT name_holds_name CHECK (char_length(name) BETWEEN 1 AND 120),
    origin text NOT NULL CONSTRAINT name_holds_origin CHECK (origin IN ('add', 'rename')),
    body_sha256 text,                          -- a rename's send: the same uuid, the same body
    received_on date NOT NULL DEFAULT current_date,
    decision text CONSTRAINT name_holds_decision CHECK (decision IN ('accepted', 'refused')),
    decided_on date,
    decided_by_id uuid REFERENCES accounts ON DELETE SET NULL,
    CONSTRAINT name_holds_decided CHECK ((decision IS NULL) = (decided_on IS NULL))
);
CREATE INDEX name_holds_waiting ON name_holds (camera_id) WHERE decision IS NULL;
CREATE INDEX name_holds_author ON name_holds (author_id);

-- The team's « noms » switch: on (1), a name that may be a person's waits for the team;
-- off (0), it is published and only flagged (payload.name_alert). An integer as the
-- other thresholds (028's table, unknown to the API before 028: nothing to ignore).
INSERT INTO site_thresholds (key, value) VALUES ('names_held', 1);
ALTER TABLE site_thresholds ADD CONSTRAINT site_thresholds_switch
    CHECK (key <> 'names_held' OR value IN (0, 1));

-- The game's reads: an account's rows that earn (its dashboard), and a camera's published
-- rows by day (a row's confirmation and contest, counted on read).
CREATE INDEX contributions_earning ON contributions (author_id, published_seq)
    WHERE points > 0;
CREATE INDEX contributions_published_on ON contributions (camera_id, published_on)
    WHERE status = 'published';

-- The API's role: a pseudonym changed by its owner (« réglages »: the history reads the
-- account, so a signed camera shows the new one at once), the held names written and
-- decided (never deleted: an account's deletion leaves them without author, as its
-- contributions).
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        GRANT UPDATE (pseudonym) ON accounts TO preview_api;
        REVOKE ALL ON name_holds FROM preview_api;
        GRANT SELECT, INSERT ON name_holds TO preview_api;
        GRANT UPDATE (decision, decided_on, decided_by_id) ON name_holds TO preview_api;
    END IF;
END $$;
