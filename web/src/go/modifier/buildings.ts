// The buildings a field worked out on the device stops at (viewshed.ts): those of the basemap's
// tiles, whole at their last zoom (around.ts asks for them). The tiles tell neither a roof on posts
// nor a car port from a house: the server, which leaves them out, says it better a moment later.
// Pure: no map, no DOM.
import type { Poly, XY } from "../../participate/magnet.ts";
import type { Plane } from "./viewshed.ts";

const LAYER = "buildings";
/** The buildings are read this far around, m: the longest reach (rules/optics.yaml max_range_m),
 * a mapped camera brought out of its wall, and a camera carried `NEAR_M` farther. */
export const NEAR_M = 60;
const AROUND_M = 180 + 11 + NEAR_M;

/** A building in its tile's own units: its box, its rings (closed, the outer first). */
type Drawn = { box: [number, number, number, number]; rings: XY[][] };
export type Tile = { extent: number; buildings: Drawn[] };

// --- a vector tile, as little of it as is needed (the protobuf of the Mapbox specification) ------

class Reader {
  at = 0;
  private b: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.b = bytes;
  }
  get more(): boolean {
    return this.at < this.b.length;
  }
  varint(): number {
    let [value, scale] = [0, 1];
    for (;;) {
      const byte = this.b[this.at++];
      value += (byte & 0x7f) * scale;
      if (byte < 0x80 || byte === undefined) return value;
      scale *= 128;
    }
  }
  bytes(): Uint8Array {
    const n = this.varint();
    this.at += n;
    return this.b.subarray(this.at - n, this.at);
  }
  /** The next field: its number, its bytes, or its number when it is one. */
  field(): { n: number; bytes: Uint8Array; value: number } {
    const key = this.varint();
    const [n, wire] = [Math.floor(key / 8), key % 8];
    const out = { n, bytes: new Uint8Array() as Uint8Array, value: 0 };
    if (wire === 0) out.value = this.varint();
    else if (wire === 2) out.bytes = this.bytes();
    else this.at += wire === 1 ? 8 : 4;
    return out;
  }
}

const words = new TextDecoder();
/** A value: a text, or a whole number; anything else is not read. */
function told(bytes: Uint8Array): string | number | undefined {
  const r = new Reader(bytes);
  while (r.more) {
    const f = r.field();
    if (f.n === 1) return words.decode(f.bytes);
    if (f.n === 6) return f.value % 2 ? -(f.value + 1) / 2 : f.value / 2;
    // A negative int64 comes as ten bytes: past what a number holds.
    if (f.n === 4 || f.n === 5) return f.value > 2 ** 62 ? -1 : f.value;
  }
  return undefined;
}

function ringsOf(bytes: Uint8Array): XY[][] {
  const r = new Reader(bytes);
  const rings: XY[][] = [];
  let [x, y] = [0, 0];
  const step = () => {
    const v = r.varint();
    return v % 2 ? -(v + 1) / 2 : v / 2;
  };
  while (r.more) {
    const command = r.varint();
    if (command % 8 === 7) {
      const ring = rings[rings.length - 1];
      if (ring?.length) ring.push([...ring[0]]);
      continue;
    }
    if (command % 8 === 1) rings.push([]);
    for (let n = Math.floor(command / 8); n > 0; n--) {
      x += step();
      y += step();
      rings[rings.length - 1]?.push([x, y]);
    }
  }
  return rings.filter((ring) => ring.length > 3);
}

const areaOf = (ring: XY[]): number =>
  ring.reduce((n, [x, y], i) => (i ? n + ring[i - 1][0] * y - x * ring[i - 1][1] : n), 0);

/** The buildings of a tile that stop a look: not what lies under the ground. */
export function read(data: ArrayBuffer): Tile {
  const out: Tile = { extent: 4096, buildings: [] };
  const tile = new Reader(new Uint8Array(data));
  while (tile.more) {
    const layer = tile.field();
    if (layer.n !== 3) continue;
    const features: Uint8Array[] = [];
    const keys: string[] = [];
    const values: (string | number | undefined)[] = [];
    let name = "";
    const r = new Reader(layer.bytes);
    while (r.more) {
      const f = r.field();
      if (f.n === 1) name = words.decode(f.bytes);
      if (name && name !== LAYER) break;
      if (f.n === 2) features.push(f.bytes);
      else if (f.n === 3) keys.push(words.decode(f.bytes));
      else if (f.n === 4) values.push(told(f.bytes));
      else if (f.n === 5) out.extent = f.value;
    }
    if (name !== LAYER) continue;
    for (const bytes of features) {
      const f = new Reader(bytes);
      let type = 0;
      let [tags, shape]: Uint8Array[] = [new Uint8Array(), new Uint8Array()];
      while (f.more) {
        const part = f.field();
        if (part.n === 2) tags = part.bytes;
        else if (part.n === 3) type = part.value;
        else if (part.n === 4) shape = part.bytes;
      }
      if (type !== 3) continue;
      const said: Record<string, unknown> = {};
      for (const t = new Reader(tags); t.more; ) said[keys[t.varint()]] = values[t.varint()];
      if (said.kind !== "building" || Number(said.layer ?? 0) < 0) continue;
      // An outer ring turns one way, its holes the other.
      const rings = ringsOf(shape);
      const way = Math.sign(areaOf(rings[0] ?? []));
      let last: Drawn | undefined;
      for (const ring of rings) {
        if (last && Math.sign(areaOf(ring)) !== way) {
          last.rings.push(ring);
          continue;
        }
        const [xs, ys] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
        last = {
          box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
          rings: [ring],
        };
        out.buildings.push(last);
      }
    }
  }
  return out;
}

// --- around a camera ----------------------------------------------------------------------------

const RAD = Math.PI / 180;
/** Where a point is among the tiles of a zoom, whole part and fraction. */
const spot = (lon: number, lat: number, z: number): XY => [
  ((lon + 180) / 360) * 2 ** z,
  ((1 - Math.asinh(Math.tan(lat * RAD)) / Math.PI) / 2) * 2 ** z,
];

/** The tiles of zoom `z` that come within `m` of a point, its own first. */
export function tilesAround(lon: number, lat: number, z: number, m = AROUND_M): [number, number][] {
  const [x, y] = spot(lon, lat, z);
  const r = (m / (40075016.686 * Math.cos(lat * RAD))) * 2 ** z;
  const own: [number, number] = [Math.floor(x), Math.floor(y)];
  const out = [own];
  for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++)
    for (let j = Math.floor(y - r); j <= Math.floor(y + r); j++)
      if (i !== own[0] || j !== own[1]) out.push([i, j]);
  return out;
}

/** The buildings of `tiles` within reach of a point, in metres around it. */
export function gathered(
  tiles: { x: number; y: number; z: number; tile: Tile }[],
  lon: number,
  lat: number,
  plane: Plane,
): Poly[] {
  const out: Poly[] = [];
  for (const { x, y, z, tile } of tiles) {
    const { extent } = tile;
    const [cx, cy] = spot(lon, lat, z).map((v, i) => (v - [x, y][i]) * extent);
    const r = (AROUND_M / (40075016.686 * Math.cos(lat * RAD))) * 2 ** z * extent;
    const place = ([u, v]: XY): XY => {
      const lng = ((x + u / extent) / 2 ** z) * 360 - 180;
      const n = Math.PI * (1 - (2 * (y + v / extent)) / 2 ** z);
      return plane.to(lng, Math.atan(Math.sinh(n)) / RAD);
    };
    for (const { box, rings } of tile.buildings)
      if (box[0] < cx + r && box[2] > cx - r && box[1] < cy + r && box[3] > cy - r)
        out.push(rings.map((ring) => ring.map(place)));
  }
  return out;
}
