-- Every named street of the region, for GET /api/search (lacarte.api.areas): an address typed on
-- the first screen found nothing unless a camera of the build stood in its street.
--
-- One row per street, written by `lacarte-jeu tables` (lacarte_jeu.streets: jeu/streets.tsv.gz,
-- from the build's own OpenStreetMap extract) and loaded at the deploy (db/load_streets.sh: a new
-- table filled, indexed, then swapped in). Empty until then: the search finds the streets of the
-- build's cameras, as before. The table's comment is the digest of the file it was loaded from.
CREATE TABLE streets (
    name text NOT NULL,                 -- as OpenStreetMap writes it
    words text NOT NULL,                -- folded as the search folds what is typed
    insee text NOT NULL,                -- its commune or municipal arrondissement
    x integer NOT NULL,                 -- its point nearest to its middle, Lambert-93 metres
    y integer NOT NULL,
    metres integer NOT NULL,            -- its length
    terms tsvector GENERATED ALWAYS AS (to_tsvector('simple', words)) STORED
);
CREATE INDEX streets_insee ON streets (insee, words);
CREATE INDEX streets_terms ON streets USING gin (terms);

-- The API reads it, never writes it.
DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'preview_api') THEN
        REVOKE ALL ON streets FROM preview_api;
        GRANT SELECT ON streets TO preview_api;
    END IF;
END $$;
