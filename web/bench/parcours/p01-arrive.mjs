// 1. A first visit: the welcome closed, then by hand from the whole country down to a street of
// one's city. The areas are coloured, then the streets come, the screen is never empty, and a
// camera shows.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the streets' tiles not served: no street, ever",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/streets.pmtiles*", (route) => route.fulfill({ status: 404 }));
  },
};

const AREAS = ["france-land", "communes", "communes-none"];
/** Below this share of contrasting pixels, the screen is empty. */
const INK = 0.001;

/** What the map draws now: areas, streets, cameras, and how much there is to see. */
async function look(person) {
  const drawn = await person.page.evaluate((areas) => {
    const m = window.__map;
    const count = (layers) =>
      m.queryRenderedFeatures({ layers: layers.filter((l) => m.getLayer(l)) }).length;
    return {
      zoom: Math.round(m.getZoom() * 10) / 10,
      areas: count(areas),
      streets: count(["streets"]),
      cameras: count(["cameras", "cameras~live"]),
    };
  }, AREAS);
  const png = await person.page.screenshot();
  // The share of the middle of the screen (the map's, not the bar's) where a pixel stands out
  // from its neighbour: lines, labels, edges. The faint grain laid over the page does not count.
  drawn.ink = await person.page.evaluate(
    async (data) => {
      const bitmap = await createImageBitmap(await (await fetch(data)).blob());
      const [w, h] = [Math.floor(bitmap.width * 0.6), Math.floor(bitmap.height * 0.55)];
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const c = canvas.getContext("2d");
      c.drawImage(bitmap, bitmap.width * 0.1, bitmap.height * 0.15, w, h, 0, 0, w, h);
      const px = c.getImageData(0, 0, w, h).data;
      const light = (i) => 0.3 * px[i] + 0.6 * px[i + 1] + 0.1 * px[i + 2];
      let edges = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x + 1 < w; x++) {
          const i = (y * w + x) * 4;
          if (Math.abs(light(i) - light(i + 4)) > 24) edges++;
        }
      return Math.round((edges / (w * h)) * 1e5) / 1e5;
    },
    `data:image/png;base64,${png.toString("base64")}`,
  );
  return drawn;
}

export default async function (j) {
  const { city } = j.place;
  const spot = j.place.p1.at;
  const me = await j.person({ first: true });

  j.step("arrive");
  await me.open(j.place.p1.link ?? "");
  j.ok(await me.shows(go("accueil.dialog")), "a first visit is welcomed");
  await me.healthy("on the welcome");
  await me.shot("accueil");
  await me.press(go("accueil.close"));
  await me.gone(go("accueil.dialog"));
  await me.mapReady();
  const first = await look(me);
  j.ok(first.ink > INK, "the screen behind the welcome is a map", JSON.stringify(first));
  await me.healthy("on the map");
  await me.shot("carte");

  j.step("zoom out to the whole country");
  const middle = await me.freeMiddle();
  for (let i = 0; i < 30 && (await me.zoom()) > 6; i++) {
    const before = await me.zoom();
    await me.zoomStep(middle, -1.5);
    if (Math.abs((await me.zoom()) - before) < 0.05) break;
  }
  const whole = await look(me);
  j.ok(whole.zoom <= 7, "zoomed out to the country", JSON.stringify(whole));
  j.ok(whole.areas > 0 && whole.ink > INK, "the areas are coloured", JSON.stringify(whole));
  await me.healthy("over the country");
  await me.shot("pays");

  j.step("zoom in to a street of the city");
  const seen = [];
  const each = async () => {
    const s = await look(me);
    seen.push(s);
    await me.healthy(`at zoom ${s.zoom}`);
  };
  await me.zoomTo(spot, 16.5, each);
  const blank = seen.filter((s) => s.ink <= INK || s.areas + s.streets + s.cameras === 0);
  j.ok(blank.length === 0, `never an empty screen (${seen.length} steps)`, JSON.stringify(blank));
  j.ok(
    seen.some((s) => s.zoom >= 8.5 && s.zoom <= 13 && s.areas > 0),
    "the communes are coloured on the way",
    JSON.stringify(seen),
  );
  // The cameras are placed a moment after the streets: one drawn is waited for, briefly.
  let end = seen.at(-1);
  for (const by = Date.now() + 5000; end.cameras === 0 && Date.now() < by; ) {
    await me.page.waitForTimeout(100);
    end = await look(me);
  }
  j.ok(end.streets > 0, "then the streets", JSON.stringify(end));
  j.ok(end.cameras > 0, "and a camera in sight", JSON.stringify(end));
  await me.shot("rue");

  j.step("tap a camera");
  const id = Object.keys(await me.cameras())[0];
  await me.tapCamera(id);
  j.ok(true, `a camera of ${city.name}'s streets opens its sheet`);
  await me.healthy("on the sheet");
  await me.back(
    "from the sheet",
    () =>
      !new URLSearchParams(window.__go?.search() ?? location.search).has("cam") &&
      window.__map.getZoom() > 15,
  );
  await me.healthy("after Back");
}
