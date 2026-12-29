import assert from "node:assert/strict";
import { test } from "node:test";
import type { Map as MlMap } from "maplibre-gl";
import { streetBy } from "../src/go/fiche/street.ts";

test("the street by a place: read once the map shows it, kept when it no longer does", () => {
  const seen = { view: false, tiles: true };
  const map = {
    project: () => (seen.view ? { x: 5, y: 5 } : { x: -5, y: 5 }),
    getCanvas: () => ({ clientWidth: 10, clientHeight: 10 }),
    areTilesLoaded: () => seen.tiles,
  } as unknown as MlMap;
  let near: string | null = "Boulevard de Strasbourg";
  const street = () => near;
  const at: [number, number] = [1.4442, 43.6047];
  // The map elsewhere: the street of the tiles it has is not this place's.
  assert.equal(streetBy(map, street, at), undefined);
  // There, its tiles still coming: not read yet either.
  seen.view = true;
  seen.tiles = false;
  assert.equal(streetBy(map, street, at), undefined);
  seen.tiles = true;
  near = "Place Victor Hugo";
  assert.equal(streetBy(map, street, at), "Place Victor Hugo");
  // Gone elsewhere: the one read there.
  seen.view = false;
  near = null;
  assert.equal(streetBy(map, street, at), "Place Victor Hugo");
  // No street near: known as such.
  seen.view = true;
  assert.equal(streetBy(map, street, [1.5, 43.7]), null);
});
