// What the benches of the site without network need (smoke-horsligne.mjs, bench/parcours/): two
// builds of the site made of one, and a server that is cut, stays mute, breaks a file or changes
// build while pages are open, serving with the deploy's headers (deploy/preview.caddy).
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";
import { listed, writeWorker } from "../scripts/offline-shell.mjs";

/** Folders linked, not copied: a build differs from another by its shell alone. */
const LINKED = new Set(["tiles", "data"]);

/** A copy of the built site `dist` in `to`; `mark` other than 1: another build of it, where no file
 * of /assets/ has the name it had, as after a change of the code. Its page says `mark`. */
export function buildCopy(dist, to, mark) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(dist)) {
    if (name === "basemap") {
      mkdirSync(join(to, name));
      for (const sub of readdirSync(join(dist, name)))
        symlinkSync(resolve(dist, name, sub), join(to, name, sub));
    } else if (LINKED.has(name)) symlinkSync(resolve(dist, name), join(to, name));
    else cpSync(join(dist, name), join(to, name), { recursive: true });
  }
  let shell = listed(to);
  const page = join(to, "index.html");
  const marked = readFileSync(page, "utf8").replace(
    "<head>",
    `<head><meta name="essai-build" content="${mark}">`,
  );
  writeFileSync(page, marked);
  if (mark !== 1) {
    // « main-BeTp42dD.js » → « main-2BeTp42d.js », everywhere it is named.
    const renamed = new Map();
    for (const name of readdirSync(join(to, "assets"))) {
      const cut = name.match(/^(.*-)([\w-]{8})(\.\w+)$/);
      if (cut) renamed.set(name, `${cut[1]}${mark}${cut[2].slice(0, 7)}${cut[3]}`);
    }
    const names = new RegExp(
      [...renamed.keys()].map((n) => n.replace(/[.$-]/g, "\\$&")).join("|"),
      "g",
    );
    const files = [
      page,
      join(to, "revue.html"),
      ...readdirSync(join(to, "assets")).map((n) => join(to, "assets", n)),
    ];
    for (const file of files) {
      if (!/\.(js|css|html)$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      writeFileSync(
        file,
        text.replace(names, (n) => renamed.get(n)),
      );
    }
    for (const [was, is] of renamed) renameSync(join(to, "assets", was), join(to, "assets", is));
    shell = shell.map((path) => path.replace(names, (n) => renamed.get(n)));
  }
  writeWorker(to, shell);
  return to;
}

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};
const FRESH =
  /^\/(index\.html|sw\.js|sw-off\.js|tiles\/[^/]*\.json|carte-prepaint\.js|carte-chargement\.js)?$/;

/** The site's server. What can be changed under open pages:
 *   root         the build served;
 *   stop         the folder of the stopping version (deploy/offline.sh's), or null;
 *   cut()/back() the server gone (its connections closed, its port shut), then back;
 *   mute         ms before anything is answered (0: at once);
 *   broken       path -> how: a status, « cut » (half the file), « portal » (another page);
 *   api          (request, response, url) => true when it answered /api/*;
 *   asked        every request received: { path, query, method, range, cookie }. */
export async function offlineServer({ root, port, csp = null, api = null }) {
  const s = {
    root,
    stop: null,
    mute: 0,
    broken: {},
    api,
    asked: [],
    url: `http://127.0.0.1:${port}`,
  };
  const send = (q, r, file) => {
    const { size, mtimeMs } = statSync(file);
    const type = TYPES[extname(file)] ?? "application/octet-stream";
    const path = new URL(q.url, s.url).pathname;
    const head = {
      "Content-Type": type,
      ETag: `"${size.toString(36)}-${Math.floor(mtimeMs).toString(36)}"`,
      "Accept-Ranges": "bytes",
    };
    if (path.startsWith("/assets/")) head["Cache-Control"] = "private, max-age=31536000, immutable";
    else if (path.endsWith(".pmtiles")) head["Cache-Control"] = "private, max-age=86400";
    else if (FRESH.test(path)) head["Cache-Control"] = "no-cache";
    const range = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? "");
    if (range) {
      const from = Number(range[1]);
      const to = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
      if (from >= size) return r.writeHead(416, { "Content-Range": `bytes */${size}` }).end();
      r.writeHead(206, {
        ...head,
        "Content-Range": `bytes ${from}-${to}/${size}`,
        "Content-Length": to - from + 1,
      });
      return createReadStream(file, { start: from, end: to }).pipe(r);
    }
    if (q.headers["if-none-match"] === head.ETag) return r.writeHead(304, head).end();
    r.writeHead(200, { ...head, "Content-Length": size });
    if (q.method === "HEAD") return r.end();
    return createReadStream(file).pipe(r);
  };
  const answer = async (q, r) => {
    const url = new URL(q.url, s.url);
    const path = decodeURIComponent(url.pathname);
    s.asked.push({
      path,
      query: url.search,
      method: q.method,
      range: q.headers.range ?? null,
      cookie: q.headers.cookie ?? null,
    });
    if (csp) r.setHeader("Content-Security-Policy", csp);
    if (s.mute) await new Promise((done) => setTimeout(done, s.mute));
    if (r.destroyed) return;
    const how = s.broken[path];
    if (typeof how === "number") return r.writeHead(how).end();
    if (how === "portal")
      return r.writeHead(200, { "Content-Type": TYPES[".html"] }).end("<html>sign in</html>");
    if (path.startsWith("/api/")) {
      if (s.api && (await s.api(q, r, url))) return;
      return r.writeHead(503).end();
    }
    if (path === "/sw.js" && s.stop && existsSync(join(s.stop, "sw.js")))
      return send(q, r, join(s.stop, "sw.js"));
    const file = join(
      s.root,
      path === "/" ? "index.html" : path === "/revue" ? "revue.html" : path,
    );
    if (!file.startsWith(s.root) || !existsSync(file) || statSync(file).isDirectory())
      return r.writeHead(404).end();
    if (how === "cut") {
      const body = readFileSync(file);
      r.writeHead(200, { "Content-Length": body.length });
      r.write(body.subarray(0, body.length >> 1));
      return setTimeout(() => r.destroy(), 50);
    }
    return send(q, r, file);
  };
  let server = null;
  const sockets = new Set();
  s.back = () =>
    new Promise((up, no) => {
      server = http.createServer((q, r) => void answer(q, r).catch(() => r.destroy()));
      server.on("connection", (k) => {
        sockets.add(k);
        k.on("close", () => sockets.delete(k));
      });
      server.on("error", no);
      server.listen(port, "127.0.0.1", up);
    });
  s.cut = () =>
    new Promise((down) => {
      if (!server) return down();
      server.close(() => down());
      server = null;
      for (const k of sockets) k.destroy();
    });
  await s.back();
  return s;
}
