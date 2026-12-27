// 15. From town to town: a commune opened from the bare map, among its streets; the one beside it
// from there, then the next, one press each, their neighbours in their colours; then one ✕ and the
// map is bare, where it was.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "a press on the map reaches nothing while a panel is open",
  apply: (context) =>
    context.addInitScript(() => {
      for (const type of ["click", "pointerdown", "mousedown", "touchstart"])
        window.addEventListener(
          type,
          (e) => {
            const panel = document.querySelector("[data-go='shell.panel']");
            if (panel && !panel.hidden && e.target.closest?.("canvas"))
              e.stopImmediatePropagation();
          },
          true,
        );
    }),
};

/** A point in view of another commune than those `been` in: its code, its name, where to press. */
const beside = (me, been) =>
  me.page.evaluate((been) => {
    const m = window.__map;
    const canvas = m.getCanvas();
    const at = (x, y) =>
      m.queryRenderedFeatures([x, y], { layers: ["communes-count"] })[0]?.properties;
    for (let y = 70; y < innerHeight - 20; y += 10)
      for (let x = 16; x < innerWidth - 16; x += 10) {
        const p = at(x, y);
        if (!p || been.includes(p.c)) continue;
        const inside = [-12, 12].flatMap((d) => [
          [x + d, y],
          [x, y + d],
        ]);
        if (
          inside.every(
            ([a, b]) => at(a, b)?.c === p.c && document.elementFromPoint(a, b) === canvas,
          )
        )
          return { x, y, code: p.c, name: p.nm };
      }
    return null;
  }, been);

/** The layers that colour the communes draw all in view but the open one. */
const colours = (me, open) =>
  me.page.evaluate((open) => {
    const drawn = window.__map
      .queryRenderedFeatures({ layers: ["communes", "communes-none"] })
      .map((f) => f.properties.c);
    return { others: new Set(drawn.filter((c) => c !== open)).size, open: drawn.includes(open) };
  }, open);

export default async function (j) {
  const { at, first } = j.place.p15;
  const me = await j.person();
  await me.open(`#13/${at[1]}/${at[0]}`);
  await me.mapReady();

  j.step("press the ground, among the streets");
  await me.openGround(at);
  j.need(await me.address("insee", first.insee), "the commune there opens", me.page.url());
  j.ok(await me.reads(go("area.name"), new RegExp(first.name)), "its panel is named");
  await me.healthy("on the commune");

  const been = [first.insee];
  for (const which of ["the next one", "the one after"]) {
    j.step(which);
    await me.atRest();
    const c = await colours(me, been.at(-1));
    j.ok(
      c.others > 0 && !c.open,
      "around the open commune the others have their colours, it has not",
      JSON.stringify(c),
    );
    const next = await beside(me, been);
    j.need(next, "a neighbour is in view", been.join(", "));
    await me.tapAt(next);
    j.need(await me.address("insee", next.code), `${next.name} opens at one press`, me.page.url());
    j.ok(await me.reads(go("area.name"), new RegExp(next.name)), "its panel is named");
    been.push(next.code);
    await me.healthy(`on ${next.name}`);
    await me.shot(next.code);
  }

  j.step("one ✕");
  await me.atRest();
  const place = () =>
    me.page.evaluate(() => [...window.__map.getCenter().toArray(), window.__map.getZoom()].join());
  const before = await place();
  await me.press(go("shell.close"));
  j.ok(
    await me.until(() => window.__go.current() === null, null, 20_000),
    "everything is closed",
    me.page.url(),
  );
  await me.atRest();
  const after = await place();
  j.ok(after === before, "the map has not moved", `${before} then ${after}`);
  await me.healthy("on the bare map");
  await me.shot("ferme");
}
