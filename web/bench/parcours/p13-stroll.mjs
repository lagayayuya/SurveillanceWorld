// 13. A stroll from one département to the next: one open, a tap beside it opens its neighbour
// whole; a commune of that one, a camera there; one ✕ closes it all, the map under her hand where it
// was; Back goes through it all again, each screen at its place.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "✕ goes one step back, as the browser's Back does",
  apply: (context) =>
    context.addInitScript(() => {
      window.addEventListener(
        "click",
        (e) => {
          if (!e.target.closest?.("[data-go='shell.close']")) return;
          e.stopImmediatePropagation();
          history.back();
        },
        true,
      );
    }),
};

/** ✕ pressed; where the map was at that very moment (its field framed in two moves on a slow machine,
 * what was read before the tap was not the last of it). */
async function close(me) {
  await me.page.evaluate(() =>
    window.addEventListener(
      "click",
      () => {
        const m = window.__map;
        window.__closed = { c: m.getCenter().toArray(), z: m.getZoom() };
      },
      { capture: true, once: true },
    ),
  );
  await me.press(go("shell.close"));
  return me.page.evaluate(() => window.__closed);
}

/** What was in the middle of `then` stands there still, at its zoom: to the pixel, or, by the
 * address, to what it rounds away. */
async function still(me, then, what, near = 0.5) {
  await me.atRest();
  const d = await me.page.evaluate((v) => {
    const m = window.__map;
    const [p, box] = [m.project(v.c), m.getContainer()];
    return {
      px: Math.hypot(p.x - box.clientWidth / 2, p.y - box.clientHeight / 2),
      zoom: Math.abs(m.getZoom() - v.z),
    };
  }, then);
  me.j.ok(
    d.px < near && d.zoom < (near < 1 ? 1e-6 : 0.006),
    what,
    `${d.px.toFixed(1)} px, ${d.zoom.toFixed(3)} levels`,
  );
}

const on = (me, name) => me.until((n) => window.__go.current() === n, name, 20_000);

export default async function (j) {
  const { from, out, commune, away } = j.place.p13;
  const me = await j.person();
  if (j.place.region === "ci") {
    // The extract holds one département: the one she comes from has a frame and a name, made up.
    await me.context.route("**/tiles/areas.json", async (r) => {
      const areas = await (await r.fetch()).json();
      const body = JSON.stringify({ ...areas, [from.code]: [from.name, from.code, from.box] });
      await r.fulfill({ status: 200, contentType: "application/json", body });
    });
    const none = { cameras: 0, surveyed: 0, lines: 0, population: 0, per_1000: 0, rank: 1, of: 1 };
    const figures = {
      version: null,
      build_id: null,
      departement: { code: from.code, name: from.name, ...none },
      communes: {},
      sources: null,
    };
    await me.context.route(new RegExp(`/data/jeu/places/${from.code}\\.json`), (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(figures) }),
    );
  }
  j.step("open a département");
  await me.open(`?dep=${from.code}`);
  await me.mapReady();
  j.need(await me.reads(go("area.name"), new RegExp(from.name)), "a département is open");

  j.step("tap beside it");
  await me.tapMap(out.at);
  j.need(
    await me.address("dep", out.code, 20_000),
    "a tap outside it opens its neighbour, whole",
    me.page.url(),
  );
  j.ok(await me.reads(go("area.name"), new RegExp(out.name)), "the neighbour's panel is named");
  await me.healthy("on the neighbour");
  await me.shot("voisin");

  j.step("tap a commune of it");
  await me.atRest();
  await me.tapMap(commune.at);
  j.need(
    await me.address("insee", commune.insee, 20_000),
    "a tap inside it opens a commune",
    me.page.url(),
  );
  await me.atRest();

  j.step("a camera of its list");
  const camera = async () => {
    await me.press(go("commune.camera"));
    j.need(await on(me, "camera"), "a camera of the list opens its sheet", me.page.url());
    await me.see(go("fiche.name"));
    // Its field framed: on a slow machine the map still rests on the commune when the sheet shows.
    j.need(await me.until(() => window.__map.getZoom() > 15, null, 30_000), "its field is framed");
    await me.atRest();
  };
  await camera();
  j.step("✕ on the camera");
  const near = await close(me);
  j.ok(await on(me, null), "✕: everything is closed, not only the camera", me.page.url());
  await still(me, near, "✕ has not moved the map");
  await me.healthy("on the bare map, over the camera");
  await me.back(
    "from the bare map",
    (code) => new URLSearchParams(window.__go?.search() ?? location.search).get("insee") === code,
    commune.insee,
  );
  await me.atRest();
  const place = await me.page.evaluate(() => {
    const m = window.__map;
    return { c: m.getCenter().toArray(), z: m.getZoom() };
  });
  await me.healthy("back on the commune");

  j.step("the camera again, then the map taken elsewhere");
  await camera();
  const { x, y } = await me.freeMiddle();
  for (let i = 0; i < 6 && (await me.zoom()) > 15; i++) await me.zoomStep({ x, y }, -1.5);
  await me.bring(away);
  const far = await close(me);
  j.ok(await on(me, null), "✕ far from it: all is closed", me.page.url());
  await still(me, far, "✕ has not moved the map, far from the commune");
  await me.healthy("on the bare map");
  await me.shot("ferme-ailleurs");

  const back = (what, name, value) =>
    me.back(
      what,
      ([k, v]) => new URLSearchParams(window.__go?.search() ?? location.search).get(k) === v,
      [name, value],
    );
  await back("from the bare map to the commune", "insee", commune.insee);
  await still(me, place, "Back gives the commune's place too", 12);
  await me.healthy("on the commune again");
  await back("to the neighbour", "dep", out.code);
  j.ok(await me.reads(go("area.name"), new RegExp(out.name)), "its panel is named again");
  await back("to the first département", "dep", from.code);
  j.ok(await me.reads(go("area.name"), new RegExp(from.name)), "the first one's panel is named");
  await me.healthy("back where she started");
}
