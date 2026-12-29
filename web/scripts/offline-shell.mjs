// The service worker of a build (web/sw/sw.js): the list of the shell's files with their prints
// (SHA-256) and the build's own print written into it, beside web/sw/off.js, its stopping version
// (deploy/offline.sh). A Vite plugin (vite.config.ts), and by hand on a built folder
// (bench/smoke-horsligne.mjs makes a second build so):
//   the shell   index.html, the two scripts it names, the icons and the logo, the manifest, the
//               map's sprites when the folder has them, and every asset but /revue's own.
//   left out    the tiles, the data, the fonts' glyphs (the light map asks for none), /revue, the
//               share image, the licences' text.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const SOURCE = resolve(import.meta.dirname, "../sw");
const PAGE = "/index.html";
const PLAIN = ["/carte-prepaint.js", "/carte-chargement.js", "/manifest.webmanifest"];
const ICONS = /^\/(apple-touch-icon|favicon-[\w-]+|icon-\d+)\.png$|^\/favicon\.ico$/;

/** The files under `dist/<folder>`, as served. */
function under(dist, folder) {
  const at = join(dist, folder);
  if (!existsSync(at)) return [];
  return readdirSync(at, { withFileTypes: true })
    .filter((f) => !f.isDirectory())
    .map((f) => `${folder}/${f.name}`);
}

/** The shell's files of a built folder, sorted; `skip`: the assets the map never asks for. */
export function shellFiles(dist, skip = new Set()) {
  return [
    PAGE,
    ...PLAIN,
    ...under(dist, "").filter((f) => ICONS.test(f)),
    ...under(dist, "/logo"),
    ...under(dist, "/basemap/sprites"),
    ...under(dist, "/assets").filter((f) => !skip.has(f)),
  ].sort();
}

/** Writes dist/sw.js for these files as they are now, and dist/sw-off.js; the build's print. */
export function writeWorker(dist, files) {
  const shell = files.map((path) => [
    path,
    createHash("sha256")
      .update(readFileSync(join(dist, path)))
      .digest("hex"),
  ]);
  const code = readFileSync(join(SOURCE, "sw.js"), "utf8");
  const version = createHash("sha256")
    .update(code)
    .update(JSON.stringify(shell))
    .digest("hex")
    .slice(0, 12);
  const filled = code
    .replace('const VERSION = "dev";', `const VERSION = "${version}";`)
    .replace("const SHELL = [];", `const SHELL = ${JSON.stringify(shell)};`);
  if (filled.includes('"dev"') || filled.includes("const SHELL = [];"))
    throw new Error("offline-shell: sw.js has no place for its build");
  writeFileSync(join(dist, "sw.js"), filled);
  writeFileSync(join(dist, "sw-off.js"), readFileSync(join(SOURCE, "off.js")));
  return version;
}

/** The files a built folder's sw.js lists. */
export function listed(dist) {
  const list = readFileSync(join(dist, "sw.js"), "utf8").match(/^const SHELL = (\[.*\]);$/m);
  if (!list) throw new Error(`offline-shell: no shell in ${dist}/sw.js`);
  return JSON.parse(list[1]).map(([path]) => path);
}

/** What an entry's page may ask for: its chunks, those they import at once or later, their styles
 * and the files those name. */
function reach(bundle, entry) {
  const seen = new Set();
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    const out = bundle[name];
    if (out?.type !== "chunk") return;
    for (const next of [...out.imports, ...out.dynamicImports]) walk(next);
    for (const file of out.viteMetadata?.importedCss ?? []) seen.add(file);
    for (const file of out.viteMetadata?.importedAssets ?? []) seen.add(file);
  };
  for (const out of Object.values(bundle))
    if (out.type === "chunk" && out.isEntry && out.name === entry) walk(out.fileName);
  return seen;
}

/** The Vite plugin: sw.js and sw-off.js written once every other file of the build is there. */
export function offlineShell() {
  let dist = "";
  let revue = new Set();
  return {
    name: "offline-shell",
    apply: "build",
    enforce: "post",
    configResolved(c) {
      dist = resolve(c.root, c.build.outDir);
    },
    generateBundle(_, bundle) {
      const map = reach(bundle, "main");
      revue = new Set([...reach(bundle, "revue")].filter((f) => !map.has(f)).map((f) => `/${f}`));
      if (map.size < 2 || !revue.size) throw new Error("offline-shell: the map or /revue not found");
    },
    closeBundle() {
      if (existsSync(join(dist, PAGE))) writeWorker(dist, shellFiles(dist, revue));
    },
  };
}
