// 17. A commune kept, and three cameras added without network, each sent once whatever becomes of
// the send: the browser closed before the answer, two tabs open, the answer lost. Then nothing of
// the account is left on the device, nor anything of the commune. The network is really cut
// (offline-kit.mjs front), the browser closed and opened again on the same profile, as a phone does.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { front } from "../offline-kit.mjs";
import { launchOptions } from "../ui.mjs";
import { FORMATS, go } from "./toolbox.mjs";

export const fault = {
  what: "a waiting add forgotten when its answer is lost",
  async apply(context, role) {
    if (role !== "me") return;
    // The outbox emptied at each page: what waits is lost with it.
    await context.addInitScript(() => indexedDB.deleteDatabase("participation"));
  },
};

/** « + ajouter » where the map stands, a shape said, sent without network. */
async function add(me, what) {
  me.j.step(`${what}: « + ajouter »`);
  await me.until(() => {
    const b = document.querySelector("#fab-add");
    return b && !b.hidden && b.getAttribute("aria-disabled") !== "true";
  });
  await me.press("#fab-add");
  await me.see(go("ajouter.place"));
  await me.atRest();
  await me.press(go("modifier.map-ok"));
  await me.see(go("ajouter.lines"));
  await me.press(`${go("ajouter.line")}[data-line='shape'] ${go("ajouter.edit")}`);
  await me.press(`${go("modifier.choice")}[data-field='shape'][data-answer='bullet']`);
  me.j.ok(
    await me.reads(go("ajouter.foot-points"), /\+\s*\d/, 30_000),
    `${what}: the points it is worth are said without network`,
    await me.text(go("ajouter.foot-count")),
  );
  const name = await me.text(go("ajouter.name"));
  await me.press(go("ajouter.send"));
  me.j.need(
    await me.until(() =>
      new URLSearchParams(window.__go?.search() ?? location.search).get("cam")?.startsWith("c"),
    ),
    `${what}: its sheet opens`,
    me.page.url(),
  );
  await me.healthy(what);
  return { id: me.query("cam"), name };
}

const BAR = go("shell.offline-bar");

export default async function (j) {
  const { city, spots } = j.place.p17;
  const profile = mkdtempSync(join(tmpdir(), "parcours-"));
  const net = await front(j.app);
  const engine = FORMATS[j.format].engine;
  /** Her browser, opened where she left it. */
  const open = async (who = null) => {
    const options = { ...launchOptions(engine), ...j.options(), headless: true };
    const context = await { chromium, webkit }[engine].launchPersistentContext(profile, options);
    return j.welcome(context, { who, app: `${net.url}/` });
  };
  const leave = async (person) => {
    j.people.splice(j.people.indexOf(person), 1);
    await person.context.close();
  };
  const at = ([lon, lat]) => `#18/${lat}/${lon}`;
  /** The rows of the database about each camera, by the account's own export. */
  const rows = async (person, ids) => {
    const { body } = await person.api("api/me/export");
    return ids.map(
      (id) => body.contributions.filter((c) => c.kind === "add" && c.camera === id).length,
    );
  };
  try {
    let me = await open(j.place.accounts(j.format).p17);

    j.step(`keep ${city.name}`);
    await me.open(`?insee=${city.insee}`);
    const button = go("commune.keep-button");
    j.ok(
      await me.reads(button, /^garder hors ligne · [\d,]+ Mo$/),
      "its weight is said before",
      await me.text(button),
    );
    await me.press(button);
    j.need(
      await me.reads(button, /^retirer$/),
      "the commune is kept",
      await me.text(go("commune.keep")),
    );
    await me.healthy("the commune kept");
    await me.shot("gardee");

    j.step("the network cut, the browser opened again");
    await leave(me);
    await net.cut();
    me = await open();
    await me.open(at(spots[0]));
    await me.mapReady();
    j.ok(await me.reads(BAR, /hors ligne/), "« hors ligne » is said", await me.text(BAR));
    const added = [await add(me, "the first, without network")];
    j.ok(
      await me.reads(go("shell.panel"), /envoi au retour du réseau|pas encore envoyé/i),
      "its sheet says that it waits",
      await me.text(go("shell.panel")),
    );
    j.ok(
      await me.reads(BAR, /1 en attente/),
      "one camera waits, said once whatever was said of it",
      await me.text(BAR),
    );
    await me.shot("en-attente");
    await me.open(at(spots[1]));
    await me.mapReady();
    added.push(await add(me, "the second, without network"));
    await me.open("?horsligne");
    j.ok(
      await me.until(
        () => document.querySelectorAll("[data-go='horsligne.waiting-row']").length === 2,
      ),
      "both are on the « hors ligne » page, one row a camera",
      await me.text(go("horsligne.waiting")),
    );
    await me.healthy("on the « hors ligne » page");
    await me.shot("page");
    await me.press(go("horsligne.mine"));
    j.ok(
      await me.until(() => document.querySelectorAll("#mine [data-withdraw]").length >= 2),
      "« vos contributions » opens from there, each can still be withdrawn",
      await me.text("#mine"),
    );
    await me.page.keyboard.press("Escape");
    j.ok(net.sent.length === 0, "nothing had left");

    j.step("the network back, the browser closed before the answer");
    await leave(me);
    await net.back();
    net.hold = 1;
    me = await open();
    await me.open();
    const received = async () => {
      const until = Date.now() + me.patience;
      while (!net.sent.length && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    };
    await received();
    j.ok(net.sent[0]?.status === 200, "the first was received", JSON.stringify(net.sent));
    await leave(me);

    j.step("opened again, in two tabs");
    me = await open();
    const other = await me.context.newPage();
    await Promise.all([me.open(at(spots[0])), other.goto(`${net.url}/${at(spots[1])}`)]);
    const empty = () =>
      new Promise((done) => {
        const q = indexedDB.open("participation", 1);
        q.onsuccess = () => {
          const names = q.result.objectStoreNames;
          if (!names.contains("outbox")) return done(false);
          const n = q.result.transaction("outbox").objectStore("outbox").count();
          n.onsuccess = () => {
            q.result.close();
            done(n.result === 0);
          };
        };
      });
    j.ok(await me.until(empty), "nothing waits any more");
    await other.close();
    const again = net.sent.filter((s) => s.uuid === net.sent[0].uuid);
    j.ok(again.length > 1, "the first was sent again: its answer had never come");
    const ids = added.map((a) => a.id);
    j.ok(
      (await rows(me, ids)).join() === "1,1",
      "each is in the database once",
      JSON.stringify([
        await rows(me, ids),
        net.sent,
        await me.page.evaluate(() => localStorage.getItem("go-refusals")),
      ]),
    );

    j.step("the answer lost on the way back");
    await net.cut();
    await me.open(at(spots[2]));
    await me.mapReady();
    added.push(await add(me, "the third, without network"));
    net.lose = 2;
    await net.back();
    await me.page.evaluate(() => window.dispatchEvent(new Event("online")));
    j.ok(await me.until(empty), "nothing waits any more, two answers lost");
    j.ok(net.lose === 0 && net.sent.length >= 5, "they were", JSON.stringify(net.sent));
    ids.push(added[2].id);
    j.ok(
      (await rows(me, ids)).join() === "1,1,1",
      "it is in the database once",
      JSON.stringify(await rows(me, ids)),
    );
    if (j.env.harness) {
      // The database itself, not what the API says of it.
      const uuids = [...new Set(net.sent.map((s) => s.uuid))];
      const list = uuids.map((u) => `'${u}'`).join();
      const said = String(
        j.env.harness.sql(
          `SELECT count(*) || '/' || count(DISTINCT uuid) FROM contributions WHERE uuid IN (${list});`,
        ),
      );
      j.ok(
        said.includes(`${uuids.length}/${uuids.length}`),
        "as many rows as contributions",
        said.replace(/\s+/g, " "),
      );
    }

    j.step("another visitor sees them");
    const visitor = await j.person({ role: "other" });
    await visitor.open(`?cam=${ids[0]}`);
    j.ok(
      await visitor.reads(go("fiche.name"), new RegExp(added[0].name)),
      "the first, added without network, opens for anyone",
      await visitor.text(go("fiche.name")),
    );

    j.step("signed out");
    const mine = j.place.accounts(j.format).p17;
    // The test site's names are three letters, which any word may hold: there, as an answer of the
    // API would hold them, a whole value.
    const inKept = j.place.region === "ci" ? mine : JSON.stringify(mine);
    const traces = () =>
      me.page.evaluate(
        async ([name, kept]) => {
          const found = [];
          for (const [k, v] of Object.entries(localStorage)) if (v.includes(name)) found.push(k);
          for (const cache of await caches.keys())
            for (const q of await (await caches.open(cache)).keys()) {
              const r = await (await caches.open(cache)).match(q);
              const body = r.headers.has("x-serre")
                ? r.body.pipeThrough(new DecompressionStream("gzip"))
                : r.body;
              if ((await new Response(body).text()).includes(kept)) found.push(q.url);
            }
          return found.join();
        },
        [mine, inKept],
      );
    await me.open("?compte=reglages");
    await me.see(go("reglages.signout"));
    j.ok(
      (await traces()) === "lacarte.compte",
      "signed in, her pseudonym alone is beside the commune",
      await traces(),
    );
    await me.press(go("reglages.signout"));
    j.ok(await me.until(async () => (await fetch("/api/me")).status === 401), "she is signed out");
    j.ok(
      await me.until(() => localStorage.getItem("lacarte.compte") === null),
      "nothing of the account is left on the device",
      await traces(),
    );
    j.ok((await traces()) === "", "nor in what is kept", await traces());
    if (j.place.region === "ci") {
      j.step("signed in again, the account deleted");
      await me.signIn(mine);
      await me.until(() => localStorage.getItem("lacarte.compte") !== null);
      await me.open("?compte=reglages");
      await me.press(go("reglages.delete"));
      await me.type(go("reglages.delete-input"), "bench-password-not-a-secret");
      await me.press(go("reglages.delete-confirm"));
      j.ok(
        await me.until(() => document.body.innerText.includes("Votre compte est supprimé")),
        "the account is deleted",
      );
      j.ok(
        await me.until(() => localStorage.getItem("lacarte.compte") === null),
        "nothing of it is left on the device",
        await traces(),
      );
      j.ok((await traces()) === "", "nor in what is kept, after", await traces());
    }

    j.step("« retirer »");
    await me.open("?horsligne");
    await me.press(go("horsligne.remove"));
    j.ok(
      await me.until(
        async () =>
          (await caches.keys()).length === 0 &&
          (await navigator.serviceWorker.getRegistrations()).length === 0,
      ),
      "nothing of the commune nor of the program is left",
    );
    await me.healthy("nothing kept any more");
  } finally {
    if (j.failures.length && !j.env.fault) await j.leaveShots();
    await j.close();
    await net.cut();
    rmSync(profile, { recursive: true, force: true });
  }
}
