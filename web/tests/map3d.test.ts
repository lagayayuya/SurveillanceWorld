// Surveillance Go's 3D view (src/go/map3d.ts) on a stand-in map: on, the map tilts and the
// basemap's buildings rise under the first label; off, the layer goes and the map lies flat;
// twice on adds one layer; no basemap source, no buildings (the tilt alone).
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LayerSpecification } from "maplibre-gl";
import { BUILDINGS_3D, buildings3d, is3d, PITCH_3D, setMap3d } from "../src/go/map3d.ts";

function fakeMap(withSource = true) {
  const layers: LayerSpecification[] = [
    { id: "earth", type: "background" } as LayerSpecification,
    { id: "streets", type: "line", source: "streets" } as LayerSpecification,
    { id: "roads_labels", type: "symbol", source: "protomaps" } as LayerSpecification,
    { id: "cameras", type: "symbol", source: "detail" } as LayerSpecification,
  ];
  const pitches: number[] = [];
  const map = {
    getLayer: (id: string) => layers.find((l) => l.id === id),
    getSource: (id: string) => (withSource && id === "protomaps" ? {} : undefined),
    getStyle: () => ({ layers }),
    addLayer: (l: LayerSpecification, before?: string) => {
      const at = before ? layers.findIndex((x) => x.id === before) : layers.length;
      layers.splice(at, 0, l);
    },
    removeLayer: (id: string) => {
      layers.splice(
        layers.findIndex((l) => l.id === id),
        1,
      );
    },
    easeTo: (o: { pitch: number }) => pitches.push(o.pitch),
    jumpTo: (o: { pitch: number }) => pitches.push(o.pitch),
  };
  return { map: map as unknown as Parameters<typeof setMap3d>[0], layers, pitches };
}

test("on: tilted, the buildings raised just under the first label", () => {
  const { map, layers, pitches } = fakeMap();
  assert.equal(setMap3d(map, true, "#efebe4"), true);
  assert.deepEqual(pitches, [PITCH_3D]);
  assert.deepEqual(
    layers.map((l) => l.id),
    ["earth", "streets", BUILDINGS_3D, "roads_labels", "cameras"],
  );
  assert.equal(is3d(map), true);
  setMap3d(map, true, "#efebe4");
  assert.equal(layers.filter((l) => l.id === BUILDINGS_3D).length, 1, "one layer");
});

test("off: the layer removed, the map flat", () => {
  const { map, layers, pitches } = fakeMap();
  setMap3d(map, true, "#efebe4");
  assert.equal(setMap3d(map, false), false);
  assert.equal(is3d(map), false);
  assert.equal(pitches.at(-1), 0);
  assert.equal(layers.length, 4);
});

test("without the basemap's source: the tilt alone", () => {
  const { map, layers, pitches } = fakeMap(false);
  setMap3d(map, true, "#efebe4");
  assert.equal(layers.length, 4);
  assert.deepEqual(pitches, [PITCH_3D]);
});

test("the buildings' layer: the basemap's heights, in the colour given", () => {
  const l = buildings3d("#0b0a0e") as { paint: Record<string, unknown>; "source-layer": string };
  assert.equal(l["source-layer"], "buildings");
  assert.equal(l.paint["fill-extrusion-color"], "#0b0a0e");
  assert.deepEqual(l.paint["fill-extrusion-height"], ["coalesce", ["get", "height"], 0]);
  assert.deepEqual(l.paint["fill-extrusion-base"], ["coalesce", ["get", "min_height"], 0]);
});
