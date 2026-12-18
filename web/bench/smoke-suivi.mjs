// /revue, the suivi (boards V-Suivi-*): its four tabs, its gestures and their undoing from the
// journal, on the real API (states/harness.mjs: the throwaway API on the CI build, run as the
// site runs it, STATES_VALIDATION=live: a change is published on receipt). Checks:
//   - each tab, light and dark, on a wide screen (Chromium 1440 × 900) and a phone (WebKit,
//     iPhone 14): drawn, nothing wider than the screen, axe-core (WCAG 2.2 A/AA) silent;
//   - a reviewer sees two tabs (« à regarder », journal), an administrator four;
//   - a gesture of « à regarder » (« garder » a camera asked removed) re-reads the lists, and is
//     undone from the journal; a change undone, then restored, from the journal;
//   - a setting asks the password again (the dialog, Escape cancels, the password confirms);
//   - the keyboard: Tab reaches the tabs in order, Enter opens one.
// Elements are found by their data-go hooks only. Captures in build/shots/suivi (never
// committed).
//   node bench/smoke-suivi.mjs [--out DIR] [--axe PATH]
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

process.env.STATES_VALIDATION = "live";
const { chromium, webkit } = await import("playwright");
const { BENCH_PASSWORD } = await import("./session.mjs");
const h = await import("./states/harness.mjs");
const { ADD, CAM } = await import("./states/seed.mjs");
const { launchOptions } = await import("./ui.mjs");
const { requireIndex } = await import("./dist.mjs");

const args = process.argv.slice(2);
const arg = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
const OUT = resolve(arg("--out", resolve(h.ROOT, "build/shots/suivi")));
const AXE = arg(
  "--axe",
  process.env.LACARTE_AXE ?? createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
);
mkdirSync(OUT, { recursive: true });
requireIndex(false);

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
const hook = (name, extra = "") => `[data-go="${name}"]${extra}`;
const today = new Date().toISOString().slice(0, 10);
const UUID = {
  add: "5eed5001-0000-4000-8000-000000000001",
  shape: "5eed5002-0000-4000-8000-000000000002",
  gone: "5eed5003-0000-4000-8000-000000000003",
};

/** Today's data, published on receipt: ana adds a camera and changes a shape, bob asks a
 * camera removed. */
async function seed() {
  h.resetContributions();
  const post = (who, body) =>
    h.api(who, "POST", "/api/contributions", { build_id: h.BUILD, day: today, ...body });
  await post("ana", {
    uuid: UUID.add,
    kind: "add",
    lat: ADD.a1.at[0],
    lon: ADD.a1.at[1],
    placement: "facade",
    on_site: true,
  });
  await post("ana", { uuid: UUID.shape, kind: "shape", camera: CAM.op.id, answer: "dome" });
  await post("bob", { uuid: UUID.gone, kind: "verify", camera: CAM.n1.id, answer: "not_found" });
}

async function axe(page) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) await page.addScriptTag({ path: AXE });
  return page.evaluate(async () => {
    const r = await window.axe.run(document.querySelector("main"), {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] },
    });
    return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id} ${n.target.join(" ")}`));
  });
}
const overflow = (page) =>
  page.evaluate(() => {
    const w = window.innerWidth;
    if (document.documentElement.scrollWidth <= w) return "";
    const e = [...document.querySelectorAll("body *")].find(
      (x) => x.getBoundingClientRect().right > w + 1 && !x.closest('[data-go="suivi.tabs"]'),
    );
    return `${document.documentElement.scrollWidth} px: ${e?.outerHTML.slice(0, 80) ?? "?"}`;
  });

// What a page says went wrong: an exception, a message missing from the catalogue (i18n.ts
// warns « missing message <key> »: the dynamic keys, error.<code>, team.<action>…).
const troubles = [];
async function open(browsers, device, mode, who, query = "", ready = hook("suivi.h1")) {
  const context = await h.newContext(browsers, { device, mode }, { who });
  const page = await context.newPage();
  page.on("pageerror", (e) => troubles.push(`${device} ${mode}: ${String(e).split("\n")[0]}`));
  page.on("console", (m) => {
    if (/missing message/.test(m.text())) troubles.push(`${device} ${mode}: ${m.text()}`);
  });
  await page.goto(`${h.APP}revue${query}`);
  await page.waitForSelector(ready, { timeout: 20000 });
  return { context, page };
}
const tabs = (page) =>
  page.$$eval(hook("suivi.tab"), (b) => b.map((x) => x.getAttribute("data-tab")));
/** Wait until `fn` (in the page) is true; false after `ms`. */
const until = (page, fn, arg, ms = 10000) =>
  page.waitForFunction(fn, arg, { timeout: ms }).then(
    () => true,
    () => false,
  );

const TABS = [
  ["watch", "suivi.watch"],
  ["journal", "suivi.journal"],
  ["accounts", "suivi.accounts"],
  ["settings", "suivi.settings"],
];
const VUE = { watch: "a-regarder", journal: "journal", accounts: "comptes", settings: "reglages" };

let browsers;
try {
  await h.startServers();
  await seed();
  browsers = {
    chromium: await chromium.launch(launchOptions("chromium")),
    webkit: await webkit.launch(launchOptions("webkit")),
  };

  // --- every tab, both modes, both sizes --------------------------------------------------
  for (const device of ["wide", "phone"])
    for (const mode of ["clair", "sombre"]) {
      for (const [tab, section] of TABS) {
        const name = `${tab} ${device} ${mode}`;
        const { context, page } = await open(browsers, device, mode, "rev", `?vue=${VUE[tab]}`);
        try {
          await page.waitForSelector(hook(section), { timeout: 10000 });
          const dark = await page.evaluate(() => document.documentElement.dataset.mode);
          done(`${name}: drawn`, dark === (mode === "sombre" ? "dark" : "light"), `mode ${dark}`);
          const wide = await overflow(page);
          done(`${name}: no sideways scroll`, wide === "", wide);
          const v = await axe(page);
          done(`${name}: axe`, v.length === 0, v.slice(0, 4).join("; "));
          await page.screenshot({ path: join(OUT, `${tab}-${device}-${mode}.png`) });
        } catch (e) {
          done(name, false, String(e).split("\n")[0]);
        }
        await context.close();
      }
    }

  // --- who sees what -------------------------------------------------------------------------
  {
    const { context, page } = await open(browsers, "wide", "clair", "rvw", "?vue=comptes");
    const t = await tabs(page);
    done("reviewer: two tabs", t.join() === "watch,journal", t.join());
    done(
      "reviewer: « comptes » asked, « à regarder » shown",
      (await page.$(hook("suivi.watch"))) !== null &&
        (await page.$(hook("suivi.accounts"))) === null,
    );
    done("reviewer: no morning e-mail link", (await page.$(hook("suivi.digest-link"))) === null);
    await context.close();
  }
  const { context, page } = await open(browsers, "wide", "clair", "rev");
  const t = await tabs(page);
  done("administrator: four tabs", t.join() === "watch,journal,accounts,settings", t.join());
  const figures = await page.$$eval(`${hook("suivi.figures")} > *`, (d) => d.length);
  done("administrator: four figures", figures === 4, String(figures));

  // --- the keyboard: Tab reaches the tabs in order, Enter opens one ------------------------
  {
    const seen = [];
    await page.evaluate(() => document.activeElement?.blur());
    for (let i = 0; i < 12 && seen.length < 4; i++) {
      await page.keyboard.press("Tab");
      const at = await page.evaluate(() => {
        const e = document.activeElement;
        return e?.getAttribute("data-go") === "suivi.tab" ? e.getAttribute("data-tab") : null;
      });
      if (at) seen.push(at);
    }
    done(
      "keyboard: the tabs in order",
      seen.join() === "watch,journal,accounts,settings",
      seen.join(),
    );
    // back to « journal » and open it
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    const opened = await until(
      page,
      (s) => document.querySelector(s) !== null,
      hook("suivi.journal"),
    );
    const pressed = await page.$eval(hook("suivi.tab", '[data-tab="journal"]'), (b) =>
      b.getAttribute("aria-pressed"),
    );
    done("keyboard: Enter opens the journal", opened && pressed === "true", `pressed ${pressed}`);
    const focus = await page.evaluate(() => document.activeElement?.tagName ?? "");
    done("keyboard: the focus stays in the page", focus !== "BODY" && focus !== "", focus);
  }

  // --- a change undone, then restored, from the journal ------------------------------------
  {
    const row = hook("suivi.journal.row");
    const actOf = async () =>
      page.$$eval(`${row} ${hook("suivi.journal.act")}`, (b) => b.map((x) => x.dataset.act));
    const undoSel = `${row} ${hook("suivi.journal.act")}[data-act$="undo"]`;
    await until(page, (s) => document.querySelector(s) !== null, undoSel);
    const before = await actOf();
    const undo = await page.$(undoSel);
    done("journal: a published change offers « défaire »", undo !== null, before.join());
    if (undo) {
      const key = await undo.evaluate((b) => b.closest("tr")?.dataset.key);
      await undo.click();
      const sel = `${row}[data-key="${key}"] ${hook("suivi.journal.act")}`;
      const restored = await until(
        page,
        (s) => /restore$/.test(document.querySelector(s)?.dataset.act ?? ""),
        sel,
      );
      done("journal: « défaire » then « rétablir » offered", restored);
      if (restored) {
        await page.click(sel);
        const back = await until(
          page,
          (s) => /undo$/.test(document.querySelector(s)?.dataset.act ?? ""),
          sel,
        );
        done("journal: « rétablir » then « défaire » again", back);
      }
    }
  }

  // --- a gesture of « à regarder », undone from the journal --------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="watch"]'));
    const removal = hook("suivi.watch.item", '[data-type="removal"]');
    const there = await until(page, (s) => document.querySelector(s) !== null, removal);
    done("à regarder: bob's removal request listed", there);
    if (there) {
      await page.click(`${removal} ${hook("suivi.watch.act")}[data-act="keep"]`);
      const gone = await until(page, (s) => document.querySelector(s) === null, removal);
      done("à regarder: « garder » takes it off the list", gone);
      const said = await page.$eval(hook("suivi.say"), (p) => p.textContent?.trim() ?? "");
      done("à regarder: the status line says it", said !== "", said);
      await page.click(hook("suivi.tab", '[data-tab="journal"]'));
      await page.click(hook("suivi.journal.filter", '[data-filter="team"]'));
      // the team's lines, newest first: the decision on the removal, not the undo and the
      // restore of the journal's step above
      const teamRows = hook("suivi.journal.row", '[data-type="team"]');
      // the filter applied: every line is the team's
      await until(
        page,
        ([all, team]) =>
          document.querySelector(team) !== null &&
          document.querySelectorAll(all).length === document.querySelectorAll(team).length,
        [hook("suivi.journal.row"), teamRows],
      );
      const rows = await page.$$eval(teamRows, (r) =>
        r.map((x) => ({ action: x.dataset.action, key: x.dataset.key })),
      );
      const actions = rows.map((r) => r.action);
      const pick = rows.find((r) => !["revert", "restore", "publish"].includes(r.action));
      const reverse = `${teamRows}[data-key="${pick?.key}"] ${hook("suivi.journal.act")}[data-act="reverse"]`;
      const can = pick !== undefined && (await page.$(reverse)) !== null;
      const teamApi = can
        ? ""
        : JSON.stringify(
            (await h.api("rev", "GET", "/api/review/suivi/journal?filter=team&days=7")).entries[0],
          );
      done("journal: the team's decision offers « défaire »", can, `${actions.join()} ${teamApi}`);
      if (can) {
        const before = await page.$eval(hook("suivi.say"), (p) => p.textContent);
        await page.click(reverse);
        await until(page, ([s, b]) => document.querySelector(s)?.textContent !== b, [
          hook("suivi.say"),
          before,
        ]);
        await page.click(hook("suivi.tab", '[data-tab="watch"]'));
        const again = await until(page, (s) => document.querySelector(s) !== null, removal);
        const watch = again
          ? ""
          : JSON.stringify(await h.api("rev", "GET", "/api/review/suivi/watch")).slice(0, 300);
        done("journal: « défaire » puts the request back", again, watch);
      }
    }
  }

  // --- a setting asks the password ---------------------------------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="settings"]'));
    const row = hook("suivi.setting", '[data-key="signups_open"]');
    await page.waitForSelector(row);
    await page.click(`${row} ${hook("suivi.setting.no")}`);
    const asked = await until(
      page,
      (s) => document.querySelector(s)?.open === true,
      hook("suivi.reauth"),
    );
    done("réglages: the password is asked", asked);
    if (asked) {
      const inside = await page.evaluate(
        (s) => document.querySelector(s)?.contains(document.activeElement) ?? false,
        hook("suivi.reauth"),
      );
      done("réglages: the focus is in the dialog", inside);
      await page.keyboard.press("Escape");
      const closed = await until(
        page,
        (s) => !document.querySelector(s)?.open,
        hook("suivi.reauth"),
      );
      const still = await page.$eval(`${row} ${hook("suivi.setting.yes")}`, (b) =>
        b.getAttribute("aria-pressed"),
      );
      done("réglages: Escape cancels, nothing changed", closed && still === "true", `oui ${still}`);
      await page.click(`${row} ${hook("suivi.setting.no")}`);
      await until(page, (s) => document.querySelector(s)?.open === true, hook("suivi.reauth"));
      await page.fill(`${hook("suivi.reauth")} input[type="password"]`, BENCH_PASSWORD);
      await page.keyboard.press("Enter");
      const off = await until(
        page,
        (s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true",
        `${row} ${hook("suivi.setting.no")}`,
      );
      done("réglages: the password given, the setting changes", off);
      const api = await h.api("rev", "GET", "/api/review/suivi/settings");
      done("réglages: the API says so", api.switches?.signups_open === false);
      // back as it was (the password is not asked again for 10 minutes)
      await page.click(`${row} ${hook("suivi.setting.yes")}`);
      const on = await until(
        page,
        (s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true",
        `${row} ${hook("suivi.setting.yes")}`,
      );
      done("réglages: set back without the password again", on);
    }
    const v = await axe(page);
    done("after the gestures: axe", v.length === 0, v.slice(0, 4).join("; "));
  }

  // --- an account's sheet: limit ana to 5 a day, then lift it ------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="accounts"]'));
    const rows = hook("suivi.accounts.row");
    await page.waitForSelector(rows);
    const anaId = (await h.api("rev", "GET", "/api/review/suivi/accounts?q=ana")).accounts.find(
      (a) => a.pseudonym === "ana",
    )?.id;
    await page.click(`${rows}[data-account="${anaId}"] ${hook("suivi.accounts.open")}`);
    await page.click(`${hook("suivi.account.act")}[data-act="limit"]`);
    await page.fill(hook("suivi.account.limit-input"), "5");
    await page.click(hook("suivi.account.limit"));
    const limited = async (n) => {
      for (let i = 0; i < 20; i++) {
        const a = await h.api("rev", "GET", `/api/review/suivi/account?id=${anaId}`);
        if ((a.account ?? a).daily_limit === n) return true;
        await page.waitForTimeout(250);
      }
      return false;
    };
    done("comptes: « limiter » sets ana's limit", await limited(5));
    if (!(await page.$(hook("suivi.account.limit-input"))))
      await page.click(`${hook("suivi.account.act")}[data-act="limit"]`);
    await page.fill(hook("suivi.account.limit-input"), "");
    await page.click(hook("suivi.account.limit"));
    done("comptes: an empty limit lifts it", await limited(null));
  }

  // --- the small map and the morning e-mail ------------------------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="watch"]'));
    await page.click(`${hook("suivi.watch.item")} ${hook("suivi.watch.open")}`);
    await page.click(hook("suivi.watch.map-link"));
    const drawn = await until(
      page,
      (s) => {
        const m = document.querySelector(s);
        return Boolean(m?.querySelector("canvas") && window.__suiviMap?.loaded?.());
      },
      hook("suivi.map"),
      20000,
    );
    done("à regarder: « sur la carte → » draws the small map", drawn);
    await page.click(hook("suivi.digest-link"));
    const shown = await until(
      page,
      (s) => document.querySelector(s) !== null,
      hook("suivi.digest"),
    );
    const focus = await page.evaluate(() => document.activeElement?.getAttribute("data-go"));
    done(
      "the morning e-mail: shown, its heading focused",
      shown && focus === "suivi.digest.h2",
      focus,
    );
  }
  await context.close();

  // --- the sign-in, signed out -------------------------------------------------------------
  {
    const out = await open(browsers, "phone", "clair", null, "", hook("suivi.signin.form"));
    const form = hook("suivi.signin.form");
    await out.page.fill(`${form} input[autocomplete="username"]`, "rvw");
    await out.page.fill(`${form} input[autocomplete="current-password"]`, BENCH_PASSWORD);
    await out.page.keyboard.press("Enter");
    const inside = await until(
      out.page,
      (s) => document.querySelector(s) !== null,
      hook("suivi.h1"),
      20000,
    );
    const t2 = inside ? await tabs(out.page) : [];
    done(
      "sign-in: the form opens the suivi, a reviewer's two tabs",
      t2.join() === "watch,journal",
      t2.join(),
    );
    await out.context.close();
  }
  done("no page error, no missing message", troubles.length === 0, troubles.slice(0, 4).join("; "));
} catch (e) {
  done(
    "run",
    false,
    String(e?.stack ?? e)
      .split("\n")
      .slice(0, 3)
      .join(" | "),
  );
} finally {
  for (const b of Object.values(browsers ?? {})) await b.close().catch(() => {});
  await h.stopServers();
  h.closeProxy();
}
console.log(failed ? `${failed} FAIL` : "all ok");
process.exit(failed ? 1 : 0);
