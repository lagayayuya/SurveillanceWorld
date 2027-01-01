import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { defineConfig, type Plugin } from "vite";
import { shipped } from "./scripts/index-keys.ts";
import { licences } from "./scripts/licences.mjs";
import { offlineShell } from "./scripts/offline-shell.mjs";
import { tileNumbers } from "./scripts/tile-numbers.mjs";
import { slug } from "./src/go/paths.ts";

// Every string of the pages' <head> (title, share metadata) comes from the catalogue, as the
// interface's do: %t:key% is replaced at build time, so that link previews, which run no
// script, read them; an unknown key stops the build.
const catalogue: Record<string, string> = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "src/locales/fr.json"), "utf8"),
);
const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// The site's own address (https://<host>, no trailing slash), given by deploy.sh from
// PREVIEW_HOST: the share tags that need an absolute URL (og:url, og:image) sit between
// <!-- site --> and <!-- /site --> with %site% for it, and are left out of a build without it
// (the gate's, a developer's). The repository names no host.
const site = (process.env.VITE_SITE_URL ?? "").replace(/\/$/, "").toLowerCase();
if (site && !/^https:\/\/[a-z0-9.-]+$/.test(site))
  throw new Error(`VITE_SITE_URL: https://<host> expected, got "${site}"`);
// The index (the register, its drones and its graph) built in or left out: SITE_INDEX, given by
// deploy.sh as VITE_SITE_INDEX; `on` builds it in, anything else leaves it out (the public value).
// Read here once: the code gets it as the constant __SITE_INDEX__ (`define` below,
// src/index-flag.ts), the map's page as <html data-index> (%index%, which
// public/carte-chargement.js reads before the code arrives).
const INDEX = process.env.VITE_SITE_INDEX === "on";
// The icons keep their names, which a browser keeps its first drawing by, for months: their addresses
// carry the print of what they hold (?v=), theirs in the pages' heads and in the manifest, and the
// manifest's own. A changed drawing is a new address, with nothing to remember (2026-12-26).
const print = (content: string | Buffer) =>
  createHash("sha256").update(content).digest("hex").slice(0, 8);
const icon = (path: string) =>
  `${path}?v=${print(readFileSync(resolve(import.meta.dirname, "public", path.slice(1))))}`;
// The départements' pages, linked from the welcome's text (index.html, <main>): their names from the
// catalogue (« le Rhône », `lieu.dep.69`), their addresses by the site's one rule (src/go/paths.ts).
const departements = () =>
  Object.entries(catalogue)
    .filter(([k]) => k.startsWith("lieu.dep."))
    .map(([k, said]) => [k.slice("lieu.dep.".length), said.replace(/^(?:l’|(?:le|la|les) )/, "")])
    .map(
      ([code, name]) =>
        `<li><a href="/departement/${slug(name)}-${code}">${escapeHtml(name)}</a></li>`,
    )
    .join("\n");
const headStrings: Plugin = {
  name: "head-strings",
  transformIndexHtml: (html) => {
    const sited = html.replace(/<!-- site -->([\s\S]*?)<!-- \/site -->\n?/g, (_, block: string) =>
      site ? block.replace(/%site%/g, site) : "",
    );
    if (sited.includes("%site%")) throw new Error("head-strings: %site% outside <!-- site -->");
    const out = sited
      .replace(/%index%/g, INDEX ? "on" : "off")
      .replace("%departements%", departements)
      .replace(/%t:([\w.]+)%/g, (_, key: string) => {
        const value = catalogue[key];
        if (value === undefined) throw new Error(`head-strings: no "${key}" in fr.json`);
        // The site's name, one key (app.name), as i18n.ts t() fills it.
        return escapeHtml(value.replaceAll("{app}", catalogue["app.name"]));
      })
      .replace(
        /(<link rel="(?:icon|apple-touch-icon)" href=")([^"]+)"/g,
        (_, link: string, path: string) => `${link}${icon(path)}"`,
      )
      .replace('"/manifest.webmanifest"', `"/manifest.webmanifest?v=${print(manifestJson)}"`);
    // A malformed key (a dash, a space) would otherwise reach the page as written.
    const left = out.match(/%t:[^%<"]*%?/);
    if (left) throw new Error(`head-strings: "${left[0]}" is not a catalogue key`);
    return out;
  },
};

// The web app manifest (the home screen's name and icons: board G-Logo, scripts/icons.mjs), its name
// from the catalogue as every string of the page.
const manifestJson = `${JSON.stringify(
  {
    name: catalogue["app.name"],
    short_name: catalogue["app.name"],
    lang: "fr",
    start_url: "/",
    display: "browser",
    background_color: "#ffffff",
    theme_color: "#f6f3ee",
    icons: [
      { src: icon("/icon-192.png"), sizes: "192x192", type: "image/png" },
      { src: icon("/icon-512.png"), sizes: "512x512", type: "image/png" },
    ],
  },
  null,
  2,
)}\n`;
const manifest: Plugin = {
  name: "manifest",
  generateBundle() {
    this.emitFile({ type: "asset", fileName: "manifest.webmanifest", source: manifestJson });
  },
};

// The register's words: the catalogue's `registre.*` keys only, as a module of their own
// (registre/modale.ts imports "virtual:registre-catalogue"), asked with the register's code only.
const REGISTRE_CATALOGUE = "virtual:registre-catalogue";
const registreCatalogue: Plugin = {
  name: "registre-catalogue",
  resolveId: (id) => (id === REGISTRE_CATALOGUE ? `\0${REGISTRE_CATALOGUE}` : null),
  load: (id) =>
    id === `\0${REGISTRE_CATALOGUE}`
      ? `export default ${JSON.stringify(Object.fromEntries(Object.entries(catalogue).filter(([k]) => k.startsWith("registre."))))};`
      : null,
  // the register's paths are the map's page, the register over it (Caddy rewrites them on the
  // server, deploy/preview.caddy; registre/hote.ts)
  configureServer: (server) => {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/registre(\/|\?|$)/.test(req.url)) req.url = "/index.html";
      next();
    });
  },
  configurePreviewServer: (server) => {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/registre(\/|\?|$)/.test(req.url)) req.url = "/index.html";
      next();
    });
  },
};

// The written pages (pipeline/lacarte_pages/), once they are in the folder previewed: answered by
// their code as Caddy does (deploy/preview.caddy); any other address of the site's own has the map's
// page, Vite's own fallback.
const writtenPages: Plugin = {
  name: "written-pages",
  configurePreviewServer: (server) => {
    const { root, build } = server.config;
    server.middlewares.use((req, _res, next) => {
      const [path, ...query] = (req.url ?? "").split("?");
      const place = /^\/(commune|departement)\/(?:[^/]*-)?([\dAB]+)\/?$/.exec(path);
      const page = place ? `/${place[1]}/${place[2]}.html` : `${path}.html`;
      if (
        /^\/[\w-]+(\/[\w-]+)?\.html$/.test(page) &&
        existsSync(resolve(root, build.outDir, page.slice(1)))
      )
        req.url = [page, ...query].join("?");
      next();
    });
  },
};

// The other way round: the map's and /revue's catalogue (src/i18n.ts imports locales/fr.json, the
// only module that does) without the register's keys, which they never read (824 keys, 60 kB
// before compression). Before Vite's own JSON plugin, on the file's text. Without the index, the
// map's and /revue's own words for it go too: its doors, the sheets' « dans le registre », the
// département's acts and drones, the privacy page's « Signaler une erreur », /revue's « Registre »
// (every code path that reads them is the index's alone, src/index-flag.ts). /revue's journal
// keeps its lines for the register's past decisions (review.feed.registre_*). Which: scripts/index-keys.ts.
const siteCatalogue: Plugin = {
  name: "site-catalogue",
  enforce: "pre",
  transform: (code, id) =>
    /\/src\/locales\/fr\.json$/.test(id)
      ? JSON.stringify(shipped(JSON.parse(code) as Record<string, string>, INDEX))
      : null,
};

// The register's files (web/public/data/registre, a link to lacarte-registre's build: 225 000
// files, 2.9 GB) are copied only into a build with the index. Without it, public/ is copied as
// Vite copies it (each file followed through its links, fs.copyFileSync) but for that folder,
// never read.
const REGISTRE_DATA = "data/registre";
let outDir = "";
const publicFiles: Plugin = {
  name: "public-files",
  apply: "build",
  config: () => (INDEX ? undefined : { build: { copyPublicDir: false } }),
  configResolved: (c) => {
    outDir = resolve(c.root, c.build.outDir);
  },
  writeBundle() {
    if (INDEX) return;
    const pub = resolve(import.meta.dirname, "public");
    const skip = resolve(pub, REGISTRE_DATA);
    const copy = (from: string, to: string) => {
      // public/data holds the register's folder alone: left out, it is not made empty
      const names = readdirSync(from).filter((name) => join(from, name) !== skip);
      if (!names.length && from !== pub) return;
      mkdirSync(to, { recursive: true });
      for (const name of names) {
        const src = join(from, name);
        if (statSync(src).isDirectory()) copy(src, join(to, name));
        else copyFileSync(src, join(to, name));
      }
    };
    if (existsSync(pub)) copy(pub, outDir);
  },
};

// The register's host on the map (src/registre/entree.ts, which re-exports registre/hote.ts) is
// imported by main.ts statically, as part of the map's code: asked by a dynamic import, a drone
// view opened cold in WebKit now and then read the theme's tokens before they applied. Without the
// index the entry is an empty module here, so that none of the register's code is bundled.
const REGISTRE_ENTRY = resolve(import.meta.dirname, "src/registre/entree.ts");
const ABSENT = "\0registre-absent";
const registreEntry: Plugin = {
  name: "registre-entry",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (INDEX || !source.includes("registre/entree")) return null;
    const r = await this.resolve(source, importer, { ...options, skipSelf: true });
    return r && resolve(r.id) === REGISTRE_ENTRY ? ABSENT : null;
  },
  load: (id) => (id === ABSENT ? "export {};" : null),
};

// Local development only: the participation API (tests/apiserver.py) behind a proxy that
// adds the account name, as Caddy does on the server with basic auth.
const api = {
  "/api": {
    target: `http://127.0.0.1:${process.env.API_PORT ?? 8791}`,
    headers: { "X-Author": process.env.DEV_AUTHOR ?? "dev" },
  },
};

export default defineConfig({
  // The third-party licence notices served at /licences.txt (scripts/licences.mjs).
  plugins: [
    headStrings,
    manifest,
    licences(catalogue),
    registreCatalogue,
    writtenPages,
    siteCatalogue,
    publicFiles,
    registreEntry,
    tileNumbers(),
    // The service worker's list of files, once they are all written (scripts/offline-shell.mjs).
    offlineShell(),
  ],
  // The tiles' worker is a bundle of its own.
  worker: { plugins: () => [tileNumbers()] },
  define: { __SITE_INDEX__: JSON.stringify(INDEX) },
  server: { port: 5173, proxy: api },
  preview: { port: 4173, proxy: api },
  // Two pages: the map, which answers the register's paths too (/registre/…, the register over
  // the map, its code a chunk of its own), and the review page (served at /revue by Caddy).
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        revue: resolve(import.meta.dirname, "revue.html"),
      },
    },
  },
});
