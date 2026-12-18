// Has this device seen the welcome (go/accueil/accueil.ts)? A fixed key, « 1 », nothing personal;
// without storage (a private window) never seen: the welcome shows at each visit. Apart from the
// view, so that main.ts asks it without loading the view.
const SEEN = "lacarte.welcome";

/** This device has not seen the welcome yet. */
export function firstVisit(store: Pick<Storage, "getItem"> | null = storage()): boolean {
  try {
    return store?.getItem(SEEN) !== "1";
  } catch {
    return true;
  }
}

/** The welcome shown: not by itself again on this device. */
export function remember(store: Pick<Storage, "setItem"> | null = storage()): void {
  try {
    store?.setItem(SEEN, "1");
  } catch {
    // No storage: the welcome comes back next visit, nothing breaks.
  }
}

function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}
