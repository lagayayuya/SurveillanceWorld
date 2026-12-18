// Surveillance Go's logo drawn large (the welcome V-Accueil, « le projet » V-Projet-carte): the
// boards' own SVG (logo.html, a <dc-part> the views include), its colours the logo's — the
// boards write them in the drawing itself (its pink, its green, and its ink and paper, white and
// black, swapped in light). They are the logo's, not the interface's: no token carries them (the
// bar's small logo is its PNG images, go/brand.ts; the loading screen draws the same SVG,
// index.html). Its clip path takes an id per use, two logos never sharing one.
import type { Mode } from "../../theme.ts";
import { parseParts } from "../dc.ts";
import part from "./logo.html?raw";

export const LOGO_PARTS = parseParts(part);

/** The drawing's colours, as the boards write them (dark: white ink on black paper). */
export const LOGO_INKS: Record<Mode, { ink: string; paper: string }> = {
  dark: { ink: "#ffffff", paper: "#000000" },
  light: { ink: "#000000", paper: "#ffffff" },
};
export const LOGO_PINK = "#ff45dc";
export const LOGO_GREEN = "#50ec72";

/** The values logo.html reads (`logo.*`), at `w` × `h` px. */
export function logoVals(mode: Mode, id: string, w: number, h: number, label: string) {
  return {
    ...LOGO_INKS[mode],
    pink: LOGO_PINK,
    green: LOGO_GREEN,
    w: String(w),
    h: String(h),
    label,
    clip: `go-logo-${id}`,
    clipUrl: `url(#go-logo-${id})`,
  };
}
