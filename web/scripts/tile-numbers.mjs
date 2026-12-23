// MapLibre reads a tile's coordinates with `n % 2 === 1 ? (n + 1) / -2 : n / 2`: V8 (Chrome, Android)
// takes its result for an integer, finds that it is not one, throws its fast code away and starts
// again, by the hundred: 200 ns a point where 30 do, half a second of the tiles' worker while a large
// département opens (2026-12-23). The same number by whole operations, for what 32 bits hold; the rest
// as before. A MapLibre whose text has changed stops the build: look whether it still needs this.
const SLOW = "readSVarint(){let e=this.readVarint();return e%2==1?(e+1)/-2:e/2}";
const FAST =
  "readSVarint(){let e=this.readVarint();return e<4294967296?e>>>1^-(e&1):e%2==1?(e+1)/-2:e/2}";

/** @param {string} code maplibre-gl-shared.mjs */
export function wholeNumbers(code) {
  if (code.split(SLOW).length !== 2) throw new Error("tile-numbers: MapLibre's readSVarint changed");
  return code.replace(SLOW, FAST);
}

/** @returns {import("vite").Plugin} */
export const tileNumbers = () => ({
  name: "tile-numbers",
  apply: "build",
  transform: (code, id) =>
    /\/maplibre-gl-shared\.mjs$/.test(id.split("?")[0])
      ? { code: wholeNumbers(code), map: null }
      : null,
});
