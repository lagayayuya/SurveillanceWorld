// Surveillance Go's brand in a top bar (the map's shell, go/shell.ts; the suivi, go/suivi/): the
// logo's two images per mode (lit, and the unlit one the kit's .lgo blinks over it), each drawn
// for the bar it hangs from — 40 px, 48 on a phone (`on48`): its rod reaches the bar's top and
// its ball stands in the middle of the bar, on the name's line — and the site's name, one key
// (app.name), cut before its last word (« surveillance » and the green « go »).
import type { Mode } from "../theme.ts";

export type Logo = { on: string; off: string; on48: string; off48: string };
const logo = (tone: string): Logo => ({
  on: `/logo/${tone}-allume-40.svg`,
  off: `/logo/${tone}-eteint-40.svg`,
  on48: `/logo/${tone}-allume-48.svg`,
  off48: `/logo/${tone}-eteint-48.svg`,
});
export const LOGO: Record<Mode, Logo> = { dark: logo("sombre"), light: logo("clair") };

export function nameParts(name: string): { first: string; last: string } {
  const i = name.lastIndexOf(" ");
  return i < 0 ? { first: name, last: "" } : { first: name.slice(0, i), last: name.slice(i + 1) };
}
