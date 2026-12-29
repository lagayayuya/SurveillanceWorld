// How each state of docs/interface/states.md is produced on the CI extract. `id` is the
// catalogue's (same order, by screen); `run(k, fx)` leaves the page in that state (k:
// states/kit.mjs; fx: tests/apiserver.py's fixtures, a camera near a facade and the
// "Compléter" cameras); `seed`: the participation data it needs (states/seed.mjs, `empty`
// by default); `writes`: it sends something to the API (the data is set again after it);
// `who`: the account (ana by default); `devices`: only on these; `landscape`: the phone held
// in landscape; `ui`: only in this interface; `cnil`: only with --cnil, from a build made
// with VITE_CNIL_SIGNAL=true (the private preview's); `geolocation`: the position the
// browser gives, with its permission.
// Journeys that would send but are captured before or without it answer the API's
// POST /api/contributions themselves (`fakeSend`): nothing is stored, the screens behave as
// online.
import { api } from "./harness.mjs";
import { ADD, CAM } from "./seed.mjs";

const hash = ([lat, lon], z = 18) => `#${z}/${lat}/${lon}`;
const cam = (c, extra = "", z = 18) => `?cam=${c.id}${extra}${hash(c.at, z)}`;
const C = (id, lat, lon) => ({ id, at: [lat, lon] });

// Cameras of the CI extract (tests/fixtures/ci.osm.pbf, contributions applied by the CI
// build from tests/fixtures/contrib-ci.jsonl).
const FIXED = C("n1879237466", 48.896425, 2.239968); // public wall tube, checked 2022
const NEVER = C("n1835838252", 48.896952, 2.239633); // no check date
const DOME = C("n5442645358", 48.898154, 2.237327); // public dome, no direction, default height
const UNKNOWN = C("n9622344410", 48.897761, 2.239971); // type and operator unknown
const HOUSEHOLD = C("n1864927349", 48.897241, 2.239254); // answer: a private individual
const INDOOR = C("n2001235418", 48.896392, 2.238238); // private indoor: no field at all
const NOFIELD = C("n1925222794", 48.8960185, 2.23791); // field under 10 m2 (tiles `pv`)
const CHECK = C("n1932117216", 48.896421, 2.239843); // the same, and an OSM check date
const OSM_MOUNT = C("n1925222792", 48.895987, 2.237501); // OSM height 6 m, camera:angle 45, CNIL
const ANSWERED_MOUNT = C("n12035135119", 48.897946, 2.233871); // height + tilt answered
const LAMP = C("n13610509865", 48.900309, 2.241589); // tube on a street lamp, default height
const GONE = C("n1923568277", 48.895771, 2.239842); // validated "introuvable", on site
const MOVED_ON_SITE = C("n1925222790", 48.896031, 2.237693);
const MOVED_OFF_SITE = C("n1923568246", 48.895741, 2.239954);
const SEEN_OFF_SITE = C("n1925180657", 48.896119, 2.238198);
const DIRECTION_ANSWERED = C("n998633844", 48.897282, 2.238582);
const OPERATOR_ANSWERED = C("n9622344411", 48.897581, 2.240147);
const ADDED_ON_SITE = C("cadd000010000", 48.895957, 2.240695);
const ADDED_ANSWERED = C("cadd000020000", 48.897519, 2.234453);
const STREET = [48.8963, 2.2382]; // the cluster of the extract
const FREE = [48.8981364, 2.2403746]; // a facade, no camera within 20 m

// --- gestures shared by the states ---------------------------------------------------

/** The shell's « ＋ Ajouter » (the column of buttons' own, by its container). */
const ADD_BUTTON = "#fab-add";
const sheetBtn = (k, text) => k.page.locator("#sheet button", { hasText: text }).first();
// The sheet's facts: its rows (lot 3.2) and its box of
// default values.
const ROWS = "#sheet .sheet-facts";
const ASSUMED = "#sheet .sheet-assumed";

/** The punk sheet's paper scrolled by `px` (a phone's half-open sheet scrolls under its
 * head). */
const scrollPaper = async (k, px = 120) => {
  await k.page.evaluate((by) => {
    document.querySelector("#sheet .sheet-paper").scrollTop = by;
  }, px);
  await k.page.waitForTimeout(200);
};

/** The camera's sheet, opened by its ?cam= link (the phone at half height). */
const sheet = (k, c, extra = "") => k.open(cam(c, extra), { sheet: true });

/** Lot U: cara's validated move's camera (seed full), its sheet at its full height and its
 * « Historique » in view, once the API has answered. */
async function historySheet(k) {
  await sheet(k, CAM.v1);
  await k.page.waitForSelector('#sheet .sheet-history-slot[data-history="shown"]', {
    state: "attached",
    timeout: 15000,
  });
  await k.fullSheet();
  await k.show("#sheet .sheet-history");
}

/** Whether the build served shows the CNIL box (VITE_CNIL_SIGNAL=true): the sheet of a CI
 * camera whose tiles carry the signal, left open. Fails when its tiles no longer carry it
 * (`cnil`, what sheet.ts reads): no build would show the box there, and a preview build
 * would pass for one without it. */
export async function cnilShown(k) {
  await sheet(k, OSM_MOUNT);
  const signal = await k.page.evaluate(
    (id) =>
      window.__map
        .querySourceFeatures("detail", { sourceLayer: "cameras" })
        .find((c) => c.properties.id === id)?.properties.cnil,
    OSM_MOUNT.id,
  );
  if (Number(signal) !== 1)
    throw new Error(
      `${OSM_MOUNT.id} has no CNIL signal in the tiles served (cnil: ${signal}): the probe ` +
        "cannot tell a VITE_CNIL_SIGNAL=true build, give it a camera that has the signal",
    );
  return (await k.page.locator("#sheet .cnil").count()) > 0;
}

/** The filters (C-Filtres, go/filtres/, ?filtres): the bar's « filtres » on a wide screen,
 * « ⋯ » then « filtres » on a phone; the panel at the right, the phone's sheet full. */
async function filters(k) {
  if (k.phone) {
    await k.tap("[data-go='shell.menu']");
    await k.tap("[data-go='shell.menu.filters']");
  } else await k.tap("[data-go='shell.filters']");
  await k.page.waitForSelector("[data-go='filters.kind']", { timeout: 15_000 });
  await k.page.waitForTimeout(500);
}

/** The filters closed again (the shell's ✕), the screen before them back. */
async function closeFilters(k) {
  await k.tap(k.phone ? "[data-go='shell.close-sheet']" : "[data-go='shell.close']");
  await k.page.waitForTimeout(500);
}

async function openFilters(k, target) {
  await k.open(target);
  await filters(k);
}

/** The street view without a sheet: on a wide screen the open sheet covers the floating
 * buttons. */
const street = (k) => k.open(hash(STREET, 16.5));
const PRUDENT = '[data-go="shell.estimate"][aria-pressed="false"]';

/** Offline once the page and its tiles are in (no service worker: a page cannot load
 * offline). */
const offline = async (k) => {
  await k.context.setOffline(true);
  await k.page.waitForTimeout(300);
};

/** "Toujours là ?" then "Je ne la trouve pas" (twice: it asks to confirm). */
async function notFound(k) {
  await k.tap(sheetBtn(k, "Toujours là"));
  await k.tap(sheetBtn(k, "Je ne la trouve pas"));
  await k.tap(sheetBtn(k, "J'ai bien cherché"));
  await k.page.waitForSelector(".part-done");
  await k.page.waitForTimeout(800);
}

/** The CI extract has no multi-dome (tests/fixtures/ci.osm.pbf): the camera `id`'s tile
 * attributes read as one's (`k` multidome and `extra`), for the sheet only (the map still
 * draws its tile's sticker). From the next page load: set as main.ts names the map. */
async function asMultidome(page, id, extra) {
  await page.addInitScript(
    ([camera, more]) => {
      let map = null;
      Object.defineProperty(window, "__map", {
        configurable: true,
        get: () => map,
        set(m) {
          map = m;
          const own = m.querySourceFeatures.bind(m);
          m.querySourceFeatures = (source, options) =>
            own(source, options).map((f) =>
              String(f.properties?.id) === camera
                ? Object.assign(f, { properties: { ...f.properties, k: "multidome", ...more } })
                : f,
            );
        },
      });
    },
    [id, extra],
  );
}

const offsetLngLat = ([lat, lon], dx, dy) => [
  lon + dx / (111320 * Math.cos((lat * Math.PI) / 180)),
  lat + dy / 111320,
];

/** "Vos contributions", from a camera's sheet. */
async function mine(k) {
  await sheet(k, FIXED);
  await k.tap(k.page.locator("#sheet .part-link").first());
  await k.page.waitForSelector("#mine");
  await k.page.waitForTimeout(1500);
}

/** /revue, the suivi, as `who` (`query`: its tab, ?vue=), once the element of hook
 * `hook` is there (bench/smoke-suivi.mjs names them). */
async function suivi(k, query, hook) {
  await k.open(`revue${query ? `?${query}` : ""}`, { map: false });
  await k.page.waitForSelector(`[data-go="${hook}"]`, { timeout: 20000 });
  await k.page.waitForTimeout(400);
}

/** The sheet's map drawn (go/suivi/carte.ts). */
const drawn = (k) =>
  k.page.waitForSelector('[data-go="suivi.map-box"][data-drawn]', { timeout: 20000 });

/** The API's answer without a session (lot « comptes »). */
const SESSION_401 = (r) =>
  r.fulfill({ status: 401, contentType: "application/json", body: '{"error":"session"}' });
/** /revue's routes without the privileged entry's session (lot 2). */
const PRIVILEGED_401 = (r) =>
  r.fulfill({ status: 401, contentType: "application/json", body: '{"error":"privileged"}' });

/** Signed out, the map at the street level: the top bar's account button. */
async function signedOutMap(k) {
  await k.page.route("**/api/me", SESSION_401);
  await k.open(hash(STREET, 16.5));
}

/** V-Accueil: the welcome of a first visit (the shell's modal host, ?accueil). */
async function welcome(k) {
  await k.page.addInitScript(() => {
    try {
      localStorage.removeItem("lacarte.welcome");
    } catch {
      // about:blank has no storage.
    }
  });
  await k.open(hash(STREET, 16.5));
  await k.page.waitForSelector('[data-go="accueil.dialog"]');
  await k.page.waitForTimeout(800);
}

// --- the states, by screen, as in docs/interface/states.md ----------------------------------

export const STATES = [
  // Map
  { id: "map-no-data", run: (k) => k.open("") },
  { id: "map-z7-departements", run: (k) => k.open("#7.60/48.89/2.23") },
  { id: "map-z10-communes", run: (k) => k.open("#10.30/48.895/2.23") },
  { id: "map-z12-streets", run: (k) => k.open("#12.60/48.8977/2.2377") },
  { id: "map-z14-portions", run: (k) => k.open("#14.50/48.8977/2.2377") },
  { id: "map-z16-street", run: (k) => k.open(hash(STREET, 16.5)) },
  { id: "map-z18-street", run: (k) => k.open(hash([48.8979, 2.2378], 18.2)) },
  { id: "map-prudent", run: (k) => k.open(`?est=prudent${hash(STREET, 16.5)}`) },
  {
    id: "map-filtered-public",
    async run(k) {
      await k.open("#13.2/48.8965/2.2385");
      await filters(k);
      await k.tap("[data-go='filters.who'][data-id='pub']");
      await k.page.waitForTimeout(800);
      await closeFilters(k);
      await k.idle();
    },
  },
  { id: "map-filtered-advanced", run: (k) => k.open(`?f=fresh_never${hash(STREET, 16.5)}`) },
  { id: "map-filtered-empty", run: (k) => k.open(`?op=zzz${hash(STREET, 16.5)}`) },
  // Punk (DECISIONS 2026-10-09): the filters hide every filmed street of the view (z14.5, by
  // the filter bits there: PTZ, which no camera of the view is): the map's message.
  {
    id: "map-filtered-empty-streets",
    run: (k) => k.open(`?f=ptz${hash(STREET, 14.5)}`),
  },
  // Below the street level, a filter set in the street view: shapes and rows not counted.
  {
    id: "filters-street-active",
    run: (k) => openFilters(k, `?op=zzz${hash(STREET, 13.2)}`),
  },
  // Surveillance Go, a phone: the top bar's « ⋯ » menu open (go/shell.ts).
  {
    id: "shell-menu-open",
    devices: ["phone"],
    async run(k) {
      await street(k);
      await k.tap('[data-go="shell.menu"]');
      await k.page.waitForTimeout(300);
    },
  },
  {
    id: "map-focus",
    async run(k) {
      await sheet(k, FIXED);
      // A phone: the sheet down to its top, the map above it.
      if (k.phone) {
        await k.tap(".sheet-grab");
        await k.tap(".sheet-grab");
        await k.page.waitForTimeout(800);
      }
    },
  },
  {
    id: "map-focus-labels",
    devices: ["desktop"],
    async run(k) {
      await sheet(k, FIXED);
      // The mouse over the focused field: every level's reach.
      const p = await k.page.evaluate(
        (ll) => {
          const m = window.__map;
          const q = m.project(ll);
          const r = m.getCanvas().getBoundingClientRect();
          return { x: r.left + q.x, y: r.top + q.y };
        },
        offsetLngLat(FIXED.at, 0, -6),
      );
      await k.page.mouse.move(p.x, p.y);
      await k.page.waitForTimeout(800);
    },
  },
  {
    id: "map-focus-far",
    async run(k) {
      await sheet(k, FIXED);
      // Zoomed out around it, the camera in the part of the map the panels leave free (a
      // phone's sheet covers the middle of the screen).
      await k.jump({ center: [FIXED.at[1], FIXED.at[0]], zoom: 13.5 }, 500);
      await k.centreInFree([FIXED.at[1], FIXED.at[0]]);
      await k.idle(800);
    },
  },
  {
    id: "map-focus-far-filtered",
    async run(k) {
      // Verified less than a year ago: not this camera (2022), hidden with its marker.
      await sheet(k, FIXED, "&f=fresh_lt1");
      // Zoomed out around it, as `map-focus-far`.
      await k.jump({ center: [FIXED.at[1], FIXED.at[0]], zoom: 13.5 }, 500);
      await k.centreInFree([FIXED.at[1], FIXED.at[0]]);
      await k.idle(800);
    },
  },
  { id: "map-proposals-street", seed: "full", run: (k) => k.open(hash([48.8962, 2.238], 17.4)) },
  { id: "map-proposal-add", seed: "full", run: (k) => k.open(hash(ADD.a1.at, 18.6)) },
  { id: "map-gone-filter", run: (k) => k.open(`?f=gone${hash(GONE.at, 18.5)}`) },
  {
    id: "map-locate-follow",
    geolocation: { latitude: 48.8962, longitude: 2.2385, accuracy: 15 },
    async run(k) {
      await k.open(hash(STREET, 15));
      await k.tap("#fab-locate");
      await k.page.waitForSelector("#fab-locate[data-locate='follow']");
      await k.page.waitForTimeout(3000);
      await k.idle();
    },
  },
  {
    id: "map-locate-free",
    geolocation: { latitude: 48.8962, longitude: 2.2385, accuracy: 15 },
    async run(k) {
      await k.open(hash(STREET, 15));
      await k.tap("#fab-locate");
      await k.page.waitForTimeout(3000);
      await k.drag(-120, 0);
      await k.page.waitForSelector("#fab-locate[data-locate='free']");
      await k.idle();
    },
  },
  {
    id: "map-locate-error",
    async run(k) {
      await k.open(hash(STREET, 16.5));
      await k.tap("#fab-locate");
      await k.page.waitForSelector("#fab-locate.failed", { timeout: 10000 });
    },
  },
  {
    id: "map-add-zoom",
    async run(k) {
      // Punk: « ＋ Ajouter » is active from the street level (DECISIONS 2026-10-09).
      await k.open(hash(FREE, 14.6));
      await k.page.waitForSelector(ADD_BUTTON, { timeout: 30000 });
      await k.tap(ADD_BUTTON);
      await k.page.waitForTimeout(400);
    },
  },
  { id: "map-add-enabled", run: (k) => k.open(hash(FREE, 17.6)) },
  // Punk: « ＋ Ajouter » tapped at z16.4: the map zooms to z17, then the add opens.
  {
    id: "map-add-zooms-in",
    async run(k) {
      await k.open(hash(FREE, 16.4));
      await k.page.waitForSelector(`${ADD_BUTTON}:not([aria-disabled='true'])`, {
        timeout: 30000,
      });
      await k.tap(ADD_BUTTON);
      await k.page.waitForSelector("[data-go='ajouter.place']", { timeout: 20000 });
      await k.page.waitForTimeout(800);
    },
  },
  // « Liste des caméras » (punk, machine.ts CameraList) is hidden until further notice
  // (DECISIONS 2026-10-08): its states map-list, map-list-zoom and map-list-more are not
  // reachable (their captures opened it from the ticket's #list-open).
  {
    id: "map-queue-counter",
    async run(k) {
      await sheet(k, FIXED);
      await offline(k);
      await notFound(k);
      await k.page.keyboard.press("Escape");
      await k.page.waitForTimeout(800);
    },
  },
  { id: "map-debug", run: (k) => k.open(cam(FIXED, "&debug=1"), { sheet: true }) },
  {
    id: "map-landscape",
    devices: ["phone"],
    landscape: true,
    async run(k) {
      // The sheet at its tallest: 60 % of the height at most.
      await sheet(k, FIXED);
      await k.fullSheet();
    },
  },
  // The punk buttons (theme/punk/buttons.css): a hover and a press held on a wide screen,
  // the keyboard focus on both.
  {
    id: "button-estimate-hover",
    devices: ["desktop"],
    async run(k) {
      await street(k);
      await k.hover(PRUDENT);
    },
  },
  {
    id: "button-estimate-press",
    devices: ["desktop"],
    async run(k) {
      await street(k);
      await k.hold(PRUDENT);
    },
  },
  {
    id: "button-estimate-focus",
    async run(k) {
      await street(k);
      await k.keyFocus('[data-go="shell.estimate"]');
    },
  },
  {
    id: "button-fab-hover",
    devices: ["desktop"],
    async run(k) {
      await street(k);
      await k.hover("#fab-locate");
    },
  },
  {
    id: "button-fab-press",
    devices: ["desktop"],
    async run(k) {
      await street(k);
      await k.hold("#fab-locate");
    },
  },
  {
    id: "button-fab-press-reduced",
    devices: ["desktop"],
    async run(k) {
      await k.page.emulateMedia({ reducedMotion: "reduce" });
      await street(k);
      await k.hold("#fab-locate");
    },
  },
  {
    id: "button-fab-focus",
    async run(k) {
      await street(k);
      await k.keyFocus("#fab-locate");
    },
  },

  // Filters and legend
  { id: "filters-z7", run: (k) => openFilters(k, "#7.60/48.89/2.23") },
  { id: "filters-z10", run: (k) => openFilters(k, "#10.30/48.895/2.23") },
  { id: "filters-z13", run: (k) => openFilters(k, "#13.2/48.8965/2.2385") },
  { id: "filters-z14", run: (k) => openFilters(k, "#14.50/48.8977/2.2377") },
  { id: "filters-z16", run: (k) => openFilters(k, hash(STREET, 16.5)) },
  // The bare map's legend box (go/filtres/legende.ts): the streets' colours, the areas' classes,
  // the classes' explanation open.
  {
    id: "map-legend-streets",
    async run(k) {
      await k.open(hash(STREET, 16.5));
      await k.page.waitForTimeout(600);
    },
  },
  {
    id: "map-legend-areas",
    async run(k) {
      await k.open("#10.30/48.895/2.23");
      await k.page.waitForTimeout(600);
    },
  },
  {
    id: "map-legend-info",
    async run(k) {
      await k.open("#10.30/48.895/2.23");
      await k.tap("[data-go='map.legend'] summary");
      await k.page.waitForTimeout(400);
    },
  },
  // « Seulement mes caméras », signed in: the account's cameras alone.
  {
    id: "filters-mine",
    seed: "full",
    async run(k) {
      await openFilters(k, hash([48.8962, 2.238], 17.4));
      await k.tap("[data-go='filters.mine']");
      await k.page.waitForTimeout(800);
      await k.idle();
      await k.show("[data-go='filters.mine']");
    },
  },
  // « Tout réafficher · n cachées »: every filter off at once.
  {
    id: "filters-reset",
    async run(k) {
      await openFilters(k, `?f=fresh_never${hash(STREET, 16.5)}`);
      await k.tap("[data-go='filters.reshow']");
      await k.page.waitForTimeout(400);
    },
  },
  {
    id: "filters-remain",
    async run(k) {
      await k.open(hash(STREET, 16.5));
      await filters(k);
      await k.tap("[data-go='filters.remain'][data-id='direction_unknown']");
      await k.page.waitForTimeout(800);
      await k.show("[data-go='filters.remain']");
    },
  },
  {
    id: "filters-remain-active",
    async run(k) {
      await k.open(`?f=fresh_never,direction_unknown${hash(STREET, 16.5)}`);
      await filters(k);
      await k.show("[data-go='filters.remain']");
    },
  },
  {
    id: "filters-operator",
    async run(k) {
      await k.open(`?op=Vinci${hash(STREET, 16.5)}`);
      await filters(k);
      await k.show("[data-go='filters.operator']");
    },
  },
  {
    id: "filters-operator-none",
    async run(k) {
      await k.open(`?op=zzz${hash(STREET, 16.5)}`);
      await filters(k);
      await k.show("[data-go='filters.operator']");
    },
  },
  {
    id: "filters-z13-active",
    async run(k) {
      await k.open("?f=fresh_never,direction_unknown&op=Courbevoie#13.2/48.8965/2.2385");
      await filters(k);
      await k.show("[data-go='filters.count']");
    },
  },
  {
    id: "filters-kind-pressed",
    async run(k) {
      await k.open(hash(STREET, 16.5));
      await filters(k);
      await k.tap("[data-go='filters.kind'][data-id='fixed']");
      await k.page.waitForTimeout(800);
      await k.idle();
    },
  },
  {
    // The panel's ✕ (the shell's), hovered.
    id: "button-panel-hover",
    devices: ["desktop"],
    async run(k) {
      await openFilters(k, hash(STREET, 16.5));
      await k.hover("[data-go='shell.close']");
    },
  },
  {
    // « Tout effacer », a filter on: held down, nothing reset until it is released.
    id: "button-panel-press",
    devices: ["desktop"],
    async run(k) {
      await openFilters(k, `?f=fresh_never${hash(STREET, 16.5)}`);
      await k.hold("[data-go='filters.clear']");
    },
  },
  {
    // The filters' opener: the bar's « filtres » (a phone: « ⋯ »), from the keyboard.
    id: "button-panel-focus",
    async run(k) {
      await street(k);
      await k.keyFocus(k.phone ? "[data-go='shell.menu']" : "[data-go='shell.filters']");
    },
  },

  // Camera sheet
  { id: "sheet-fixed", run: (k) => sheet(k, FIXED) },
  { id: "sheet-prudent", run: (k) => sheet(k, FIXED, "&est=prudent") },
  {
    id: "sheet-peek",
    devices: ["phone"],
    async run(k) {
      await sheet(k, FIXED);
      await k.tap(".sheet-grab");
      await k.tap(".sheet-grab");
      await k.page.waitForTimeout(600);
    },
  },
  {
    id: "sheet-full",
    devices: ["phone"],
    async run(k) {
      await sheet(k, FIXED);
      await k.fullSheet();
    },
  },
  {
    // Punk, half open, scrolled: the head alone stays, the tickets went under it.
    id: "sheet-half-scrolled",
    devices: ["phone"],
    async run(k) {
      await sheet(k, FIXED);
      await scrollPaper(k);
    },
  },
  {
    id: "sheet-how",
    async run(k) {
      await sheet(k, FIXED);
      await k.fullSheet();
      await k.tap("#sheet :is(details.how summary, .how-toggle)");
      await k.show("#sheet :is(details.how summary, .how:not([hidden]))");
    },
  },
  {
    id: "sheet-share",
    devices: ["desktop"],
    async run(k) {
      await k.context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await sheet(k, FIXED);
      await k.page.evaluate(() => {
        // No system share sheet on a desktop browser: the copy to the clipboard.
        navigator.share = undefined;
      });
      await k.tap("#sheet .share");
      await k.show("#sheet .share");
    },
  },
  { id: "sheet-no-direction", run: (k) => sheet(k, DOME) },
  { id: "sheet-no-direction-prudent", run: (k) => sheet(k, DOME, "&est=prudent") },
  {
    id: "sheet-no-direction-chips",
    async run(k) {
      await sheet(k, DOME);
      await k.fullSheet();
      await k.show(ASSUMED);
    },
  },
  {
    id: "sheet-unknown",
    async run(k) {
      await sheet(k, UNKNOWN);
      await k.fullSheet();
      await k.show(ASSUMED);
    },
  },
  { id: "sheet-household", run: (k) => sheet(k, HOUSEHOLD) },
  // Lot U: the camera's public history, cara's validated move (seed full), « par un
  // contributeur »; then cara's pseudonym, once she chose to show it (a write: the data is
  // set again after).
  { id: "sheet-history", seed: "full", run: (k) => historySheet(k) },
  {
    id: "sheet-history-signed",
    seed: "full",
    writes: true,
    async run(k) {
      await api("cara", "PUT", "/api/me/history-pseudonym", { on: true });
      await historySheet(k);
    },
  },
  { id: "sheet-no-field", run: (k) => sheet(k, NOFIELD) },
  { id: "sheet-private-indoor", run: (k) => sheet(k, INDOOR) },
  { id: "sheet-too-high", run: (k) => sheet(k, OSM_MOUNT) },
  { id: "sheet-too-high-prudent", run: (k) => sheet(k, OSM_MOUNT, "&est=prudent") },
  {
    id: "sheet-height-tilt-answered",
    async run(k) {
      await sheet(k, ANSWERED_MOUNT);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-height-default",
    async run(k) {
      await sheet(k, LAMP);
      await k.fullSheet();
      await k.show(ASSUMED);
    },
  },
  { id: "sheet-gone", run: (k) => sheet(k, GONE, "&f=gone") },
  {
    id: "sheet-position-corrected",
    async run(k) {
      await sheet(k, MOVED_ON_SITE);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    // The same camera as `sheet-position-corrected`: the only one a validated contribution
    // made on site has seen (an add on site says it in its position chip).
    id: "sheet-verified-on-site",
    async run(k) {
      await sheet(k, MOVED_ON_SITE);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-position-corrected-off",
    async run(k) {
      await sheet(k, MOVED_OFF_SITE);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-verified-off",
    async run(k) {
      await sheet(k, SEEN_OFF_SITE);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-never-verified",
    async run(k) {
      await sheet(k, NEVER);
      await k.fullSheet();
      await k.show("#sheet :is(.note, .sheet-dates)");
    },
  },
  {
    // Punk: « reconnaît » chosen among the tickets (DECISIONS 2026-10-08, « Punk focus… »).
    id: "sheet-level-chosen",
    async run(k) {
      await sheet(k, DIRECTION_ANSWERED);
      await k.tap('#sheet .ticket[data-level="2"]');
      await k.page.waitForTimeout(600);
    },
  },
  {
    id: "sheet-direction-answered",
    async run(k) {
      await sheet(k, DIRECTION_ANSWERED);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-operator-answered",
    async run(k) {
      await sheet(k, OPERATOR_ANSWERED);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-added",
    async run(k) {
      await sheet(k, ADDED_ON_SITE);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-added-answered",
    async run(k) {
      await sheet(k, ADDED_ANSWERED);
      await k.fullSheet();
      await k.show(ROWS);
    },
  },
  {
    id: "sheet-reviewer-conflict",
    seed: "full",
    who: "rev",
    async run(k) {
      await sheet(k, CAM.e1);
      await k.page.waitForSelector("#sheet .part-conflict", { timeout: 10000 });
    },
  },
  {
    // Punk: what has no certainty: the dates line (OSM's check date, by the month) and the
    // band of a field drawn almost nil (neither tag nor certainty).
    id: "chip-no-certainty",
    async run(k) {
      await sheet(k, CHECK);
      await k.fullSheet();
      await k.show("#sheet .sheet-band");
    },
  },
  {
    id: "button-close-hover",
    devices: ["desktop"],
    async run(k) {
      await sheet(k, FIXED);
      await k.hover("#sheet .close");
    },
  },
  {
    id: "button-close-press",
    devices: ["desktop"],
    async run(k) {
      await sheet(k, FIXED);
      await k.hold("#sheet .close");
    },
  },
  {
    id: "button-close-focus",
    async run(k) {
      await sheet(k, FIXED);
      await k.keyFocus("#sheet .close");
    },
  },
  {
    // The sheet's buttons (lot 3.2, 17a): « Toujours là ? » lifts, the links never move.
    id: "button-sheet-hover",
    devices: ["desktop"],
    async run(k) {
      await sheet(k, FIXED);
      await k.hover(sheetBtn(k, "Toujours là"));
    },
  },
  {
    id: "button-sheet-press",
    devices: ["desktop"],
    async run(k) {
      await sheet(k, FIXED);
      await k.hold(sheetBtn(k, "Toujours là"));
    },
  },
  {
    // A link's focus: « Calcul ? ».
    id: "button-sheet-focus",
    async run(k) {
      await sheet(k, FIXED);
      await k.fullSheet();
      await k.keyFocus("#sheet .how-toggle");
      await k.show("#sheet .how-toggle");
    },
  },

  // Proposals in the camera sheet (seed: full)
  { id: "prop-move-mine", seed: "full", run: (k) => sheet(k, CAM.m1) },
  { id: "prop-move-other", seed: "full", who: "bob", run: (k) => sheet(k, CAM.m1) },
  { id: "prop-answered-agree", seed: "full", who: "bob", run: (k) => sheet(k, CAM.m2) },
  { id: "prop-answered-disagree", seed: "full", who: "cara", run: (k) => sheet(k, CAM.m2) },
  { id: "prop-counts-mine", seed: "full", run: (k) => sheet(k, CAM.m2) },
  {
    id: "prop-withdraw-opinion-armed",
    seed: "full",
    who: "bob",
    async run(k) {
      await sheet(k, CAM.m2);
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.page.waitForTimeout(300);
    },
  },
  { id: "prop-not-found", seed: "full", run: (k) => sheet(k, CAM.n1) },
  { id: "prop-validated", seed: "full", run: (k) => sheet(k, CAM.v1) },
  { id: "prop-more", seed: "full", run: (k) => sheet(k, CAM.x2) },
  {
    id: "prop-withdraw-armed",
    seed: "full",
    async run(k) {
      await sheet(k, CAM.m1);
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.page.waitForTimeout(300);
    },
  },
  {
    id: "prop-withdraw-offline",
    seed: "full",
    async run(k) {
      await sheet(k, CAM.m1);
      await offline(k);
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.page.waitForTimeout(1000);
    },
  },
  {
    id: "prop-withdraw-busy",
    seed: "full",
    async run(k) {
      await k.page.route("**/api/contributions/withdraw", (r) =>
        r.fulfill({ status: 429, contentType: "application/json", body: '{"error":"rate"}' }),
      );
      await sheet(k, CAM.m1);
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.page.waitForTimeout(1000);
    },
  },
  {
    id: "prop-withdrawn",
    seed: "full",
    writes: true,
    async run(k) {
      await sheet(k, CAM.m1);
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.tap(k.page.locator("#sheet .part-withdraw"));
      await k.page.waitForTimeout(1500);
    },
  },
  {
    id: "prop-queued",
    async run(k) {
      await sheet(k, FIXED);
      await offline(k);
      await notFound(k);
      // Closed and opened again (a tap on its pictogram): its proposal, still on the phone.
      await k.page.keyboard.press("Escape");
      await k.page.waitForTimeout(600);
      await k.tapAt([FIXED.at[1], FIXED.at[0]]);
      await k.page.waitForSelector("#sheet:not([hidden]) .part-proposal:not([hidden])");
      await k.page.waitForTimeout(800);
    },
  },

  // "Toujours là ?"
  {
    id: "verify-question",
    async run(k) {
      await sheet(k, FIXED);
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.page.waitForTimeout(500);
    },
  },
  {
    // Punk: on a camera verified gone, the two answers (DECISIONS 2026-10-08).
    id: "verify-gone",
    async run(k) {
      await sheet(k, GONE, "&f=gone");
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.page.waitForTimeout(500);
    },
  },
  {
    id: "verify-armed",
    async run(k) {
      await sheet(k, FIXED);
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.tap(sheetBtn(k, "Je ne la trouve pas"));
      await k.page.waitForTimeout(300);
    },
  },
  {
    id: "verify-sent",
    who: "dan",
    writes: true,
    async run(k) {
      await sheet(k, FIXED);
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.tap(sheetBtn(k, "Elle est là"));
      await k.page.waitForSelector(".part-done");
      await k.page.waitForTimeout(800);
    },
  },
  {
    id: "verify-queued",
    async run(k) {
      await sheet(k, FIXED);
      await offline(k);
      await notFound(k);
    },
  },
  {
    id: "verify-on-site-waiting",
    geolocation: { latitude: 48.896425, longitude: 2.239968, accuracy: 400 },
    async run(k) {
      await sheet(k, FIXED);
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.tap(k.page.locator("#sheet .part-onsite-locate"));
      await k.page.waitForTimeout(2000);
      await k.show("#sheet .part-onsite-help");
    },
  },
  {
    id: "sheet-multidome",
    async run(k) {
      await asMultidome(k.page, DOME.id, { dn: 3, dnc: 1, km: "2026-10" });
      await sheet(k, DOME);
    },
  },

  // "Vos contributions"
  { id: "mine-empty", run: (k) => mine(k) },
  { id: "mine-list", seed: "full", run: (k) => mine(k) },
  {
    id: "mine-withdraw-armed",
    seed: "full",
    async run(k) {
      await mine(k);
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.page.waitForTimeout(300);
    },
  },
  {
    id: "mine-withdrawn",
    seed: "full",
    writes: true,
    async run(k) {
      await mine(k);
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.page.waitForTimeout(1500);
    },
  },
  {
    id: "mine-withdraw-offline",
    seed: "full",
    async run(k) {
      await mine(k);
      await offline(k);
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.page.waitForTimeout(1000);
    },
  },
  {
    id: "mine-withdraw-busy",
    seed: "full",
    async run(k) {
      await k.page.route("**/api/contributions/withdraw", (r) =>
        r.fulfill({ status: 429, contentType: "application/json", body: '{"error":"rate"}' }),
      );
      await mine(k);
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.tap(k.page.locator("#mine .mine-withdraw").first());
      await k.page.waitForTimeout(1000);
    },
  },
  {
    id: "mine-offline",
    async run(k) {
      await sheet(k, FIXED);
      await offline(k);
      await notFound(k);
      // The sheet now says "enregistré sur ce téléphone"; the « hors ligne » bar opens the page.
      await k.page.keyboard.press("Escape");
      await k.page.waitForTimeout(500);
      await k.tap("[data-go='shell.waiting']");
      await k.page.waitForSelector("#mine");
      await k.page.waitForTimeout(1200);
    },
  },
  {
    // The session expired: the send is answered 401, the page asks who is signed in (401
    // too from then on), the counter asks for a login.
    id: "queue-relogin",
    async run(k) {
      let expired = false;
      await k.page.route("**/api/me", (r) => (expired ? SESSION_401(r) : r.continue()));
      await k.page.route("**/api/contributions", (r) => {
        if (r.request().method() !== "POST") return r.continue();
        expired = true;
        return SESSION_401(r);
      });
      await sheet(k, FIXED);
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.tap(sheetBtn(k, "Elle est là"));
      // The sheet is drawn again signed out as soon as the 401 is met: no « Merci » to wait for.
      await k.page.waitForFunction(
        () => document.getElementById("queue-count")?.classList.contains("relogin"),
        null,
        { timeout: 15000 },
      );
      await k.page.keyboard.press("Escape");
      await k.page.waitForTimeout(800);
    },
  },

  // Account (lot « comptes », board 25a), punk; the API's answers simulated where the
  // state needs them (signed out: /api/me 401; the login's answer).
  { id: "account-square", run: (k) => signedOutMap(k) },
  {
    id: "account-sheet-visitor",
    async run(k) {
      await k.page.route("**/api/me", SESSION_401);
      await sheet(k, FIXED);
    },
  },

  // /revue, the suivi (boards V-Suivi-*: « à trancher », changements, comptes, réglages). rev is
  // an administrator, rvw a reviewer (harness.mjs); both enter by POST /api/review/session
  // (session.mjs). On a wide screen a tab opens its first line beside the list.
  {
    // Signed out, or a session the privileged entry did not open: the sign-in.
    id: "suivi-signin",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/me", PRIVILEGED_401);
      await k.page.route("**/api/me", SESSION_401);
      await suivi(k, "", "suivi.signin.form");
    },
  },
  {
    id: "suivi-signin-error",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/me", PRIVILEGED_401);
      await k.page.route("**/api/me", SESSION_401);
      await k.page.route("**/api/review/session", (r) =>
        r.fulfill({
          status: 401,
          contentType: "application/json",
          body: '{"error":"credentials"}',
        }),
      );
      await suivi(k, "", "suivi.signin.form");
      const form = '[data-go="suivi.signin.form"]';
      await k.page.fill(`${form} input[autocomplete="username"]`, "ana");
      await k.page.fill(`${form} input[autocomplete="current-password"]`, "mauvais");
      await k.tap(`${form} button[type=submit]`);
      await k.page.waitForSelector(`${form} .er9:not(:empty)`);
      await k.page.waitForTimeout(400);
    },
  },
  {
    // A contributor signed in on the map: named above the form (the API's answers about the
    // account simulated).
    id: "suivi-signin-contributor",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/me", PRIVILEGED_401);
      await k.page.route("**/api/me", (r) =>
        r.fulfill({
          json: {
            author: "ana",
            pseudonym: "ana",
            reviewer: false,
            role: "contributor",
            since: "2026-03",
            leaderboard: false,
            validation: "review",
          },
        }),
      );
      await suivi(k, "", "suivi.signin.form");
    },
  },
  {
    // The privileged session gone meanwhile (its hours, a restart of the API, « couper
    // l'accès »): the tab's 401 privileged brings the sign-in back, said.
    id: "suivi-signin-ended",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/suivi/watch*", PRIVILEGED_401);
      await suivi(k, "", "suivi.signin.form");
    },
  },
  {
    // The API out of reach from the start: « le suivi ne répond pas » and why.
    id: "suivi-down",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/**", (r) => r.fulfill({ status: 502, body: "" }));
      await suivi(k, "", "suivi.down");
    },
  },
  { id: "suivi-watch", seed: "full", who: "rev", run: (k) => suivi(k, "", "suivi.list") },
  { id: "suivi-watch-empty", who: "rev", run: (k) => suivi(k, "", "suivi.state") },
  {
    // A line chosen: its sheet, the map in it. On a phone it takes the list's place.
    id: "suivi-sheet",
    seed: "full",
    who: "rev",
    async run(k) {
      await suivi(k, "", "suivi.list");
      await k.tap('.rw[data-type="removal"]');
      await drawn(k);
    },
  },
  {
    // The address of a line someone else decided: said in the sheet's place.
    id: "suivi-gone",
    seed: "full",
    who: "rev",
    async run(k) {
      await suivi(k, "ligne=removal:n1", "suivi.root");
      await k.page.waitForSelector('[data-go="suivi.sheet"] [data-go="suivi.state"]');
      await k.page.waitForTimeout(400);
    },
  },
  {
    // « statistiques » (administrators), nothing counted.
    id: "suivi-statistiques",
    who: "rev",
    run: (k) => suivi(k, "vue=statistiques", "suivi.stats.kpis"),
  },
  {
    // The reviewer: « à trancher » and « changements » only.
    id: "suivi-reviewer",
    seed: "full",
    who: "rvw",
    run: (k) => suivi(k, "", "suivi.list"),
  },
  {
    // The tab's list not come: said in its place, with « réessayer ».
    id: "suivi-error",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/suivi/watch*", (r) => r.fulfill({ status: 500, body: "" }));
      await suivi(k, "", "suivi.retry");
    },
  },
  {
    // A gesture that takes something away says it first: « retirer » on a removal asked.
    id: "suivi-confirm",
    seed: "full",
    who: "rev",
    async run(k) {
      await suivi(k, "", "suivi.list");
      await k.tap('.rw[data-type="removal"]');
      await drawn(k);
      await k.tap('[data-arm="remove"]');
      await k.page.waitForSelector('[data-go="suivi.confirm"]');
      await k.page.waitForTimeout(400);
    },
  },
  {
    id: "suivi-changes",
    seed: "full",
    who: "rev",
    run: (k) => suivi(k, "vue=changements", "suivi.list"),
  },
  {
    // Nothing yet (the bench's own accounts leave lines of their making: the API's answer
    // emptied by the page).
    id: "suivi-changes-empty",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/suivi/changes*", (r) =>
        r.fulfill({ json: { entries: [], total: 0, gestures: 0, next: null, mark: "0" } }),
      );
      await suivi(k, "vue=changements", "suivi.state");
    },
  },
  {
    // A change's sheet: before and after, on the map and line by line.
    id: "suivi-change",
    seed: "full",
    who: "rev",
    async run(k) {
      await suivi(k, "vue=changements", "suivi.list");
      await k.tap('.rw[data-type="edit"]');
      await drawn(k);
    },
  },
  {
    id: "suivi-accounts",
    seed: "full",
    who: "rev",
    run: (k) => suivi(k, "vue=comptes", "suivi.list"),
  },
  {
    // An account's sheet: its figures, its changes, its gestures.
    id: "suivi-account",
    seed: "full",
    who: "rev",
    async run(k) {
      await suivi(k, "vue=comptes", "suivi.list");
      await k.tap(k.page.locator(".rw").filter({ hasText: "bob" }).first());
      await k.page.waitForSelector('[data-arm="access"]');
      await k.page.waitForTimeout(600);
    },
  },
  {
    id: "suivi-accounts-empty",
    who: "rev",
    async run(k) {
      await suivi(k, "vue=comptes", "suivi.accounts.search");
      await k.page.fill('[data-go="suivi.accounts.search"]', "zzzz");
      await k.page.waitForSelector('[data-go="suivi.list"] [data-go="suivi.state"]');
      await k.page.waitForTimeout(400);
    },
  },
  { id: "suivi-settings", who: "rev", run: (k) => suivi(k, "vue=reglages", "suivi.settings") },
  {
    // A gesture after the password's 10 minutes: « Confirmez avec votre mot de passe » (the
    // change answered 403 reauth by the page: nothing written).
    id: "suivi-reauth",
    who: "rev",
    async run(k) {
      await k.page.route("**/api/review/suivi/settings", (r) =>
        r.request().method() === "POST"
          ? r.fulfill({ status: 403, contentType: "application/json", body: '{"error":"reauth"}' })
          : r.fallback(),
      );
      await suivi(k, "vue=reglages", "suivi.settings");
      await k.tap('[data-arm="no:signups_open"]');
      await k.tap('[data-go="suivi.confirm.yes"]');
      await k.page.waitForSelector('[data-go="suivi.reauth"][open]');
      await k.page.waitForTimeout(400);
    },
  },

  // Communes, arrondissements, départements
  { id: "area-commune", run: (k) => k.open("?insee=92026", { sheet: true }) },
  {
    id: "area-commune-public",
    async run(k) {
      await k.open("?insee=92026", { sheet: true });
      await filters(k);
      await k.tap("[data-go='filters.who'][data-id='pub']");
      await k.page.waitForTimeout(600);
      await closeFilters(k);
      await k.idle();
    },
  },
  {
    id: "area-how",
    async run(k) {
      await k.open("?insee=92026", { sheet: true });
      await k.fullSheet();
      await k.tap("#sheet :is(details.how summary, .how-toggle)");
      await k.show("#sheet :is(details.how summary, .how:not([hidden]))");
    },
  },
  // The punk sheet after 24a: its tickets are tabs, « Publiques » recounts in the sheet.
  {
    id: "area-sheet-public",
    async run(k) {
      await k.open("?insee=92026", { sheet: true });
      await k.tap('#sheet .area-toggle[data-set="public"]');
      await k.page.waitForTimeout(300);
    },
  },
  {
    // Board 12: « Qui filme ? » unfolded.
    id: "area-who",
    async run(k) {
      await k.open("?insee=92026", { sheet: true });
      await k.tap("#sheet .acc");
      await k.page.waitForTimeout(300);
    },
  },
  {
    // A phone's half-open commune sheet, scrolled: the title and its line alone stay.
    id: "area-half-scrolled",
    devices: ["phone"],
    async run(k) {
      await k.open("?insee=92026", { sheet: true });
      await scrollPaper(k);
    },
  },
  { id: "area-departement", run: (k) => k.open("?insee=92", { sheet: true }) },
  { id: "area-no-camera", run: (k) => k.open("?insee=92035", { sheet: true }) },
  { id: "area-no-camera-filmed", run: (k) => k.open("?insee=92050", { sheet: true }) },

  // Errors
  {
    id: "error-meta-missing",
    async run(k) {
      await k.page.route("**/tiles/meta.json", (r) => r.fulfill({ status: 404, body: "" }));
      await k.open(hash(STREET, 16.5), { map: false });
      await k.page.waitForTimeout(2500);
    },
  },
  {
    id: "missing-page",
    async run(k) {
      await k.open("?page=inconnue", { map: false });
      await k.page.locator("[data-go='missing']").waitFor();
    },
  },
  {
    id: "error-tiles",
    async run(k) {
      await k.page.route(/\/tiles\/(detail|streets|admin)\.pmtiles/, (r) =>
        r.fulfill({ status: 500, body: "" }),
      );
      await k.open(hash(STREET, 16.5), { map: false });
      await k.page.waitForTimeout(4000);
    },
  },
  {
    id: "error-api-down",
    async run(k) {
      await k.page.route("**/api/**", (r) => r.abort("failed"));
      await sheet(k, FIXED);
    },
  },
  {
    id: "error-offline-map",
    async run(k) {
      await k.open(hash(STREET, 15.2));
      await offline(k);
      await k.jump({ center: [2.2405, 48.8995], zoom: 18.5 }, 3000);
    },
  },
  {
    id: "error-rate-send",
    async run(k) {
      await k.page.route("**/api/contributions", (r) =>
        r.request().method() === "POST"
          ? r.fulfill({ status: 429, contentType: "application/json", body: '{"error":"rate"}' })
          : r.continue(),
      );
      await sheet(k, FIXED);
      await notFound(k);
      await k.page.keyboard.press("Escape");
      await k.page.waitForTimeout(800);
    },
  },
  {
    id: "error-send-refused-500",
    async run(k) {
      // A contribution on an added camera the database holds no add for (the CI build's
      // cadd000010000 after the reset): the API fails (500), the queue keeps it.
      await sheet(k, ADDED_ON_SITE);
      await k.tap(sheetBtn(k, "Toujours là"));
      await k.tap(sheetBtn(k, "Elle est là"));
      await k.page.waitForSelector(".part-done");
      await k.page.keyboard.press("Escape");
      await k.page.waitForTimeout(1500);
    },
  },
  // The welcome (V-Accueil): a device that has not seen it (the harness marks
  // every other capture a returning visit).
  { id: "welcome-first", run: (k) => welcome(k) },
];
