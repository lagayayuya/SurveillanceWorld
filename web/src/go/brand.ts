// Surveillance Go's brand in a top bar (the map's shell, go/shell.ts; the suivi, go/suivi/): the
// logo's two images per mode (lit, and the unlit one the kit's .lgo blinks over it), and the
// site's name, one key (app.name), cut before its last word (« surveillance » and the green
// « go »).
import type { Mode } from "../theme.ts";

export const LOGO: Record<Mode, { on: string; off: string }> = {
  dark: { on: "/logo/sombre-allume.png", off: "/logo/sombre-eteint.png" },
  light: { on: "/logo/clair-allume.png", off: "/logo/clair-eteint.png" },
};

export function nameParts(name: string): { first: string; last: string } {
  const i = name.lastIndexOf(" ");
  return i < 0 ? { first: name, last: "" } : { first: name.slice(0, i), last: name.slice(i + 1) };
}
