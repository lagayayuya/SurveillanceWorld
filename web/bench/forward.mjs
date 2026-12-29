// What a bench's proxy does with one request once it knows where it goes (states/harness.mjs,
// smoke-participate.mjs, in the place of the site's Caddy): passed on, and the answer back.
import http from "node:http";

/** `req` sent to `port` of this machine as `path` with `headers`, its answer written to `res`;
 * no answer: 502, and why on stderr. On a connection of its own: Node keeps its shared ones 5 s
 * without a request, as the API does its own, and one the API closed just as it was taken up
 * again was a 502, « le serveur est en panne » on the page. The site's Caddy asks a read again. */
export function forward(req, res, { port, path, headers }) {
  const to = { host: "127.0.0.1", port, path, method: req.method, headers, agent: false };
  const r = http.request(to, (u) => {
    res.writeHead(u.statusCode, u.headers);
    u.pipe(res);
  });
  r.on("error", (e) => {
    process.stderr.write(`proxy: ${e.code ?? e.message} on ${req.method} ${path.split("?")[0]}\n`);
    res.writeHead(502);
    res.end();
  });
  req.pipe(r);
}
