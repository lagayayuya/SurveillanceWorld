// A badge's medal (boards G-Compte, G-Compte-badge, G-Profil, G-Badges): each family's
// outline and pixel emblem, the same at every level; the level adds to it (I: the outline;
// II: an inner ring; III: a hatched shadow and four sparkles; none yet: greyed, kit.css .md.t0).
// The values (one <path> per outline, the boards' polygons, circle and ellipse as paths)
// are the boards' own drawing. One medal per call: its own pattern id. Drawn by the
// <dc-part name="medal"> of medal.html with `m` in scope.

/** An outline (an SVG path in the -3…43 box), its emblem's placement and its pixels. */
type Drawing = { d: string; me: string; px: number[][] };

const DRAWINGS: Record<string, Drawing> = {
  voyeur: {
    d: "M0.5,20 a19.5,13.5 0 1,0 39,0 a19.5,13.5 0 1,0 -39,0 Z",
    me: "translate(11.0 11.0) scale(1.5)",
    px: [
      [2, 1, 1, 1],
      [5, 1, 2, 1],
      [9, 1, 1, 1],
      [4, 2, 4, 1],
      [2, 3, 2, 1],
      [8, 3, 2, 1],
      [1, 4, 1, 1],
      [5, 4, 2, 1],
      [10, 4, 1, 1],
      [0, 5, 1, 1],
      [4, 5, 1, 1],
      [6, 5, 2, 1],
      [11, 5, 1, 1],
      [0, 6, 1, 1],
      [4, 6, 4, 1],
      [11, 6, 1, 1],
      [1, 7, 1, 1],
      [5, 7, 2, 1],
      [10, 7, 1, 1],
      [2, 8, 2, 1],
      [8, 8, 2, 1],
      [4, 9, 4, 1],
    ],
  },
  contestataire: {
    d: "M20,1.5 L36.5,11 L36.5,29 L20,38.5 L3.5,29 L3.5,11 Z",
    me: "translate(11.0 11.0) scale(1.5)",
    px: [
      [9, 0, 2, 1],
      [7, 1, 4, 1],
      [5, 2, 6, 1],
      [0, 3, 4, 1],
      [5, 3, 6, 1],
      [0, 4, 4, 1],
      [5, 4, 6, 1],
      [0, 5, 4, 1],
      [5, 5, 6, 1],
      [0, 6, 4, 1],
      [5, 6, 6, 1],
      [5, 7, 6, 1],
      [2, 8, 2, 1],
      [7, 8, 4, 1],
      [2, 9, 2, 1],
      [9, 9, 2, 1],
      [2, 10, 2, 1],
    ],
  },
  fonctionnaire: {
    d: "M4,3 L36,3 L36,22 L29,32 L20,38 L11,32 L4,22 Z",
    me: "translate(11.0 7.0) scale(1.5)",
    px: [
      [5, 0, 2, 1],
      [4, 1, 4, 1],
      [2, 2, 8, 1],
      [0, 3, 12, 1],
      [1, 5, 2, 1],
      [5, 5, 2, 1],
      [9, 5, 2, 1],
      [1, 6, 2, 1],
      [5, 6, 2, 1],
      [9, 6, 2, 1],
      [1, 7, 2, 1],
      [5, 7, 2, 1],
      [9, 7, 2, 1],
      [1, 8, 2, 1],
      [5, 8, 2, 1],
      [9, 8, 2, 1],
      [1, 9, 2, 1],
      [5, 9, 2, 1],
      [9, 9, 2, 1],
      [0, 10, 12, 1],
      [0, 11, 12, 1],
    ],
  },
  pelerin: {
    d: "M2,20 a18,18 0 1,0 36,0 a18,18 0 1,0 -36,0 Z",
    me: "translate(11.0 11.0) scale(1.5)",
    px: [
      [8, 0, 2, 1],
      [7, 1, 4, 1],
      [7, 2, 4, 1],
      [7, 3, 4, 1],
      [2, 4, 2, 1],
      [8, 4, 2, 1],
      [1, 5, 4, 1],
      [1, 6, 4, 1],
      [8, 6, 2, 1],
      [1, 7, 4, 1],
      [8, 7, 2, 1],
      [2, 8, 2, 1],
      [2, 10, 2, 1],
      [2, 11, 2, 1],
    ],
  },
  fact_checker: {
    d: "M20,1 L39,20 L20,39 L1,20 Z",
    me: "translate(12.5 12.5) scale(1.25)",
    px: [
      [2, 0, 5, 1],
      [1, 1, 1, 1],
      [7, 1, 1, 1],
      [0, 2, 1, 1],
      [8, 2, 1, 1],
      [0, 3, 1, 1],
      [6, 3, 1, 1],
      [8, 3, 1, 1],
      [0, 4, 1, 1],
      [2, 4, 1, 1],
      [5, 4, 1, 1],
      [8, 4, 1, 1],
      [0, 5, 1, 1],
      [3, 5, 2, 1],
      [8, 5, 1, 1],
      [1, 6, 1, 1],
      [7, 6, 1, 1],
      [2, 7, 5, 1],
      [8, 7, 1, 1],
      [7, 8, 3, 1],
      [8, 9, 3, 1],
      [9, 10, 3, 1],
      [10, 11, 1, 1],
    ],
  },
  pionnier: {
    d: "M2,8 L29,8 L38.5,20 L29,32 L2,32 Z",
    me: "translate(11.0 11.0) scale(1.5)",
    px: [
      [1, 0, 1, 1],
      [1, 1, 7, 1],
      [1, 2, 9, 1],
      [1, 3, 10, 1],
      [1, 4, 9, 1],
      [1, 5, 7, 1],
      [1, 6, 1, 1],
      [1, 7, 1, 1],
      [1, 8, 1, 1],
      [1, 9, 1, 1],
      [0, 10, 3, 1],
      [0, 11, 3, 1],
    ],
  },
  cameraphile: {
    d: "M20.0,1.0 L24.0,5.0 L29.5,3.5 L31.0,9.0 L36.5,10.5 L35.0,16.0 L39.0,20.0 L35.0,24.0 L36.5,29.5 L31.0,31.0 L29.5,36.5 L24.0,35.0 L20.0,39.0 L16.0,35.0 L10.5,36.5 L9.0,31.0 L3.5,29.5 L5.0,24.0 L1.0,20.0 L5.0,16.0 L3.5,10.5 L9.0,9.0 L10.5,3.5 L16.0,5.0 Z",
    me: "translate(12.5 12.5) scale(1.25)",
    px: [
      [1, 0, 3, 1],
      [7, 0, 5, 1],
      [0, 1, 5, 1],
      [7, 1, 1, 1],
      [11, 1, 1, 1],
      [0, 2, 5, 1],
      [7, 2, 1, 1],
      [11, 2, 1, 1],
      [0, 3, 5, 1],
      [7, 3, 1, 1],
      [11, 3, 1, 1],
      [7, 4, 5, 1],
      [1, 7, 3, 1],
      [9, 7, 1, 1],
      [0, 8, 5, 1],
      [8, 8, 3, 1],
      [0, 9, 5, 1],
      [8, 9, 3, 1],
      [0, 10, 5, 1],
      [7, 10, 5, 1],
      [1, 11, 3, 1],
      [7, 11, 5, 1],
    ],
  },
};

/** The level III's sparkles, at the box's corners. */
const SPARKLES = [
  [0.5, 0, 1, 4],
  [-1, 1.5, 4, 1],
  [38.5, 1, 1, 4],
  [37, 2.5, 4, 1],
  [39.5, 36, 1, 4],
  [38, 37.5, 4, 1],
  [1.5, 37, 1, 4],
  [0, 38.5, 4, 1],
];

type Box = { x: number; y: number; w: number; h: number };
const box = ([x, y, w, h]: number[]): Box => ({ x, y, w, h });

export type Medal = {
  cls: string;
  size: number;
  d: string;
  me: string;
  px: Box[];
  ring: boolean;
  shadow: boolean;
  pid: string;
  fill: string;
  sparkles: Box[];
};

export const FAMILIES = Object.keys(DRAWINGS);

let made = 0;

/** The medal of `family` at `level` (0: not earned yet), drawn `size` px wide. */
export function medal(family: string, level: number, size: number): Medal {
  const g = DRAWINGS[family] ?? DRAWINGS.voyeur;
  const lv = Math.max(0, Math.min(3, Math.trunc(level)));
  made += 1;
  const pid = `go-md${made}`;
  return {
    cls: `md t${lv}`,
    size,
    d: g.d,
    me: g.me,
    px: g.px.map(box),
    ring: lv >= 2,
    shadow: lv === 3,
    pid,
    fill: `url(#${pid})`,
    sparkles: lv === 3 ? SPARKLES.map(box) : [],
  };
}

/** The level in Roman numerals (« I », « II », « III »), « — » for none. */
export const roman = (level: number): string => ["—", "I", "II", "III"][level] ?? "—";
