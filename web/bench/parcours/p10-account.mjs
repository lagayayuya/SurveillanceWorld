// 10. The account journey 9 made: its inventory, a badge opened and closed, the levels, the
// leaderboard, the settings, the export (a file received and readable), the account deleted, and
// the sign-in after.
import { readFileSync } from "node:fs";
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the export answered empty",
  async apply(context, role) {
    if (role !== "me") return;
    await context.route("**/api/me/export", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: "{}" }),
    );
  },
};

export default async function (j) {
  if (j.shared.skipped9) {
    j.skipped = "journey 9 made no account here";
    return;
  }
  j.need(j.shared.p9, "journey 9 left its account");
  const { pseudonym, osmName, camera } = j.shared.p9;
  const me = await j.person();
  await me.open(j.place.p1.link ?? "");
  await me.mapReady();

  j.step("sign in again");
  await me.signInOsm(osmName);
  j.ok(
    await me.until(async () => (await (await fetch("/api/me")).json()).pseudonym !== undefined),
    "signed in",
  );
  j.ok(
    (await me.page.locator(go("connexion.pseudonym")).count()) === 0,
    "with no new account asked",
  );
  j.ok((await me.api("api/me")).body?.pseudonym === pseudonym, "to the same account");

  const account = async () => {
    if (me.phone) {
      await me.press(go("shell.menu"));
      await me.press(go("shell.menu.account"));
    } else await me.press(go("shell.account"));
    await me.see(go("compte.summary"));
  };
  await account();
  j.step("the inventory");
  j.ok(
    await me.reads(go("compte.inventory"), new RegExp(camera.name)),
    "her camera is in her inventory",
    await me.text(go("compte.inventory")),
  );
  await me.healthy("on the account");
  await me.shot("compte");

  j.step("a badge, opened and closed");
  await me.press(go("compte.badge"));
  await me.see(go("compte.badge-dialog"));
  await me.healthy("on the badge");
  await me.press(go("compte.close"));
  await me.gone(go("compte.badge-dialog"));
  j.ok(await me.shows(go("compte.summary"), 10_000), "the badge closes back on the account");

  j.step("the levels");
  await me.press(go("compte.tier"));
  await me.see(go("compte.droits"));
  await me.healthy("on the levels");
  await me.shot("niveaux");
  await me.back(
    "from the levels",
    () =>
      !document.querySelector("[data-go='compte.droits']") && location.search.includes("compte"),
  );

  j.step("the leaderboard");
  // From ten public accounts in it; before, nothing leads to it.
  if ((await me.api("api/classement?period=month")).status === 200) {
    await me.press(go("compte.classement"));
    await me.see(go("classement.dialog"));
    await me.healthy("on the leaderboard");
    await me.shot("classement");
    await me.press(go("classement.close"));
    await me.gone(go("classement.dialog"));
    await me.see(go("compte.summary"));
  } else
    j.ok(!(await me.shows(go("compte.classement"), 1_000)), "no leaderboard yet: no link to it");

  j.step("the settings");
  await me.press(go("compte.reglages"));
  await me.see(go("reglages.list"));
  // The leaderboard is offered to public accounts only: journey 9 leaves it public, unless it
  // stopped before.
  if ((await me.api("api/me/settings")).body.public !== true) {
    await me.press(me.page.locator(go("reglages.public")).filter({ hasText: "public" }));
    await me.until(async () => (await (await fetch("/api/me/settings")).json()).public === true);
  }
  const yes = me.page.locator(go("reglages.leaderboard")).filter({ hasText: "oui" });
  await me.press(yes);
  j.ok(
    await me.until(
      async () => (await (await fetch("/api/me/settings")).json()).leaderboard === true,
    ),
    "« au classement : oui » is recorded",
  );
  await me.healthy("on the settings");
  await me.shot("reglages");

  j.step("the export");
  const [download] = await Promise.all([
    me.page.waitForEvent("download"),
    me.press(go("reglages.export")),
  ]);
  j.ok(
    download.suggestedFilename().endsWith(".json"),
    "a file is received",
    download.suggestedFilename(),
  );
  let data = null;
  try {
    data = JSON.parse(readFileSync(await download.path(), "utf8"));
  } catch {
    data = null;
  }
  const read = JSON.stringify(data);
  j.ok(
    read.includes(pseudonym) && read.includes(camera.id),
    "readable, with her account and her camera",
    read.slice(0, 200),
  );

  j.step("delete the account");
  await me.press(go("reglages.delete"));
  await me.type(go("reglages.delete-input"), pseudonym);
  await me.healthy("about to delete");
  await me.shot("suppression");
  await me.press(go("reglages.delete-confirm"));
  j.ok(
    await me.until(() => document.body.innerText.includes("Votre compte est supprimé")),
    "it says the account is deleted, and the cameras stay",
  );
  j.ok((await me.api("api/me")).status === 401, "she is signed out");
  await me.healthy("after deleting");
  await me.shot("supprime");

  j.step("what stays for others");
  const other = await j.person({ role: "other" });
  j.ok(
    (await other.api(`api/profile?pseudonym=${pseudonym}`)).status === 404,
    "the profile is gone",
  );
  await other.open(`#19/${camera.at[1]}/${camera.at[0]}`);
  await other.mapReady();
  await other.tapCamera(camera.id);
  await other.press(go("fiche.tab-history"));
  await other.see(go("fiche.history"));
  const history = await other.text(go("fiche.history"));
  j.ok(!history.includes(pseudonym), "her camera stays, without her pseudonym", history);
  await other.healthy("on her camera");

  j.step("the sign-in after");
  const again = await j.person();
  await again.open(j.place.p1.link ?? "");
  await again.mapReady();
  await again.signInOsm(osmName);
  j.ok(
    await again.shows(go("connexion.pseudonym")),
    "signing in again makes a new account, asked for a pseudonym",
  );
  await again.healthy("after the account deleted");
}
