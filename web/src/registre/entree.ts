// The register's host as the map's page imports it (main.ts): registre/hote.ts, in the map's own
// code. A build without the index (SITE_INDEX, index-flag.ts) replaces this module by an empty one
// (vite.config.ts registreEntry), so that none of the register's code is bundled; main.ts reads it
// only when SITE_INDEX is true.
export * from "./hote.ts";
