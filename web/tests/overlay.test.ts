// What the contribution screens draw at a point of the map (src/participate/overlay.ts): in
// the map's container, at the map's own projection of the point, whatever the page's rects
// say (an iPhone's zoomed page gives them short of the visual viewport's offset, WebKit bug
// 257375: the pin stood above the point sent). bench/smoke-overlay.mjs checks it drawn.
//   node --test --experimental-strip-types tests/
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Map as MlMap } from "maplibre-gl";
import { mapWidth, overMap, placeOnMap } from "../src/participate/overlay.ts";

/** A map whose container's rect is the iPhone's (64 px short), and which counts its use. */
function fakeMap() {
  const appended: unknown[] = [];
  let rects = 0;
  const container = {
    clientWidth: 390,
    append: (...els: unknown[]) => appended.push(...els),
    getBoundingClientRect: () => {
      rects++;
      return { left: -12, top: -64, width: 390, height: 845 };
    },
  };
  const map = {
    getContainer: () => container,
    // A projection of its own: lon, lat to the container's pixels.
    project: ([lon, lat]: [number, number]) => ({ x: lon * 10, y: lat * 10 }),
  } as unknown as MlMap;
  return { map, appended, rects: () => rects };
}

test("an overlay goes into the map's container", () => {
  const { map, appended } = fakeMap();
  const pin = {} as HTMLElement;
  const tag = {} as HTMLElement;
  overMap(map, pin, tag);
  assert.deepEqual(appended, [pin, tag]);
});

test("its origin is the map's projection of the point, no rect read", () => {
  const { map, rects } = fakeMap();
  const el = { style: { transform: "" } } as unknown as HTMLElement;
  assert.deepEqual(placeOnMap(map, el, [19.5, 33.75]), { x: 195, y: 337.5 });
  assert.equal(el.style.transform, "translate(195px, 337.5px)");
  placeOnMap(map, el, [1, 2], "translateX(-100%)");
  assert.equal(el.style.transform, "translate(10px, 20px) translateX(-100%)");
  assert.equal(mapWidth(map), 390);
  assert.equal(rects(), 0);
});
