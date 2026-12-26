// The boards' small drawings: a line's icon (.g7, drawn in 40 units) and the compass rose of a
// direction (.ros, in 32). As paths: the templates write them.
export type Stroke = { d: string; cls: string };
const p = (d: string, cls = ""): Stroke => ({ d, cls });
const ring = (cx: number, cy: number, r: number, cls = ""): Stroke =>
  p(`M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`, cls);

export const ICONS: Record<string, Stroke[]> = {
  direction: [ring(20, 20, 14, "da"), p("M20 3v5"), p("M20 20L31 23L23 31z", "fl")],
  height: [
    p("M3 37h34M24 37V13"),
    p("M19 7h13v6H19z"),
    p("M10 9v26M7 12l3-3 3 3M7 32l3 3 3-3", "th"),
  ],
  day: [p("M6 9h28v22H6z"), p("M6 15h28M13 9v6")],
  owner: [p("M5 16L20 6l15 10zM5 33h30"), p("M10 18v12M17 18v12M23 18v12M30 18v12")],
  shape: [p("M7 12h26v4H7z"), p("M10 16a10 10 0 0 0 20 0"), ring(20, 21, 3.2)],
  name: [p("M7 11h15l11 9-11 9H7z"), ring(13, 20, 2)],
  // Not on the boards: in their strokes.
  tilt: [p("M5 12h30"), p("M9 12L31 33"), p("M24 12a15 15 0 0 1-4.6 10.4", "th")],
  position: [p("M20 36C12 26 9 21 9 15a11 11 0 0 1 22 0c0 6-3 11-11 21z"), ring(20, 15, 4)],
  camera: [p("M5 13h22v12H5z"), p("M27 17l8-4v12l-8-4"), p("M12 25v9M7 34h10")],
};

/** Half the wedge a direction is drawn with on the rose (the board's). */
const HALF = 36;
const at = (deg: number): string => {
  const a = ((deg - 90) * Math.PI) / 180;
  return `${(16 + 13 * Math.cos(a)).toFixed(1)} ${(16 + 13 * Math.sin(a)).toFixed(1)}`;
};
/** The rose's wedge for each bearing; the whole disc for a camera that looks all round. */
export const wedges = (rose: number[] | "all"): string =>
  rose === "all"
    ? ring(16, 16, 13).d
    : rose.map((d) => `M16 16L${at(d - HALF)}A13 13 0 0 1 ${at(d + HALF)}Z`).join("");
