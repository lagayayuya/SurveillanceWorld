// The site's Content-Security-Policy (deploy/site.py CSP) on the site as it is served: a real
// Caddy with the site file a deploy writes (states/harness.mjs STATES_CADDY), the real API, a
// local fake OpenStreetMap. Every screen is opened, and any violation fails, told by the page
// (`securitypolicyviolation`) or by the console (a worker's). Chromium on a wide screen, WebKit
// on a phone:
//   - a commune, a département, a page of text and a camera at their addresses, their data
//     blocks (application/ld+json) with them;
//   - the registry's routes (window.__go.routes()), signed in and signed out; the legal pages,
//     « + ajouter », « Modifier », the filters, the two modes; an old address of the register;
//   - signing in with OpenStreetMap: there, back, the pseudonym's form;
//   - /revue: its sign-in, its tabs, a sheet and its map, the password asked again;
//   - a name and an operator that are markup, on the sheet, its history, the area's list and the
//     team's page: shown as text, nothing run;
//   - the control itself: markup put in the page by hand (what a faulty screen would do) does
//     run without the policy, does not with it, and each try is counted as a violation.
//   node bench/smoke-policy.mjs [--browser webkit|chromium]
import { execFileSync } from "node:child_process";
import { chromium, devices, webkit } from "playwright";
import { INDEX, requireTiles } from "./dist.mjs";
import { launchOptions } from "./ui.mjs";

const args = process.argv.slice(2);
const engine = args.includes("--browser") ? args[args.indexOf("--browser") + 1] : "webkit";
process.env.STATES_PORTS ??= "4750,4751,8850";
process.env.STATES_CADDY = "1";
process.env.STATES_VALIDATION = "live";
process.env.STATES_API = "web/bench/parcours/apiserver.py";
requireTiles("ci");
const h = await import("./states/harness.mjs");
const { ADD, addedId, CAM } = await import("./states/seed.mjs");
const { BENCH_PASSWORD, COOKIE } = await import("./session.mjs");

let failed = 0;
const check = (name, ok, why = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} [${engine}] ${name}${why ? ` — ${why}` : ""}`);
};
const go = (name) => `[data-go="${name}"]`;
const phone = engine === "webkit";

/** Markup that runs when it is read as markup, by three ways. */
const TRAP = `<img src=x onerror="window.__ran=1"><a href="javascript:window.__ran=2">x</a>`;
const TRAPPED = ADD.a1; // its camera carries both
const today = new Date().toISOString().slice(0, 10);

async function seed() {
  const send = (who, body) =>
    h.api(who, "POST", "/api/contributions", {
      build_id: h.BUILD,
      day: today,
      uuid: crypto.randomUUID(),
      ...body,
    });
  h.resetContributions();
  await send("ana", {
    uuid: TRAPPED.uuid,
    kind: "add",
    lat: TRAPPED.at[0],
    lon: TRAPPED.at[1],
    placement: "facade",
    on_site: true,
    name: "Boule Curieuse",
  });
  const camera = addedId(TRAPPED.uuid);
  await send("ana", { kind: "operator", camera, answer: "business", operator_name: null });
  await send("ana", { kind: "shape", camera: CAM.op.id, answer: "dome" });
  // The API refuses such a name: written by the tables' owner, as a hole in its check would.
  const text = `'${TRAP.replaceAll("'", "''")}'`;
  h.sql(
    `UPDATE contributions SET answer = ${text} WHERE kind = 'name';` +
      ` UPDATE contributions SET payload = jsonb_set(payload, '{name}', to_jsonb(${text}::text))` +
      " WHERE payload ? 'name' AND payload->>'name' IS NOT NULL;" +
      ` UPDATE contributions SET operator_name = ${text} WHERE kind = 'operator';`,
  );
}

let browser = null;
/** What the policy refused since the last read, told by the page or by the console. */
const refused = [];
async function person(who, policy = true) {
  const context = await browser.newContext({
    ...(phone ? devices["iPhone 14"] : { viewport: { width: 1440, height: 900 } }),
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    httpCredentials: { ...h.GATE, origin: h.APP.slice(0, -1) },
    bypassCSP: !policy,
  });
  await context.exposeBinding("__refused", (_, line) => refused.push(line));
  await context.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      window.__refused(
        `${e.effectiveDirective} ${e.blockedURI} at ${e.sourceFile}:${e.lineNumber}`,
      ),
    );
    try {
      localStorage.setItem("lacarte.welcome", "1");
    } catch {
      // about:blank has no storage.
    }
  });
  if (who)
    await context.addCookies([
      { name: COOKIE, value: await h.login(who), url: h.APP, httpOnly: true, sameSite: "Strict" },
    ]);
  const page = await context.newPage();
  page.on("console", (m) => {
    if (/content.security.policy/i.test(m.text())) refused.push(`console: ${m.text()}`);
  });
  return page;
}
/** Nothing refused since the last call, under `name`; what was is told and forgotten. */
async function clean(page, name, ok = true, why = "") {
  await page.evaluate(() => new Promise((r) => setTimeout(r, 0))).catch(() => {});
  const lines = [...new Set(refused.splice(0))];
  const ran = await page.evaluate(() => window.__ran ?? null).catch(() => null);
  check(
    name,
    ok && !lines.length && ran === null,
    [why, ...lines.slice(0, 4), ran === null ? "" : `ran: ${ran}`].filter(Boolean).join(" | "),
  );
}
const press = async (page, selector) => {
  const l = page.locator(selector).first();
  await l.waitFor({ timeout: 60_000 });
  await l.scrollIntoViewIfNeeded();
  await (phone ? l.tap() : l.click());
};
/** The screen drawn: the map's tiles in, when it has one, and the fonts. */
const drawn = async (page) => {
  await page
    .waitForFunction(() => !window.__map || window.__map.areTilesLoaded(), null, {
      timeout: 60_000,
    })
    .catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
};
const open = async (page, address, ready) => {
  await page.goto(new URL(address, h.APP).href);
  await page.waitForFunction(ready.fn, ready.arg ?? null, { timeout: 60_000 });
  await drawn(page);
};
const MAP = { fn: () => window.__map?.getLayer?.("cameras~live") !== undefined };
const SEEN = (selector) => ({ fn: (s) => document.querySelector(s) !== null, arg: selector });
/** One scene: a failure is said and the next one goes on. */
const scene = async (name, page, act) => {
  try {
    const r = await act();
    await clean(page, name, r?.ok ?? true, r?.why);
  } catch (e) {
    refused.length = 0;
    check(name, false, String(e).split("\n")[0]);
  }
};

async function screens() {
  for (const who of ["ana", null]) {
    const page = await person(who);
    const as = who ?? "visitor";
    await scene(`the map@${as}`, page, () =>
      open(page, `/#17.6/${TRAPPED.at[0]}/${TRAPPED.at[1]}`, MAP),
    );
    const routes = await page.evaluate(() => window.__go.routes());
    for (const { name, example } of routes) {
      if (example == null) continue;
      await scene(`${name}@${as}`, page, () =>
        open(page, example, {
          fn: (n) => window.__go?.current?.() === n || window.__go?.current?.() === "connexion",
          arg: name,
        }).catch((e) => {
          // A sign-in does not open for somebody signed in, an account's page for nobody.
          if (name !== "connexion" && !name.startsWith("compte")) throw e;
        }),
      );
    }
    for (const p of who ? [] : ["mentions", "confidentialite", "conditions", "introuvable"])
      await scene(`page ${p}`, page, () => open(page, `/?page=${p}`, MAP));
    await page.context().close();
  }
}

/** The written pages, as Caddy serves them: a place's says where it stands in the site in a block of
 * data (application/ld+json) that no browser runs, so the policy lets it be. */
async function written() {
  const page = await person(null);
  for (const [name, path, crumbs] of [
    ["a commune's page", "/commune/92026", 3],
    ["a département's page", "/departement/hauts-de-seine-92", 2],
    ["« sources et licences »", "/sources", 0],
    ["a camera's page", `/camera/${CAM.op.id}`, 0],
  ])
    await scene(`${name}, at its address`, page, async () => {
      const answer = await page.goto(new URL(path, h.APP).href);
      const served = await answer.text();
      const data = /<script type="application\/ld\+json">([^<]*)<\/script>/.exec(served)?.[1];
      const steps = data ? JSON.parse(data).itemListElement.length : 0;
      const canonical = await page.evaluate(
        () => document.querySelector("link[rel=canonical]")?.href,
      );
      await page.waitForFunction(() => window.__go?.current?.(), null, { timeout: 60_000 });
      await drawn(page);
      return {
        ok:
          answer.status() === 200 && steps === crumbs && !!canonical?.includes(path.split("/")[1]),
        why: `${answer.status()}, ${steps} steps, ${canonical}`,
      };
    });
  await scene("an address of no commune: 404, the site's words", page, async () => {
    const answer = await page.goto(new URL("/commune/nulle-part", h.APP).href);
    return { ok: answer.status() === 404, why: String(answer.status()) };
  });
  await page.context().close();
}

async function gestures() {
  const page = await person("ana");
  const [lat, lon] = TRAPPED.at;
  await scene("« + ajouter », its place", page, async () => {
    await open(page, `/?ajouter#18.5/${lat}/${lon}`, SEEN(go("ajouter.place")));
  });
  await scene("« Modifier »'s first line", page, async () => {
    await open(page, `/?cam=${CAM.op.id}#18/${CAM.op.at.join("/")}`, SEEN(go("fiche.edit")));
    await press(page, go("fiche.edit"));
    await drawn(page);
  });
  for (const mode of ["sombre", "clair"])
    await scene(`the mode ${mode}`, page, () =>
      open(page, `/?mode=${mode}#17.6/${lat}/${lon}`, MAP),
    );
  if (!phone)
    await scene("the mode changed on the map (its canvas copied)", page, async () => {
      await press(page, go("shell.mode"));
      await drawn(page);
    });
  await scene("the licences' text, its lines folded by the browser", page, async () => {
    await page.goto(new URL("/licences.txt", h.APP).href);
    const [wide, screen] = await page.evaluate(() => [
      document.documentElement.scrollWidth,
      window.innerWidth,
    ]);
    // By Safari's own style, which the policy of this one address allows.
    return { ok: wide <= screen, why: `${wide} px, the screen ${screen}` };
  });
  await scene("an address of the register", page, () => open(page, "/registre/", MAP));
  await page.context().close();
}

async function traps() {
  const camera = addedId(TRAPPED.uuid);
  const page = await person("ana");
  const said = () =>
    page.evaluate((t) => document.body.innerText.toLowerCase().includes(t), "onerror=");
  await scene("a name and an operator that are markup: the sheet", page, async () => {
    await open(
      page,
      `/?cam=${camera}#18/${TRAPPED.at.join("/")}`,
      SEEN(`${go("fiche.name")}:not(:empty)`),
    );
    return {
      ok: await said(),
      why: (await page.locator(go("fiche.name")).innerText()).slice(0, 60),
    };
  });
  await scene("… its history", page, async () => {
    await press(page, go("fiche.tab-history"));
    await page.waitForSelector(go("fiche.history-row"), { timeout: 60_000 });
    return { ok: await said() };
  });
  await scene("… the account's list", page, async () => {
    await open(page, "/?compte", SEEN(go("compte.cameras")));
    return { ok: await said() };
  });
  await page.context().close();
}

async function osm() {
  const page = await person(null);
  await scene("OpenStreetMap: there, back, the pseudonym's form sent", page, async () => {
    await open(page, "/?compte=connexion", SEEN(go("connexion.osm")));
    await press(page, go("connexion.osm"));
    await page.waitForSelector("#osm-name", { timeout: 60_000 });
    await page.fill("#osm-name", `Fictive ${engine}`);
    await press(page, "#osm-allow");
    await page.waitForSelector(go("connexion.pseudonym"), { timeout: 60_000 });
    await page.fill(go("connexion.pseudonym"), `Csp-${engine}`);
    await press(page, go("connexion.private"));
    await press(page, go("connexion.go"));
    await page.waitForFunction(
      async () => (await (await fetch("/api/me")).json())?.account?.pseudonym?.startsWith("Csp-"),
      null,
      { timeout: 60_000 },
    );
    await drawn(page);
  });
  await page.context().close();
}

async function team() {
  const page = await person(null);
  await scene("/revue: its sign-in", page, () =>
    open(page, "/revue", SEEN(go("suivi.signin.form"))),
  );
  await scene("/revue: signed in, « à trancher »", page, async () => {
    const form = go("suivi.signin.form");
    await page.fill(`${form} input[autocomplete="username"]`, "rev");
    await page.fill(`${form} input[autocomplete="current-password"]`, BENCH_PASSWORD);
    await press(page, `${form} button[type=submit]`);
    await page.waitForSelector(go("suivi.tab.watch"), { timeout: 60_000 });
  });
  await scene(
    "/revue: « changements », the markup as text, a sheet and its map",
    page,
    async () => {
      await open(page, "/revue?vue=changements", SEEN(".rw[data-row]"));
      const text = await page.locator(go("suivi.list")).innerText();
      await press(page, ".rw[data-row]");
      await page.waitForSelector(`${go("suivi.map-box")}[data-drawn]`, { timeout: 60_000 });
      return {
        ok: text.toLowerCase().includes("onerror="),
        why: text.slice(0, 80).replace(/\s+/g, " "),
      };
    },
  );
  for (const [view, ready] of [
    ["comptes", go("suivi.accounts.search")],
    ["reglages", "[data-setting]"],
  ])
    await scene(`/revue: « ${view} »`, page, () => open(page, `/revue?vue=${view}`, SEEN(ready)));
  await scene("/revue: the password asked again", page, async () => {
    await press(page, '[data-arm="no:signups_open"]');
    await press(page, go("suivi.confirm.yes"));
    await page.waitForSelector(`${go("suivi.reauth")}[open]`, { timeout: 60_000 });
  });
  await page.context().close();
}

/** What a faulty screen would do with a stranger's text: written as markup in the page. */
const inject = (page, markup) =>
  page.evaluate(async (m) => {
    const box = document.createElement("div");
    box.innerHTML = `${m}<p id="styled" style="color:rgb(1, 2, 3)">x</p>`;
    document.body.append(box);
    box.querySelector("a").click();
    const s = document.createElement("script");
    s.textContent = "window.__inline = 1";
    document.body.append(s);
    await fetch("https://elsewhere.invalid/").catch(() => {});
    await new Promise((r) => setTimeout(r, 500));
    return {
      ran: window.__ran ?? null,
      inline: window.__inline ?? null,
      styled: getComputedStyle(document.getElementById("styled")).color === "rgb(1, 2, 3)",
    };
  }, markup);

async function control() {
  const at = `/#17/${TRAPPED.at.join("/")}`;
  const bare = await person(null, false);
  await open(bare, at, MAP);
  const without = await inject(bare, TRAP);
  await bare.context().close();
  refused.length = 0;
  const page = await person(null);
  await open(page, at, MAP);
  const held = await inject(page, TRAP);
  await page.waitForTimeout(200);
  const told = [...new Set(refused.splice(0).map((l) => l.split(" ")[0]))];
  check(
    "the control: markup written in the page runs without the policy",
    without.ran !== null && without.inline === 1 && without.styled,
    JSON.stringify(without),
  );
  check(
    "the control: with it nothing runs, no style applies, and the bench sees each refusal",
    held.ran === null &&
      held.inline === null &&
      !held.styled &&
      ["script-src-attr", "script-src-elem", "style-src-attr", "connect-src"].every((d) =>
        told.includes(d),
      ),
    `${JSON.stringify(held)} ${told.join(", ")}`,
  );
  await page.context().close();
}

try {
  execFileSync("caddy", ["version"], { stdio: "ignore" });
} catch {
  console.log("FAIL no caddy: the policy is checked on the site file as it is served");
  process.exit(2);
}
const taken = await h.takenPorts();
if (taken.length) {
  console.log(`FAIL ports taken: ${taken.join(", ")}`);
  process.exit(2);
}
for (const sig of ["SIGINT", "SIGTERM"])
  process.once(sig, () => {
    h.killServers();
    h.closeProxy();
    process.exit(130);
  });
try {
  await h.startServers();
  await seed();
  browser = await { chromium, webkit }[engine].launch(launchOptions(engine));
  await control();
  await traps();
  await team();
  await osm();
  await gestures();
  await written();
  await screens();
} catch (e) {
  check("the run", false, String(e?.stack ?? e));
} finally {
  await browser?.close().catch(() => {});
  await h.stopServers();
  h.closeProxy();
}
console.log(`[${engine}] ${failed} FAIL${INDEX ? " (built with the index)" : ""}`);
process.exit(failed ? 1 : 0);
