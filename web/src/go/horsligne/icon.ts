// The home screen's icon on an iPhone. The app it opens has its own storage: nothing of what the tab
// kept is in it, and what it keeps is not erased after seven days. So the « hors ligne » page carries
// its communes in its own address (`?horsligne&garder=69266,69256`), which is the icon's while the
// page names no manifest (public/carte-prepaint.js), and the app keeps them at its first opening,
// said by the page as any other. Anyone can write such an address: only codes, a few, and in a tab
// they are only offered. Pure but for the two readings at the end; tests/icon-list.test.ts.

/** The most communes an address may ask for: about 5 Mo each. */
export const MOST = 12;
const CODE = /^(\d{2}|2[AB])\d{3}$/;
const LONGEST = MOST * 8;

export const listed = (codes: readonly string[]): string => codes.slice(0, MOST).join();
export const asked = (param: string | null): string[] =>
  [
    ...new Set(
      (param ?? "")
        .slice(0, LONGEST)
        .split(",")
        .map((c) => c.trim())
        .filter((c) => CODE.test(c)),
    ),
  ].slice(0, MOST);

/** The icon's address, whose list this device has already dealt with (`done`): the map is wanted. */
export const handled = (q: URLSearchParams, done: string | null, icon: boolean): boolean => {
  const codes = asked(q.get("garder"));
  return icon && q.has("horsligne") && codes.length > 0 && listed(codes) === done;
};

const DONE = "lacarte.icone";
export const fromIcon = (): boolean =>
  Boolean((navigator as { standalone?: boolean }).standalone) ||
  window.matchMedia("(display-mode: standalone)").matches;
export function dealtWith(codes: readonly string[]): void {
  try {
    localStorage.setItem(DONE, listed(codes));
  } catch {
    // Storage refused: nothing is kept either.
  }
}
/** Before the address is read (main.ts): the icon opens the map once its communes are there. */
export function iconToMap(): void {
  let done: string | null = null;
  try {
    done = localStorage.getItem(DONE);
  } catch {
    return;
  }
  if (handled(new URLSearchParams(location.search), done, fromIcon()))
    history.replaceState(null, "", "/");
}
