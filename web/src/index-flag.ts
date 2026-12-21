// The index — the register under /registre/, its drones and its graph — built into the site or
// left out: one setting, SITE_INDEX (deploy/deploy.sh gives the build VITE_SITE_INDEX). `on` builds
// it in; anything else, or nothing, leaves it out: the public value. vite.config.ts reads it once
// and writes it into the code as the constant __SITE_INDEX__; this module is the only one that
// reads that constant. Every surface of the map and of /revue that shows the index reads
// SITE_INDEX, and the index's code is asked only through the loaders below (the map's register
// host aside, registre/entree.ts, emptied by the bundler without it): with the setting off
// the bundler sees `false ? import(…) : null` here and drops the import, so that an off build
// emits none of the register's chunks (its frame, its pages, its drones, its graph), and nothing
// on the map's page links to it, fetches its files or opens its paths.
// Outside a build (node's tests) the constant is not defined: off, unless a test defines
// globalThis.__SITE_INDEX__ before it imports the code (tests/index-flag.test.ts).
declare const __SITE_INDEX__: boolean | undefined;

export const SITE_INDEX: boolean = typeof __SITE_INDEX__ === "boolean" && __SITE_INDEX__;

// The register over the map (registre/hote.ts: its door, its paths, its frame) is no loader: the
// map's page imports it statically through registre/entree.ts, which a build without the index
// replaces by an empty module (vite.config.ts), and reads it only when SITE_INDEX is true.

/** The camera sheet's « Combien en manque-t-il ? » (cameragap.ts); null without the index. */
export const loadCameraGap = () =>
  typeof __SITE_INDEX__ === "boolean" && __SITE_INDEX__ ? import("./cameragap.ts") : null;

/** /revue's « Registre » (review/registre.ts); null without the index. */
export const loadReviewRegistre = () =>
  typeof __SITE_INDEX__ === "boolean" && __SITE_INDEX__ ? import("./review/registre.ts") : null;

/** The old theme's tokens and rules (theme/punk/): the register's frame and its blocks in the
 * map's panels are the only things left that wear them, so only a build with the index asks for
 * them; null without it (the public map page ships none of it). */
export const loadPunkTheme = () =>
  typeof __SITE_INDEX__ === "boolean" && __SITE_INDEX__ ? import("./theme/punk/punk.css") : null;

/** The old theme's faces, Archivo and Special Elite (theme/fonts.ts), the register's alone: a
 * build with the index loads them after the map's first display; null without it. */
export const loadPunkFonts = () =>
  typeof __SITE_INDEX__ === "boolean" && __SITE_INDEX__ ? import("./theme/fonts") : null;
