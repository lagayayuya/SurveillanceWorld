// What the benches' proxy passes on (bench/forward.mjs): the server's answer, or a 502 that says
// on stderr what failed. Never a 502 of its own because the API closed a connection it had kept:
// uvicorn does after 5 s without a request, the moment the proxy took it up again.
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo, Socket } from "node:net";
import { test } from "node:test";
// @ts-expect-error a bench's script, no types
import { forward } from "../bench/forward.mjs";

const listen = (server: http.Server): Promise<number> =>
  new Promise((ready) => {
    server.listen(0, "127.0.0.1", () => ready((server.address() as AddressInfo).port));
  });

/** One read as a browser makes it: it asks to keep the connection, and the proxy sees it. */
const read = (port: number): Promise<number | undefined> =>
  new Promise((done, fail) => {
    const headers = { connection: "keep-alive" };
    http
      .get({ host: "127.0.0.1", port, path: "/api/x", headers, agent: false }, (r) => {
        r.resume().on("end", () => done(r.statusCode));
      })
      .on("error", fail);
  });

test("a connection the server closes as it is taken up again fails no request", async (t) => {
  // The server at its worst moment: a kept connection asked again is closed, unanswered.
  const asked = new WeakSet<Socket>();
  const api = http.createServer((req, res) => {
    if (asked.has(req.socket)) return void req.socket.destroy();
    asked.add(req.socket);
    res.end("ok");
  });
  const port = await listen(api);
  const proxy = http.createServer((req, res) =>
    forward(req, res, { port, path: req.url, headers: { ...req.headers } }),
  );
  const at = await listen(proxy);
  t.after(() => {
    for (const s of [proxy, api]) {
      s.closeAllConnections();
      s.close();
    }
  });
  const got = [];
  for (let i = 0; i < 4; i++) got.push(await read(at));
  assert.deepEqual(got, [200, 200, 200, 200]);
});

test("a server that is not there is a 502, and said", async (t) => {
  const gone = http.createServer();
  const port = await listen(gone);
  await new Promise((closed) => gone.close(closed));
  const said = t.mock.method(process.stderr, "write", () => true);
  const proxy = http.createServer((req, res) =>
    forward(req, res, { port, path: req.url, headers: { ...req.headers } }),
  );
  const at = await listen(proxy);
  t.after(() => {
    proxy.closeAllConnections();
    proxy.close();
  });
  assert.equal(await read(at), 502);
  const lines = said.mock.calls.map((c) => String(c.arguments[0]));
  assert.ok(lines.includes("proxy: ECONNREFUSED on GET /api/x\n"), lines.join(""));
});
