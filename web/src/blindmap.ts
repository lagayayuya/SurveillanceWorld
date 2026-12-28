// The page's map, and what stands for it where the browser has no WebGL 2 (an old phone, a graphics
// card it refuses): a map that draws nothing. MapLibre asks the canvas for its context and throws
// without one; here it is given one that takes every order and does nothing, and paints no frame.
// All the rest is the real map: its place, its moves, its tiles read by the search, the sheets and the
// add (the cameras near, the street's name), so that they go on without a case of their own. The
// shell says that the map cannot be drawn, and where it stands, in words (go/nomap.ts).
//
// Asked for only once MapLibre has said no: a browser that can draw pays nothing for it.
import { GPUInitializationError, type MapOptions, Map as MlMap } from "maplibre-gl";
import { liteForGood } from "./lite.ts";

/** What MapLibre reads back from its context outside of a frame: the sizes it may use, no extension. */
const ANSWERS: Record<string, () => unknown> = {
  getExtension: () => null,
  getParameter: () => 4096,
  isContextLost: () => false,
};

/** A WebGL 2 context that does nothing. */
export function idleContext(canvas: { width: number; height: number }): WebGL2RenderingContext {
  const nothing = (): object => ({});
  return new Proxy({} as Record<string, unknown>, {
    get: (_, name) => {
      if (typeof name !== "string") return undefined;
      if (name === "canvas") return canvas;
      if (name === "drawingBufferWidth") return canvas.width;
      if (name === "drawingBufferHeight") return canvas.height;
      // Its constants (« TEXTURE_2D »): any number does.
      if (/^[A-Z][A-Z0-9_]*$/.test(name)) return 1;
      return ANSWERS[name] ?? nothing;
    },
  }) as unknown as WebGL2RenderingContext;
}

/** MapLibre's own, as this file reaches it (6.11.2: ui/map.ts). */
type Inside = {
  _canvas: HTMLCanvasElement;
  _setupPainter(): void;
  painter: { render(): void };
};

class BlindMap extends MlMap {}
Object.defineProperty(BlindMap.prototype, "_setupPainter", {
  value(this: Inside) {
    const canvas = this._canvas;
    canvas.getContext = (() => idleContext(canvas)) as unknown as typeof canvas.getContext;
    (MlMap.prototype as unknown as Inside)._setupPainter.call(this);
    this.painter.render = () => {};
  },
});

/** The page's map. `options` is read again for a map that draws nothing: it is then the light one. */
export function makeMap(options: () => MapOptions): MlMap {
  try {
    return new MlMap(options());
  } catch (e) {
    if (!(e instanceof GPUInitializationError)) throw e;
    liteForGood();
    document.documentElement.toggleAttribute("data-nomap", true);
    return new BlindMap(options());
  }
}
