// 2. A commune searched, with the keyboard on a wide screen and the finger on a phone; its panel
// opened, read down to a camera of its list, that camera opened, then back: the same panel, read
// as far down.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the commune's cameras not answered",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/area/cameras*", (route) => route.fulfill({ status: 500 }));
  },
};

/** The camera a row of the list opens: its address also carries where the map stands. */
const camOf = (href) => new URL(href, "http://here/").searchParams.get("cam");

/** The row of `cam` in the panel: how far its scroller has gone, where the row is. */
const standing = (person, cam) =>
  person.page.evaluate((wanted) => {
    const row = [...document.querySelectorAll("[data-go='commune.camera']")].find(
      (e) => new URL(e.href).searchParams.get("cam") === wanted,
    );
    if (!row) return null;
    let box = row.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
    return {
      scroll: Math.round(box?.scrollTop ?? 0),
      y: Math.round(row.getBoundingClientRect().top),
    };
  }, cam);

export default async function (j) {
  const { city } = j.place;
  const me = await j.person();
  await me.open(j.place.p2?.link ?? j.place.p1.link ?? "");
  await me.mapReady();

  j.step("search the commune");
  if (me.phone) {
    await me.press(go("shell.menu"));
    await me.press(go("shell.menu.search"));
  } else await me.press(go("shell.search"));
  await me.see(go("search.input"));
  await me.healthy("on the search");
  await me.page.keyboard.type(city.typed, { delay: 30 });
  const row = me.page.locator(go("search.row")).filter({ hasText: city.name }).first();
  await me.see(row);
  await me.shot("recherche");
  if (me.phone) await me.press(row);
  else {
    // The arrows down to the row, then Enter: the keyboard alone.
    const at = () =>
      me.page.evaluate(() => {
        const input = document.querySelector("[data-go='search.input']");
        const id = input?.getAttribute("aria-activedescendant");
        return (id && document.getElementById(id)?.textContent) || "";
      });
    for (let i = 0; i < 8 && !(await at()).includes(city.name); i++)
      await me.page.keyboard.press("ArrowDown");
    j.ok((await at()).includes(city.name), "the arrows reach the commune", await at());
    await me.page.keyboard.press("Enter");
  }

  j.step("its panel");
  j.ok(await me.address("insee", city.insee), "the commune's panel opens", me.page.url());
  j.ok(await me.reads(go("area.name"), new RegExp(city.name)), "it is named");
  await me.see(go("commune.camera"));
  await me.atRest();
  await me.healthy("on the commune");
  await me.shot("commune");

  // The commune's figures, filled in: no « … » left.
  const figures = () =>
    me.until(
      () => {
        const panel = document.querySelector("[data-go='shell.panel']");
        const read = panel?.querySelector("[data-go='area.figures']")?.textContent;
        return read !== undefined && !read.includes("…");
      },
      null,
      30_000,
    );
  j.ok(await figures(), "its figures are filled in", await me.text(go("area.figures")));
  const rows = me.page.locator(go("commune.camera"));

  /** The last row of the list read to, its camera opened, then Back. */
  async function openAndReturn(what) {
    const target = rows.nth((await rows.count()) - 1);
    const wanted = camOf(await target.getAttribute("href"));
    await readDownTo(me, target, wanted);
    const before = await standing(me, wanted);
    j.ok(before && before.scroll > 0, `${what}: the list is read down`, JSON.stringify(before));

    j.step(`${what}: open a camera of the list`);
    await me.press(target);
    j.ok(
      await me.until(() => new URLSearchParams(location.search).has("cam")),
      `${what}: the camera's sheet opens`,
    );
    await me.see(go("fiche.name"));
    j.ok(me.query("cam") === wanted, `${what}: the one of that row`, me.query("cam"));
    j.ok(await me.drawnAt(wanted, 30_000), `${what}: the map shows the camera`, wanted);
    await me.healthy("on the camera");
    await me.shot("camera");

    await me.back(
      "from the camera",
      ([insee]) => new URLSearchParams(location.search).get("insee") === insee,
      [city.insee],
    );
    j.ok(await me.reads(go("area.name"), new RegExp(city.name)), `${what}: the same panel`);
    await me.see(go("commune.camera"));
    await me.atRest();
    // The list back as it was, if it comes back: a moment for it, then judged.
    await me.until(
      (cam) =>
        [...document.querySelectorAll("[data-go='commune.camera']")].some(
          (e) => new URL(e.href).searchParams.get("cam") === cam,
        ),
      wanted,
      5000,
    );
    const after = await standing(me, wanted);
    j.ok(
      after && Math.abs(after.scroll - before.scroll) <= 3,
      `${what}: read as far down as she left it`,
      `${JSON.stringify(before)} then ${after ? JSON.stringify(after) : "the row is gone"}`,
    );
    j.ok(await figures(), `${what}: the figures are filled in again`);
    await me.healthy("back on the commune");
    await me.shot("retour");
  }

  j.step("read down the first page of its list");
  await openAndReturn("first page");

  j.step("read further: « voir plus »");
  await me.see(go("commune.camera"));
  const first = await rows.count();
  j.need(await me.shows(go("commune.more"), 10_000), "a longer list can be asked for");
  await me.press(go("commune.more"));
  j.ok(
    await me.until(
      (n) => document.querySelectorAll("[data-go='commune.camera']").length > n,
      first,
    ),
    "more cameras are listed",
  );
  await openAndReturn("after « voir plus »");
}

/** The panel read down to `target`: the wheel on a wide screen; on a phone the finger's scroll,
 * which the browser gives for an element brought into view. */
async function readDownTo(me, target, cam) {
  if (me.phone) {
    await target.scrollIntoViewIfNeeded();
    return;
  }
  const panel = await me.page.locator(go("shell.panel")).boundingBox();
  await me.page.mouse.move(panel.x + panel.width / 2, panel.y + panel.height / 2);
  const shown = () => target.evaluate((e) => e.getBoundingClientRect().bottom < innerHeight - 8);
  for (let i = 0; i < 40 && !(await shown()); i++) {
    const was = (await standing(me, cam))?.scroll;
    await me.page.mouse.wheel(0, 240);
    await me.until(
      ([w, s]) => {
        const row = [...document.querySelectorAll("[data-go='commune.camera']")].find(
          (e) => new URL(e.href).searchParams.get("cam") === w,
        );
        let box = row?.parentElement;
        while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
        return box && Math.round(box.scrollTop) !== s;
      },
      [cam, was],
      3000,
    );
  }
}
