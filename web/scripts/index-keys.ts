// The words of the index (the register, its drones, its graph) in the map's and /revue's catalogue:
// what vite.config.ts leaves out of a build without it (src/index-flag.ts says which code reads them;
// tests/index-words.test.ts reads all the rest).
const INDEX_KEYS =
  /^(gap\.|area\.v3\.door\.|area\.v3\.kf\.dep_(drones|actes)|area\.v3\.tops\.all$|area\.v3\.line_dep$|door\.registre|legal\.privacy\.registre\.|legal\.sources\.fonts\.2$|review\.tab\.registre$|review\.registre\.|go\.shell\.register$|go\.suivi\.tab\.registre$)/;

/** The catalogue a build ships to the map's page and to /revue: the register's own words apart (its
 * frame reads them itself), and without the index none of the words for it. */
export const shipped = (
  catalogue: Record<string, string>,
  index: boolean,
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(catalogue).filter(
      ([k]) => !k.startsWith("registre.") && (index || !INDEX_KEYS.test(k)),
    ),
  );
