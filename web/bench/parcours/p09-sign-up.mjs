// 9. A first sign-in, with OpenStreetMap (a local fake, never the real one): a pseudonym chosen,
// an account private first (another visitor sees nothing), then public (her profile seen by
// another, with nothing private in it). The account and its camera go on to journey 10.
import { add } from "./p07-add.mjs";
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the private account's profile answered to anyone",
  async apply(context, role) {
    if (role !== "other") return;
    await context.route("**/api/profile*", (route) =>
      route.fulfill({
        json: {
          pseudonym: new URL(route.request().url()).searchParams.get("pseudonym"),
          since: "2026-01",
          points: { total: 0, month: 0 },
          rank: { month: null, all: null },
          tier: null,
          badges: [],
          towns: [],
          communes: [],
          cameras: 0,
          inventory: { counts: { all: 0, created: 0, modified: 0 }, rows: [] },
        },
      }),
    );
  },
};

const PRIVATE = "Ce profil est privé, ou n’existe pas";

/** The page another visitor gets for the profile of `pseudonym`. */
async function profile(person, pseudonym) {
  await person.open(`?profil=${pseudonym}`);
  await person.until(
    ([text]) =>
      document.body.innerText.includes(text) ||
      document.querySelector("[data-go='profil.summary']") !== null,
    [PRIVATE],
    30_000,
  );
  return person.page.evaluate(() => document.body.innerText);
}

export default async function (j) {
  const { spot } = j.place.p9;
  const pseudonym = `pa09${j.format[0]}-neuf`;
  // Her name on OpenStreetMap: it must appear nowhere on the site.
  const osmName = `Fictive Osmnom ${j.format}`;
  const me = await j.person();
  await me.open(j.place.p1.link ?? "");
  await me.mapReady();
  if (!(await me.fakeOsm())) {
    j.skipped = "this site has no fake OpenStreetMap (OSM_FAUX)";
    j.shared.skipped9 = true;
    return;
  }

  j.step("first sign-in");
  await me.signInOsm(osmName);
  j.ok(await me.shows(go("connexion.pseudonym")), "a new account chooses its pseudonym");
  j.ok(await me.reads(go("connexion.title"), /Bienvenue/), "it is welcomed");
  await me.healthy("on the welcome of a new account");
  await me.shot("bienvenue");
  await me.type(go("connexion.pseudonym"), pseudonym);
  j.ok(await me.page.locator(go("connexion.private")).isChecked(), "private is chosen already");
  await me.press(go("connexion.go"));
  await me.gone(go("connexion.pseudonym"));
  const settings = async () => (await me.api("api/me/settings")).body;
  j.need(
    (await settings()).pseudonym === pseudonym && (await settings()).public === false,
    "the account is made, private",
    JSON.stringify(await settings()),
  );
  await me.healthy("signed in");

  j.step("a camera of her own");
  await me.open(`#19/${spot[1]}/${spot[0]}`);
  await me.mapReady();
  const camera = await add(me, "her first camera");
  j.shared.p9 = { pseudonym, osmName, camera };

  j.step("another visitor asks for her private profile");
  const other = await j.person({ role: "other" });
  const hidden = await profile(other, pseudonym);
  j.ok(hidden.includes(PRIVATE), "another visitor sees nothing of a private account", hidden);
  const answered = (await other.api(`api/profile?pseudonym=${pseudonym}`)).status;
  j.ok(answered === 404, "the API gives nothing of it", String(answered));
  await other.healthy("on the private profile");

  j.step("make the account public");
  if (me.phone) {
    await me.press(go("shell.menu"));
    await me.press(go("shell.menu.account"));
  } else await me.press(go("shell.account"));
  await me.press(go("compte.reglages"));
  const toPublic = me.page.locator(go("reglages.public")).filter({ hasText: "public" });
  await me.press(toPublic);
  j.ok(
    await me.until(() =>
      [...document.querySelectorAll("[data-go='reglages.public']")].some(
        (b) => b.textContent.trim() === "public" && b.getAttribute("aria-pressed") === "true",
      ),
    ),
    "the settings say « public »",
  );
  j.ok((await settings()).public === true, "and it is recorded", JSON.stringify(await settings()));
  await me.healthy("on the settings");
  await me.back(
    "from the settings",
    () => new URLSearchParams(location.search).get("compte") !== "reglages",
  );

  j.step("another visitor reads her profile");
  const shown = await profile(other, pseudonym);
  await other.see(go("profil.summary"));
  j.ok(shown.toLowerCase().includes(pseudonym), "her profile is seen, under her pseudonym");
  j.ok(
    await other.reads(go("profil.cameras"), new RegExp(camera.name)),
    "with her camera",
    await other.text(go("profil.cameras")),
  );
  // Where the camera stands is given, as « public » says first: on its plan, a pin.
  await other.see(go("compte.plan-pin"));
  const { body } = await other.api(`api/profile?pseudonym=${pseudonym}`);
  const at = body.inventory.cameras[0]?.at ?? [];
  j.ok(
    camera.at.every((n, i) => Math.abs(n - at[i]) < 1e-4),
    "the profile says where her camera stands",
    JSON.stringify(at),
  );
  // Without the numbers of its drawings (the plan's outlines), which are no coordinates.
  const markup = await other.page.locator(go("profil.page")).innerHTML();
  const whole = `${shown} ${markup.replace(/ (d|points|viewBox|transform)="[^"]*"/g, "")}`;
  const given = JSON.stringify(body);
  const leaks = [
    ["her OpenStreetMap name", /Osmnom/i],
    ["points that wait", /pending|en attente/i],
    ["the day of her add", new RegExp(new Date().toISOString().slice(0, 10))],
  ].filter(([, pattern]) => pattern.test(whole) || pattern.test(given));
  j.ok(leaks.length === 0, "nothing private is in it", leaks.map(([what]) => what).join(", "));
  await other.healthy("on the public profile");
  await other.shot("profil");
}
