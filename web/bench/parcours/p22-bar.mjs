// 22. A phone's bar and its menu, as one goes round the site with them: the same three buttons over
// the map and over each page, « filtres » from a page back to the map with the legend at their head,
// « ⋯ » with its two switches, and the bottom's two buttons that nothing moves. On a wide screen the
// legend is on the map, and « mode léger » on the « hors ligne » page.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the bar's filters hidden over a page, as they were on the account's",
  async apply(context, role) {
    if (role !== "me") return;
    await context.addInitScript(() => {
      const hide = () => {
        const page = document.querySelector("[data-go='shell.page']");
        const b = document.querySelector("#fab-filters");
        if (b) b.style.display = page && !page.hidden ? "none" : "";
        requestAnimationFrame(hide);
      };
      hide();
    });
  },
};

const BAR = ["#fab-filters", go("shell.account"), go("shell.menu")];
const LEGEND = go("filters.legend");
const PAGES = [
  ["le projet", "?projet"],
  ["vos données", "?page=confidentialite"],
  ["hors ligne", "?horsligne"],
  ["mon compte, signed out", "?compte=connexion"],
];

/** The bar's buttons as a finger meets them: their size, and what is really under it. */
export const bar = (me) =>
  me.page.evaluate(
    (all) =>
      all.map((s) => {
        const b = document.querySelector(s);
        const r = b?.getBoundingClientRect();
        if (!r?.width) return `${s} absent`;
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (r.width < 44 || r.height < 44) return `${s} ${r.width}×${r.height}`;
        return b.contains(top) ? null : `${s} covered`;
      }),
    BAR,
  );
const bottom = (me) =>
  me.page.evaluate(() =>
    ["#fab-add", "#fab-locate"].map((s) => {
      const r = document.querySelector(s).getBoundingClientRect();
      return [r.x, r.y, r.width, r.height].map(Math.round).join();
    }),
  );

async function phone(j, me) {
  const { at } = j.place.p1;
  const there = `#16/${at[1]}/${at[0]}`;
  j.step("the bar over the map");
  await me.open(there);
  await me.mapReady();
  const whole = async (where) => {
    const wrong = (await bar(me)).filter(Boolean);
    j.ok(!wrong.length, `three buttons of 44 px over ${where}`, wrong.join(", "));
  };
  await whole("the map");
  j.ok(!(await me.page.locator(go("shell.legend-fold")).isVisible()), "no « légende » on the map");
  const rest = await bottom(me);
  const [add, locate] = rest.map((r) => r.split(",").map(Number));
  j.ok(
    add[1] === locate[1] && add[0] === 390 - locate[0] - locate[2],
    "« + ajouter » at the left, « me localiser » at the right, on one line",
    rest.join(" "),
  );
  j.ok(
    await me.page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.classList.contains("maplibregl-canvas"),
      [(add[0] + add[2] + locate[0]) / 2, add[1] + 20],
    ),
    "between them, the finger is the map's",
  );
  await me.healthy("the map");

  for (const [name, address] of PAGES) {
    j.step(`the bar over « ${name} »`);
    await me.open(`${address}${there}`);
    await me.see(`${go("shell.page")}:visible, ${go("shell.modal")}:visible`);
    if (!address.includes("connexion")) await whole(`« ${name} »`);
    await me.healthy(`« ${name} »`);
  }

  j.step("« filtres » from a page");
  await me.open(`?projet${there}`);
  await me.see(go("projet"));
  await me.press("#fab-filters");
  j.need(await me.shows(LEGEND), "the page closes, the filters open, the legend at their head");
  j.ok(!(await me.page.locator(go("projet")).count()), "the page is gone");
  j.ok(
    await me.reads(LEGEND, /standard.*prudent/i),
    "with the choice of the estimate",
    await me.text(LEGEND),
  );
  await me.healthy("the legend");
  await me.shot("legende");
  const estimate = `${go("filters.estimate")} >> nth=1`;
  await me.press(estimate);
  j.ok(
    await me.until(() => new URLSearchParams(window.__go?.search() ?? location.search).has("est")),
    "« prudent » chosen from there",
    me.page.url(),
  );
  await me.back(
    "Back gives the map",
    () => !new URLSearchParams(window.__go?.search() ?? location.search).has("filtres"),
  );

  j.step("« ⋯ »");
  await me.press(go("shell.menu"));
  await me.see(go("shell.menu-list"));
  const mode = () => me.page.evaluate(() => document.documentElement.dataset.mode);
  const was = await mode();
  await me.press(go("shell.menu.theme"));
  j.ok(
    await me.until((m) => document.documentElement.dataset.mode !== m, was),
    "« thème sombre » changes it at once",
  );
  j.ok(await me.shows(go("shell.menu-list")), "and the menu stays open");
  const lite = go("shell.menu.lite");
  await me.press(lite);
  j.ok(
    await me.until((s) => document.querySelector(s)?.getAttribute("aria-checked") === "true", lite),
    "« mode léger » is on",
  );
  await me.healthy("the menu");
  await me.shot("menu");
  await me.press(lite);
  await me.press(go("shell.menu"));
  j.ok(
    await me.until(
      (s) => !document.querySelector(s)?.getClientRects().length,
      go("shell.menu-list"),
    ),
    "a second tap closes it",
  );
  await me.atRest();
  const now = await bottom(me);
  j.ok(now.join() === rest.join(), "the bottom's two buttons have not moved", `${rest} → ${now}`);
}

async function wide(j, me) {
  const { at } = j.place.p1;
  j.step("the legend on the map");
  await me.open(`#16/${at[1]}/${at[0]}`);
  await me.mapReady();
  j.ok(await me.shows(go("shell.legend")), "the legend is on the map");
  await me.press("#fab-filters");
  j.need(
    await me.until(() =>
      new URLSearchParams(window.__go?.search() ?? location.search).has("filtres"),
    ),
    "the filters are open",
    me.page.url(),
  );
  await me.see(go("shell.panel"));
  j.ok(!(await me.page.locator(LEGEND).isVisible()), "and not said twice in the filters");
  await me.healthy("the filters");
  j.step("« filtres » from a page");
  await me.open("?projet");
  await me.see(go("projet"));
  await me.press("#fab-filters");
  j.ok(
    await me.until(() =>
      new URLSearchParams(window.__go?.search() ?? location.search).has("filtres"),
    ),
    "they open on the map",
    me.page.url(),
  );
  j.step("« mode léger »");
  await me.open("?horsligne");
  j.ok(
    await me.until((s) => document.querySelectorAll(s).length === 3, go("horsligne.lite")),
    "its three words are at the foot of « hors ligne »",
  );
  await me.healthy("« hors ligne »");
}

export default async function (j) {
  const me = await j.person();
  await (me.phone ? phone : wide)(j, me);
}
