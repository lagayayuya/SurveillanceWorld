// The mark that something is kept on this device, or was asked for: read before anything else at a
// visit, which opens no cache without it (index.ts), and before the account's name is kept for the
// days without network (account/session.ts). Of what is kept it says nothing.
const HINT = "lacarte.gardees";
export function hinted(): boolean {
  try {
    return localStorage.getItem(HINT) !== null;
  } catch {
    return false;
  }
}
export function hint(on: boolean): void {
  try {
    if (on) localStorage.setItem(HINT, "1");
    else localStorage.removeItem(HINT);
  } catch {
    // Blocked storage: the caches are blocked too, nothing is kept.
  }
}
