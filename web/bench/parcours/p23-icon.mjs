// 23. A commune kept from the « hors ligne » page, opened from there, then the home screen's icon: an
// app with nothing of the tab's (a browser of its own here), opened at the address the tab gave it,
// which keeps the same communes, saying so, and opens on the map from then on. The same address in
// a tab only offers them, and one made up asks for nothing.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { launchOptions } from "../ui.mjs";
import { FORMATS, go } from "./toolbox.mjs";

export const fault = {
  what: "the caches refused: nothing can be kept",
  async apply(context, role) {
    if (role !== "me") return;
    await context.addInitScript(() => {
      if ("caches" in globalThis) CacheStorage.prototype.open = () => Promise.reject(new Error());
    });
  },
};

const KEPT = go("horsligne.kept");

export default async function (j) {
  const { city, spots } = j.place.p17;
  const engine = FORMATS[j.format].engine;
  const folders = [];
  /** A browser of its own; `app`: the one the icon opens. */
  const open = async (app = false) => {
    const folder = mkdtempSync(join(tmpdir(), "parcours-"));
    folders.push(folder);
    const options = { ...launchOptions(engine), ...j.options(), headless: true };
    const context = await { chromium, webkit }[engine].launchPersistentContext(folder, options);
    if (app)
      await context.addInitScript(() =>
        Object.defineProperty(Navigator.prototype, "standalone", { get: () => true }),
      );
    return j.welcome(context);
  };
  /** The communes this browser holds, whatever the page says. */
  const packs = (me) => me.page.evaluate(async () => (await caches.keys()).join(" "));
  const holds = (me) =>
    me.page.evaluate(
      async (code) => (await caches.keys()).some((k) => k.includes(code)),
      city.insee,
    );
  try {
    const me = await open();
    j.step("the page offers the commune she was looking at");
    await me.open(`?horsligne#15/${spots[0][1]}/${spots[0][0]}`);
    const offered = go("horsligne.offered");
    j.need(
      await me.reads(offered, new RegExp(`${city.name}.*que vous regardiez · [\\d,]+ Mo`, "i")),
      "the commune she was looking at comes first, its weight said",
      await me.text(offered),
    );
    await me.healthy("« hors ligne », nothing kept");
    await me.press(`${offered} ${go("horsligne.keep")}`);
    j.need(
      await me.reads(KEPT, new RegExp(`${city.name}.*Mo · du .*ouvrir.*retirer`, "i")),
      "kept at once, from there",
      `${await me.text(KEPT)} ${await me.text(go("horsligne.said"))}`,
    );
    await me.healthy("« hors ligne », one kept");
    await me.shot("gardee");
    const note = await me.page.locator(go("horsligne.iphone")).count();
    j.ok(note === (me.phone ? 1 : 0), "why the home screen: said on an iPhone alone", `${note}`);
    const address = new URL(me.page.url());
    if (me.phone) {
      j.ok(
        await me.address("garder", city.insee),
        "the address says what is kept, for the icon",
        me.page.url(),
      );
      j.ok(
        !(await me.page.locator("link[rel=manifest]").count()),
        "and no manifest gives the icon another",
      );
    } else {
      address.searchParams.set("garder", city.insee);
      j.ok(!me.query("garder"), "elsewhere the address says nothing", me.page.url());
    }
    const link = `${address.search}${address.hash}`;
    await me.press(go("horsligne.open"));
    j.ok(await me.address("insee", city.insee), "« ouvrir » opens it on the map", me.page.url());

    j.step("the same address in another tab");
    const other = await open();
    await other.open(link);
    j.ok(await other.shows(offered), "it is offered", await other.text(go("horsligne")));
    j.ok(!(await holds(other)), "and nothing is downloaded without a tap", await packs(other));
    await other.open("?horsligne&garder=99999,../../x,%3Cb%3E,1");
    await other.see(go("horsligne.search"));
    await other.healthy("an address made up");
    j.ok(!(await other.page.locator(KEPT).count()), "an address made up keeps nothing");

    j.step("the icon");
    const app = await open(true);
    await app.open(link);
    j.need(
      await app.reads(KEPT, new RegExp(`${city.name}.*Mo · du`, "i")),
      "its first opening keeps the communes, on the page that says so",
      await app.text(go("horsligne")),
    );
    j.ok(await holds(app), "they are there");
    j.ok(!(await app.page.locator(go("horsligne.iphone")).count()), "nothing said of seven days");
    await app.shot("icone");
    await app.page.goto("about:blank");
    await app.open(link);
    j.ok(
      await app.until(
        () =>
          window.__map &&
          !new URLSearchParams(window.__go?.search() ?? location.search).has("horsligne"),
      ),
      "from then on the icon opens the map",
      app.page.url(),
    );
    await app.healthy("the map from the icon");
  } finally {
    // Closed first: a browser still writes in its folder.
    if (j.failures.length && !j.env.fault) await j.leaveShots();
    await j.close();
    for (const f of folders) rmSync(f, { recursive: true, force: true, maxRetries: 5 });
  }
}
