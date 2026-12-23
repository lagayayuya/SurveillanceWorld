// The editor's overlays on the map stand where the map draws their point (the author's iPhone
// reports of 2026-12: « the camera is saved lower than the place aimed at », and in
// « Direction » the camera's pin above its field's apex, the field drawn straight below it).
// On a phone format (390 × 845), on the states' servers (states/harness.mjs: the throwaway
// API on the CI build, real previews, real sends), measured on geometry only:
//   position  the point under the pin's tip, read on the screen (the map's canvas as drawn,
//             its projection), is the point the send carries (POST /api/contributions:
//             the add's lon / lat, or the move's), within TOL_PX at the map's zoom;
//   aim       the pin's tip stands on the field's apex (the preview's `position`, where the
//             server draws the field from) and the crosshair on the map's centre (the point
//             aimed, on a phone), each within TOL_PX; the direction sent is the bearing from
//             the apex to the point under the crosshair as drawn, within TOL_DEG.
// Two journeys: « ＋ Ajouter » from the map, no sheet open (go/ajouter: the place, what is seen,
// the direction on the map, the name, the send); « Modifier » from
// a camera's sheet (go/modifier: its position's pencil, the map sliding under the pin,
// « valider »; its direction's pencil, the target, « valider »; « envoyer » in the sheet's
// foot), three ways: the sheet as it opens put at full first (the editor brings it to half),
// the sheet left at half, and a line (the height) opened and answered before.
// Three conditions per engine:
//   plain     the page as it opens;
//   ios-rect  the fault of an iPhone's zoomed page injected (WebKit bug 257375, « elem.
//             getBoundingClientRect does not include visualViewport.offsetLeft »: on a zoomed
//             and panned page, iOS Safari gives the rects short of the visual viewport's
//             offset, while a `position: fixed` element is laid out without it): every
//             getBoundingClientRect / getClientRects of the page returns its rect moved by
//             -IOS_OFFSET. The measures go through Playwright (its own world: boundingBox,
//             not the page's patched functions), so they read the page as drawn;
//   zoomed    Chromium only: the page really zoomed (CDP Emulation.setPageScaleFactor) and
//             the visible part moved down to the editor's paper, as on the capture.
// What this cannot show: Playwright's WebKit is not iOS (no pinch, no zoom on a field, no
// Safari toolbar); ios-rect reproduces the reported symptom of iOS, not its cause, and a
// real iPhone must confirm.
// The hooks the measures need are in HOOKS below: the only lines a new skin updates.
//   STATES_PORTS=app,static,api node bench/smoke-overlay.mjs [--browser webkit|chromium]
//     [--only plain|ios-rect|zoomed]
import { chromium, webkit } from "playwright";
import { DOME, FREE, frameContext } from "./score-kit.mjs";
import { COOKIE } from "./session.mjs";
import {
  APP,
  closeProxy,
  givePoints,
  login,
  resetContributions,
  startServers,
  stopServers,
  takenPorts,
} from "./states/harness.mjs";
import { kit } from "./states/kit.mjs";
import { launchOptions, pageErrors } from "./ui.mjs";

/** The interface's hooks: what is tapped, and the two marks measured on the screen. */
const HOOKS = {
  // « Modifier » in the camera's sheet (go/modifier/carte.ts).
  sheet: "[data-go='shell.panel']",
  /** The handle's bar (its first child), which steps the sheet when tapped. */
  grab: "[data-go='shell.grab'] > :first-child",
  pencil: (info) => `[data-go='fiche.line'][data-line='${info}'] [data-go='fiche.edit']`,
  mapLine: (info) => `[data-go='modifier.line'][data-line='${info}']`,
  mapOk: "[data-go='modifier.line'] [data-go='modifier.map-ok']:not([aria-disabled='true'])",
  heightFirst: "[data-go='modifier.choice'][data-field='mount'][data-answer='first']",
  sheetSend: "[data-go='modifier.send']:not([aria-disabled='true'])",
  /** The pin's tip: its centre is the point placed. */
  sheetPinTip: "[data-go='modifier.pin'] [data-go='modifier.pin-tip']",
  /** The camera's mark: its centre is the point the field starts from. */
  sheetCamera: "[data-go='modifier.map-camera']",
  sheetTarget: "[data-go='modifier.target']",
  // « ＋ Ajouter » (go/ajouter): its place is a map line as « Modifier »'s, the lines are the
  // sheet's own, the name's dialog asks before the send.
  addButton: "#fab-add:not([hidden]):not([aria-disabled='true'])",
  addLine: (info) => `[data-go='ajouter.line'][data-line='${info}'] [data-go='ajouter.edit']`,
  shapeDome: "[data-go='modifier.choice'][data-field='shape'][data-answer='dome']",
  addSend: "[data-go='ajouter.send']:not([aria-disabled='true'])",
  nameKeep: "[data-go='noms.keep']",
};
/** On the screen, in CSS px: a pin or a crosshair this far from its point is a bug. */
const TOL_PX = 2;
/** The direction sent against the bearing to the crosshair as drawn (the API's integer
 * degrees, the crosshair ~120 px away: 2 px is about 1°). */
const TOL_DEG = 2;
/** The visual viewport's offset an iPhone's zoomed page left out of its rects (CSS px): the
 * capture's pin stood about 100 px above its field, with little sideways. */
const IOS_OFFSET = [12, 64];
const PHONE = { width: 390, height: 845 };

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const engineName = arg("--browser", "webkit");
const only = arg("--only", null);
const engine = { webkit, chromium }[engineName];
if (!engine) {
  console.log(`FAIL unknown --browser ${engineName}`);
  process.exit(2);
}

const checks = [];
let where = "";
function check(name, ok, detail = "") {
  checks.push({ name, ok, detail });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${engineName} ${where}] ${name}${detail ? ` — ${detail}` : ""}`,
  );
}

const rad = Math.PI / 180;
/** The bearing from a to b (lon, lat), degrees (participate/complete.ts bearing, unrounded). */
function bearing(a, b) {
  const [l1, p1, l2, p2] = [a[0] * rad, a[1] * rad, b[0] * rad, b[1] * rad];
  const y = Math.sin(l2 - l1) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l2 - l1);
  return (Math.atan2(y, x) / rad + 360) % 360;
}
const angleGap = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

/** The page's rects short of a visual viewport offset, as an iPhone's zoomed page gives them
 * (an init script: before the app runs). */
function injectIosRects(context) {
  return context.addInitScript(([dx, dy]) => {
    const rect = Element.prototype.getBoundingClientRect;
    const rects = Element.prototype.getClientRects;
    const shift = (r) => new DOMRect(r.x - dx, r.y - dy, r.width, r.height);
    Element.prototype.getBoundingClientRect = function () {
      return shift(rect.call(this));
    };
    Element.prototype.getClientRects = function () {
      return [...rects.call(this)].map(shift);
    };
  }, IOS_OFFSET);
}

/** The centre of `selector` on the screen as drawn (Playwright's box, not the page's
 * functions). */
async function centre(page, selector) {
  const b = await page.locator(selector).first().boundingBox();
  return b ? [b.x + b.width / 2, b.y + b.height / 2] : null;
}

/** Where (lon, lat) is drawn on the screen, and what is drawn at a screen point: the
 * canvas's box as drawn plus the map's own projection. */
function mapFrame(page) {
  // The canvas's box read at each measure (the map's container is the whole page).
  const box = () => page.locator(".maplibregl-canvas").first().boundingBox();
  return {
    toScreen: async (ll) =>
      page.evaluate(
        ([ll, c]) => {
          const p = window.__map.project(ll);
          return [c.x + p.x, c.y + p.y];
        },
        [ll, await box()],
      ),
    toLngLat: async (xy) =>
      page.evaluate(
        ([xy, c]) => window.__map.unproject([xy[0] - c.x, xy[1] - c.y]).toArray(),
        [xy, await box()],
      ),
    /** Metres per CSS px at the map's zoom and latitude. */
    mPerPx: () =>
      page.evaluate(() => {
        const m = window.__map;
        const lat = (m.getCenter().lat * Math.PI) / 180;
        return (40075016.686 * Math.cos(lat)) / (512 * 2 ** m.getZoom());
      }),
  };
}

const px = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : Number.POSITIVE_INFINITY);
const metres = (a, b) => {
  const k = Math.cos(a[1] * rad);
  return Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 111320);
};
const fmt = (p) => (p ? p.map((v) => Math.round(v * 10) / 10) : p);
const fmtBox = (b) => (b ? fmt([b.x, b.y, b.width, b.height]) : b);

/** The map slid by (dx, dy) CSS px as a finger slides it (no animation), then at rest with
 * the server's answer for where it rests. */
async function slide(page, dx, dy) {
  // The last answer the page read: one it gave up for a newer question has no body left.
  let read = null;
  const answered = async (r) => {
    if (!/\/api\/modify\/preview/.test(r.url())) return false;
    const body = await r.json().catch(() => null);
    read = body ?? read;
    return body !== null;
  };
  page.on("response", answered);
  const answer = page.waitForResponse(answered, { timeout: 20000 });
  await page.evaluate(([x, y]) => window.__map.panBy([x, y], { duration: 0 }), [dx, dy]);
  await answer;
  await page.waitForTimeout(500);
  page.off("response", answered);
  return read;
}

/** The position view, the map slid: the pin's tip against the map, the point under it. */
async function positionStep(page, frame, label, pinTip = HOOKS.sheetPinTip) {
  const answer = await slide(page, 23, -31);
  const tip = await centre(page, pinTip);
  const pinAt = answer?.position ?? null;
  const drawn = pinAt ? await frame.toScreen(pinAt) : null;
  check(
    `${label}, position: the pin's tip on the point the server placed (within ${TOL_PX} px)`,
    px(tip, drawn) <= TOL_PX,
    `tip ${JSON.stringify(fmt(tip))}, point drawn at ${JSON.stringify(fmt(drawn))}, ${px(tip, drawn).toFixed(1)} px`,
  );
  return { tipLngLat: await frame.toLngLat(tip), mPerPx: await frame.mPerPx() };
}

/** The aim view, the map slid: the pin on the field's apex, the crosshair on the centre. */
async function aimStep(
  page,
  frame,
  label,
  marks = { pin: HOOKS.sheetCamera, target: HOOKS.sheetTarget },
) {
  await page.waitForTimeout(1200);
  // The crosshair ~120 px north-east of the camera, well past the minimum.
  const answer = await slide(page, 70, -100);
  // The apex: the preview's position (both journeys place the camera first).
  const apex = answer?.position ?? null;
  const tip = await centre(page, marks.pin);
  const target = await centre(page, marks.target);
  const apexDrawn = apex ? await frame.toScreen(apex) : null;
  const centreDrawn = await frame.toScreen(
    await page.evaluate(() => window.__map.getCenter().toArray()),
  );
  check(
    `${label}, direction: the pin's tip on the field's apex (within ${TOL_PX} px)`,
    px(tip, apexDrawn) <= TOL_PX,
    `tip ${JSON.stringify(fmt(tip))}, apex drawn at ${JSON.stringify(fmt(apexDrawn))}, ${px(tip, apexDrawn).toFixed(1)} px`,
  );
  check(
    `${label}, direction: the crosshair on the point aimed, the map's centre (within ${TOL_PX} px)`,
    px(target, centreDrawn) <= TOL_PX,
    `crosshair ${JSON.stringify(fmt(target))}, centre drawn at ${JSON.stringify(fmt(centreDrawn))}, ${px(target, centreDrawn).toFixed(1)} px`,
  );
  return { apex, aimed: target ? await frame.toLngLat(target) : null };
}

/** The send's pieces (POST /api/contributions), once « Envoyer » is tapped. */
function sends(page) {
  const bodies = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && /\/api\/contributions$/.test(r.url()))
      bodies.push(r.postDataJSON());
  });
  return bodies;
}
/** The pieces of `kinds` sent, 20 s at most. */
async function waitSent(page, bodies, kinds) {
  for (let i = 0; i < 100 && !kinds.every((k) => bodies.some((b) => b?.kind === k)); i++)
    await page.waitForTimeout(200);
}

/** What the send carries against what the screen showed. */
function checkSent(label, bodies, kind, pos, aim) {
  const piece = bodies.find((b) => b?.kind === kind);
  const at = piece ? [piece.lon, piece.lat] : null;
  const gap = at ? metres(pos.tipLngLat, at) / pos.mPerPx : Number.POSITIVE_INFINITY;
  check(
    `${label}: the ${kind} sent is the point under the pin's tip (within ${TOL_PX} px)`,
    gap <= TOL_PX,
    `sent ${JSON.stringify(at)}, under the tip ${JSON.stringify(pos.tipLngLat?.map((v) => +v.toFixed(7)))}, ${gap.toFixed(1)} px`,
  );
  const dir = bodies.find((b) => b?.kind === "direction");
  const want = aim.apex && aim.aimed ? bearing(aim.apex, aim.aimed) : null;
  check(
    `${label}: the direction sent is the bearing from the apex to the crosshair as drawn (within ${TOL_DEG}°)`,
    dir && want !== null && angleGap(dir.direction, want) <= TOL_DEG,
    `sent ${dir?.direction}, drawn ${want?.toFixed(1)}`,
  );
}

/** « ＋ Ajouter » from the map (no sheet): the place and « valider », a dome, the direction on
 * the map and « valider », « envoyer », the drawn name kept. */
async function addJourney(page, k, frame, onEditor) {
  const label = "« Ajouter », no sheet";
  const bodies = sends(page);
  const answers = [];
  page.on("response", (r) => {
    if (r.request().method() === "POST" && /\/api\/contributions$/.test(r.url()))
      answers.push(r.status());
  });
  await k.open(`#19/${FREE[0]}/${FREE[1]}`);
  await page.waitForSelector(HOOKS.addButton, { timeout: 30000 });
  await k.tap(HOOKS.addButton);
  await page.waitForSelector(HOOKS.mapLine("position"), { timeout: 20000 });
  await page.waitForTimeout(1000);
  await onEditor();
  const pos = await positionStep(page, frame, label, HOOKS.sheetPinTip);
  await k.tap(HOOKS.mapOk);
  await page.waitForSelector(HOOKS.addLine("shape"), { timeout: 20000 });
  await page.waitForTimeout(500);
  await k.tap(HOOKS.addLine("shape"));
  await k.tap(HOOKS.shapeDome);
  await page.waitForTimeout(500);
  await k.tap(HOOKS.addLine("direction"));
  await page.waitForSelector(HOOKS.mapLine("direction"), { timeout: 20000 });
  const aim = await aimStep(page, frame, label, {
    pin: HOOKS.sheetCamera,
    target: HOOKS.sheetTarget,
  });
  await k.tap(HOOKS.mapOk);
  await page.waitForSelector(HOOKS.mapLine("direction"), { state: "detached", timeout: 20000 });
  await page.waitForTimeout(500);
  await k.tap(HOOKS.addSend);
  await page.waitForSelector(HOOKS.nameKeep, { timeout: 20000 });
  await k.tap(HOOKS.nameKeep);
  await waitSent(page, bodies, ["add", "direction"]);
  checkSent(label, bodies, "add", pos, aim);
  // The real API took the add (every answer 2xx: a refused one would still have left), and the
  // sheet of the new camera opens at its address. (The states' throwaway database holds no
  // « add_camera » template and takes the bench's accounts in review: GET /api/camera answers
  // 404 for the added camera there, so its sheet's content and the living layer's drawing of it
  // are proven by smoke-ajouter's mocked API, not here.)
  await page
    .waitForFunction(() => /[?&]cam=c[0-9a-f]{12}/.test(location.search), null, { timeout: 20000 })
    .catch(() => {});
  check(
    `${label}: the real API took the add (2xx), the new camera's sheet opens at ?cam=c…`,
    answers.length > 0 &&
      answers.every((st) => st >= 200 && st < 300) &&
      /[?&]cam=c[0-9a-f]{12}/.test(await page.evaluate(() => location.search)) &&
      (await page.locator("[data-go='fiche']").count()) === 1,
    `statuses ${JSON.stringify(answers)}`,
  );
}

/** The phone's sheet stepped by its handle until it is at `state` (peek, half, full). */
async function sheetAt(page, state) {
  for (let i = 0; i < 6; i++) {
    if ((await page.evaluate(() => document.body.dataset.sheet)) === state) return;
    const b = await page.locator(HOOKS.grab).boundingBox();
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(500);
  }
  throw new Error(`the sheet never at ${state}`);
}

/** « Modifier » from a camera's sheet (`way`: "full", the sheet put at full first; "half",
 * left at half; "line", the height answered before): its position's pencil, the map slid,
 * « valider », its direction's pencil, the target, « valider », « envoyer ». */
function modifyJourney(way) {
  return async (page, k, frame, onEditor) => {
    const label = `« Modifier », from the sheet (${way})`;
    const bodies = sends(page);
    // « déplacer la caméra d'un·e autre » is the arpenteur's (rules/game.yaml): the sheet shows
    // the position's pencil to an account that has it.
    givePoints("ana", 300);
    await k.open(`?cam=${DOME.id}#19/${DOME.at[0]}/${DOME.at[1]}`);
    await page.waitForSelector(HOOKS.pencil("position"), { timeout: 30000 });
    // The sheet's answer, then the editor's module (main.ts loads it apart).
    await page.waitForTimeout(1500);
    if (way === "full") await sheetAt(page, "full");
    if (way === "half") await sheetAt(page, "half");
    if (way === "line") {
      await k.tap(HOOKS.pencil("height"));
      await k.tap(HOOKS.heightFirst);
      await page.waitForTimeout(300);
    }
    await k.tap(HOOKS.pencil("position"));
    await page.waitForSelector(HOOKS.mapLine("position"), { timeout: 20000 });
    await page.waitForTimeout(1000);
    const shown = await page.evaluate(() => document.body.dataset.sheet);
    const boxes = await Promise.all(
      ["modifier.map-back", "modifier.map-ok"].map((h) =>
        page.locator(`[data-go='modifier.line'] [data-go='${h}']`).boundingBox(),
      ),
    );
    check(
      `${label}: on the map the sheet at half, its line's buttons inside the screen`,
      shown === "half" &&
        boxes.every(
          (b) =>
            b &&
            b.x >= 0 &&
            b.y >= 0 &&
            b.x + b.width <= PHONE.width &&
            b.y + b.height <= PHONE.height,
        ),
      `${shown} ${JSON.stringify(boxes.map(fmtBox))}`,
    );
    await onEditor();
    const pos = await positionStep(page, frame, label, HOOKS.sheetPinTip);
    await k.tap(HOOKS.mapOk);
    await page.waitForSelector(HOOKS.mapLine("position"), { state: "detached", timeout: 20000 });
    await page.waitForTimeout(500);
    await k.tap(HOOKS.pencil("direction"));
    await page.waitForSelector(HOOKS.mapLine("direction"), { timeout: 20000 });
    const aim = await aimStep(page, frame, label, {
      pin: HOOKS.sheetCamera,
      target: HOOKS.sheetTarget,
    });
    await k.tap(HOOKS.mapOk);
    await page.waitForSelector(HOOKS.mapLine("direction"), { state: "detached", timeout: 20000 });
    await page.waitForTimeout(500);
    await k.tap(HOOKS.sheetSend);
    await waitSent(page, bodies, ["move", "direction", ...(way === "line" ? ["height"] : [])]);
    checkSent(label, bodies, "move", pos, aim);
  };
}

/** A phone page under `condition` (`zoomed`: from the editor's first screen on). */
async function run(browser, condition, journey, paper) {
  const context = await frameContext(browser, PHONE, { login, cookie: COOKIE, app: APP });
  try {
    if (condition === "ios-rect") await injectIosRects(context);
    const page = await context.newPage();
    const errors = [];
    pageErrors(page, (e) => errors.push(e));
    const k = kit(page, context, { device: "phone", mode: "clair" });
    const cdp = condition === "zoomed" ? await context.newCDPSession(page) : null;
    let vv = null;
    let sheet = null;
    const height = () =>
      page.evaluate(() => document.querySelector("[data-go='shell.panel']")?.offsetHeight ?? 0);
    // The page zoomed, its visible part moved down onto the editor's paper (the capture).
    const onEditor = async () => {
      if (!cdp) return;
      const before = await height();
      await cdp.send("Emulation.setPageScaleFactor", { pageScaleFactor: 1.25 });
      await page.waitForTimeout(300);
      await page.locator(paper).evaluate((e) => e.scrollIntoView({ block: "end" }));
      await page.waitForTimeout(300);
      vv = await page.evaluate(() => [visualViewport.scale, visualViewport.offsetTop]);
      sheet = [before, await height()];
    };
    await journey(page, k, mapFrame(page), onEditor);
    if (condition === "ios-rect") {
      // The page's rects moved, Playwright's measures not: the fault is in, the measures true.
      const sel = ".maplibregl-canvas";
      const pageRect = await page.locator(sel).evaluate((e) => e.getBoundingClientRect().toJSON());
      const drawn = await page.locator(sel).boundingBox();
      check(
        "the injected fault: the page's rects moved, Playwright's measures not",
        Math.abs(drawn.x - pageRect.x - IOS_OFFSET[0]) < 0.5 &&
          Math.abs(drawn.y - pageRect.y - IOS_OFFSET[1]) < 0.5,
        JSON.stringify({ page: [pageRect.x, pageRect.y], drawn: [drawn.x, drawn.y] }),
      );
    }
    if (cdp) {
      check(
        "the page was zoomed, its visible part moved down",
        vv && vv[0] > 1.1 && vv[1] > 0,
        JSON.stringify(vv),
      );
      // The zoomed page's visible height is told in its own pixels: the sheet took it for a
      // smaller screen, and the map slid.
      check(
        "the page zoomed: the sheet keeps its height",
        sheet && sheet[0] > 0 && sheet[0] === sheet[1],
        JSON.stringify(sheet),
      );
    }
    check("no page error", errors.length === 0, errors.join(" / "));
  } catch (e) {
    check(
      "the journey",
      false,
      String(e?.stack ?? e)
        .split("\n")
        .slice(0, 3)
        .join(" / "),
    );
  } finally {
    await context.close();
  }
}

const taken = await takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
let browser = null;
try {
  await startServers();
  browser = await engine.launch(launchOptions(engineName));
  const conditions =
    engineName === "chromium" ? ["plain", "ios-rect", "zoomed"] : ["plain", "ios-rect"];
  for (const condition of conditions) {
    if (only && only !== condition) continue;
    where = condition;
    // Each journey on an empty database: an add before would be a duplicate here.
    const journeys = [
      [addJourney, HOOKS.sheet],
      ...["full", "half", "line"].map((way) => [modifyJourney(way), HOOKS.sheet]),
    ];
    for (const [journey, paper] of journeys) {
      resetContributions();
      await run(browser, condition, journey, paper);
    }
  }
} catch (e) {
  check("the run", false, String(e?.stack ?? e));
} finally {
  await browser?.close();
  await stopServers();
  closeProxy();
}
const failed = checks.filter((c) => !c.ok);
console.log(`${checks.length - failed.length} ok, ${failed.length} FAIL`);
process.exit(failed.length ? 1 : 0);
