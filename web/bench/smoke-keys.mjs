// The team's access keys (review/passkey.ts, lacarte.api.team_keys) from end to end: a real Caddy
// with the site file a deploy writes (/revue behind its own password, the strict policy), the
// real API, and in Chromium the browser's own virtual authenticator (the DevTools protocol's
// WebAuthn domain): what the page asks, what the device answers and what the API checks are all
// real. tests/test_team_keys.py holds the answers no honest browser gives (another origin, a
// person not verified, a counter that goes back, a challenge too old).
//   - Chromium: without a key as before; the first key, what it changes said first; the entry in
//     two steps; a grave gesture; two tabs; an answer sent twice; another key; a device that says
//     no, then yes; Safari's refusal when the network was waited for; an answer lost; a key removed while a session is open; the last one removed;
//   - WebKit (a phone; it has no virtual authenticator): the entry and a grave gesture without a
//     key, and what a device without access keys reads.
//   node bench/smoke-keys.mjs [--browser webkit|chromium] [--captures FOLDER]
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium, devices, webkit } from "playwright";
import { requireTiles } from "./dist.mjs";
import { launchOptions } from "./ui.mjs";

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const engine = option("--browser") ?? "webkit";
const captures = option("--captures");
process.env.STATES_PORTS ??= "4750,4751,8850";
process.env.STATES_CADDY = "1";
process.env.STATES_HOST = "localhost"; // a key's site has a name, not an address
process.env.STATES_VALIDATION = "live";
requireTiles("ci");
const h = await import("./states/harness.mjs");
const { BENCH_PASSWORD } = await import("./session.mjs");

let failed = 0;
const check = (name, ok, why = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} [${engine}] ${name}${!ok && why ? ` — ${why}` : ""}`);
};
const go = (name) => `[data-go="${name}"]`;
const phone = engine === "webkit";
const SETTINGS = "/revue?vue=reglages";
const refused = []; // by the policy

let browser = null;
/** A device of the administrator's: its own cookies; `screen` for the captures. */
async function device(screen = phone ? devices["iPhone 14"] : { viewport: DESK }, init = null) {
  const context = await browser.newContext({
    ...screen,
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    httpCredentials: { ...h.GATE, origin: h.APP.slice(0, -1) },
  });
  if (init) await context.addInitScript(init);
  return context;
}
const DESK = { width: 1440, height: 900 };
async function tab(context, at = "/revue") {
  const page = await context.newPage();
  page.on("console", (m) => {
    if (/content.security.policy/i.test(m.text())) refused.push(m.text());
  });
  await page.goto(new URL(at, h.APP).href);
  return page;
}
/** The page's own authenticator (one per page: `from` brings the keys of another). */
async function authenticator(page, { verified = true, from = [] } = {}) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: verified,
      automaticPresenceSimulation: true,
    },
  });
  for (const credential of from)
    await cdp.send("WebAuthn.addCredential", { authenticatorId, credential });
  return {
    verified: (isUserVerified) =>
      cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified }),
    keys: async () => (await cdp.send("WebAuthn.getCredentials", { authenticatorId })).credentials,
  };
}
const see = (page, selector, state = "visible") =>
  page.locator(selector).first().waitFor({ state, timeout: 60_000 });
const press = async (page, selector) => {
  await see(page, selector);
  await page.locator(selector).first().click();
};
const words = async (page, selector) =>
  (await page.locator(selector).first().innerText()).replace(/\s+/g, " ").toLowerCase();
const says = (page, text) =>
  page.waitForFunction(
    ([s, x]) =>
      (document.querySelector(s)?.textContent ?? "").replace(/\s+/g, " ").toLowerCase().includes(x),
    [go("suivi.say"), text.toLowerCase()],
    { timeout: 60_000 },
  );
const password = async (page) => {
  const form = go("suivi.signin.form");
  await see(page, form);
  await page.fill(`${form} input[autocomplete="username"]`, "rev");
  await page.fill(`${form} input[autocomplete="current-password"]`, BENCH_PASSWORD);
  await press(page, `${form} button[type=submit]`);
};
const inside = (page) => see(page, go("suivi.tab.watch"));
const post = (page, path, body) =>
  page.evaluate(
    async ([p, b]) => {
      const r = await fetch(p, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(b),
      });
      return [r.status, (await r.json().catch(() => null))?.error ?? null];
    },
    [path, body],
  );
const forget = () => h.sql("DELETE FROM account_keys; DELETE FROM team_entries;");
const scene = async (name, act) => {
  try {
    const why = await act();
    const policy = refused.splice(0);
    check(name, !why && !policy.length, [why, ...policy].filter(Boolean).join(" | "));
  } catch (e) {
    check(name, false, String(e).split("\n")[0]);
  }
};

/** Without a key: the password alone, a grave gesture by the password; no word of a key asked. */
async function without() {
  const context = await device();
  const page = await tab(context, SETTINGS);
  await scene("without a key: the password alone enters", async () => {
    await password(page);
    await inside(page);
    await see(page, go("suivi.keys"));
    const text = await words(page, go("suivi.keys"));
    if (!text.includes("vous entrez avec votre mot de passe seul")) return text;
    if (!/dernières entrées mot de passe aujourd’hui/.test(text)) return text;
  });
  await scene("without a key: a grave gesture asks the password", async () => {
    await press(page, '[data-arm="no:signups_open"]');
    await press(page, go("suivi.confirm.yes"));
    await see(page, `${go("suivi.reauth")}[open]`);
    const text = await words(page, go("suivi.reauth"));
    if (!text.includes("confirmez avec votre mot de passe")) return text;
    await page.fill("#review-reauth-password", "wrong");
    await press(page, `${go("suivi.reauth")} [type=submit]`);
    await page.getByText("mot de passe faux").first().waitFor();
    await page.waitForTimeout(1200); // the delay after a refusal
    await page.fill("#review-reauth-password", BENCH_PASSWORD);
    await press(page, `${go("suivi.reauth")} [type=submit]`);
    await see(page, '[data-arm="no:signups_open"][aria-pressed="true"]');
    await press(page, '[data-arm="yes:signups_open"]');
    await see(page, '[data-arm="yes:signups_open"][aria-pressed="true"]');
  });
  await context.close();
}

/** A device that knows no access key: said where a key would be asked or added. */
async function unable() {
  const context = await device(undefined, () => {
    delete window.PublicKeyCredential;
  });
  await scene("a device without access keys: said in « réglages », no button", async () => {
    forget();
    const page = await tab(context, SETTINGS);
    await password(page);
    await see(page, go("suivi.key.off"));
    if (await page.locator(go("suivi.key.add")).count()) return "a button that cannot work";
  });
  await context.clearCookies();
  await scene("… and at the entry, once the account has a key", async () => {
    h.sql(
      "INSERT INTO account_keys (account_id, credential_id, public_key, name)" +
        " SELECT id, 'x', 'x', 'elsewhere' FROM accounts WHERE pseudonym = 'rev'",
    );
    const page = await tab(context);
    await password(page);
    await see(page, go("suivi.signin.key"));
    const text = await words(page, go("suivi.signin.key"));
    if (!text.includes("ne sait pas utiliser de clé d’accès")) return text;
    await press(page, `${go("suivi.signin.key")} button`);
    await see(page, go("suivi.signin.form"));
  });
  forget();
  await context.close();
}

/** The first key from the settings: what it changes said, the password asked, the key made. */
async function addKey(page, name) {
  await press(page, go("suivi.key.add"));
  await see(page, go("suivi.key.form"));
  const said = await words(page, go("suivi.key.form"));
  await page.fill(go("suivi.key.name"), name);
  await page.keyboard.press("Enter");
  return said;
}

async function keys() {
  const context = await device();
  const page = await tab(context, SETTINGS);
  const mine = await authenticator(page);
  let made = [];
  // The virtual authenticator counts (a synchronised passkey always says 0): each copy goes on
  // from further, or the API would rightly read it as a stolen one.
  let count = 0;
  const copies = () => {
    count += 1000;
    return made.map((c) => ({ ...c, signCount: count }));
  };
  const other = await device();
  const elsewhere = await tab(other, SETTINGS);

  await scene(
    "the first key: what it changes is said, the password asked, the key listed",
    async () => {
      await password(elsewhere);
      await inside(elsewhere);
      await password(page);
      const said = await addKey(page, "MacBook");
      if (!said.includes("votre mot de passe seul ne suffira plus")) return said;
      await see(page, `${go("suivi.reauth")}[open]`);
      await page.fill("#review-reauth-password", BENCH_PASSWORD);
      await press(page, `${go("suivi.reauth")} [type=submit]`);
      await see(page, go("suivi.key"));
      await says(page, "elle sera demandée après votre mot de passe");
      made = await mine.keys();
      if (made.length !== 1) return `${made.length} keys in the device`;
      const row = await words(page, go("suivi.key"));
      if (!/^macbook ajoutée le \d+ \S+ 20\d\d retirer$/.test(row)) return row;
      const focus = await page.evaluate(() => document.activeElement?.getAttribute("data-go"));
      if (focus !== "suivi.key.add") return `the focus: ${focus}`;
    },
  );
  await scene("… the sessions opened by the password alone are over", async () => {
    await press(elsewhere, go("suivi.tab.watch"));
    await see(elsewhere, go("suivi.signin.form"));
  });
  await other.close();

  // The entry, on a new device of hers that has the same key (as a synchronised one).
  const second = await device();
  const entry = await tab(second);
  const its = await authenticator(entry, { from: copies() });
  const answers = [];
  entry.on("request", (r) => {
    if (r.url().endsWith("/api/review/session/key")) answers.push(JSON.parse(r.postData()));
  });
  await scene("the entry: the password, then the key, asked at once", async () => {
    await password(entry);
    await inside(entry);
    if (answers.length !== 1) return `${answers.length} answers`;
  });
  await scene("the same answer again: refused", async () => {
    const r = await post(entry, "/api/review/session/key", answers[0]);
    if (r[0] !== 401 || r[1] !== "served") return JSON.stringify(r);
  });
  await scene("a grave gesture: the key in the password's place", async () => {
    await press(entry, go("suivi.tab.settings"));
    await its.verified(false);
    await press(entry, '[data-arm="no:signups_open"]');
    await press(entry, go("suivi.confirm.yes"));
    await see(entry, `${go("suivi.reauth")}[open]`);
    const text = await words(entry, go("suivi.reauth"));
    if (!text.includes("confirmez avec votre clé d’accès")) return text;
    if (await entry.locator("#review-reauth-password").isVisible()) return "the password shows";
    await entry.getByText("Votre clé n’a pas répondu").first().waitFor();
    const r = await post(entry, "/api/review/reauth", { password: BENCH_PASSWORD });
    if (r[0] !== 403 || r[1] !== "key") return `the password: ${JSON.stringify(r)}`;
    await its.verified(true);
    await press(entry, `${go("suivi.reauth")} [type=submit]`);
    await see(entry, '[data-arm="no:signups_open"][aria-pressed="true"]');
    await press(entry, '[data-arm="yes:signups_open"]');
    await see(entry, '[data-arm="yes:signups_open"][aria-pressed="true"]');
  });

  await scene("a gesture proved each time: the key again, one press, and the file", async () => {
    // (the ten minutes just given do not hold for it)
    await press(entry, '[data-arm="export:statistics:CSV"]');
    await see(entry, `${go("suivi.reauth")}[open]`);
    const text = await words(entry, go("suivi.reauth"));
    if (!/clé/.test(text)) return text;
    const [file] = await Promise.all([
      entry.waitForEvent("download"),
      press(entry, `${go("suivi.reauth")} [type=submit]`),
    ]);
    if (!/statistics/.test(file.suggestedFilename())) return file.suggestedFilename();
  });

  const third = await device();
  await scene(
    "two tabs wait for the key; each answers; a device that says no may say yes",
    async () => {
      const tabs = [await tab(third), await tab(third)];
      const theirs = [];
      for (const p of tabs) {
        theirs.push(await authenticator(p, { from: copies(), verified: false }));
        await password(p);
        await p.getByText("Votre clé n’a pas répondu").first().waitFor();
      }
      for (const [i, p] of tabs.entries()) {
        await theirs[i].verified(true);
        await press(p, `${go("suivi.signin.key")} [type=submit]`);
        await inside(p);
      }
    },
  );
  await third.close();

  await scene("a device whose key is another account's: it answers nothing", async () => {
    const stranger = await device();
    const p = await tab(stranger);
    await authenticator(p, {
      from: copies().map((c) => ({ ...c, credentialId: btoa("another-key-altogether") })),
    });
    await password(p);
    await p.getByText("Votre clé n’a pas répondu").first().waitFor();
    if (await p.locator(go("suivi.tab.watch")).count()) return "in";
    await stranger.close();
  });
  await scene("an answer altered on its way: refused, from the password again", async () => {
    const altered = await device();
    const p = await tab(altered);
    await authenticator(p, { from: copies() });
    await p.route("**/api/review/session/key", (route) => {
      const body = JSON.parse(route.request().postData());
      const data = JSON.parse(atob(body.credential.response.clientDataJSON));
      data.origin = "https://elsewhere.invalid";
      body.credential.response.clientDataJSON = btoa(JSON.stringify(data)).replace(/=+$/, "");
      return route.continue({ postData: JSON.stringify(body) });
    });
    await password(p);
    await p.getByText("Clé non reconnue").first().waitFor();
    await see(p, go("suivi.signin.form"));
    await altered.close();
  });

  await scene("the answer lost on its way back: said, from the password again", async () => {
    const cut = await device();
    const p = await tab(cut);
    await authenticator(p, { from: copies() });
    let lost = 0;
    await p.route("**/api/review/session/key", async (route) => {
      if (lost++) return route.continue();
      await route.fetch();
      return route.abort();
    });
    await password(p);
    await p.getByText("Pas de connexion").or(p.getByText("hors ligne")).first().waitFor();
    await press(p, `${go("suivi.signin.key")} [type=submit]`);
    await p.getByText("La réponse s’est perdue en route").first().waitFor();
    await password(p);
    await inside(p);
    await cut.close();
  });
  await safari(copies);

  await scene("« dernières entrées »: the key's name, a refusal and what it was", async () => {
    await entry.goto(new URL(SETTINGS, h.APP).href);
    await see(entry, go("suivi.entries"));
    const text = await words(entry, go("suivi.entries"));
    for (const x of [
      "refusée clé non reconnue, aujourd’hui",
      "arrêtée bon mot de passe, clé absente",
      "macbook aujourd’hui",
      "mot de passe",
    ])
      if (!text.includes(x)) return text;
    if (/\d\d ?[:h] ?\d\d|\d+\.\d+\.\d+/.test(text)) return `an hour or an address: ${text}`;
  });
  await scene(
    "the last key removed: said first, the former entry back, other sessions over",
    async () => {
      await press(page, '[data-arm^="key:"]');
      const said = await words(page, go("suivi.confirm"));
      if (!said.includes("votre mot de passe seul suffira de nouveau")) return said;
      await press(page, go("suivi.confirm.yes"));
      await says(page, "votre mot de passe seul suffit de nouveau");
      if (await page.locator(go("suivi.key")).count()) return "still listed";
      await press(entry, go("suivi.tab.watch"));
      await see(entry, go("suivi.signin.form"));
      await password(entry);
      await inside(entry);
    },
  );
  await second.close();
  await context.close();
  await safariAdds();
}

/** Safari on a slow network: a key asked anywhere but in the click itself is refused at once
 * (passkey.ts Held). The button then asks the device directly, and nothing of the API again. */
const strict = () => {
  let direct = false;
  const mark = () => {
    direct = true;
    setTimeout(() => {
      direct = false;
    }, 0);
  };
  for (const e of ["click", "keydown", "submit"]) addEventListener(e, mark, true);
  window.__refused = 0;
  for (const name of ["get", "create"]) {
    const real = navigator.credentials[name].bind(navigator.credentials);
    navigator.credentials[name] = (options) => {
      if (direct) return real(options);
      window.__refused++;
      return Promise.reject(new DOMException("no gesture", "NotAllowedError"));
    };
  }
};
async function safari(copies) {
  const context = await device(undefined, strict);
  const page = await tab(context);
  await authenticator(page, { from: copies() });
  const asked = [];
  page.on("request", (r) => {
    if (/\/options$/.test(r.url())) asked.push(new URL(r.url()).pathname);
  });
  const once = async (path) => {
    const n = asked.splice(0).filter((p) => p === path).length;
    const refusals = await page.evaluate(() => window.__refused);
    await page.evaluate(() => {
      window.__refused = 0;
    });
    if (n !== 1 || refusals !== 1) return `${n} questions, ${refusals} refusals`;
  };
  await scene("Safari refuses at the entry: the button asks the key directly", async () => {
    await password(page);
    await page.getByText("Votre clé n’a pas répondu").first().waitFor();
    if ((await page.evaluate(() => window.__refused)) !== 1) return "not refused";
    await press(page, `${go("suivi.signin.key")} [type=submit]`);
    await inside(page);
  });
  await scene("… before a grave gesture", async () => {
    await press(page, go("suivi.tab.settings"));
    await press(page, '[data-arm="no:signups_open"]');
    await press(page, go("suivi.confirm.yes"));
    await page.getByText("Votre clé n’a pas répondu").first().waitFor();
    await press(page, `${go("suivi.reauth")} [type=submit]`);
    await see(page, '[data-arm="no:signups_open"][aria-pressed="true"]');
    const why = await once("/api/review/reauth/options");
    await press(page, '[data-arm="yes:signups_open"]');
    await see(page, '[data-arm="yes:signups_open"][aria-pressed="true"]');
    return why;
  });
  await context.close();
}
/** The same when a key is added, then for the account's deletion: last, on an account without a
 * key (adding one ends its other sessions). */
async function safariAdds() {
  forget();
  const fresh = await device(undefined, strict);
  const p = await tab(fresh, SETTINGS);
  await authenticator(p);
  await scene("… when a key is added", async () => {
    await password(p);
    let n = 0;
    p.on("request", (r) => {
      if (r.url().endsWith("/api/review/keys/options")) n++;
    });
    await addKey(p, "iPhone");
    await p.fill("#review-reauth-password", BENCH_PASSWORD);
    await press(p, `${go("suivi.reauth")} [type=submit]`);
    await says(p, "la clé n’a pas été créée");
    const focus = await p.evaluate(() => document.activeElement?.getAttribute("data-go"));
    if (focus !== "suivi.key.save") return `the focus: ${focus}`;
    const before = n;
    await p.keyboard.press("Enter");
    await says(p, "elle sera demandée après votre mot de passe");
    if (n !== before) return "a question asked again";
  });
  await scene("deleting one's account: the key after the password", async () => {
    await p.goto(new URL("/?compte=reglages", h.APP).href);
    await press(p, go("reglages.delete"));
    await p.fill(go("reglages.delete-input"), BENCH_PASSWORD);
    await press(p, go("reglages.delete-confirm"));
    await p.getByText("n'a pas répondu").first().waitFor();
    await press(p, go("reglages.delete-confirm"));
    // The bench's only administrator: the key taken, the API keeps her.
    await p.getByText("dernier administrateur").first().waitFor();
  });
  await fresh.close();
}

/** The screens beside the board: settings, the first key, the entry's second step, the dialog. */
async function pictures() {
  mkdirSync(captures, { recursive: true });
  const PHONE = {
    ...devices["iPhone 14"],
    defaultBrowserType: undefined,
    viewport: { width: 390, height: 844 },
  };
  for (const [name, screen, scheme] of [
    ["sombre", { viewport: DESK }, "dark"],
    ["clair", { viewport: DESK }, "light"],
    ["tel-sombre", PHONE, "dark"],
    ["tel-clair", PHONE, "light"],
  ]) {
    forget();
    const context = await device({ ...screen, colorScheme: scheme });
    const page = await tab(context, SETTINGS);
    const keysOf = await authenticator(page);
    const shot = async (what, at = null) => {
      if (at) await page.locator(at).first().scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${captures}/${what}-${name}.png`, scale: "css" });
    };
    await password(page);
    await press(page, go("suivi.key.add"));
    await shot("premiere-cle", go("suivi.key.form"));
    await page.fill(go("suivi.key.name"), "MacBook · Touch ID");
    await page.keyboard.press("Enter");
    await page.fill("#review-reauth-password", BENCH_PASSWORD);
    await press(page, `${go("suivi.reauth")} [type=submit]`);
    await see(page, go("suivi.key"));
    // A second key and a refusal of another day, as on the board.
    h.sql(
      "INSERT INTO account_keys (account_id, credential_id, public_key, name)" +
        " SELECT id, 'x', 'x', 'iPhone · Face ID' FROM accounts WHERE pseudonym = 'rev';" +
        " INSERT INTO team_entries (account_id, day, how, ok, seq)" +
        " SELECT id, current_date - 4, 'password', false, 0 FROM accounts WHERE pseudonym = 'rev'",
    );
    const from = await keysOf.keys();
    await context.clearCookies();
    await keysOf.verified(false);
    await page.goto(new URL(SETTINGS, h.APP).href);
    await password(page);
    await page.getByText("Votre clé n’a pas répondu").first().waitFor();
    await shot("entree-cle");
    if (!from.length) throw new Error("no key made");
    await keysOf.verified(true);
    await press(page, `${go("suivi.signin.key")} [type=submit]`);
    await see(page, go("suivi.key"));
    await shot("reglages", go("suivi.keys"));
    await press(page, '[data-arm^="key:"]');
    await shot("retirer", go("suivi.confirm"));
    await keysOf.verified(false);
    await press(page, go("suivi.confirm.yes"));
    await page.getByText("Votre clé n’a pas répondu").first().waitFor();
    await shot("confirmer");
    await context.close();
  }
}

try {
  execFileSync("caddy", ["version"], { stdio: "ignore" });
} catch {
  console.log("FAIL no caddy: the keys are checked on the site file as it is served");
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
  browser = await { chromium, webkit }[engine].launch(launchOptions(engine));
  if (captures) await pictures();
  else {
    await without();
    await unable();
    if (!phone) await keys();
  }
} catch (e) {
  check("the run", false, String(e?.stack ?? e));
} finally {
  await browser?.close().catch(() => {});
  await h.stopServers();
  h.closeProxy();
}
console.log(`[${engine}] ${failed} FAIL`);
process.exit(failed ? 1 : 0);
