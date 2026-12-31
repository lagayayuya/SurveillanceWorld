// The account's routes answered by the page, for the benches that only need « réglages » (or
// the account's page under it) to open: smoke-keyboard.mjs and smoke-formats.mjs through
// fields.mjs. The page's own checks (the API's refusals, the figures) are smoke-compte.mjs's.
// Bench account `rev`; a figure or a name here is a bench's, never a real person's.

const SYNC = {
  offered: true,
  server: "dev",
  url: null,
  suspended: false,
  on: false,
  since: null,
  last_error: null,
  history: [],
};
export const DASH = {
  pseudonym: "rev",
  since: "2026-03",
  points: { total: 160, month: 90, legacy: 0, pending: 0 },
  rank: { month: 3, all: 11, period: "2026-09", listed: true, board: true },
  tier: {
    tier: "repereur",
    points: 100,
    rights: ["rename_modified"],
    all_rights: ["add", "correct", "confirm", "rename_modified"],
    next: { tier: "arpenteur", points: 300, rights: ["move_others"], missing: 100 },
  },
  cameras: 0,
  communes: [],
  towns: [],
  pending: [],
  badges: { earned: 0, of: 7, families: {}, shapes: [] },
  inventory: {
    counts: { all: 0, created: 0, modified: 0 },
    which: "all",
    offset: 0,
    limit: 100,
    cameras: [],
  },
};

/** Signed in as `rev`, `password` or not, linked to OpenStreetMap or not (`osm`; the
 * publication is offered to a linked account only), the sign-in with OpenStreetMap on. */
export async function mockCompte(context, { password = true, osm = false } = {}) {
  const json = (r, body, status = 200) =>
    r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  await context.route("**/api/**", async (r) => {
    const p = new URL(r.request().url()).pathname;
    if (p === "/api/me")
      return json(r, {
        author: "rev",
        pseudonym: "rev",
        reviewer: false,
        role: "contributor",
        since: "2026-03",
        leaderboard: true,
        validation: "live",
        osm,
        password,
      });
    if (p === "/api/me/dashboard") return json(r, DASH);
    if (p === "/api/me/settings")
      return json(r, {
        pseudonym: "rev",
        public: true,
        history_pseudonym: true,
        leaderboard: true,
      });
    if (p === "/api/osm/status") return json(r, { login: true, server: "dev" });
    if (p === "/api/osm/sync") return json(r, SYNC);
    if (p === "/api/config")
      return json(r, { contributions: true, signups: true, publish: true, sync: true });
    return json(r, { type: "FeatureCollection", features: [] });
  });
}
