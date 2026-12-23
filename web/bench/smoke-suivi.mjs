// /revue, the suivi (boards V-Suivi-*): its four tabs, its gestures and their undoing from the
// journal, on the real API (states/harness.mjs: the throwaway API on the CI build, run as the
// site runs it, STATES_VALIDATION=live: a change is published on receipt). Checks:
//   - each tab, light and dark, on a wide screen (Chromium 1440 × 900) and a phone (WebKit,
//     iPhone 14): drawn, nothing wider than the screen, axe-core (WCAG 2.2 A/AA) silent;
//   - a reviewer sees two tabs (« à regarder », journal), an administrator four;
//   - a gesture of « à regarder » (« garder » a camera asked removed) re-reads the lists, and is
//     undone from the journal; a change undone, then restored, from the journal;
//   - every gesture of the journal asks first and says what it will do: « rétablir » a deletion
//     request leaves the camera in place until « confirmer »; a refused name put back waits in
//     « à regarder », in no public answer; one gesture of a line undone without the others; a
//     name two people wrote is withdrawn once; what comes while a question is open is left
//     alone, and said; what only an administrator may put back has no button for a reviewer;
//   - at 320 px the password dialog and a detail's figures inside their frame;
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
  twin: "5eed5004-0000-4000-8000-000000000004",
};

/** Held for the team (rules/names.yaml): a first name and more. */
const NAME = "Jean Essai";

/** Today's data, published on receipt: ana adds a camera and changes a shape, bob asks a
 * camera removed and adds a camera 2 m from ana's (a duplicate to look at). */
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
    name: NAME,
  });
  await post("ana", { uuid: UUID.shape, kind: "shape", camera: CAM.op.id, answer: "dome" });
  await post("bob", { uuid: UUID.gone, kind: "verify", camera: CAM.n1.id, answer: "not_found" });
  await post("bob", {
    uuid: UUID.twin,
    kind: "add",
    lat: ADD.a1.at[0] + 0.000018,
    lon: ADD.a1.at[1],
    placement: "facade",
    on_site: false,
  });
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
      (x) => x.getBoundingClientRect().right > w + 1,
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

/** « confirmer » under the button that asked. */
const confirm = (page) => page.click(hook("suivi.confirm.yes"));
const said = (page) => page.$eval(hook("suivi.say"), (p) => p.textContent?.trim() ?? "");
/** The tabs and filters that leave the screen (none: all are reachable without sliding). */
const offScreen = (page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll(
        '[data-go="suivi.tab"], [data-go^="suivi.journal."] button, button[data-go^="suivi.journal."]',
      ),
    ]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && (r.left < 0 || r.right > window.innerWidth + 1);
      })
      .map((e) => e.textContent?.trim()),
  );
/** The rows whose buttons sit on their words, and the cells cut mid-word (a word on two
 * lines). */
const crushed = (page) =>
  page.evaluate(() => {
    const meet = (a, b) =>
      a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const out = [];
    for (const li of document.querySelectorAll(".svl li")) {
      const words = [...li.querySelectorAll(":scope > span:not(.ac)")].map((e) =>
        e.getBoundingClientRect(),
      );
      for (const b of li.querySelectorAll(":scope > .ac button"))
        if (words.some((w) => meet(w, b.getBoundingClientRect())))
          out.push(`${b.textContent} over ${li.dataset.type}`);
      for (let i = 0; i < words.length; i++)
        for (let j = i + 1; j < words.length; j++)
          if (meet(words[i], words[j]))
            out.push(`words over words in ${li.textContent?.slice(0, 40)}`);
    }
    const range = document.createRange();
    for (const e of document.querySelectorAll('[data-go="suivi.journal.row"] td, .jt .u')) {
      for (const node of e.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE) continue;
        for (const m of (node.textContent ?? "").matchAll(/[\p{L}’]{2,}/gu)) {
          range.setStart(node, m.index);
          range.setEnd(node, m.index + m[0].length);
          if (range.getClientRects().length > 1) out.push(`cut: ${m[0]}`);
        }
      }
    }
    return out.slice(0, 4);
  });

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
          const off = await offScreen(page);
          done(`${name}: every tab and filter on the screen`, off.length === 0, off.join());
          const bad = await crushed(page);
          done(`${name}: nothing crushed, no word cut`, bad.length === 0, bad.join("; "));
          const filled = await page.$$eval("#review-app .pri", (b) =>
            b.filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.textContent),
          );
          done(`${name}: one filled button at most`, filled.length <= 1, filled.join());
          if (tab === "journal" && device === "phone") {
            const place = await page.$$eval(`${hook("suivi.journal.row")} .jl`, (c) =>
              c.every((e) => e.getBoundingClientRect().height > 0),
            );
            done(`${name}: the place is shown`, place);
          }
          const v = await axe(page);
          done(`${name}: axe`, v.length === 0, v.slice(0, 4).join("; "));
          await page.screenshot({ path: join(OUT, `${tab}-${device}-${mode}.png`) });
        } catch (e) {
          done(name, false, String(e).split("\n")[0]);
        }
        await context.close();
      }
    }

  // --- between the phone and the board -------------------------------------------------------
  for (const [width, height] of [
    [768, 1024],
    [1024, 768],
  ]) {
    const { context, page } = await open(browsers, "wide", "clair", "rev");
    await page.setViewportSize({ width, height });
    for (const [tab, section] of TABS) {
      await page.click(hook("suivi.tab", `[data-tab="${tab}"]`));
      await page.waitForSelector(hook(section), { timeout: 10000 });
      await page.waitForTimeout(300);
      const wide = await overflow(page);
      const bad = await crushed(page);
      done(
        `${tab} at ${width}: nothing off the screen or crushed`,
        !wide && !bad.length,
        `${wide} ${bad.join("; ")}`,
      );
    }
    await context.close();
  }

  // --- the detail beside a long list ---------------------------------------------------------
  {
    const { context, page } = await open(browsers, "wide", "clair", "rev");
    await page.waitForSelector(hook("suivi.watch.item"));
    // forty more rows, drawn only: the list far taller than the window
    await page.$eval(".svl", (ul) => {
      for (let i = 0; i < 40; i++) ul.append(ul.lastElementChild.cloneNode(true));
      window.scrollTo(0, document.documentElement.scrollHeight);
    });
    await page.waitForTimeout(200);
    const at = await page.$eval(hook("suivi.detail.h2"), (h) => {
      const r = h.getBoundingClientRect();
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), of: window.innerHeight };
    });
    done(
      "à regarder: the detail stays in view down the list",
      at.top >= 40 && at.bottom <= at.of,
      JSON.stringify(at),
    );
    await context.close();
  }

  // --- the list that does not come ----------------------------------------------------------
  {
    const context = await h.newContext(browsers, { device: "wide", mode: "clair" }, { who: "rev" });
    const page = await context.newPage();
    await page.route("**/api/review/suivi/watch", (r) => r.fulfill({ status: 500, body: "" }));
    await page.goto(`${h.APP}revue`);
    await page.waitForSelector(hook("suivi.failed"), { timeout: 20000 });
    const card = await page.$(hook("suivi.watch"));
    done(
      "API down: « à regarder » counts nothing it has not read, and draws no empty card",
      card === null && (await page.$(hook("suivi.watch.item"))) === null,
      card && (await card.textContent()),
    );
    await page.unroute("**/api/review/suivi/watch");
    await page.click(hook("suivi.retry"));
    const back = await until(
      page,
      (s) => document.querySelector(s) !== null,
      hook("suivi.watch.item"),
    );
    done(
      "API back: « réessayer » reads the list",
      back && (await page.$(hook("suivi.failed"))) === null,
    );
    await context.close();
  }
  {
    const { context, page } = await open(browsers, "phone", "clair", "rev");
    await page.route("**/api/review/suivi/watch", (r) => r.fulfill({ status: 500, body: "" }));
    await page.reload();
    await page.waitForSelector(hook("suivi.failed"), { timeout: 20000 });
    const lines = await page.$eval(hook("suivi.failed"), (n) =>
      Math.round(n.getBoundingClientRect().height),
    );
    const retry = await page.$eval(hook("suivi.retry"), (n) =>
      Math.round(n.getBoundingClientRect().height),
    );
    done(
      "phone: the failed read is two lines, its « réessayer » still 44 px",
      lines <= 40 && retry >= 44,
      `${lines} px, retry ${retry} px`,
    );
    await context.close();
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
    const told = await said(page);
    done(
      "reviewer: told « comptes » is not theirs, the address cleared",
      /réservé/.test(told) && !page.url().includes("vue="),
      `${told} ${page.url()}`,
    );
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
      const asked = await said(page);
      const sentence = await page.textContent(`${hook("suivi.confirm")} p`);
      done(
        "journal: « défaire » says what it will do",
        /(annulé|quittera|quitteront)/.test(sentence ?? "") && asked === "",
        sentence,
      );
      await page.keyboard.press("Escape");
      const back = await page.evaluate(() => document.activeElement?.getAttribute("data-go"));
      done(
        "journal: Escape gives it up, the focus back on « défaire »",
        (await page.$(hook("suivi.confirm"))) === null && back === "suivi.journal.act",
        back,
      );
      await page.click(`${row}[data-key="${key}"] ${hook("suivi.journal.act")}`);
      await confirm(page);
      const sel = `${row}[data-key="${key}"] ${hook("suivi.journal.act")}`;
      const restored = await until(
        page,
        (s) => /restore$/.test(document.querySelector(s)?.dataset.act ?? ""),
        sel,
      );
      done("journal: « défaire » then « rétablir » offered", restored);
      if (restored) {
        await page.click(sel);
        const says = await page.textContent(`${hook("suivi.confirm")} p`);
        done("journal: « rétablir » says what it will do", /nouveau|reviendr/.test(says), says);
        await confirm(page);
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
        await confirm(page);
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

  // --- « rétablir » a deletion request: the camera stays until « confirmer » ----------------
  {
    const there = () =>
      h.api("ana", "GET", `/api/camera?camera=${CAM.n1.id}`).then(
        () => true,
        () => false,
      );
    const [grant] = (await h.api("rev", "GET", "/api/review/suivi/watch")).items.filter(
      (i) => i.type === "removal",
    );
    await h.api("rev", "POST", "/api/review/suivi/removal", {
      camera: grant?.camera,
      decision: "grant",
    });
    done("suppression: accepted, the camera is off the map", !(await there()));
    await h.api("rev", "POST", "/api/review/suivi/undo", { uuids: [UUID.gone], why: "team" });
    done("suppression: undone, the camera is back", await there());
    await page.reload();
    await page.waitForSelector(hook("suivi.h1"));
    await page.click(hook("suivi.tab", '[data-tab="journal"]'));
    const back = `${hook("suivi.journal.row", '[data-action="removal"]')} ${hook("suivi.journal.act", '[data-act="restore"]')}`;
    await page.click(back);
    const says = await page.textContent(`${hook("suivi.confirm")} p`);
    done("journal: « rétablir » says the camera will go", /retirée de la carte/.test(says), says);
    done("journal: nothing done before « confirmer »", await there());
    await page.click(hook("suivi.confirm.no"));
    done("journal: given up, the camera is still there", await there());
  }

  // --- a refused name, put back: to decide, never on the map -------------------------------
  {
    const open = async () =>
      JSON.stringify([
        await h.api(
          "bob",
          "GET",
          `/api/camera?camera=c${UUID.add.replaceAll("-", "").slice(0, 12)}`,
        ),
        await h.api(
          null,
          "GET",
          `/api/camera/history?camera=c${UUID.add.replaceAll("-", "").slice(0, 12)}`,
        ),
      ]);
    await page.click(hook("suivi.tab", '[data-tab="watch"]'));
    const held = hook("suivi.watch.item", '[data-type="name"]');
    await page.waitForSelector(held);
    await page.click(`${held} ${hook("suivi.watch.act", '[data-act="refuse"]')}`);
    await confirm(page);
    done(
      "nom: refused, off the list",
      await until(page, (s) => document.querySelector(s) === null, held),
    );
    await page.click(hook("suivi.tab", '[data-tab="journal"]'));
    const line = hook("suivi.journal.row", '[data-action="name"]');
    await page.waitForSelector(line);
    const words = await page.textContent(line);
    done("journal: a name refused says so, and which", /refusé.*Jean Essai/s.test(words), words);
    await page.click(`${line} ${hook("suivi.journal.act")}`);
    const says = await page.textContent(`${hook("suivi.confirm")} p`);
    done(
      "journal: « défaire » says the name will wait, not be published",
      /attendra.*à regarder.*sans être publié/.test(says),
      says,
    );
    await confirm(page);
    await until(
      page,
      (s) => /à décider/.test(document.querySelector(s)?.textContent ?? ""),
      hook("suivi.say"),
    );
    done("journal: said to be decided on", /à décider/.test(await said(page)), await said(page));
    const told = await open();
    done(
      "nom: in no public answer",
      told.length > 200 && !/Jean Essai/.test(told),
      told.slice(0, 80),
    );
    await page.click(hook("suivi.tab", '[data-tab="watch"]'));
    const again = await until(page, (s) => document.querySelector(s) !== null, held);
    done("nom: back in « à regarder »", again, again ? await page.textContent(held) : "");
  }

  // --- the duplicate: which one stays is chosen ----------------------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="watch"]'));
    const dup = hook("suivi.watch.item", '[data-type="duplicate"]');
    const there = await until(page, (s) => document.querySelector(s) !== null, dup);
    done("à regarder: the two cameras 2 m apart listed", there);
    if (there) {
      await page.click(`${dup} ${hook("suivi.watch.act")}[data-act="merge"]`);
      await page.waitForTimeout(400);
      const keep = `${hook("suivi.watch.detail")} ${hook("suivi.detail.act")}[data-act="merge"]`;
      const choices = await page.$$eval(keep, (b) => b.map((x) => x.textContent?.trim()));
      done(
        "doublon: « fusionner » merges nothing, it offers which one to keep",
        choices.length === 2 &&
          choices.every((c) => /^garder «\s.+\s»$/.test(c ?? "")) &&
          (await page.$(dup)) !== null,
        choices.join(),
      );
      await page.click(`${keep} >> nth=0`);
      const sentence = await page.textContent(`${hook("suivi.confirm")} p`);
      done(
        "doublon: says which stays and which goes",
        /reste\..*retirée/.test(sentence ?? ""),
        sentence,
      );
      await confirm(page);
      const merged = await until(page, (s) => document.querySelector(s) === null, dup);
      const told = await said(page);
      done("doublon: confirmed, merged and said", merged && /gardée.*retirée/.test(told), told);
    }
  }

  // --- a setting asks the password ---------------------------------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="settings"]'));
    const row = hook("suivi.setting", '[data-key="signups_open"]');
    await page.waitForSelector(row);
    await page.click(`${row} ${hook("suivi.setting.no")}`);
    const sentence = await page.textContent(`${row} ${hook("suivi.confirm")} p`);
    done("réglages: closing sign-ups says what it closes", /compte/.test(sentence ?? ""), sentence);
    await confirm(page);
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
      await confirm(page);
      await until(page, (s) => document.querySelector(s)?.open === true, hook("suivi.reauth"));
      await page.fill(`${hook("suivi.reauth")} input[type="password"]`, BENCH_PASSWORD);
      await page.keyboard.press("Enter");
      const off = await until(
        page,
        (s) => document.querySelector(s)?.getAttribute("aria-pressed") === "true",
        `${row} ${hook("suivi.setting.no")}`,
      );
      done("réglages: the password given, the setting changes", off);
      await until(page, ([s]) => document.querySelector(s)?.textContent !== "", [
        hook("suivi.say"),
      ]);
      done("réglages: the line says the value", /: non$/.test(await said(page)), await said(page));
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
    // « noms » off lets names out unread: asked first
    const names = hook("suivi.setting", '[data-key="names_hold"]');
    await page.click(`${names} ${hook("suivi.setting.no")}`);
    const warns = await page.textContent(`${names} ${hook("suivi.confirm")} p`);
    const kept = (await h.api("rev", "GET", "/api/review/suivi/settings")).thresholds?.names_hold;
    done("réglages: « noms : non » asks first", kept === 1 && /sans que/.test(warns), warns);
    await page.click(hook("suivi.confirm.no"));
    const v = await axe(page);
    done("after the gestures: axe", v.length === 0, v.slice(0, 4).join("; "));
  }

  // --- one gesture of a line undone, the others kept; a disagreement on a phone -------------
  {
    await seed();
    for (const [who, answer] of [
      ["bob", "bullet"],
      ["cara", "ptz"],
    ])
      await h.api(who, "POST", "/api/contributions", {
        build_id: h.BUILD,
        day: today,
        uuid: crypto.randomUUID(),
        kind: "shape",
        camera: CAM.op.id,
        answer,
      });
    const { context, page } = await open(browsers, "phone", "clair", "rev");
    const row = hook("suivi.watch.item", '[data-type="disagreement"]');
    await page.waitForSelector(row);
    await page.tap(`${row} ${hook("suivi.watch.open")}`);
    await page.waitForTimeout(400);
    const days = await page.$$eval(`${hook("suivi.watch.detail")} .swh li`, (l) =>
      l.map((li) => {
        const [b, r] = [li.querySelector("b"), li.getBoundingClientRect()];
        const range = document.createRange();
        range.selectNodeContents(b);
        const w = range.getBoundingClientRect();
        return {
          text: b.textContent,
          out: Math.round(Math.max(w.right - r.right, r.left - w.left)),
        };
      }),
    );
    done(
      "phone: a disagreement's days whole, inside their row",
      days.length > 2 && days.every((d) => d.text === "aujourd’hui" && d.out <= 0),
      JSON.stringify(days),
    );
    await page.setViewportSize({ width: 320, height: 568 });
    const cut = await page.$$eval(`${hook("suivi.watch.detail")} dl dd`, (l) =>
      l.flatMap((dd) => {
        const range = document.createRange();
        const text = dd.firstChild;
        return [...(text?.textContent ?? "").matchAll(/[\p{L}’]{2,}/gu)]
          .filter((m) => {
            range.setStart(text, m.index);
            range.setEnd(text, m.index + m[0].length);
            return range.getClientRects().length > 1;
          })
          .map((m) => m[0]);
      }),
    );
    const since = await page.$$eval(`${hook("suivi.watch.detail")} dl dd`, (l) =>
      l.some((dd) => dd.textContent === "aujourd’hui"),
    );
    done("at 320 px: « depuis aujourd’hui » on one line", since && !cut.length, cut.join());
    // A tab's count in one piece, a long one too: « · 64 » was cut in two, the point over the
    // figure. At 320 px, and in a window zoomed to 200 % (720 × 450).
    for (const size of [
      { width: 320, height: 568 },
      { width: 720, height: 450 },
    ]) {
      await page.setViewportSize(size);
      const counts = await page.$$eval(`${hook("suivi.tab")} i`, (l) =>
        l.map((i) => {
          const was = i.textContent;
          i.textContent = "· 10 640";
          const range = document.createRange();
          range.selectNodeContents(i);
          const lines = new Set([...range.getClientRects()].map((q) => Math.round(q.top))).size;
          const [r, tab] = [i, i.parentElement].map((e) => e.getBoundingClientRect());
          i.textContent = was;
          return { lines, out: Math.round(Math.max(r.right - tab.right, tab.left - r.left)) };
        }),
      );
      done(
        `at ${size.width} px: each tab's count in one piece, inside its tab`,
        counts.length > 0 && counts.every((c) => c.lines === 1 && c.out <= 0),
        JSON.stringify(counts),
      );
    }
    await page.setViewportSize({ width: 390, height: 664 });
    const at = () => page.$eval(row, (n) => Math.round(n.getBoundingClientRect().top));
    const far = await at();
    await page.tap(hook("suivi.detail.back"));
    await page.waitForTimeout(400);
    done(
      "phone: « ← la liste » back to the row",
      far < 0 && (await at()) >= 0,
      `${far} ${await at()}`,
    );

    for (const uuid of [UUID.shape, UUID.twin])
      await h.api("rev", "POST", "/api/review/suivi/undo", { uuids: [uuid], why: "team" });
    const status = async () => {
      const es = (await h.api("rev", "GET", "/api/review/suivi/journal?filter=all&days=7")).entries;
      return [UUID.shape, UUID.twin].map((u) => es.find((e) => e.uuid === u)?.status ?? "?").join();
    };
    done("journal: both undone", (await status()) === "undone,undone", await status());
    await page.tap(hook("suivi.tab", '[data-tab="journal"]'));
    const line = hook("suivi.journal.row", '[data-action="revert"]');
    await page.tap(`${line} ${hook("suivi.journal.parts")}`);
    const parts = hook("suivi.journal.part");
    await page.waitForSelector(parts);
    await page.tap(`${parts} ${hook("suivi.journal.act")} >> nth=0`);
    const says = await page.textContent(`${hook("suivi.confirm")} p`);
    done("journal: one gesture says what it alone will do", /ajoutée reviendra/.test(says), says);
    const wide = await overflow(page);
    const bad = await axe(page);
    done(
      "phone: a line's gestures: nothing off the screen, axe",
      !wide && !bad.length,
      `${wide} ${bad.join("; ")}`,
    );
    await confirm(page);
    await until(
      page,
      (s) => /rétabli/.test(document.querySelector(s)?.textContent ?? ""),
      hook("suivi.say"),
    );
    done(
      "journal: one gesture undone, the other kept",
      (await status()) === "undone,published",
      await status(),
    );
    await context.close();
  }

  // --- a name two people wrote; what comes while a question is open --------------------------
  {
    await seed();
    const PLAIN = "Zorblax Tututu";
    const send = (who, body) =>
      h.api(who, "POST", "/api/contributions", {
        build_id: h.BUILD,
        day: today,
        uuid: crypto.randomUUID(),
        camera: CAM.op.id,
        ...body,
      });
    await send("bob", { kind: "shape", answer: "dome" });
    for (const who of ["ana", "bob"]) {
      h.givePoints(who, 100); // the tier that may rename
      await send(who, { kind: "name", answer: PLAIN });
    }
    const open_ = async () =>
      JSON.stringify([
        await h.api("cara", "GET", `/api/camera?camera=${CAM.op.id}`),
        await h.api(null, "GET", `/api/camera/history?camera=${CAM.op.id}`),
      ]);
    done("nom: written by two, on the map", (await open_()).includes(PLAIN));
    const { context, page } = await open(browsers, "wide", "clair", "rvw", "?vue=journal");
    const lines = page.locator(hook("suivi.journal.row"), { hasText: PLAIN });
    await lines.first().waitFor();
    await lines.first().locator(hook("suivi.journal.act", '[data-act="undo"]')).click();
    const says = await page.textContent(`${hook("suivi.confirm")} p`);
    done("journal: a name written twice says so", /retiré \(écrit 2 fois\)/.test(says), says);
    await page.screenshot({ path: join(OUT, "name-twice.png") });
    await confirm(page);
    await until(page, ([s]) => /défait/.test(document.querySelector(s)?.textContent ?? ""), [
      hook("suivi.say"),
    ]);
    done("nom: undone once, read nowhere", !(await open_()).includes(PLAIN), await said(page));
    const again = await until(
      page,
      ([row, act]) =>
        [...document.querySelectorAll(row)].some(
          (r) => r.textContent?.includes("Zorblax") && r.querySelector(act),
        ),
      [hook("suivi.journal.row"), hook("suivi.journal.act", '[data-act="restore"]')],
    );
    done("journal: undone, its line offers « rétablir »", again);

    for (const [kind, answer] of [
      ["shape", "bullet"],
      ["height", "first"],
      ["operator", "public"],
    ])
      await send("cara", { kind, answer });
    await page.reload();
    const group = page.locator(hook("suivi.journal.row"), { hasText: "cara" });
    await group.first().waitFor();
    await group.first().locator(hook("suivi.journal.act")).click();
    const asks = await page.textContent(`${hook("suivi.confirm")} p`);
    const late = crypto.randomUUID();
    await send("cara", { uuid: late, kind: "tilt", answer: "slight" });
    await confirm(page);
    await until(page, ([s]) => /défaits/.test(document.querySelector(s)?.textContent ?? ""), [
      hook("suivi.say"),
    ]);
    const told = await said(page);
    const camera = await h.api(null, "GET", `/api/camera/history?camera=${CAM.op.id}`);
    done(
      "journal: what came while the question was open is left alone, and said",
      /^3 modifications/.test(asks) &&
        told === "3 changements défaits ; 1 nouveau changement est arrivé, il n’a pas été touché" &&
        camera.history.some((e) => e.line === "tilt" && e.status === "published"),
      `${asks} | ${told}`,
    );
    await page.screenshot({ path: join(OUT, "arrived.png") });
    await context.close();
    await seed();
  }

  // --- the password dialog at 320 px ----------------------------------------------------------
  {
    const { context, page } = await open(browsers, "phone", "sombre", "rev", "?vue=reglages");
    await page.setViewportSize({ width: 320, height: 568 });
    await page.route("**/api/review/suivi/settings", (r) =>
      r.request().method() === "POST"
        ? r.fulfill({ status: 403, json: { error: "reauth" } })
        : r.continue(),
    );
    const names = hook("suivi.setting", '[data-key="names_hold"]');
    await page.tap(`${names} ${hook("suivi.setting.no")}`);
    await confirm(page);
    await until(page, (s) => document.querySelector(s)?.open === true, hook("suivi.reauth"));
    const room = await page.$eval(hook("suivi.reauth"), (d) => {
      const box = d.getBoundingClientRect();
      const inside = [...d.querySelectorAll("h2, p, input, button")].filter((e) => !e.hidden);
      return inside.map((e) => Math.round(box.right - e.getBoundingClientRect().right));
    });
    done("at 320 px: the password dialog keeps its margins", Math.min(...room) >= 20, room.join());
    await page.screenshot({ path: join(OUT, "password-320.png") });
    await context.close();
  }

  // --- an account's sheet: limit ana to 5 a day, then lift it ------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="accounts"]'));
    const rows = hook("suivi.accounts.row");
    await page.waitForSelector(rows);
    const anaId = (await h.api("rev", "GET", "/api/review/suivi/accounts?q=ana")).accounts.find(
      (a) => a.pseudonym === "ana",
    )?.id;
    // Late answers (a slow network): none closes what was opened, nor takes back what is typed.
    {
      const act = (id) => page.click(`${hook("suivi.account.act")}[data-act="${id}"]`);
      const row = (id) =>
        page.click(`${rows}[data-account="${id}"] ${hook("suivi.accounts.open")}`);
      const field = hook("suivi.account.limit-input");
      const shown = () => page.getAttribute(hook("suivi.account"), "data-account");
      let late = 0;
      const slow = async (r) => {
        await new Promise((ok) => setTimeout(ok, 1500));
        await r.continue();
        late++;
      };
      const answered = async (n) => {
        for (let i = 0; i < 40 && late < n; i++) await page.waitForTimeout(100);
        await page.waitForTimeout(400);
      };
      const other = await page.$$eval(
        rows,
        (all, ana) => all.map((r) => r.dataset.account).find((id) => id !== ana),
        anaId,
      );
      const one = "**/api/review/suivi/account?*";
      await page.route(one, slow);
      await row(other);
      await answered(1);
      await row(anaId);
      const at = await shown();
      await act("role");
      await page.click(hook("suivi.account.role", '[data-role="reviewer"]'));
      await answered(2);
      const asks = (await page.$(hook("suivi.confirm"))) !== null;
      done(
        "comptes: a row opens its sheet at once; its late answer leaves the role's question",
        at === anaId && asks,
        `${at === anaId ? "ana" : "another"}, question ${asks}`,
      );
      if (asks) await page.click(hook("suivi.confirm.no"));
      if (!(await page.$(field))) await act("limit");
      await row(anaId);
      await page.fill(field, "7");
      await answered(3);
      const typed = await page
        .$eval(field, (e) => `${e.value} ${document.activeElement === e}`)
        .catch(() => "closed");
      done(
        "comptes: a late answer leaves the number typed, its field still in hand",
        typed === "7 true",
        typed,
      );
      await page.unroute(one, slow);

      // The list of a search, late, another row opened since: that row's sheet stays.
      const lists = "**/api/review/suivi/accounts?*";
      late = 0;
      await page.route(lists, slow);
      await page.fill(hook("suivi.accounts.search"), "ana");
      await page.waitForTimeout(500);
      await row(other);
      await act("limit");
      await answered(1);
      const kept = (await shown()) === other && (await page.$(field)) !== null;
      done("comptes: a search's late list leaves the account opened since", kept);
      await page.unroute(lists, slow);
      await page.fill(hook("suivi.accounts.search"), "");
      await page.waitForSelector(`${rows}[data-account="${other}"]`);
    }
    await page.click(`${rows}[data-account="${anaId}"] ${hook("suivi.accounts.open")}`);
    await page.click(`${hook("suivi.account.act")}[data-act="limit"]`);
    await page.fill(hook("suivi.account.limit-input"), "5");
    await page.click(hook("suivi.account.limit"));
    await confirm(page);
    const limited = async (n) => {
      for (let i = 0; i < 20; i++) {
        const a = await h.api("rev", "GET", `/api/review/suivi/account?id=${anaId}`);
        if ((a.account ?? a).daily_limit === n) return true;
        await page.waitForTimeout(250);
      }
      return false;
    };
    done("comptes: « limiter » sets ana's limit", await limited(5));
    const state = hook("suivi.accounts.row", `[data-account="${anaId}"]`);
    const shows = await until(
      page,
      ([row, sheet]) =>
        /5 par jour/.test(document.querySelector(row)?.textContent ?? "") &&
        /5 par jour/.test(document.querySelector(sheet)?.textContent ?? ""),
      [`${state} ${hook("suivi.accounts.state")}`, `${hook("suivi.account")} .swh`],
    );
    done("comptes: her limit is on her row and her sheet", shows, await page.textContent(state));
    await until(page, ([s]) => /limité/.test(document.querySelector(s)?.textContent ?? ""), [
      hook("suivi.say"),
    ]);
    if (!(await page.$(hook("suivi.account.limit-input"))))
      await page.click(`${hook("suivi.account.act")}[data-act="limit"]`);
    await page.fill(hook("suivi.account.limit-input"), "");
    await page.click(hook("suivi.account.limit"));
    done("comptes: an empty limit lifts it", await limited(null));

    // the roles fit their column
    await page.click(`${hook("suivi.account.act")}[data-act="role"]`);
    const out = await page.$$eval(hook("suivi.account.role"), (b) => {
      const box = b[0].closest("section").getBoundingClientRect();
      return b
        .filter(
          (e) => e.getBoundingClientRect().right > box.right + 0.5 || e.scrollWidth > e.clientWidth,
        )
        .map((e) => e.textContent);
    });
    done("comptes: the three roles inside the column", out.length === 0, out.join());
    await page.click(hook("suivi.account.role", '[data-role="reviewer"]'));
    const roleSays = await page.textContent(`${hook("suivi.confirm")} p`);
    done("comptes: a role says what it opens", /journal/.test(roleSays ?? ""), roleSays);
    await page.click(hook("suivi.confirm.no"));

    // Blocked: still listed, at the end, with its state; then unblocked.
    {
      const names = () =>
        page.$$eval(rows, (all) => all.map((r) => [r.dataset.account, r.textContent]));
      await page.click(`${hook("suivi.account.act")}[data-act="limit"]`);
      await page.click(hook("suivi.account.block"));
      await confirm(page);
      const last = await until(
        page,
        ([s, id]) => {
          const r = [...document.querySelectorAll(s)].at(-1);
          return r?.dataset.account === id && /bloqué/.test(r.textContent ?? "");
        },
        [rows, anaId],
      );
      done("comptes: blocked, listed at the end with its state", last, String(await names()));
      if (!(await page.$(hook("suivi.account.block"))))
        await page.click(`${hook("suivi.account.act")}[data-act="limit"]`);
      await page.click(hook("suivi.account.block"));
      const free = await until(
        page,
        ([s, id]) =>
          !/bloqué/.test(
            document.querySelector(`${s}[data-account="${id}"]`)?.textContent ?? "bloqué",
          ),
        [rows, anaId],
      );
      done("comptes: unblocked", free);
    }

    // « annuler tous ses changements » waits for « confirmer »
    const sheet = () => h.api("rev", "GET", `/api/review/suivi/account?id=${anaId}`);
    const was = (await sheet()).published;
    await page.click(`${hook("suivi.account.act")}[data-act="sweep_all"]`);
    await page.waitForTimeout(500);
    done(
      "comptes: « annuler tous ses changements » undoes nothing yet",
      was > 0 && (await sheet()).published === was,
      `${was}`,
    );
    await confirm(page);
    await until(page, ([s]) => /annulés/.test(document.querySelector(s)?.textContent ?? ""), [
      hook("suivi.say"),
    ]);
    done(
      "comptes: confirmed, undone and said",
      (await sheet()).published === 0 && (await said(page)) === `${was} changements d’ana annulés`,
      await said(page),
    );
    // what an administrator undid whole is hers to put back
    const other = await open(browsers, "wide", "clair", "rvw", "?vue=journal");
    await other.page.waitForSelector(hook("suivi.journal.row"));
    // the sweep's own line, and the changes it undid (one undone before it is anyone's)
    const swept = (
      await h.api("rvw", "GET", "/api/review/suivi/journal?filter=all&days=7")
    ).entries.filter((e) => e.locked || e.action === "sweep");
    const offered = (p) =>
      p.$$eval(
        hook("suivi.journal.row"),
        (rows, keys) =>
          rows
            .filter((r) => keys.includes(r.dataset.key))
            .map((r) => r.querySelector('[data-go="suivi.journal.act"]')?.dataset.act ?? "-"),
        swept.map((e) => e.key),
      );
    const his = await offered(other.page);
    await page.click(hook("suivi.tab", '[data-tab="journal"]'));
    await page.click(hook("suivi.journal.filter", '[data-filter="all"]'));
    await page.waitForTimeout(600);
    const hers = await offered(page);
    done(
      "journal: a whole account's sweep, put back by an administrator, not a reviewer",
      his.length > 1 && his.every((a) => a === "-") && hers.every((a) => a !== "-"),
      `reviewer ${his.join()}; administrator ${hers.join()}`,
    );
    await other.context.close();
  }

  // --- « supprimer le compte » -----------------------------------------------------------------
  {
    await page.click(hook("suivi.tab", '[data-tab="accounts"]'));
    const list = (q) => h.api("rev", "GET", `/api/review/suivi/accounts?scope=all&q=${q}`);
    const bob = (await list("bob")).accounts.find((a) => a.pseudonym === "bob");
    await page.click(
      `${hook("suivi.accounts.row")}[data-account="${bob.id}"] ${hook("suivi.accounts.open")}`,
    );
    await until(
      page,
      (s) => document.querySelector(s) !== null,
      hook("suivi.account", `[data-account="${bob.id}"]`),
    );
    await page.click(`${hook("suivi.account.act")}[data-act="delete"]`);
    await confirm(page);
    await until(page, ([s]) => /supprimé/.test(document.querySelector(s)?.textContent ?? ""), [
      hook("suivi.say"),
    ]);
    await page.waitForTimeout(500);
    const told = await said(page);
    const open = await page.$eval(hook("suivi.account"), (e) => e.dataset.account).catch(() => "");
    done(
      "comptes: deleted, said so, another sheet open",
      told === "compte bob supprimé" && open !== bob.id,
      `${told} ${open}`,
    );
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
    await page.reload();
    const kept = await until(page, (s) => document.querySelector(s) !== null, hook("suivi.digest"));
    done(
      "the morning e-mail: its own address, kept on reload",
      kept && page.url().includes("matin"),
      page.url(),
    );
    await page.goBack();
    const closed = await until(
      page,
      (s) => document.querySelector(s) === null,
      hook("suivi.digest"),
    );
    done("the morning e-mail: « back » closes it", closed, page.url());
    const bar = await page.$$eval(".osd3 a.ib", (a) => a.map((x) => x.getAttribute("href")));
    done(
      "the bar leads to the search, the project and the account",
      bar.join() === "/?q=,/?projet,/?compte",
      bar.join(),
    );
  }
  await context.close();

  // --- the phone's « ⋯ » -------------------------------------------------------------------
  {
    const { context, page } = await open(browsers, "phone", "clair", "rev");
    await page.click(hook("suivi.menu"));
    const links = await page.$$eval(hook("suivi.menu.link"), (a) =>
      a.map((x) => x.getAttribute("href")),
    );
    done(
      "phone: « ⋯ » lists the way to the map",
      links.includes("/") && links.includes("/?compte"),
      links.join(),
    );
    await page.keyboard.press("Escape");
    done("phone: Escape closes it", await page.$eval(hook("suivi.menu-list"), (n) => n.hidden));
    await context.close();
  }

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
