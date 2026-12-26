// 14. The team (/revue, an administrator) and two mistakes of one account: of the two answers it
// gave on a camera, one is undone and the other stays; the camera it added twice, 2 m apart,
// becomes one, with the answer only the other had. Another visitor's map follows. The merge is
// then undone from « changements »: both are back, each with its own answers.
import { go } from "./toolbox.mjs";

export const fault = {
  what: "the merge swallowed: the team is told it is done and both cameras stay",
  async apply(context, role) {
    if (role !== "team") return;
    await context.route("**/api/review/suivi/merge", (route) => {
      const { keep, drop } = route.request().postDataJSON();
      return route.fulfill({ json: { camera: keep, merged: drop, undone: 0, seqs: [] } });
    });
  },
};

const pencil = (info) => `${go("fiche.line")}[data-line='${info}'] ${go("fiche.edit")}`;
const lines = async (person, id) => {
  const { status, body } = await person.api(`api/camera?camera=${id}`);
  return status === 200 ? body.lines : null;
};
/** « confirmer », then what the page says it did. */
async function confirm(team) {
  const asked = await team.text(`${go("suivi.confirm")} p`);
  await team.press(go("suivi.confirm.yes"));
  await team.reads(go("suivi.say"), /^(?!.*en cours…$).*\S/);
  return asked;
}

export default async function (j) {
  const { change, spot } = j.place.p14;
  const names = j.place.accounts(j.format);
  const me = await j.person({ who: names.p14 });

  j.step("the author answers a camera's shape and height");
  const before = await lines(me, change.id);
  const shape = before.shape.value === "dome" ? "bullet" : "dome";
  await me.openCamera(change.id, change.at);
  await me.press(pencil("shape"));
  await me.press(`${go("modifier.choice")}[data-field='shape'][data-answer='${shape}']`);
  await me.press(pencil("height"));
  await me.press(`${go("modifier.choice")}[data-field='mount']:not([data-answer='unknown'])`);
  await me.press(go("modifier.send"));
  j.need(await me.lit(go("fiche.sent-total"), 30_000), "both answers are sent");
  const sent = await lines(me, change.id);
  j.need(
    sent.shape.value !== before.shape.value && sent.height.status === "surveyed",
    "and published",
    JSON.stringify([sent.shape, sent.height]),
  );

  // Adding is another journey's (7): here it is only what the team finds.
  j.step("and has added one camera twice, 2 m apart");
  const { body: meta } = await me.api("tiles/meta.json");
  const day = new Date().toISOString().slice(0, 10);
  const send = async (body) => {
    const uuid = crypto.randomUUID();
    const r = await me.context.request.post(`${j.app}api/contributions`, {
      headers: { origin: new URL(j.app).origin },
      data: { uuid, build_id: meta.build_id, day, ...body },
    });
    j.need(r.ok(), `sent: ${body.kind}`, String(r.status()));
    return `c${uuid.replaceAll("-", "").slice(0, 12)}`;
  };
  const add = (north) =>
    send({
      kind: "add",
      lon: spot[0],
      lat: spot[1] + north / 111_320,
      placement: "facade",
      on_site: true,
    });
  const [kept, twin] = [await add(0), await add(2)];
  await send({ kind: "shape", camera: kept, answer: "dome" });
  await send({ kind: "height", camera: twin, answer: "first" });

  j.step("the team undoes one answer of the two");
  const team = await j.person({ role: "team" });
  await team.signInTeam(names.team);
  await team.press(go("suivi.tab.changes"));
  const row = `.rw[data-row*=':${change.id}:']`;
  j.need(await team.shows(row), "« changements » has the camera's line");
  await team.press(row);
  const undo = team.page.locator(".cmp tbody tr").filter({ hasText: "forme" }).locator(".u");
  j.need(await team.shows(undo), "its sheet undoes one information at a time");
  await team.healthy("on the change's sheet");
  await team.shot("changement");
  await team.press(undo);
  const asked = await confirm(team);
  j.ok(/annulée/.test(asked ?? ""), "it says what it will do first", asked);
  const now = await lines(me, change.id);
  j.ok(
    now.shape.value === before.shape.value && now.height.value === sent.height.value,
    "the shape is what it was, the height stays",
    JSON.stringify([now.shape, now.height]),
  );

  j.step("the team makes one camera of the two");
  if (team.phone) await team.press(go("suivi.back"));
  await team.press(go("suivi.tab.watch"));
  const pair = `.rw[data-row*='${kept}'][data-type='duplicate']`;
  j.need(await team.shows(pair), "the pair is in « à trancher »");
  await team.press(pair);
  // Which is A is the page's affair: the button that keeps the first one's camera is read.
  const name = (await me.api(`api/camera?camera=${kept}`)).body.name;
  await team.see("[data-arm^='keep-']");
  const heads = await team.page.locator(".cmp thead th").allTextContents();
  const letter = heads.findIndex((t) => t.includes(name)) === 1 ? "a" : "b";
  const button = team.page.locator(`[data-arm^='keep-${letter}']`);
  const says = (await button.textContent()).replace(/\s+/g, " ");
  j.ok(/hauteur de/.test(says), "the button says what is taken from the other", says);
  await team.healthy("on the duplicate");
  await team.shot("doublon");
  await team.press(button);
  const warned = await confirm(team);
  j.ok(/quittera la carte/.test(warned ?? ""), "it says which one goes", warned);
  j.ok(await team.shows(go("suivi.say")), "and that it is done");
  j.ok((await lines(me, twin)) === null, "the second camera is gone");
  const whole = await lines(me, kept);
  j.ok(
    whole.shape.value === "dome" && whole.height.status === "surveyed",
    "the first has both answers",
    JSON.stringify([whole.shape, whole.height]),
  );
  const other = await j.person({ role: "other" });
  await other.openCamera(kept, spot);
  j.ok((await other.drawnWhen(twin, (at) => at === null)) === null, "another visitor sees one");
  await other.shot("une-seule");

  j.step("and undoes it from « changements »");
  if (team.phone && (await team.page.locator(".two.open").count()))
    await team.press(go("suivi.back"));
  await team.press(go("suivi.tab.changes"));
  await team.see(go("suivi.filter.quoi"));
  await team.page.locator(go("suivi.filter.quoi")).selectOption("team");
  const gesture = team.page.locator(".rw[data-type='team']").filter({ hasText: "fusion" });
  await team.press(gesture.first());
  await team.press("[data-arm='reverse']");
  await confirm(team);
  const [one, two] = [await lines(me, kept), await lines(me, twin)];
  j.ok(
    two?.height.status === "surveyed" && one?.height.status !== "surveyed",
    "both are back, each with its own answers",
    JSON.stringify([one?.height, two?.height]),
  );
  await team.healthy("after the merge is undone");
  await me.back("from the camera's sheet", () => window.__map !== undefined);
}
