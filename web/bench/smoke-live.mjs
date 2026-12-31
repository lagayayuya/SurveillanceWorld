// The living layer (src/go/live.ts, livelayers.ts): what a contribution published on receipt
// changes shows at once on another visitor's map, and an undo takes it off — on the real API
// run live (states/harness.mjs, STATES_VALIDATION=live). Through the API, as one account (ana,
// given the tier a move of a tiles' camera needs): a camera added, a tiles' camera moved, a
// shape changed, a removal asked and granted by the team (rev). In a second browser context
// per engine and format (Chromium and WebKit, wide 1440 × 900 and phone iPhone 14), a visitor
// signed out, opened elsewhere before the changes, then panned to them (no reload):
//   - each shows on the living layer's layers (rendered features), the tiles' camera absent
//     from the tiles' layers (masked), the moved camera's field drawn from the API's bands;
//   - the removed camera is drawn by neither;
//   - a tap on the moved and on the added camera opens its screen (?cam=<id>); the old
//     review-mode pending marks draw nothing; a link to a reshaped camera, the API slowed by
//     3 s, opens the living layer's camera (Chromium and WebKit, wide);
//   - a camera open when its change comes: the build's streets of its old field go out, those of
//     its field now light;
//   - its author, before all that: a camera moved in its sheet, sent on a slow network, then
//     taken back: the streets in its new field light, and the old pending marks stay out;
// then every change undone (the author's undo, the team's for the removal) and, past the
// cells' freshness, panned away and back: the tiles' cameras again, nothing live.
// Prints the pan's fetch time and the answer's size. Ports: STATES_PORTS (default 4580, 4581,
// 4881).
//   node bench/smoke-live.mjs
process.env.STATES_VALIDATION = "live";
process.env.STATES_PORTS ??= "4580,4581,4881";
const { chromium, webkit, devices } = await import("playwright");
const h = await import("./states/harness.mjs");
const { ADD, CAM, addedId } = await import("./states/seed.mjs");
const { launchOptions } = await import("./ui.mjs");
const { requireIndex } = await import("./dist.mjs");
const { mkdirSync } = await import("node:fs");
const { join, resolve } = await import("node:path");

requireIndex(false);
// Captures (never committed): each format with the living layer drawn.
const OUT = resolve(h.ROOT, "build/shots/live");
mkdirSync(OUT, { recursive: true });
const taken = await h.takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
let failed = 0;
const done = (name, ok, why = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${why ? ` — ${why}` : ""}`);
};
const today = new Date().toISOString().slice(0, 10);
const UUID = {
  add: "5eed7001-0000-4000-8000-000000000001",
  move: "5eed7002-0000-4000-8000-000000000002",
  shape: "5eed7003-0000-4000-8000-000000000003",
  gone: "5eed7004-0000-4000-8000-000000000004",
};
const ADDED = addedId(UUID.add);
// [lat, lon] as the seed writes them; the move: 25 m north.
const MOVED_TO = [CAM.m1.at[0] + 0.000225, CAM.m1.at[1]];
// z16: the five cameras inside a phone held upright (390 × 664 CSS px, about 300 m × 520 m).
const AREA = { center: [2.2388, 48.8972], zoom: 16 };
const AWAY = { center: [2.2, 48.88], zoom: 16 };
// The cells stay fresh this long (src/go/live.ts CELL_TTL_MS), plus a margin.
const TTL_MS = 31_000;
const FIELDS = [1, 2, 3].flatMap((lv) => [`field-${lv}`, `field-${lv}-line`]);

async function change() {
  const post = (who, body) =>
    h.api(who, "POST", "/api/contributions", { build_id: h.BUILD, day: today, ...body });
  await post("ana", {
    uuid: UUID.add,
    kind: "add",
    lat: ADD.a1.at[0],
    lon: ADD.a1.at[1],
    placement: "facade",
  });
  await post("ana", {
    uuid: UUID.move,
    kind: "move",
    camera: CAM.m1.id,
    lat: MOVED_TO[0],
    lon: MOVED_TO[1],
    placement: "free",
  });
  await post("ana", { uuid: UUID.shape, kind: "shape", camera: CAM.op.id, answer: "dome" });
  await post("ana", { uuid: UUID.gone, kind: "verify", camera: CAM.n1.id, answer: "not_found" });
  await h.api("rev", "POST", "/api/review/suivi/removal", {
    camera: CAM.n1.id,
    decision: "remove",
  });
}

async function undo() {
  for (const uuid of [UUID.add, UUID.move, UUID.shape])
    await h.api("ana", "POST", "/api/contributions/undo", { uuid });
  await h.api("rev", "POST", "/api/review/suivi/undo", { uuids: [UUID.gone], why: "team" });
}

/** A signed-out visitor's page, the map at AWAY. */
async function open(browser, engine, format, at = AWAY, query = "") {
  const context = await browser.newContext({
    ...(format === "phone" ? devices["iPhone 14"] : { viewport: { width: 1440, height: 900 } }),
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
  });
  await context.addInitScript(() => {
    try {
      localStorage.setItem("lacarte.fonts", "1");
      localStorage.setItem("lacarte.welcome", "1");
    } catch {}
  });
  await context.addCookies([{ name: "nodefault", value: "1", url: h.APP }]);
  const page = await context.newPage();
  const name = `${engine} ${format}`;
  page.on("pageerror", (e) => done(`${name}: no page error`, false, String(e).split("\n")[0]));
  const sizes = [];
  page.on("response", async (r) => {
    if (!r.url().includes("/api/live?")) return;
    const body = await r.body().catch(() => null);
    if (body) sizes.push(body.length);
  });
  // A slow API (lot V: a link must wait for the living layer, however long it takes).
  if (query) await page.route("**/api/live?*", (r) => setTimeout(() => r.continue(), 3000));
  const [lon, lat] = at.center;
  await page.goto(`${h.APP}${query}#${at.zoom}/${lat}/${lon}`);
  await page.waitForFunction(
    () => window.__map?.loaded() && window.__map.getLayer("cameras~live") !== undefined,
    null,
    { timeout: 30000 },
  );
  return { context, page, name, sizes };
}

/** Jump the map (a pan, as a gesture's end: one moveend) and wait until `ready` holds. */
async function pan(page, to, ready, arg) {
  const t0 = Date.now();
  await page.evaluate((v) => window.__map.jumpTo(v), to);
  const ok = await page
    .waitForFunction(ready, arg, { timeout: 15000, polling: 100 })
    .then(() => true)
    .catch(() => false);
  return { ok, ms: Date.now() - t0 };
}

/** What the map renders now: per camera id on the tiles' layer and on its twin; the bands'
 * camera ids, the tiles' and the living layer's. */
const snapshot = (page) =>
  page.evaluate((fields) => {
    const m = window.__map;
    const q = (layers) => m.queryRenderedFeatures({ layers: layers.filter((l) => m.getLayer(l)) });
    const cams = (layer) =>
      Object.fromEntries(
        q([layer]).map((f) => [f.properties.id, { k: f.properties.k, at: f.geometry.coordinates }]),
      );
    const bands = (layers) => [...new Set(q(layers).map((f) => f.properties.i))];
    return {
      tiles: cams("cameras"),
      live: cams("cameras~live"),
      tileBands: bands(fields),
      liveBands: bands(fields.map((l) => `${l}~live`)),
    };
  }, FIELDS);

const numericId = (id) => Number(id.slice(1)) * 3; // OSM nodes (tiles.numeric_id)

/** A tap (phone) or a click (wide) on the camera at [lon, lat]; true once its screen opened. */
async function tap(page, format, id, lonLat) {
  const p = await page.evaluate((ll) => window.__map.project(ll), lonLat);
  const box = await page.$eval("#map", (e) => {
    const r = e.getBoundingClientRect();
    return { x: r.left, y: r.top };
  });
  const x = box.x + p.x;
  const y = box.y + p.y;
  if (format === "phone") await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  return page
    .waitForFunction(
      (cam) => new URLSearchParams(window.__go?.search() ?? location.search).get("cam") === cam,
      id,
      {
        timeout: 8000,
      },
    )
    .then(() => true)
    .catch(() => false);
}

/** The living layer's client as the page holds it (a failure's context). */
const state = (page) =>
  page.evaluate(() => {
    const c = window.__live?.client;
    return c
      ? `client: ${c.state.size} cameras [${[...c.state.keys()].join(" ")}], busy ${c.busy()}, cells ${c.fresh.size}`
      : "no window.__live";
  });

const near = (a, b, m = 1) => a && Math.hypot((a[0] - b[0]) * 73_000, (a[1] - b[1]) * 111_000) <= m;

/** The move from its author's side, the first change of the page, every answer `late` ms late: the
 * living layer's streets are made while the editor still holds the open camera's (400 ms), or once
 * it has let go of them (0). */
async function authorMoves(device, late) {
  const context = await h.newContext(browsers, { device, mode: "clair" });
  const page = await context.newPage();
  const name = `author ${device}, answers ${late} ms late`;
  const go = (hook) => `[data-go='${hook}']`;
  const press = (selector) =>
    device === "phone"
      ? page.locator(selector).first().tap()
      : page.locator(selector).first().click();
  await page.route("**/api/**", async (r) => {
    await new Promise((later) => setTimeout(later, late));
    await r.continue().catch(() => {});
  });
  const drawn = () =>
    page.evaluate(() => {
      const m = window.__map;
      const count = (layers) => m.queryRenderedFeatures({ layers }).length;
      const streets = "focus-streets-live";
      const has = m.getLayer(streets);
      return {
        streets: has ? count([streets]) : 0,
        opacity: has ? (m.getPaintProperty(streets, "line-opacity") ?? 1) : null,
        old: count(
          m
            .getStyle()
            .layers.map((l) => l.id)
            .filter((id) => /^proposal/.test(id)),
        ),
        live: count(["cameras~live"]),
      };
    });
  const [lat, lon] = CAM.m1.at;
  await page.goto(`${h.APP}?cam=${CAM.m1.id}#18/${lat}/${lon}`);
  const pencil = `${go("fiche.line")}[data-line='position'] ${go("fiche.edit")}`;
  await page.waitForSelector(`${pencil}[href='#']`, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await press(pencil);
  await page.waitForSelector(go("modifier.map-ok"), { timeout: 8000 });
  await page.waitForTimeout(1200);
  await page.locator(go("modifier.lift")).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowDown");
  await page.waitForSelector(`${go("modifier.map-ok")}:not([aria-disabled='true'])`);
  await press(go("modifier.map-ok"));
  // At each frame from the send on: the streets of the place it leaves, lit or not.
  await page.evaluate(() => {
    const m = window.__map;
    window.__relit = { frames: 0, lit: 0 };
    m.on("render", () => {
      if (window.__relit.done) return;
      window.__relit.frames++;
      const on = (m.getPaintProperty("focus-streets", "line-opacity") ?? 1) !== 0;
      if (on && m.queryRenderedFeatures({ layers: ["focus-streets"] }).length) window.__relit.lit++;
    });
  });
  await press(go("modifier.send"));
  await page.waitForSelector(go("fiche.pending-undo"), { timeout: 15000 });
  await page
    .waitForFunction(() => !document.querySelector("[data-go='modifier.ghost']"), null, {
      timeout: 15000,
    })
    .catch(() => {});
  await page.waitForTimeout(2000);
  const sent = await drawn();
  done(
    `${name}: moved and sent, the streets in its new field light`,
    sent.live > 0 && sent.streets > 0 && sent.opacity === 1 && sent.old === 0,
    JSON.stringify(sent),
  );
  const relit = await page.evaluate(() => Object.assign(window.__relit, { done: true }));
  done(
    `${name}: from the draft to the map, those of its old place are lit at no frame`,
    relit.frames > 5 && relit.lit === 0,
    `${relit.lit} of ${relit.frames} frames`,
  );
  await page.screenshot({ path: join(OUT, `author-${device}-${late}-sent.png`) });
  await press(go("fiche.pending-undo"));
  await page
    .waitForFunction(
      () => window.__map.queryRenderedFeatures({ layers: ["cameras~live"] }).length === 0,
      null,
      { timeout: 15000, polling: 200 },
    )
    .catch(() => {});
  await page.waitForTimeout(2000);
  const undone = await drawn();
  done(
    `${name}: taken back, nothing of the move is left, the old pending marks out`,
    undone.live === 0 && undone.streets === 0 && undone.old === 0,
    JSON.stringify(undone),
  );
  await page.screenshot({ path: join(OUT, `author-${device}-${late}-undone.png`) });
  await context.close();
}

let browsers;
const pages = [];
try {
  await h.startServers();
  h.resetContributions();
  h.givePoints("ana", 400);
  browsers = {
    chromium: await chromium.launch(launchOptions("chromium")),
    webkit: await webkit.launch(launchOptions("webkit")),
  };
  await authorMoves("wide", 400);
  await authorMoves("phone", 400);
  await authorMoves("wide", 0);
  for (const engine of ["chromium", "webkit"])
    for (const format of ["wide", "phone"])
      pages.push(await open(browsers[engine], engine, format));

  // The streets the open camera's field lights, as the build knows them.
  const lit = (page) =>
    page.evaluate(() => {
      const m = window.__map;
      return m.queryRenderedFeatures({ layers: ["focus-streets"] }).length;
    });
  const opened = await open(browsers.chromium, "chromium", "wide", AREA, `?cam=${CAM.m1.id}`);
  await opened.page
    .waitForFunction(
      () => window.__map.queryRenderedFeatures({ layers: ["focus-streets"] }).length > 0,
      null,
      { timeout: 20000, polling: 200 },
    )
    .catch(() => {});
  const before = await lit(opened.page);

  await change();
  await opened.page.evaluate(() => window.__live.refresh());
  await opened.page
    .waitForFunction(() => window.__map.getLayer("focus-streets-live"), null, { timeout: 10000 })
    .catch(() => {});
  await opened.page.waitForTimeout(2500);
  const after = await lit(opened.page);
  done(
    "the open camera moved meanwhile: the streets of its old field go out",
    before > 0 && after === 0,
    `${before} then ${after}`,
  );
  // Worked out on the page in the field it has now: its sheet still says what it films.
  const inField = await opened.page.evaluate(
    () =>
      window.__map.getLayer("focus-streets-live") &&
      window.__map.queryRenderedFeatures({ layers: ["focus-streets-live"] }).length,
  );
  done("the streets in its field at the new place light instead", inField > 0, String(inField));
  // Its reach tags are placed around where it is now, and off its frame: around its old place, a
  // tag went under its sticker.
  const tags = await opened.page.evaluate(
    (to) => {
      const m = window.__map;
      const at = m.getSource("focus-camera")._data;
      const c = m.project(to);
      const under = m
        .querySourceFeatures("focus-points")
        .map((f) => m.project(f.geometry.coordinates))
        .filter((p) => Math.abs(p.y - c.y) < 40 && p.x + 31 < c.x + 27 && p.x + 31 > c.x - 100);
      return { at: (at.geojson ?? at).features[0]?.geometry.coordinates, under: under.length };
    },
    [MOVED_TO[1], MOVED_TO[0]],
  );
  done(
    "its reach tags go from where it is now, none under its sticker",
    near(tags.at, [MOVED_TO[1], MOVED_TO[0]]) && tags.under === 0,
    JSON.stringify(tags),
  );
  await opened.context.close();
  const answer = await h.api(
    null,
    "GET",
    `/api/live?bbox=${[AREA.center[0] - 0.01, AREA.center[1] - 0.006, AREA.center[0] + 0.01, AREA.center[1] + 0.006].join(",")}`,
  );
  done(
    "the API lists the four changes",
    answer.features.length === 4,
    `${answer.features.length}: ${answer.features.map((f) => f.properties.c).join(", ")}`,
  );

  // --- each change shows after a pan ---------------------------------------------------------
  for (const { page, name, sizes, format } of pages.map((p, i) => ({
    ...p,
    format: i % 2 ? "phone" : "wide",
  }))) {
    const { ok, ms } = await pan(
      page,
      AREA,
      (ids) => {
        const m = window.__map;
        const live = m
          .queryRenderedFeatures({ layers: ["cameras~live"] })
          .map((f) => f.properties.id);
        return ids.every((id) => live.includes(id));
      },
      [ADDED, CAM.m1.id, CAM.op.id],
    );
    done(
      `${name}: the pan draws the living layer`,
      ok,
      `${ms} ms, answers ${sizes.join("+")} bytes${ok ? "" : `, ${await state(page)}`}`,
    );
    console.log(`     ${name}: pan to drawn ${ms} ms, /api/live ${sizes.join(", ")} bytes`);
    const r = await snapshot(page);
    const mlonlat = [MOVED_TO[1], MOVED_TO[0]];
    done(`${name}: the added camera drawn`, Boolean(r.live[ADDED]), Object.keys(r.live).join(" "));
    done(
      `${name}: the moved camera at its new place, the tiles' one masked`,
      near(r.live[CAM.m1.id]?.at, mlonlat) && !r.tiles[CAM.m1.id],
      JSON.stringify({ live: r.live[CAM.m1.id], tiles: r.tiles[CAM.m1.id] }),
    );
    done(
      `${name}: its field from the API's bands, the tiles' masked`,
      r.liveBands.includes(numericId(CAM.m1.id)) && !r.tileBands.includes(numericId(CAM.m1.id)),
      `live ${r.liveBands.length} cameras, tiles ${r.tileBands.length}`,
    );
    done(
      `${name}: the reshaped camera as a dome, the tiles' one masked`,
      r.live[CAM.op.id]?.k === "dome" && !r.tiles[CAM.op.id],
      JSON.stringify({ live: r.live[CAM.op.id], tiles: r.tiles[CAM.op.id] }),
    );
    done(`${name}: the removed camera drawn by neither`, !r.live[CAM.n1.id] && !r.tiles[CAM.n1.id]);
    const old = await page.evaluate(() => {
      const m = window.__map;
      const layers = m
        .getStyle()
        .layers.filter((l) => /^proposal/.test(l.id))
        .map((l) => l.id);
      return m.queryRenderedFeatures({ layers }).length;
    });
    done(`${name}: the old pending marks draw nothing (published on receipt)`, old === 0, `${old}`);
    // The streets it films, worked out on the page, from afar too; or a dot, where it meets none.
    const since = () =>
      page.evaluate(
        (added) => {
          const m = window.__map;
          const q = (id) => (m.getLayer(id) ? m.queryRenderedFeatures({ layers: [id] }) : []);
          return {
            streets: q("live-streets").length,
            far: [
              ...new Set(
                ["streetless", "live-streets"]
                  .flatMap((id) => (m.getSource(id) ? m.querySourceFeatures(id) : []))
                  .map((f) => f.properties.id),
              ),
            ].filter((id) => added.includes(id)),
          };
        },
        [ADDED, CAM.m1.id, CAM.n1.id],
      );
    // Drawn after the cameras (a source of their own, worked out once the tiles are in).
    const asked = Date.now();
    let near16 = await since();
    while (!near16.streets && Date.now() - asked < 3000) {
      await page.waitForTimeout(50);
      near16 = await since();
    }
    done(
      `${name}: the streets they film are coloured, within 3 s of the cameras`,
      near16.streets > 0,
      `${near16.streets}, ${Date.now() - asked} ms after them`,
    );
    await page.screenshot({ path: join(OUT, `${name.replace(" ", "-")}.png`) });
    await pan(page, { ...AREA, zoom: 13 }, () => window.__map.areTilesLoaded());
    await page.waitForTimeout(700);
    const far = await since();
    done(
      `${name}: from afar what the added and the moved cameras film is drawn, nothing of the removed one`,
      far.far.sort().join() === [ADDED, CAM.m1.id].sort().join(),
      far.far.join(" "),
    );
    await pan(page, AREA, () => window.__map.areTilesLoaded());
    done(
      `${name}: a tap on the moved camera opens it`,
      await tap(page, format, CAM.m1.id, mlonlat),
    );
    await page.keyboard.press("Escape");
    await page.evaluate((v) => window.__map.jumpTo(v), AREA);
    await page.waitForTimeout(300);
    done(
      `${name}: a tap on the added camera opens it`,
      await tap(page, format, ADDED, [ADD.a1.at[1], ADD.a1.at[0]]),
    );
    await page.keyboard.press("Escape");
    await page.evaluate((v) => window.__map.jumpTo(v), AWAY);
  }

  // --- a link to a reshaped camera, the API slow: the living layer's camera opened ----------------
  for (const engine of ["chromium", "webkit"]) {
    const link = await open(browsers[engine], engine, "wide", AREA, `?cam=${CAM.op.id}`);
    const selected = await link.page
      .waitForFunction(
        (id) => {
          const m = window.__map;
          const live = m.queryRenderedFeatures({ layers: ["camera-selected~live"] });
          const tiles = m.queryRenderedFeatures({ layers: ["camera-selected"] });
          return live.some((f) => f.properties.id === id) && tiles.length === 0;
        },
        CAM.op.id,
        { timeout: 20000, polling: 200 },
      )
      .then(() => true)
      .catch(() => false);
    done(`${engine}: a link waits for a slow living layer and opens its camera`, selected);
    await link.context.close();
  }

  // --- under a filter, from afar: a dot for each camera kept, from the build's own table ------------
  // (every shape but one, so that all of them are kept). Where each is now, and where it was.
  const FAR = { ...AREA, zoom: 13 };
  const SPOTS = {
    removed: CAM.n1.at,
    from: CAM.m1.at,
    moved: MOVED_TO,
    added: ADD.a1.at,
  };
  const keptAre = (page, want) =>
    page
      .waitForFunction(
        ([spots, want]) => {
          const at =
            window.__map.getSource("kept-cameras")?.serialize().data.geometry.coordinates ?? [];
          const on = ([lat, lon]) =>
            at.some(([x, y]) => Math.abs(x - lon) < 3e-5 && Math.abs(y - lat) < 3e-5);
          window.__kept = Object.keys(spots).filter((k) => on(spots[k]));
          return at.length > 0 && window.__kept.join() === want.join();
        },
        [SPOTS, want],
        { timeout: 20000, polling: 200 },
      )
      .then(() => true)
      .catch(() => false);
  const filtered = [];
  for (const [engine, format] of [
    ["chromium", "wide"],
    ["webkit", "phone"],
  ]) {
    const p = await open(
      browsers[engine],
      engine,
      format,
      FAR,
      "?forme=dome,multidome,fixed,ptz,panorama,alpr,unknown",
    );
    filtered.push(p);
    const ok = await keptAre(p.page, ["moved", "added"]);
    const kept = await p.page.evaluate(() => window.__kept?.join(" "));
    done(
      `${p.name}: under a filter from afar, the removed camera has no dot, the moved and the added ones where they are`,
      ok,
      kept,
    );
  }

  // --- undone: back to the tiles' --------------------------------------------------------------
  await undo();
  await new Promise((r) => setTimeout(r, TTL_MS));
  for (const { page, name, context } of filtered) {
    await page.evaluate((v) => window.__map.jumpTo(v), { ...FAR, zoom: 13.2 });
    const ok = await keptAre(page, ["removed", "from"]);
    done(
      `${name}: undone, under a filter their dots come back without a reload`,
      ok,
      await page.evaluate(() => window.__kept?.join(" ")),
    );
    await context.close();
  }
  for (const { page, name } of pages) {
    const { ok, ms } = await pan(
      page,
      AREA,
      (ids) => {
        const m = window.__map;
        const tiles = m.queryRenderedFeatures({ layers: ["cameras"] }).map((f) => f.properties.id);
        const live = m.queryRenderedFeatures({ layers: ["cameras~live"] });
        return live.length === 0 && ids.every((id) => tiles.includes(id));
      },
      [CAM.m1.id, CAM.op.id, CAM.n1.id],
    );
    done(`${name}: undone, the tiles' cameras again and nothing live`, ok, `${ms} ms`);
    const left = await page
      .waitForFunction(
        () => {
          const m = window.__map;
          return !m.getLayer("live-streets") || !m.querySourceFeatures("live-streets").length;
        },
        null,
        { timeout: 5000 },
      )
      .then(() => 0)
      .catch(() => 1);
    done(`${name}: undone, no street of theirs is left`, left === 0);
    const r = await snapshot(page);
    done(
      `${name}: the moved camera back at its tiles' place`,
      near(r.tiles[CAM.m1.id]?.at, [CAM.m1.at[1], CAM.m1.at[0]]) && !r.live[ADDED],
      JSON.stringify(r.tiles[CAM.m1.id]),
    );
  }
} catch (e) {
  done("run", false, String(e).split("\n")[0]);
} finally {
  for (const p of pages) await p.context.close().catch(() => {});
  for (const b of Object.values(browsers ?? {})) await b.close().catch(() => {});
  await h.stopServers();
  h.closeProxy();
}
console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);
