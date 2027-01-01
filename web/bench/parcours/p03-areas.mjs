// 3. From the département down: a commune (or an arrondissement), one of its streets, a camera
// there; then back up by the breadcrumb. Each step frames and outlines the right territory, and
// the city that is its own département is named once.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the areas' names and bounds not served, neither its département's nor the whole country's",
  async apply(context, role) {
    if (role !== "me") return;
    for (const file of ["**/tiles/areas.json", /\/data\/jeu\/places\/\w\w\.json/])
      await context.route(file, (route) => route.fulfill({ status: 404 }));
  },
};

const DEP = ["deps-selected-edge", "deps-selected"];
const COMMUNE = ["communes-selected-edge", "communes-selected"];

/** The codes each outline draws now (none when it is hidden). */
const outlines = (person) =>
  person.page.evaluate(
    (layers) => {
      const m = window.__map;
      const codes = (id) =>
        !m.getLayer(id) || m.getLayoutProperty(id, "visibility") === "none"
          ? []
          : (m.getFilter(id)?.[2]?.[1] ?? []);
      const drawn = (id) =>
        m.getLayer(id)
          ? [...new Set(m.queryRenderedFeatures({ layers: [id] }).map((f) => f.properties.c))]
          : [];
      const out = {};
      for (const id of layers) out[id] = { asked: codes(id), drawn: drawn(id) };
      return out;
    },
    [...DEP, ...COMMUNE],
  );

/** The territory `code` is outlined, and no other. */
async function outlined(person, code, layers, what) {
  const wanted = async () => {
    const o = await outlines(person);
    const others = [...DEP, ...COMMUNE].filter((id) => !layers.includes(id));
    return {
      o,
      held:
        layers.every((id) => o[id].asked.join() === code && o[id].drawn.includes(code)) &&
        others.every((id) => o[id].asked.length === 0),
    };
  };
  let seen = await wanted();
  for (const until = Date.now() + person.patience / 3; !seen.held && Date.now() < until; ) {
    await person.atRest();
    seen = await wanted();
  }
  person.j.ok(seen.held, `${what}: it is outlined, and it alone`, JSON.stringify(seen.o));
}

/** The territory `code` stands whole in the free part of the map, and fills a good share of it. */
async function framed(person, code, what) {
  await person.atRest();
  const free = await person.freeMiddle();
  // Read beside the page: the check holds even when the page is served something else.
  const [w, s, e, n] = (await person.api("tiles/areas.json")).body[code][2];
  const box = await person.page.evaluate(
    ([w, s, e, n]) => {
      const m = window.__map;
      const r = m.getCanvas().getBoundingClientRect();
      const a = m.project([w, n]);
      const b = m.project([e, s]);
      return { left: a.x + r.left, top: a.y + r.top, right: b.x + r.left, bottom: b.y + r.top };
    },
    [w, s, e, n],
  );
  const top = free.y - free.height / 2;
  const bottom = free.y + free.height / 2;
  const inside =
    box.left >= -2 && box.right <= free.width + 2 && box.top >= top - 2 && box.bottom <= bottom + 2;
  const share = Math.max((box.right - box.left) / free.width, (box.bottom - box.top) / free.height);
  person.j.ok(
    inside && share > 0.35,
    `${what}: the map frames it`,
    `${JSON.stringify(box, (_, v) => (typeof v === "number" ? Math.round(v) : v))} in ` +
      `${Math.round(free.width)}x${Math.round(top)}..${Math.round(bottom)}, share ${share.toFixed(2)}`,
  );
}

/** The breadcrumb's steps, as read. */
const crumbs = (person) =>
  person.page
    .locator(`${go("shell.crumbs")} > :is(a, b)`)
    .allTextContents()
    .then((all) => all.map((s) => s.trim()));

/** The breadcrumb reads `wanted` (its steps after « carte », which a phone's camera sheet leaves out,
 * « partager » beside it: G-Fiche-tel). */
async function trail(person, wanted, what) {
  const expected = person.phone && wanted.at(-1) === "caméra" ? wanted : ["carte", ...wanted];
  await person.until(
    ([s, n]) => document.querySelectorAll(s).length === n,
    [`${go("shell.crumbs")} > :is(a, b)`, expected.length],
    person.patience / 3,
  );
  const read = await crumbs(person);
  person.j.ok(
    read.join(" › ") === expected.join(" › "),
    `${what}: the breadcrumb reads « ${expected.join(" › ")} »`,
    read.join(" › "),
  );
}

export default async function (j) {
  const { dep, city, p3, wide } = j.place;
  const crumb = city.crumb ?? city.name;
  const me = await j.person();
  await me.open(`#${wide.zoom}/${wide.at[1]}/${wide.at[0]}`);
  await me.mapReady();

  j.step("tap the département");
  await me.openGround(p3.depAt);
  j.need(await me.address("dep", dep.code), "a tap on the département opens it", me.page.url());
  j.ok(await me.reads(go("area.name"), new RegExp(dep.name)), "its panel is named");
  await outlined(me, dep.code, DEP, "département");
  await framed(me, dep.code, "département");
  await trail(me, [dep.name], "département");
  await me.healthy("on the département");
  await me.shot("departement");

  j.step("choose a commune in it");
  const rows = me.page.locator(go("departement.commune"));
  const row = rows.filter({ hasText: city.name }).first();
  await me.see(rows.first());
  // The panel pages its list: « voir plus » until the commune is in it.
  for (let i = 0; i < 10 && !(await row.count()); i++) {
    const had = await rows.count();
    await me.press(go("departement.more"));
    await me.until(
      ([sel, n]) => document.querySelectorAll(sel).length > n,
      [go("departement.commune"), had],
    );
  }
  await me.press(row);
  j.need(await me.address("insee", city.insee), "the commune opens", me.page.url());
  j.ok(await me.reads(go("area.name"), new RegExp(city.name)), "its panel is named");
  await outlined(me, city.insee, COMMUNE, "commune");
  await framed(me, city.insee, "commune");
  await trail(me, [dep.name, crumb], "commune");
  await me.healthy("on the commune");
  await me.shot("commune");

  j.step("go to a street of it");
  if (me.phone) {
    await me.press(go("shell.menu"));
    await me.press(go("shell.menu.search"));
  } else await me.press(go("shell.search"));
  await me.see(go("search.input"));
  await me.page.keyboard.type(p3.street.typed, { delay: 30 });
  const street = me.page.locator(go("search.row")).filter({ hasText: p3.street.name }).first();
  await me.press(street);
  const there = await me.until(() => window.__map.getZoom() > 16.5, null, me.patience / 6);
  j.ok(there, "the map goes down to the street searched", `zoom ${await me.zoom()}`);
  // Not taken there, she goes by hand: what follows is still to be checked.
  if (!there) {
    await me.shot("rue-pas-atteinte");
    await me.zoomTo(p3.camera.at, 17);
  }
  await me.atRest();
  await me.healthy("on the street");
  await me.shot("rue");

  j.step("tap a camera of the street");
  await me.tapCamera(p3.camera.id);
  j.ok(true, "a camera of the street opens its sheet");
  await outlined(me, "", [], "camera");
  await trail(me, [dep.name, crumb, "caméra"], "camera");
  if (j.place.oneName) {
    const read = await crumbs(me);
    j.ok(
      read.filter((c) => c === j.place.oneName).length === 1,
      `« ${j.place.oneName} » is named once`,
      read.join(" › "),
    );
  }
  await me.healthy("on the camera");
  await me.shot("camera");

  const climb = (name) => me.press(`${go("shell.crumbs")} > a:has-text("${name}")`);
  j.step("up to the commune");
  await climb(crumb);
  j.need(await me.address("insee", city.insee), "the breadcrumb goes up to the commune");
  await outlined(me, city.insee, COMMUNE, "up to the commune");
  await framed(me, city.insee, "up to the commune");
  await trail(me, [dep.name, crumb], "up to the commune");
  await me.healthy("back on the commune");

  j.step("up to the département");
  await climb(dep.name);
  j.need(await me.address("dep", dep.code), "the breadcrumb goes up to the département");
  await outlined(me, dep.code, DEP, "up to the département");
  await framed(me, dep.code, "up to the département");
  await trail(me, [dep.name], "up to the département");
  await me.healthy("back on the département");

  j.step("up to the map");
  await climb("carte");
  j.ok(
    await me.until(() => {
      const q = new URLSearchParams(window.__go?.search() ?? location.search);
      return !q.has("dep") && !q.has("insee") && !q.has("cam");
    }),
    "the breadcrumb goes back to the map",
    me.page.url(),
  );
  await outlined(me, "", [], "back on the map");
  await me.healthy("back on the map");

  await me.back(
    "from the map",
    ([code]) => new URLSearchParams(window.__go?.search() ?? location.search).get("dep") === code,
    [dep.code],
  );
  await outlined(me, dep.code, DEP, "after Back");
  await me.healthy("after Back");
}
