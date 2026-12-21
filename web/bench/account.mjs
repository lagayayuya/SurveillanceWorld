// The account's routes of the old screens, simulated as the API's contract says (not in the
// repository), for the benches that open a page signed in or signed out without the account's
// own screens: `mockApi` (GET /api/me, the contributions, OSM lot 1's routes by `mockOsm`), the
// account `ME`, the sign-up's example `OSM_SIGNUP`. The account's screens (go/compte,
// go/connexion) are checked by smoke-compte.mjs and smoke-connexion.mjs, which answer their
// own routes.

/** The account the simulated API knows (password « bon »). */
export const ME = {
  author: "ju_93",
  pseudonym: "ju_93",
  reviewer: false,
  role: "contributor",
  since: "2026-03",
  leaderboard: false,
  validation: "review",
};

/** OSM lot 1's routes (as its contract says), answered by
 * `mockOsm`: GET /api/osm/status says `login`; GET /api/osm/signup gives `signup` (null: 401
 * signup_expired); POST /api/osm/signup refuses « pris » (409 pseudonym_taken), a pseudonym
 * outside the rule (400), answers `post` when set (an error code and its status), else makes
 * the account (OSM, no password) and signs in. Never openstreetmap.org: the key's and the
 * link's hrefs are read, not followed. */
export const OSM_SIGNUP = { suggestion: "Jean_Dupont", osm_name: "Jean Dupont" };
export function mockOsm(api, req, path, method, json) {
  const osm = api.osm;
  if (path === "/api/osm/status")
    return json(200, { login: osm?.login ?? false, server: osm?.server ?? "dev" });
  if (!osm) return null;
  // The flow's start: where the API would send to OpenStreetMap, a page of ours instead.
  if (path === "/api/osm/login" || path === "/api/osm/link") {
    api.starts.push(req.url());
    return { status: 200, contentType: "text/html", body: "<!doctype html><title>osm</title>" };
  }
  if (path === "/api/osm/signup" && method === "GET")
    return osm.signup ? json(200, osm.signup) : json(401, { error: "signup_expired" });
  if (path === "/api/osm/signup" && method === "POST") {
    const p = req.postDataJSON()?.pseudonym ?? "";
    api.signups.push(p);
    if (osm.post) return json(osm.post[0], { error: osm.post[1] });
    if (!/^[A-Za-z0-9._-]{2,32}$/.test(p)) return json(400, { error: "pseudonym_invalid" });
    if (p === "pris") return json(409, { error: "pseudonym_taken" });
    api.signed = true;
    api.me = { ...ME, author: p, pseudonym: p, osm: true, password: false };
    osm.signup = null;
    return { status: 204, body: "" };
  }
  if (path === "/api/osm/unlink" && method === "POST") {
    api.unlinks++;
    if (api.me.password === false) return json(409, { error: "no_password" });
    api.me = { ...api.me, osm: false };
    return { status: 204, body: "" };
  }
  return null;
}

/** The API in memory: `signed` (the session), `send` (POST /api/contributions answers 201,
 * 401, or fails as offline), `posts` (what arrived), `logins`; `osm` (mockOsm's options:
 * `login`, `signup`, `post`), `me` (GET /api/me's answer), `signups`. */
export async function mockApi(context, { signed = false, osm = null, me = ME } = {}) {
  const api = {
    signed,
    send: "ok",
    posts: [],
    logins: 0,
    osm,
    me,
    signups: [],
    unlinks: 0,
    starts: [],
  };
  await context.route("**/api/**", async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const method = req.method();
    const json = (status, body) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    const osmAnswer = mockOsm(api, req, path, method, json);
    if (osmAnswer && "status" in osmAnswer) return route.fulfill(osmAnswer);
    if (osmAnswer) return osmAnswer;
    if (path === "/api/me") return api.signed ? json(200, api.me) : json(401, { error: "session" });
    if (path === "/api/session") {
      if (method === "DELETE") {
        api.signed = false;
        return route.fulfill({ status: 204, body: "" });
      }
      api.logins++;
      const b = req.postDataJSON() ?? {};
      if (b.pseudonym === ME.pseudonym && b.password === "bon") {
        api.signed = true;
        return route.fulfill({ status: 204, body: "" });
      }
      return json(401, { error: "credentials" });
    }
    if (path === "/api/proposals") return json(200, { type: "FeatureCollection", features: [] });
    if (path === "/api/contributions" && method === "POST") {
      if (api.send === "offline") {
        // A phone's request may hang a while before it fails (api.offlineMs): the "online"
        // event can come meanwhile, while that send is still being tried.
        if (api.offlineMs) await new Promise((r) => setTimeout(r, api.offlineMs));
        return route.abort("internetdisconnected");
      }
      if (!api.signed || api.send === 401) return json(401, { error: "session" });
      const body = req.postDataJSON();
      api.posts.push(body);
      return json(201, { uuid: body.uuid, status: "pending" });
    }
    if (path === "/api/me/contributions")
      return api.signed ? json(200, { author: ME.author, contributions: [] }) : json(401, {});
    return api.signed ? json(404, { error: "not_found" }) : json(401, { error: "session" });
  });
  return api;
}
