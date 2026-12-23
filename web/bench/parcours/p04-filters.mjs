// 4. Filtered by shape, then by who films: the map and the numbers follow, the bar says how many
// filters; all cleared, the map and the address are those of the start.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the « tout effacer » button hidden",
  async apply(context, role) {
    if (role !== "me") return;
    await context.addInitScript(() => {
      addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = "[data-go='filters.clear']{display:none!important}";
        document.head.append(style);
      });
    });
  },
};

/** « who films » chip → the operator classes it keeps. */
const CLASSES = { pub: ["pub"], priv: ["pro", "pri"], unk: ["unk"] };
const ids = (cameras) => Object.keys(cameras).sort().join(" ");
const keep = (cameras, test) =>
  Object.fromEntries(Object.entries(cameras).filter(([, c]) => test(c)));

/** How many of `cameras` stand in the part of the map the numbers count (under the bar, over the
 * credit, beside the panel; on a phone without its sheet): at least and at most, a camera on the
 * very edge counting either way. */
async function inSight(person, cameras) {
  const free = await person.page.evaluate((phone) => {
    const box = (name) => document.querySelector(`[data-go='${name}']`)?.getBoundingClientRect();
    const panel = document.querySelector("[data-go='shell.panel']");
    const beside = !phone && panel?.getClientRects().length;
    return {
      width: beside ? box("shell.panel").left : innerWidth,
      top: box("shell.bar").bottom,
      bottom: innerHeight - (box("shell.attribution")?.height ?? 0),
    };
  }, person.phone);
  const { top, bottom } = free;
  const points = [];
  for (const c of Object.values(cameras)) points.push(await person.screenOf(c.at));
  const count = (m) =>
    points.filter((p) => p.x > m && p.x < free.width - m && p.y > top + m && p.y < bottom - m)
      .length;
  return [count(14), count(-14)];
}

/** The map draws these cameras and no others; `drawn` waits for it. */
async function draws(person, wanted, what) {
  await person.until(
    (expected) => {
      const m = window.__map;
      const layers = ["cameras", "camera-selected", "cameras~live", "camera-selected~live"];
      const seen = new Set(
        m
          .queryRenderedFeatures({ layers: layers.filter((l) => m.getLayer(l)) })
          .map((f) => f.properties.id),
      );
      return [...seen].sort().join(" ") === expected;
    },
    ids(wanted),
    person.patience / 3,
  );
  const drawn = await person.cameras();
  person.j.ok(
    ids(drawn) === ids(wanted),
    `${what}: the map draws those cameras and no other`,
    `${Object.keys(drawn).length} drawn, ${Object.keys(wanted).length} wanted`,
  );
}

/** The number « caméras à l'écran » is that of the cameras in the free part of the map. */
async function counts(person, cameras, what) {
  const [least, most] = await inSight(person, cameras);
  await person.until(
    ([lo, hi]) => {
      const b = document.querySelector("[data-go='filters.count'] b");
      return b && Number(b.textContent) >= lo && Number(b.textContent) <= hi;
    },
    [least, most],
    person.patience / 3,
  );
  const said = Number(await person.text(`${go("filters.count")} b`));
  person.j.ok(
    said >= least && said <= most,
    `${what}: « caméras à l'écran » says their number`,
    `says ${said}, ${least} to ${most} drawn there`,
  );
}

/** The bar says how many filters are on (0: nothing), on a phone on its « ⋯ ». */
async function bar(person, n, what) {
  const holder = person.phone ? go("shell.menu") : go("shell.filters");
  const pattern = n
    ? new RegExp(person.phone ? `\\b${n}\\b` : `filtres · ${n}`, "i")
    : person.phone
      ? /^\D*$/
      : /^\s*filtres\s*$/i;
  await person.reads(holder, pattern, person.patience / 3);
  const said = await person.text(holder);
  person.j.ok(
    pattern.test(said ?? ""),
    `${what}: the bar says ${n || "no"} filter${n > 1 ? "s" : ""}`,
    JSON.stringify(said),
  );
}

async function openFilters(person) {
  if (person.phone) {
    await person.press(go("shell.menu"));
    await person.press(go("shell.menu.filters"));
  } else await person.press(go("shell.filters"));
  await person.see(go("filters"));
  await person.until(() => document.querySelector("[data-go='filters.count'] b") !== null);
  await person.atRest();
}

export default async function (j) {
  const { at, zoom } = j.place.p4;
  const me = await j.person();
  await me.open(`#${zoom[j.format]}/${at[1]}/${at[0]}`);
  await me.mapReady();
  const start = me.page.url();
  await bar(me, 0, "at the start");

  j.step("open the filters");
  await openFilters(me);
  const all = await me.cameras();
  await counts(me, all, "no filter");
  await me.healthy("on the filters");
  await me.shot("filtres");

  // The shape and the class of who films, both there and neither everything.
  const kinds = [...new Set(Object.values(all).map((c) => c.k))];
  const kind = kinds
    .map((k) => [k, Object.values(all).filter((c) => c.k === k).length])
    .sort((a, b) => b[1] - a[1])[0][0];
  const shaped = keep(all, (c) => c.k === kind);
  const who = Object.keys(CLASSES)
    .map((w) => [w, Object.values(shaped).filter((c) => CLASSES[w].includes(c.o)).length])
    .filter(([, n]) => n > 0)
    .sort((a, b) => a[1] - b[1])[0][0];
  const both = keep(shaped, (c) => CLASSES[who].includes(c.o));
  j.need(
    kinds.length > 1 && Object.keys(both).length < Object.keys(all).length,
    "the view holds cameras to filter",
    `${Object.keys(all).length} cameras, ${kinds}`,
  );

  j.step("filter by shape");
  const tile = `${go("filters.kind")}[data-id='${kind}']`;
  const tileCount = Number(await me.text(`${tile} b`));
  const [lo, hi] = await inSight(me, shaped);
  j.ok(tileCount >= lo && tileCount <= hi, "the shape's number is that of its cameras in view");
  await me.press(tile);
  await draws(me, shaped, "one shape");
  await counts(me, shaped, "one shape");
  await bar(me, 1, "one shape");

  j.step("then by who films");
  await me.press(`${go("filters.who")}[data-id='${who}']`);
  await draws(me, both, "shape and who films");
  await counts(me, both, "shape and who films");
  await bar(me, 2, "shape and who films");
  j.ok(
    me.query("forme") !== null && me.query("qui") !== null,
    "the address keeps both filters",
    me.page.url(),
  );
  await me.healthy("filtered");
  await me.shot("filtree");

  j.step("back to the map, filtered");
  await me.back("from the filters", () => !document.querySelector("[data-go='filters']"));
  await me.atRest();
  await bar(me, 2, "on the map");
  const filtered = await me.cameras();
  j.ok(
    Object.values(filtered).every((c) => c.k === kind && CLASSES[who].includes(c.o)) &&
      Object.keys(filtered).length > 0,
    "the map stays filtered, the panel closed",
    JSON.stringify(Object.values(filtered).map((c) => [c.k, c.o])),
  );
  await me.healthy("on the filtered map");

  j.step("clear all");
  await openFilters(me);
  await me.press(go("filters.clear"));
  await draws(me, all, "all cleared");
  await counts(me, all, "all cleared");
  await bar(me, 0, "all cleared");
  await me.press(go("filters.see"));
  await me.gone(go("filters"));
  await me.atRest();
  j.ok(me.page.url() === start, "the address of the start", `${me.page.url()} / ${start}`);
  await draws(me, all, "on the map again");
  await me.healthy("cleared");
}
