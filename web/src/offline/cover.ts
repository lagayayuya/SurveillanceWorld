// What is kept of a commune: the tiles its frame crosses, by archive and zoom. The very rule of
// lacarte_jeu.kept, which says there how the zooms were chosen and weighs them before anything is
// downloaded (`kept_kb`); tests/fixtures/kept-cover.json holds both to the same tiles.
export type Frame = [west: number, south: number, east: number, north: number];
export const ZOOMS = {
  basemap: [10, 14],
  streets: [11, 15],
  detail: [15, 15],
  admin: [10, 11],
} as const satisfies Record<string, readonly [number, number]>;
export type Archive = keyof typeof ZOOMS;
export const ARCHIVES = Object.keys(ZOOMS) as Archive[];

const tileOf = (lng: number, lat: number, z: number): [number, number] => {
  const n = 2 ** z;
  const y = (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2;
  return [Math.floor(((lng + 180) / 360) * n), Math.floor(y * n)];
};

/** The first and last column and row of the tiles of zoom `z` that `frame` crosses. */
export function span([west, south, east, north]: Frame, z: number): Frame {
  const [x0, y0] = tileOf(west, north, z);
  const [x1, y1] = tileOf(east, south, z);
  return [x0, y0, x1, y1];
}

export function* cover(archive: Archive, frame: Frame): Generator<[number, number, number]> {
  const [first, last] = ZOOMS[archive];
  for (let z = first; z <= last; z++) {
    const [x0, y0, x1, y1] = span(frame, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) yield [z, x, y];
  }
}

/** Whether a tile is one of those kept with `frame`, the archive holding something there or not. */
export function covers(archive: Archive, frame: Frame, z: number, x: number, y: number): boolean {
  const [first, last] = ZOOMS[archive];
  if (z < first || z > last) return false;
  const [x0, y0, x1, y1] = span(frame, z);
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

/** Where the cameras stand whose point or field the kept tiles draw: the tiles that hold them go past
 * the frame, and a field comes from a little farther (180 m at most, rules/optics.yaml). What is
 * asked of the cameras of a copy is asked of this box (keep.ts). */
export function around(frame: Frame): Frame {
  const [, z] = ZOOMS.detail;
  const [x0, y0, x1, y1] = span(frame, z);
  const lng = (x: number) => (x / 2 ** z) * 360 - 180;
  const lat = (y: number) =>
    (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
  const box: Frame = [lng(x0) - 0.003, lat(y1 + 1) - 0.002, lng(x1 + 1) + 0.003, lat(y0) + 0.002];
  return box.map((v) => Number(v.toFixed(5))) as Frame;
}

export const inside = ([w, s, e, n]: Frame, lng: number, lat: number): boolean =>
  lng >= w && lng <= e && lat >= s && lat <= n;
