// 16. The team (/revue, an administrator) deletes a camera of OpenStreetMap from the change someone
// just made on it, in one click and no question. Another visitor no longer sees it, a link to it
// says so, and what the author was writing on it is refused and kept. « remettre la caméra » gives
// it back as it was: the same sheet, and the author's points where they were.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the way back swallowed: the team is told the camera is back and it stays deleted",
  async apply(context, role) {
    if (role !== "team") return;
    await context.route("**/api/review/suivi/reverse", (route) => {
      const { seqs } = route.request().postDataJSON();
      return route.fulfill({ json: { reversed: seqs.length, skipped: 0 } });
    });
  },
};

const pencil = (info) => `${go("fiche.line")}[data-line='${info}'] ${go("fiche.edit")}`;
const choice = (field) =>
  `${go("modifier.choice")}[data-field='${field}']:not([data-answer='unknown'])`;

export default async function (j) {
  const { change } = j.place.p16;
  const names = j.place.accounts(j.format);
  const me = await j.person({ who: names.p16 });
  const sheet = async () => (await me.api(`api/camera?camera=${change.id}`)).body;
  const points = async () => {
    const { points } = (await me.api("api/me/dashboard")).body;
    return points.total + points.pending;
  };

  j.step("the author changes the height");
  await me.openCamera(change.id, change.at);
  await me.press(pencil("height"));
  await me.press(choice("mount"));
  await me.press(go("modifier.send"));
  j.need(await me.lit(go("fiche.sent-total"), 30_000), "the change is sent");
  const [was, had] = [JSON.stringify(await sheet()), await points()];

  j.step("and begins another");
  await me.openCamera(change.id, change.at);
  const shape = (await sheet()).lines.shape.value;
  await me.press(pencil("shape"));
  await me.press(
    `${go("modifier.choice")}[data-field='shape'][data-answer='${shape === "dome" ? "bullet" : "dome"}']`,
  );

  j.step("the team deletes the camera");
  const team = await j.person({ role: "team" });
  await team.signInTeam(names.team);
  await team.press(go("suivi.tab.changes"));
  const line = `.rw[data-row*=':${change.id}:']`;
  j.need(await team.shows(line), "« changements » has the author's change");
  await team.press(line);
  await team.press("[data-arm='delete-camera']");
  j.ok(
    await team.reads(go("suivi.say"), /caméra supprimée/),
    "deleted in one click, and said",
    await team.text(go("suivi.say")),
  );
  j.ok(await team.shows("[data-arm='put-back']"), "« remettre la caméra » stands in its place");
  await team.healthy("on the deleted camera's sheet");
  await team.shot("supprimee");

  j.step("another visitor");
  const other = await j.person({ role: "other" });
  await other.open(`#18/${change.at[1]}/${change.at[0]}`);
  await other.mapReady();
  await other.atRest();
  const left = await other.drawnWhen(change.id, (at) => at === null);
  j.ok(left === null, "the camera is off another visitor's map", JSON.stringify(left));
  await other.open(`?cam=${change.id}`);
  j.ok(
    await other.reads(go("fiche.gone"), /n’est plus sur la carte/),
    "a link to it says so, in a sentence",
    await other.text(go("fiche.gone")),
  );
  await other.healthy("on the link of a deleted camera");

  j.step("the author sends what was begun");
  await me.press(go("modifier.send"));
  j.ok(
    await me.until(() => /n’est plus sur la carte/.test(document.body.innerText)),
    "refused, and told why",
  );
  await me.healthy("refused");
  await me.shot("refusee");

  j.step("the team puts it back");
  await team.press("[data-arm='put-back']");
  await team.reads(go("suivi.say"), /revenue sur la carte/);
  const now = await sheet();
  j.ok(JSON.stringify(now) === was, "its sheet is the one it had, to the letter", now?.error);
  const total = await points();
  j.ok(total === had, "the author's points are where they were", `${total}, was ${had}`);
  await other.open(`#18/${change.at[1]}/${change.at[0]}`);
  await other.mapReady();
  j.ok(
    (await other.drawnWhen(change.id, (at) => at !== null)) !== null,
    "another visitor sees it again",
  );
  await team.healthy("after the way back");
}
