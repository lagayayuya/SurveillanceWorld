// Participation: « ＋ Ajouter » (the map's button; the add itself is the new screens',
// go/ajouter/), the proposals on the map and in a pending add's sheet (confirm / dispute for
// other accounts, validate / reject for the review account), the send queue and its discreet
// counter, and the "Vos contributions" page. Nothing is sent to OpenStreetMap.
import type { Map as MlMap } from "maplibre-gl";
import { loadSession, type Me, onSession, pseudonym } from "../account/session";
import { debugEvent } from "../debug";
import { refreshLive } from "../go/livelayers";
import { addUnderWay, takeUpAdd } from "../go/modifier/takeup.ts";
import { hitOnce } from "../hit";
import { formatMonth, t, tp } from "../i18n";
import { DETAIL_MIN } from "../layers";
import { ApiError, takeBack } from "./api";
import type { CompleteTarget, Rules } from "./camera";
import { twoStep } from "./decide";
import { type MineView, openMine } from "./mine";
import { onSite } from "./onsite";
import { type Proposal, ProposalsLayer, proposalsOf } from "./proposals";
import type { Questions } from "./questions";
import { cameraOf, type Item, Queue, today } from "./queue";
import { answerWords, type Said } from "./words.ts";

export type ParticipationMeta = {
  build_id: string;
  participation: Rules & { questions?: Questions };
};
/** `check`: position or direction to check on site. */
export type SheetCamera = CompleteTarget & { label: string; check?: boolean };

export class Participation {
  readonly queue: Queue;
  private addButton: HTMLButtonElement;
  private proposals: ProposalsLayer;
  /** A pending add's proposal opened from a link or the review (not in the view's list). */
  private opened: Proposal | null = null;
  private counter: HTMLButtonElement;
  private me: Me | null = null;
  /** No session, said by the API (account/session.ts): a login is asked where a
   * contribution would start. */
  private visitor = false;
  /** « Vos contributions », open or not any more: it follows the queue. */
  private mine: MineView | null = null;
  /** The pending add whose sheet shows its proposal, and the box it goes in. */
  private shown: { cam: SheetCamera; box: HTMLElement } | null = null;

  constructor(
    private map: MlMap,
    private meta: ParticipationMeta,
    private hooks: {
      est: () => number;
      /** Close the sheet (before the add; a withdrawn add's sheet). */
      closeSheet: () => void;
      /** A camera's sheet by id: the map's, or a pending add's. */
      open: (id: string) => void;
      /** The login form in the sheet, then `then` once signed in; `back` is its
       * « ← Retour ». None when contributions are closed. */
      login?: (then: () => void, back?: () => void) => void;
      /** Nobody's sends wait: the window that publishes them (go/connexion/), `camera`'s or all. */
      publish?: (camera: string | null) => void;
      /** « ＋ Ajouter »: the new screens' add (go/ajouter/), at the street zoom. */
      startAdd: () => void;
    },
  ) {
    this.counter = document.createElement("button");
    this.counter.id = "queue-count";
    this.counter.hidden = true;
    this.counter.addEventListener("click", () => {
      // A refused send not opened yet: its camera's sheet says why, and takes it up again.
      const refused = this.queue.unseenRefusal();
      if (refused) {
        this.queue.seeRefusal(refused);
        hooks.open(refused);
        return;
      }
      // A visitor's: the window that publishes them, their one camera behind it.
      const mine = this.unpublished();
      if (mine.length && hooks.publish) {
        const cameras = new Set(mine.map(cameraOf));
        hooks.publish(cameras.size === 1 ? ([...cameras][0] ?? null) : null);
        return;
      }
      // Punk: sends waiting for a login lead to it; they leave once signed in.
      if (this.queue.needsLogin && this.queue.items.length && hooks.login) {
        hooks.login(() => this.queue.resume());
        return;
      }
      this.openMine();
    });
    // In the shell's column of buttons (#fabs, beside « ＋ Ajouter »): drawn as its buttons are
    // (go/shell.css .madd).
    const fabs = document.getElementById("fabs");
    (fabs ?? document.body).append(this.counter);
    // A page (the account's) makes the map's buttons inert with the map; the counter stands in
    // the bar there (mine.css) and stays usable. Under a dialog everything is inert.
    if (fabs) {
      const usable = () => {
        if (fabs.inert && document.querySelector(".go-shell[data-host='page']")) fabs.inert = false;
      };
      new MutationObserver(usable).observe(fabs, { attributes: true, attributeFilter: ["inert"] });
      usable(); // a page's own address: open before the map
    }
    let waiting = 0;
    let asked = false;
    let drawing = false;
    this.queue = new Queue(
      (q) => {
        // A send answered 401 while the page thought it signed in: the session expired;
        // asked again, the page acts signed out (and a login sends what waits).
        if (q.needsLogin && this.me && !asked) {
          asked = true;
          void loadSession();
        }
        if (!q.needsLogin) asked = false;
        this.renderCounter();
        this.mine?.changed();
        if (!drawing && q.items.some((i) => ["move", "add"].includes(i.body.kind))) {
          drawing = true;
          // By the editor's module, in the page since its start: a file of its own was asked for
          // once a send waited, the network gone (and Chromium never asks again for one it missed).
          void import("../go/modifier/modifier.ts")
            .then((m) =>
              m.keepWaiting(map, q, meta.participation.questions?.shape_kinds ?? {}, hooks.open),
            )
            .catch(() => {
              drawing = false;
            });
        }
        // Something left the phone: the API now holds it, with the others' contributions.
        if (q.items.length < waiting) {
          void this.proposals?.refresh();
          void refreshLive(); // published on receipt: on the map at once (go/livelayers.ts)
        } else this.proposals?.draw();
        waiting = q.items.length;
      },
      () => this.renderCounter(),
      () => void loadSession(),
    );
    this.proposals = new ProposalsLayer(
      map,
      this.queue,
      meta.participation.proposals_min_zoom ?? 13,
      hooks.est,
      (id) => this.cameraAt(id),
      () => this.renderProposal(),
    );
    void this.proposals.refresh();
    this.addButton = document.createElement("button");
    this.addButton.id = "fab-add";
    this.addButton.className = "fab";
    this.addButton.hidden = true;
    document.getElementById("fabs")?.prepend(this.addButton);
    // "＋ Ajouter", short: a long pill reached over the map's middle and hid the followed
    // dot. Below the street level it stays greyed (aria-disabled, so a tap still comes) and a tap
    // says "Zoomez pour ajouter" for a few seconds.
    // DECISIONS 2026-10-09: active as soon as the stickers show (the street level); from below
    // min_zoom the add brings the map closer itself, in its one movement (go/modifier/carte.ts).
    const activeFrom = DETAIL_MIN;
    const label = () => {
      const near = map.getZoom() >= activeFrom;
      this.addButton.setAttribute("aria-disabled", String(!near));
      this.addButton.setAttribute("aria-label", t(near ? "fab.add.aria" : "fab.add_zoom"));
      // Zoomed out, the button says why it is off (V-Accueil: « zoomez pour ajouter », dashed).
      this.addButton.textContent = t(near ? "fab.add" : "fab.add_zoom");
    };
    map.on("zoom", label);
    label();
    const offered = meta.participation.add !== undefined;
    this.addButton.addEventListener("click", () => {
      if (!offered) return;
      // Counted when it says « + ajouter » (zoomed out, it says to zoom).
      if (map.getZoom() >= activeFrom) hitOnce("add");
      // Zoomed out: the button already says « zoomez pour ajouter »; nothing opens.
      if (map.getZoom() < activeFrom) return;
      hooks.startAdd();
    });
    // Who is signed in (account/session.ts, asked by main.ts at start). Anyone may add a camera,
    // without network too: signed out, the send waits on the device for somebody to publish it
    // (queue.ts). A login sends what waited for it.
    onSession((s) => {
      const was = this.me;
      this.me = s.state === "signed" ? s.me : null;
      this.visitor = s.state === "visitor";
      if (s.state === "unknown") debugEvent("me: unavailable (offline?)");
      this.addButton.hidden = !offered || (this.visitor && !hooks.login);
      // Signed in now (a login): what waited for it leaves. Asked again while signed in
      // (after a 401), nothing more: the same 401 would come back.
      // On a shared phone, each account's sends wait for that account (queue.ts owner).
      const owner = this.me ? pseudonym(this.me).toLowerCase() : null;
      if (owner !== this.queue.owner || this.visitor !== this.queue.nobody) {
        this.queue.owner = owner;
        this.queue.nobody = this.visitor;
        void this.queue.refresh().then(() => {
          if (!this.queue.needsLogin) void this.queue.flush("account");
        });
      }
      if (this.me && !was) this.queue.resume();
      this.renderCounter();
      this.renderProposal();
    });
  }

  /** A pending add's proposal, by its camera id: from the view's list, else the API. */
  async pending(id: string): Promise<Proposal | null> {
    const known = this.proposals.forCamera(id).find((p) => p.k === "add");
    if (known) return known;
    try {
      return (await proposalsOf(id)).find((p) => p.k === "add") ?? null;
    } catch {
      return null;
    }
  }

  /** The sheet of an add no build has applied yet: its proposal block alone. */
  pendingActions(p: Proposal): HTMLElement {
    const box = document.createElement("div");
    box.className = "participate";
    this.opened = p;
    const cam = { id: p.c, fid: -1, lngLat: p.at, mg: "", k: p.ck, kc: 0, d: -1, o: "unk" };
    this.shown = { cam: { ...cam, label: "" }, box };
    this.renderProposal();
    return box;
  }

  /** No participation at all: signed out without a way to sign in. */
  get hidden(): boolean {
    return this.visitor && !this.hooks.login;
  }

  /** Signed out in punk: the login takes the hand, `then` once signed in, `back` its
   * « ← Retour » (true); else nothing to do (false). */
  private loginFirst(then: () => void, back?: () => void): boolean {
    if (!this.visitor || !this.hooks.login) return false;
    this.hooks.login(then, back);
    return true;
  }

  /** What waits for somebody to say it is theirs. */
  private unpublished(): Item[] {
    return this.queue.items.filter((i) => this.queue.unclaimed(i));
  }

  /** The queue's counter: what waits on the phone, a send refused and not opened yet, else the
   * adds refused and kept (« vos contributions » holds them); in punk, sends the API refused for
   * want of a session say they wait for a login (a tap leads to it). */
  private renderCounter(): void {
    const n = this.queue.items.length;
    const refused = this.queue.unseenRefusal() !== null;
    const kept = this.queue.refusedAdds().length;
    this.counter.hidden = !refused && n === 0 && kept === 0;
    // By camera: a camera added with its shape is one thing to publish.
    const unpublished = this.hooks.publish
      ? new Set(this.unpublished().map((i) => cameraOf(i) ?? i.uuid)).size
      : 0;
    const relogin =
      !unpublished && this.queue.needsLogin && this.hooks.login !== undefined && n > 0;
    this.counter.classList.toggle("relogin", (relogin || unpublished > 0) && !refused);
    // Hidden, it says nothing.
    this.counter.textContent = this.counter.hidden
      ? ""
      : refused
        ? t("part.batch_refused")
        : unpublished
          ? t("account.queue.publish", { n: unpublished })
          : relogin
            ? t("account.queue.relogin", { n })
            : n === 0
              ? t("part.refused_kept", { n: kept })
              : t(this.queue.limited ? "part.pending_limited" : "part.pending_count", { n });
    // In the bar (mine.css), where a sentence does not fit: its short word.
    if (refused) this.counter.dataset.bar = t("part.batch_refused.bar");
    else if (unpublished) this.counter.dataset.bar = t("go.publier.publish");
    else if (relogin) this.counter.dataset.bar = t("account.queue.relogin.bar");
    else if (this.queue.limited && n) this.counter.dataset.bar = t("part.pending_limited.bar");
    else delete this.counter.dataset.bar;
    this.counter.setAttribute("aria-label", this.counter.textContent);
    if (refused) this.counter.setAttribute("aria-live", "polite");
    else this.counter.removeAttribute("aria-live");
  }

  /** « vos contributions »: what waits on the device, and each send's « retirer ». */
  openMine(): void {
    this.mine = openMine(
      this.queue,
      (u, b) => this.withdraw(u, b),
      this.meta.participation,
      this.shapeKinds,
      (camera) => this.takeUp(camera),
      () => addUnderWay(this.me ? pseudonym(this.me) : ""),
    );
  }

  /** « reprendre » from « vos contributions »: the map on the place, « + ajouter » as it was. */
  private takeUp(camera: string): void {
    const refusal = this.queue.refusal(camera);
    if (!refusal) return;
    const at = takeUpAdd(this.me ? pseudonym(this.me) : "", refusal.items);
    if (!at) return;
    this.queue.forgetRefusal(camera);
    this.map.jumpTo({ center: at, zoom: Math.max(this.map.getZoom(), 19), bearing: 0 });
    this.hooks.startAdd();
  }

  /** Queue state for ?debug=1. */
  debugState(): string {
    return `${this.queue.items.length} waiting, ${this.queue.dropped} dropped`;
  }

  private cameraAt(id: string): [number, number] | null {
    const f = this.map
      .querySourceFeatures("detail", { sourceLayer: "cameras" })
      .find((c) => c.properties.id === id);
    return f ? ((f.geometry as GeoJSON.Point).coordinates as [number, number]) : null;
  }

  /** The sheet opened on a camera (null: closed, or another kind of sheet). */
  select(camera: string | null): void {
    if (camera === null) this.shown = null;
    if (camera !== this.opened?.c) this.opened = null;
    void this.proposals.select(camera);
  }

  /** The proposal block of the open sheet, rendered again when the data changes. */
  private renderProposal(): void {
    if (!this.shown) return;
    const { cam, box } = this.shown;
    let block = box.querySelector<HTMLElement>(".part-proposal");
    if (!block) {
      block = document.createElement("div");
      block.className = "part-proposal";
      box.prepend(block);
    }
    let list = this.proposals.forCamera(cam.id);
    if (!list.length && this.opened?.c === cam.id) list = [this.opened];
    // Rebuilt only when what it says changes: a refresh after every map move would
    // otherwise replace its buttons under the finger (seen in CI's WebKit run). An add's
    // answers, read after the rest (ProposalsLayer select), change their list alone.
    const first = list[0] ? { ...list[0], ans: undefined } : null;
    const said = JSON.stringify([first, list.length, this.me?.reviewer ?? null, this.visitor]);
    if (block.dataset.said === said) {
      showAnswers(block, list[0], this.shapeKinds);
      return;
    }
    block.dataset.said = said;
    block.hidden = list.length === 0;
    block.replaceChildren();
    if (!list.length) return;
    const p = list[0];
    const line = document.createElement("p");
    line.className = "proposal-line";
    // Dated by its month, as the map dates contributions (DECISIONS 2026-09-30, « Dates of
    // contributions on the map are months… »): the API gives no day to the public.
    const month = formatMonth(p.month);
    const what =
      p.k === "move"
        ? t("prop.moved_month", { m: Math.round((p.mv ?? 0) * 10) / 10, month })
        : t("prop.not_found_month", { month });
    // An add: its sheet's title says the status; the box says when, "sur place" only when
    // it was (rules: on_site). One an OSM camera was mapped beside (the review account
    // only): its own words.
    line.textContent =
      p.s === "conflict"
        ? t("prop.add_duplicate")
        : p.k === "add"
          ? t(p.os ? "prop.added_on_site_month" : "prop.added_month", { month })
          : `${tp(`prop.status.${p.s}`)} ${what}`;
    block.append(line);
    showAnswers(block, p, this.shapeKinds);
    if (p.s === "conflict") {
      const link = document.createElement("a");
      link.href = "/revue?status=conflict&kind=add";
      link.textContent = t("sheet.review_conflict.link");
      block.append(link);
    }
    if (p.n > 0 || p.d > 0) {
      const counts = document.createElement("p");
      counts.className = "proposal-counts";
      counts.textContent = [
        p.n > 0 ? t("prop.agreed", { n: p.n }) : "",
        p.d > 0 ? t("prop.disputed", { n: p.d }) : "",
      ]
        .filter(Boolean)
        .join(" · ");
      block.append(counts);
    }
    if (list.length > 1) {
      const more = document.createElement("p");
      more.className = "proposal-counts";
      more.textContent = t("prop.more", { n: list.length - 1 });
      block.append(more);
    }
    const row = document.createElement("div");
    row.className = "part-answers";
    if (p.m || p.s === "queued") {
      block.append(note("prop.yours"));
      // Withdrawn while nobody decided: from the queue unsent, or on the server.
      if (p.s === "pending" || p.s === "queued" || p.s === "sent")
        block.append(this.withdrawButton(p.q ?? p.u, "prop.withdraw", p.k === "add", block, p.b));
    } else if (this.hidden) {
      // Signed out without a way to sign in: the proposal's state alone.
    } else if (p.o) {
      block.append(note(`prop.answered.${p.o}`));
      if (p.ou) block.append(this.withdrawButton(p.ou, "prop.withdraw_opinion", false, block));
    } else {
      for (const kind of ["agree", "disagree"] as const) {
        const b = button(`prop.${kind}`, "part-btn");
        b.dataset.opinion = kind;
        b.addEventListener("click", () => {
          // Signed out (punk): the login, then back to this sheet.
          const back = () => this.hooks.open(cam.id);
          if (this.loginFirst(back, back)) return;
          void this.opine(cam, p, kind, block);
        });
        row.append(b);
      }
      block.append(row);
    }
  }

  /** The camera's kind each shape answer means (rules/questions.yaml, in the build's meta). */
  private get shapeKinds(): Record<string, string> {
    return this.meta.participation.questions?.shape_kinds ?? {};
  }

  /** Take back one's own contribution: unsent from the queue, else on the server (online
   * only: withdrawn while it pends, undone when it was published on receipt). An add takes its answers with it. A piece of a « Modifier » send
   * (`batch`, when it left: the proposal's or « Vos contributions »' line says it) takes
   * the whole send, on the phone and on the server: its pieces leave one at a time, so
   * some may have arrived while others wait. */
  async withdraw(uuid: string, batch?: string | null): Promise<void> {
    this.proposals.forget(uuid); // not drawn as "sent" when it leaves the queue
    const local = await this.queue.remove(uuid);
    for (const i of local) this.proposals.forget(i.uuid);
    const sendOf = local[0]?.body.batch;
    if (sendOf) {
      // Its pieces already sent (none: 404). Offline, it is an error only when a piece
      // is known to have left; else the send was all on the phone, now gone.
      try {
        await takeBack(sendOf);
      } catch (e) {
        const none = e instanceof ApiError && e.status === 404;
        if (!none && this.queue.left(sendOf)) throw e;
      }
    } else if (!local.length) {
      await takeBack(uuid);
      this.proposals.forget(uuid);
      // The send's pieces still waiting on the phone go with it (sent later, the server
      // would refuse them: batch_closed).
      if (batch) for (const u of await this.queue.removeBatch(batch)) this.proposals.forget(u);
    }
    debugEvent("withdrawn");
    await this.proposals.refresh();
  }

  /** "Retirer ma proposition" / "Retirer mon avis", in two steps. An add's sheet closes:
   * the camera no longer exists. `batch`: a sent piece of a « Modifier » send. */
  private withdrawButton(
    uuid: string,
    key: string,
    add: boolean,
    block: HTMLElement,
    batch?: string,
  ) {
    const b = twoStep(key, `${key}_confirm`, "part-btn quiet part-withdraw", async () => {
      try {
        await this.withdraw(uuid, batch);
      } catch (e) {
        b.disabled = false;
        b.textContent = t(key);
        b.classList.remove("armed");
        // Too many requests in a minute (429) is not being offline.
        const busy = e instanceof ApiError && e.status === 429;
        block.append(note(busy ? "prop.withdraw_busy" : "prop.withdraw_offline"));
        return;
      }
      if (add) this.hooks.closeSheet();
    });
    return b;
  }

  /** "Je confirme" / "Ce n'est pas ça": one tap, queued like any contribution. */
  private async opine(
    cam: SheetCamera,
    p: Proposal,
    kind: "agree" | "disagree",
    block: HTMLElement,
  ) {
    for (const b of block.querySelectorAll("button")) b.disabled = true;
    p.ou = await this.queue.add({
      kind,
      target: p.u,
      camera: cam.id,
      build_id: this.meta.build_id,
      day: today(),
      on_site: await onSite(cam.lngLat, this.meta.participation),
    });
    p.o = kind; // until the next refresh says so
    this.renderProposal();
  }
}

/** DECISIONS 2026-10-08: a pending add's answers under its proposal's line, as
 * they make the field drawn, so that one confirms knowingly. A sent add's come with its
 * camera (ProposalsLayer select): none listed until they are read, rather than « pas de
 * réponse » meanwhile; then the list alone is put in, the block's buttons kept. */
function showAnswers(
  block: HTMLElement,
  p: Proposal | undefined,
  kinds: Record<string, string>,
): void {
  const old = block.querySelector<HTMLElement>(".add-answers");
  const shown = p?.k === "add" && (p.ans || p.s === "queued" || p.s === "sent");
  if (!p || !shown) {
    old?.remove();
    return;
  }
  const said = JSON.stringify(p.ans ?? null);
  if (old?.dataset.said === said) return;
  const list = addAnswers(p, kinds);
  list.dataset.said = said;
  if (old) old.replaceWith(list);
  else block.querySelector(".proposal-line")?.after(list);
}

/** A pending add's answers on its sheet: shape, direction, height (and tilt), who films;
 * « pas de réponse » for a question nobody answered. */
function addAnswers(p: Proposal, kinds: Record<string, string>): HTMLElement {
  const said = (c: Said) => answerWords(c, tp, kinds);
  const list = document.createElement("dl");
  list.className = "part-recap add-answers";
  const a = p.ans ?? {};
  const rows: [string, string | null][] = [
    ["shape", a.shape ? said({ kind: "shape", answer: a.shape, dome_count: a.dome_count }) : null],
    [
      "direction",
      a.direction !== undefined
        ? said({ kind: "direction", answer: null, direction: a.direction })
        : null,
    ],
    ["height", a.height ? said({ kind: "height", answer: a.height }) : null],
    ...(a.tilt ? [["tilt", said({ kind: "tilt", answer: a.tilt })] as [string, string]] : []),
    [
      "operator",
      a.operator
        ? said({ kind: "operator", answer: a.operator[0], operator_name: a.operator[1] })
        : null,
    ],
  ];
  for (const [kind, value] of rows) {
    const row = document.createElement("div");
    const dt = document.createElement("dt");
    dt.textContent = t(`part.mine.kind.${kind}`);
    const dd = document.createElement("dd");
    dd.textContent = value ?? t("prop.add_answer.none");
    if (value === null) dd.className = "none";
    row.append(dt, dd);
    list.append(row);
  }
  return list;
}

function note(key: string): HTMLElement {
  const p = document.createElement("p");
  p.className = "proposal-counts";
  p.textContent = t(key);
  return p;
}

function button(key: string, cls: string): HTMLButtonElement {
  const b = document.createElement("button");
  b.className = cls;
  b.textContent = t(key);
  return b;
}
