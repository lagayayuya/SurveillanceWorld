import assert from "node:assert/strict";
import { test } from "node:test";
import { GPUInitializationError, Map as MlMap } from "maplibre-gl";
import { idleContext } from "../src/blindmap.ts";

test("MapLibre still has what a browser without WebGL 2 is given a map with", () => {
  // Renamed, that map is never made and the page stays on « Chargement » (src/blindmap.ts).
  assert.equal(typeof MlMap.prototype._setupPainter, "function");
  assert.equal(typeof GPUInitializationError, "function");
  assert.match(String(MlMap.prototype._setupPainter), /getContext\(/);
});

test("a context that does nothing answers what MapLibre reads from it", () => {
  const gl = idleContext({ width: 30, height: 20 });
  assert.deepEqual([gl.drawingBufferWidth, gl.drawingBufferHeight], [30, 20]);
  assert.equal(gl.getExtension("WEBGL_lose_context"), null);
  assert.equal(gl.isContextLost(), false);
  assert.equal(typeof gl.TEXTURE_2D, "number");
  assert.doesNotThrow(() => gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()));
});
