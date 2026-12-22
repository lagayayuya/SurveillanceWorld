// The production build a bench script serves: web/dist, or the folder named by LACARTE_DIST
// (the local gate, web/scripts/gate.sh, builds the current code and the reference one in
// folders of their own, so that web/dist and the region linked in web/public stay the
// developer's).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export const WEB = resolve(import.meta.dirname, "..");
export const DIST = process.env.LACARTE_DIST
  ? resolve(process.env.LACARTE_DIST)
  : resolve(WEB, "dist");

/** Whether DIST was built with the index (SITE_INDEX=on: the register, its drones and its graph;
 * vite.config.ts writes <html data-index="on|off"> into the map's page). The gate builds both
 * (web/scripts/gate.sh): the public one, without, for every step but the register's. */
export const INDEX = (() => {
  const page = resolve(DIST, "index.html");
  return existsSync(page) && /<html[^>]* data-index="on"/.test(readFileSync(page, "utf8"));
})();

/** Stop (exit 2) unless DIST is built with the index when `on`, without it otherwise: what the
 * bench checks holds in that build only. */
export function requireIndex(on) {
  if (INDEX === on) return;
  console.log(
    `FAIL ${DIST} is built ${INDEX ? "with" : "without"} the index; this bench needs a build ` +
      `${on ? "with it (VITE_SITE_INDEX=on npm --prefix web run build, or the gate's build/gate/index)" : "without it (the default)"}`,
  );
  process.exit(2);
}

/** `npx` arguments for `vite preview` serving DIST on `port` (and `host`, when given); run
 * them with `cwd: WEB`. */
export const preview = (port, host = null) => [
  "vite",
  "preview",
  ...(host ? ["--host", host] : []),
  "--port",
  String(port),
  "--strictPort",
  "--outDir",
  DIST,
];

/** Wait until the server just started answers at `url` (30 s at most): on a loaded machine it takes
 * more than any fixed pause, and the first page was refused. */
export async function served(url) {
  for (let i = 0; i < 150; i++) {
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`no server at ${url} after 30 s`);
}

const buildId = (meta) =>
  existsSync(meta) ? JSON.parse(readFileSync(meta, "utf8")).build_id : null;

/** Stop (exit 2) unless DIST serves `region`'s tiles: `npm run build` copies the region
 * linked in web/public, and a test reading another region's cameras fails for nothing (the
 * participation tests failed so on a machine linked to IDF). With `exact`, they must be the
 * build in data/build/<region>, the one tests/apiserver.py loads. */
export function requireTiles(region, exact = false) {
  const served = buildId(resolve(DIST, "tiles/meta.json"));
  const built = buildId(resolve(WEB, `../data/build/${region}/tiles/meta.json`));
  if (exact ? served && served === built : served?.startsWith(`${region}-`)) return;
  console.log(
    `FAIL ${DIST} serves the tiles of ${served ?? "no build"}, not ${exact ? (built ?? `a ${region} build`) : `region ${region}`}: ` +
      `web/scripts/fetch-assets.sh ${region} && npm --prefix web run build, or make smoke (its own build)`,
  );
  process.exit(2);
}
