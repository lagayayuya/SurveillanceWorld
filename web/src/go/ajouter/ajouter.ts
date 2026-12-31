// « + ajouter » on the new screens (G-Ajouter, G-Ajouter-infos, G-Noms a): the camera's place on
// the map (the camera itself, « ? » until its shape is said, put where it stands:
// modifier/carte.ts MapMode, the line « position » of an add), « déjà sur la carte ? » when cameras are near (a pick opens its sheet, « non, une
// autre → » goes on), what is seen (the sheet's lines, answered in place as « Modifier »'s are),
// the name, the send, the after-send. One screen of the shell's panel (on a phone its sheet),
// `?ajouter`; the steps are this module's. Everything drawn at a point of the map lives in the
// map's container through participate/overlay.ts. Test hooks: data-go="ajouter.*".
import type { Map as MlMap } from "maplibre-gl";
import { shortPlace } from "../../arrondissements.ts";
import { opensItself } from "../../hit.ts";
import { t } from "../../i18n.ts";
import type { Kind } from "../../icons.ts";
import { focusedField } from "../../keyboard.ts";
import { DETAIL_MIN } from "../../layers.ts";
import { isLandscapePhone, isPhone, visibleHeight } from "../../layout.ts";
import { blind } from "../../lite.ts";
import { isNetworkError, type Preview } from "../../participate/api.ts";
import { metresBetween, onSite } from "../../participate/onsite.ts";
import { overMap, placeOnMap } from "../../participate/overlay.ts";
import type { Operators } from "../../participate/questions.ts";
import { type About, addedId, type Queue, type Sending, today } from "../../participate/queue.ts";
import { askToPublish } from "../connexion/publier.ts";
import { placeSteps } from "../crumbs.ts";
import { type GoTables, place, tables } from "../data.ts";
import { type Mounted as Dc, elsewhere, mount as mountDc, View } from "../dc.ts";
import { collectSent, endSent, keepDrawn, keyboardInSheet, letGo } from "../fiche/aftersend.ts";
import {
  ARC6,
  ARC6_SMALL,
  depOf,
  factsFromTile,
  ICONS,
  lineText,
  nameParts,
  rarityLook,
  unknownRarity,
  unsurveyed,
} from "../fiche/model.ts";
import { keepPresses } from "../fiche/press.ts";
import { streetBy } from "../fiche/street.ts";
import { cameraName } from "../game/names.ts";
import { type Info, RULES } from "../game/rules.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { LIVE_CAMERAS } from "../livelayers.ts";
import { compassWord, type MapLine, MapMode } from "../modifier/carte.ts";
import { Draft, type Moved, type Part } from "../modifier/draft.ts";
import { SAME_M } from "../modifier/field.ts";
import { intoMiddle, keepSeen } from "../modifier/inview.ts";
import { type KeptAdd, keepAdd, keptAdd, keptReady, leaveAdd, leftAdd } from "../modifier/kept.ts";
import { lessMotion } from "../modifier/lifted.ts";
import lineTemplate from "../modifier/ligne.html?raw";
import { drawStickers, focusLine, keepInView, type LineHost, LineView } from "../modifier/ligne.ts";
import { ownersAround } from "../modifier/owners.ts";
import { Standing } from "../modifier/standing.ts";
import { type Worth, worthOf } from "../modifier/worth.ts";
import { followHere } from "../nomap.ts";
import type { Params } from "../router.ts";
import type { Crumb } from "../shell.ts";
import { gaugeSticker, stickerSvg } from "../stickers.ts";
import { onScreen } from "../turned.ts";
import type { Ctx, Mounted } from "../views.ts";
import "../fiche/fiche.css";
import "../modifier/ligne.css";
import "./ajouter.css";
import template from "./ajouter.html?raw";
import { inStrip } from "./clear.ts";
import { communeOnce, placeHere } from "./commune.ts";
import { type Dialog, kindOf, openNames } from "./noms.ts";
import footTemplate from "./pied.html?raw";
import { waitingWithAdd, whyAddRefused } from "./refus.ts";

/** « déjà sur la carte ? » shows the cameras this close, metres (rules/participation.yaml
 * add.near_m; wider than what counts as a double, the build's 5 m). */
export const NEAR_M = 15;
/** Close enough to put a camera to the metre (rules/participation.yaml add.min_zoom). */
const FINE_FROM = 17;
const SVG = "http://www.w3.org/2000/svg";
/** The add's answer awaited before the camera's sheet opens (ms): the sheet asks the API. */
const ADDED_WAIT_MS = 3000;
/** A phone's lines: what stays of the map over them for the camera framed, and what the tallest
 * question takes with its row (the shapes, the owner), px. */
const STRIP = 90;
const LINE = 272;
export type Step = "place" | "near" | "infos";

/** A camera near the place: what « déjà sur la carte ? » lists. */
export type Near = {
  id: string;
  at: [number, number];
  m: number;
  kind: Kind;
  name: string;
  sub: string;
};

/** The cameras within `m` metres of `at`, nearest first: the tiles' and the living layer's
 * (an add published since the build), once each. */
export function nearby(
  map: MlMap,
  at: [number, number],
  m: number,
  removed: (id: string) => boolean,
): Near[] {
  const best = new Map<string, Near>();
  const take = (props: Record<string, unknown>, coords: [number, number]) => {
    const id = String(props.id);
    const d = metresBetween(at, coords);
    if (d > m || best.has(id) || removed(id)) return;
    const kind = kindOf(props.k);
    const facts = factsFromTile(props);
    const shape = lineText("shape", facts.shape, t, null).value;
    const owner = lineText("owner", facts.owner, t, null).value;
    best.set(id, {
      id,
      at: coords,
      m: d,
      kind,
      // The tiles' `n` is the build's own numbering, not a name's draw: the default name.
      name: props.name ? String(props.name) : cameraName(id, kind).text,
      sub: `${shape} · ${owner}`,
    });
  };
  const feats = [
    ...map.querySourceFeatures("detail", { sourceLayer: "cameras" }),
    ...(map.getSource(LIVE_CAMERAS) ? map.querySourceFeatures(LIVE_CAMERAS) : []),
  ];
  for (const f of feats) {
    if (f.geometry.type !== "Point") continue;
    take(f.properties ?? {}, f.geometry.coordinates as [number, number]);
  }
  return [...best.values()].sort((a, b) => a.m - b.m);
}

// --- the cameras near, drawn on the map (G-Ajouter .rad7, .mk7.fr) ----------------------------

/** The radius searched (dashed circle) and each camera near framed, over the map: placed from
 * the map's projection, in its container. */
class NearLayer {
  private over = document.createElement("div");
  /** The cameras framed, over the one held: a neighbour it hides cannot be compared. */
  private front = document.createElement("div");
  private svg = document.createElementNS(SVG, "svg");
  private circle = document.createElementNS(SVG, "circle");
  private marks: { el: HTMLElement; at: [number, number] }[] = [];

  constructor(
    private map: MlMap,
    private centre: [number, number],
    private metres: number,
    list: Near[],
    open: (id: string) => void,
    href: (id: string) => string,
  ) {
    this.over.className = "go go-carte-over";
    this.over.dataset.go = "ajouter.near-layer";
    this.svg.setAttribute("class", "rad7");
    this.svg.setAttribute("aria-hidden", "true");
    this.svg.append(this.circle);
    this.over.append(this.svg);
    this.front.className = "go go-carte-over nr7";
    for (const n of list) {
      const a = document.createElement("a");
      a.className = "mk7 fr";
      a.href = href(n.id);
      a.dataset.go = "ajouter.near-mark";
      a.dataset.camera = n.id;
      a.setAttribute("aria-label", t("go.ajouter.near.marker", { name: n.name }));
      const sk = stickerSvg(n.kind, { size: 38, framed: true });
      sk.classList.add("sk");
      a.append(sk);
      a.addEventListener("click", (e) => {
        if (elsewhere(e, a)) return;
        e.preventDefault();
        open(n.id);
      });
      this.front.append(a);
      this.marks.push({ el: a, at: n.at });
    }
    overMap(map, this.over);
    overMap(map, this.front);
    map.on("move", this.place);
    map.on("resize", this.place);
    this.place();
  }

  private place = (): void => {
    const p = this.map.project(this.centre);
    // The radius in pixels: the metres to the east, projected.
    const east: [number, number] = [
      this.centre[0] + this.metres / (111_320 * Math.cos((this.centre[1] * Math.PI) / 180)),
      this.centre[1],
    ];
    const e = this.map.project(east);
    const r = Math.hypot(e.x - p.x, e.y - p.y);
    this.circle.setAttribute("cx", String(p.x));
    this.circle.setAttribute("cy", String(p.y));
    this.circle.setAttribute("r", String(r));
    for (const m of this.marks) placeOnMap(this.map, m.el, m.at, "translate(-50%, -50%)");
  };

  remove(): void {
    this.map.off("move", this.place);
    this.map.off("resize", this.place);
    this.over.remove();
    this.front.remove();
  }
}

// --- the screen -----------------------------------------------------------------------------

type Props = { add: Add };

class AddView extends View<Props, object> {
  renderVals() {
    const a = this.props.add;
    const infos = a.step === "infos" ? a.infosVals() : {};
    return {
      step: a.step,
      onPlace: a.step === "place",
      onNear: a.step === "near",
      onInfos: a.step === "infos",
      where: a.where(),
      here: a.here ? t("go.nomap.here", { where: a.here }) : "",
      near: a.near.map((n) => ({
        id: n.id,
        kind: n.kind,
        name: n.name,
        sub: n.sub,
        at: t("go.ajouter.near.at", { m: Math.max(1, Math.round(n.m)) }),
        href: a.ctx.href({ cam: n.id }),
        open: (e: Event) => {
          e.preventDefault();
          a.openCamera(n.id);
        },
      })),
      cancel: (e: Event) => {
        e.preventDefault();
        a.cancel();
      },
      other: (e: Event) => {
        e.preventDefault();
        a.another();
      },
      ...infos,
      t: {
        title: t("go.ajouter.place.title"),
        hint: t(a.rough ? "go.modifier.map.zoom" : "go.ajouter.place.hint"),
        nearLabel: t("go.ajouter.near.label"),
        nearTitle: t("go.ajouter.near.title"),
        cancel: t("go.ajouter.near.cancel"),
        other: t("go.ajouter.near.other"),
        of6: t("go.fiche.of6"),
        renameAria: t("go.ajouter.name.rename_aria", { name: a.nameNow() }),
      },
    };
  }
}

class FootView extends View<{ add: Add }, object> {
  renderVals() {
    const a = this.props.add;
    const { count, points } = a.tally();
    return {
      // Not over the line of the place open on the map: its own field says it.
      offLand: a.offLand && !a.onPlace ? t("go.ajouter.send.refused_sea") : "",
      putBack: (e: Event) => {
        e.preventDefault();
        a.putBack();
      },
      // The sea says it with its way back to the place.
      said: a.offLand ? "" : a.said,
      count: t("go.ajouter.foot.count", { n: count }),
      points: typeof points === "number" ? t("go.ajouter.foot.points", { n: points }) : "",
      later: points === "later" ? t("go.modifier.foot.later") : "",
      busy: a.busy,
      // One full button at a time: « valider » while a line is answered on the map.
      sendCls: a.onMap ? "bk" : "bk pri",
      abandon: (e: Event) => {
        e.preventDefault();
        a.abandon();
      },
      send: (e: Event) => {
        e.preventDefault();
        a.send();
      },
      t: {
        abandon: t("go.ajouter.foot.abandon"),
        send: t("go.ajouter.foot.send"),
        seaBack: t("go.ajouter.sea_back"),
      },
    };
  }
}

/** A line the editor opens for the camera as the draft makes it. */
const opens = (d: Draft, info: Info): boolean => info === "position" || d.fields(info).length > 0;
const ON_MAP: readonly MapLine[] = ["position", "direction"];
const onMap = (info: Info): info is MapLine => (ON_MAP as readonly Info[]).includes(info);

/** The add under way: its draft, its step, what it drew on the map. */
export class Add {
  step: Step = "place";
  near: Near[] = [];
  busy = false;
  readonly draft: Draft;
  /** The place's mode (the first step), then a line's on the map. */
  private mode: MapMode | null = null;
  /** The new camera on its place, once put there. */
  private standing: Standing | null = null;
  private layer: NearLayer | null = null;
  private view: Dc<AddView> | null = null;
  private foot: Dc<FootView> | null = null;
  private footBox = document.createElement("div");
  private unpress: (() => void)[] = [];
  private line: Dc<LineView> | null = null;
  private inView: (() => void) | null = null;
  private open: Info | null = null;
  private operators: Operators | null = null;
  private operatorsAsked = false;
  private failed: "offline" | "error" | null = null;
  private dialog: Dialog | null = null;
  /** The name she has chosen, written or kept from the window: it no longer changes. None: the one
   * drawn, whose creature is the shape's. */
  private chosen: string | null = null;
  /** What the last « envoyer » met, on the foot until the next. */
  said = "";
  private alive = true;
  /** The add taken up again (kept.ts). */
  private back: KeptAdd | null = null;
  private done = false;

  constructor(
    readonly ctx: Ctx,
    private root: HTMLElement,
    private street: (at: [number, number]) => string | null,
    private queue: () => Queue | null,
    /** The commune's code the map draws under a point (null: it does not say). */
    private communeAt: (at: [number, number]) => string | null = () => null,
  ) {
    const q = ctx.meta.participation.questions;
    if (!q) throw new Error("ajouter: no questions");
    // One left under way here (the page loaded again, a camera looked at): taken up again. The map
    // elsewhere: she adds another, but under what ✕ or Back closes it is the one she left.
    const kept = keptAdd(this.who());
    this.back =
      kept && onScreen(ctx.map, kept.at)
        ? kept
        : ctx.arrival === "opened"
          ? null
          : leftAdd(this.who());
    const uuid = this.back?.uuid ?? crypto.randomUUID();
    const c = ctx.map.getCenter();
    this.draft = new Draft(
      {
        id: addedId(uuid),
        lngLat: this.back?.at ?? [c.lng, c.lat],
        props: { k: "unknown", kc: 0, d: -1, o: "unk", hc: 0 },
      },
      q,
      uuid,
    );
    if (this.back) {
      this.draft.take(this.back);
      // (`draw`: an add sent before names were chosen in their window, taken up again.)
      const { name, draw } = this.back;
      this.chosen =
        name ?? (draw ? cameraName(this.draft.cam.id, this.draft.kindNow(), draw).text : null);
      this.step = this.back.near ? "near" : "infos";
    }
  }

  private who(): string {
    const s = this.ctx.session();
    return s.state === "signed" ? s.me.pseudonym : "";
  }

  /** The add as the tab keeps it from its place on, until it is sent or dropped. */
  private keep(): void {
    if (this.step === "place" || this.done) return;
    keepAdd(this.who(), {
      ...this.draft.kept(),
      uuid: this.draft.adding ?? "",
      at: this.draft.cam.lngLat,
      ...(this.chosen === null ? {} : { name: this.chosen }),
      ...(this.step === "near" ? { near: this.near } : {}),
    });
  }

  /** Sent or dropped: nothing of it is kept. */
  private drop(): void {
    this.done = true;
    keepAdd(this.who(), null);
  }

  /** What the shell's panel is for the step (ajouter.css): a window over the map to put the camera
   * and to compare it with its neighbours, then the panel of its lines. */
  private frame(): void {
    const root = document.getElementById("go");
    if (root) root.dataset.adding = this.step;
  }

  /** « carte › Rhône › Lyon › nouvelle caméra », once the place's commune is known. A phone's
   * board has no breadcrumb: its line holds « carte › nouvelle caméra », the places cut to « Rh… ». */
  private crumbs(): void {
    const c = isPhone() ? null : this.game?.commune;
    const list: Crumb[] = [{ label: t("go.fiche.crumb_map"), to: {} }];
    if (c)
      for (const s of placeSteps({
        code: c.code,
        name: c.name,
        dep: depOf(c.town ?? c.code),
        depName: this.depName,
        cityName: c.town_name,
      }))
        list.push({ label: s.label, to: s.dep ? { dep: s.dep } : { insee: s.insee ?? null } });
    list.push({ label: t("go.ajouter.crumb") });
    this.ctx.host.crumbs(list);
  }

  start(): void {
    endSent();
    letGo();
    this.frame();
    this.view = mountDc(this.root, AddView, { add: this as Add }, template, {
      afterRender: (r) => this.rendered(r),
    });
    // Said while it was being drawn (openPlace): in it now.
    if (this.rough) this.view.update();
    this.unpress = [this.root, this.footBox].map((el) => keepPresses(el));
    this.ctx.host.label(t("go.ajouter.panel_label"));
    this.crumbs();
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("online", this.onOnline);
    window.addEventListener("resize", this.onSize);
    this.lowered.observe(document.body, { attributes: true, attributeFilter: ["data-sheet"] });
    this.unseen = keepSeen(this.ctx, () =>
      this.step === "infos" && !this.mode ? { to: this.at() } : null,
    );
    // The sheet the send opens: its code here before the network may go.
    void import("../fiche/fiche.ts").catch(() => {});
    if (blind())
      this.unhere = followHere(this.ctx.map, (where) => {
        if (where === this.here) return;
        this.here = where;
        this.refresh();
      });
    if (!this.back) return;
    // Back from a département or a town of the breadcrumb: the map on the place again, as a
    // camera's sheet does.
    const { map } = this.ctx;
    const stays = this.ctx.arrival === "closed";
    if (!stays && (map.getZoom() < DETAIL_MIN || !onScreen(map, this.at())))
      map.jumpTo({ center: this.at(), zoom: 18 });
    if (!this.back.near) {
      void this.locate();
      this.other(stays);
      // Its street is read on the map, which may still be coming.
      this.ctx.map.once("idle", () => {
        if (this.alive) this.refresh();
      });
      return;
    }
    // The cameras around are the map's, once it has them.
    const ask = () => {
      if (!this.alive || this.step !== "near" || this.layer) return;
      void this.locate();
      this.placed(undefined, null, stays);
    };
    if (this.ctx.map.loaded()) ask();
    else this.ctx.map.once("idle", ask);
  }

  /** « rue de Brest, Lyon 2e »: the place's street (« sans rue proche » when none) and its commune,
   * once known. */
  where(): string {
    const street = this.street(this.at()) ?? t("go.fiche.no_street");
    const commune = this.there()?.commune?.name;
    return commune ? `${street}, ${shortPlace(commune)}` : street;
  }

  private at(): [number, number] {
    const d = this.shown();
    return d.changes.move?.at ?? d.cam.lngLat;
  }

  /** The draft as « envoyer » sends it: with what the line open on the map shows, not validated yet
   * (none where the line does not take it). */
  private shown(): Draft {
    if (this.step !== "infos" || !this.mode?.answered()) return this.draft;
    const d = this.draft.copy();
    return this.mode.put(d) ? d : this.draft;
  }

  /** A line is being answered on the map. */
  get onMap(): boolean {
    return this.mode !== null;
  }

  /** It is the place's. */
  get onPlace(): boolean {
    return this.open === "position";
  }

  nameNow(): string {
    const d = this.draft;
    return this.chosen ?? cameraName(d.cam.id, d.kindNow()).text;
  }

  /** The view drawn: what the step needs in it (the map mode's slot, the stickers). */
  private rendered(root: Element): void {
    if (!this.alive) return;
    drawStickers(root);
    for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
      const kind = slot.dataset.sticker ?? "";
      if (!kind || slot.dataset.drawn === kind) continue;
      slot.replaceChildren(
        stickerSvg(kind as Kind, {
          size: Number(slot.dataset.size) || 34,
          framed: "framed" in slot.dataset,
        }),
      );
      slot.dataset.drawn = kind;
    }
    const slot = root.querySelector<HTMLElement>("[data-go='ajouter.slot']");
    if (this.step === "place" && slot && !this.mode) this.openPlace(slot);
  }

  /** Draw again (the step, the lines, the foot). */
  private refresh(): void {
    this.view?.update();
    this.line?.update();
    this.stand(!this.mode);
    this.keep();
    const foot = this.ctx.host.foot;
    // « déjà sur la carte ? » asked again from the lines: a window has its own answers.
    if (this.step !== "infos") {
      foot.hidden = true;
      return;
    }
    if (!this.foot) {
      this.foot = mountDc(this.footBox, FootView, { add: this as Add }, footTemplate);
      foot.replaceChildren(this.footBox);
    } else this.foot.update();
    foot.hidden = false;
  }

  /** The new camera on the place sent, once put there (a line's own mode draws its own). */
  private stand(on: boolean): void {
    if (!on || this.step === "place") {
      this.standing?.remove();
      this.standing = null;
      return;
    }
    const up = this.step === "near";
    if (this.standing) this.standing.show(this.draft, up);
    else this.standing = new Standing(this.ctx.map, this.draft, () => this.ctx.estimate(), up);
  }

  // --- the place ------------------------------------------------------------------------

  /** The map is too far out to put it to the metre: said in the hint's place, it is put all the same. */
  rough = false;
  /** The place in words, where the browser cannot draw the map (../nomap.ts). */
  here: string | null = null;

  private openPlace(slot: HTMLElement): void {
    const before = this.draft.changes.move;
    this.mode = new MapMode(
      this.mapHost(() => {
        // « valider » posts a new move; « annuler » leaves the add.
        if (this.draft.changes.move === before) this.abandon();
        else {
          this.mode?.close();
          this.mode = null;
          void this.locate();
          this.placed();
        }
      }),
      "position",
      slot,
    );
  }

  private mapHost(done: () => void) {
    const ctx = this.ctx;
    return {
      fineFrom: ctx.meta.participation.add?.min_zoom ?? FINE_FROM,
      ...(this.step === "place"
        ? {
            fresh: true,
            rough: (on: boolean) => {
              this.rough = on;
              if (this.alive) this.view?.update();
            },
          }
        : {}),
      map: ctx.map,
      draft: this.draft,
      est: () => ctx.estimate(),
      half: () => this.fit(true),
      moveMax: ctx.meta.participation.move_max_m,
      moved: (at: [number, number]) => this.street(at) ?? t("go.fiche.no_street"),
      done: () => {
        if (this.alive) done();
      },
      changed: () => {
        // Not while the mode is being made (it says its value from its start).
        if (this.alive && this.mode && this.step === "infos") this.refresh();
      },
      placed: () => {
        if (this.alive && this.mode && this.step === "infos") this.refresh();
      },
    };
  }

  /** A place put, or put elsewhere from its line: the cameras near it she has not already said
   * hers is not (`undo`: what « annuler » goes back to; none, the add is dropped), else on to what
   * is seen, then `next`. `stays`: the map does not move for it. */
  private placed(
    next: () => void = () => {},
    undo: (() => void) | null = null,
    stays = false,
  ): void {
    const at = this.draft.cam.lngLat;
    const m = NEAR_M;
    this.near = nearby(
      this.ctx.map,
      at,
      m,
      (id) => this.others.has(id) || this.ctx.live.liveState(id) === "removed",
    );
    // The map left elsewhere no longer has the cameras it asked about: the draft does.
    if (stays && !this.near.length) this.near = this.back?.near ?? [];
    if (this.near.length) {
      this.next = next;
      this.undo = undo;
      this.step = "near";
      this.frame();
      this.layer = new NearLayer(
        this.ctx.map,
        at,
        m,
        this.near,
        (id) => this.openCamera(id),
        (id) => this.ctx.href({ cam: id }),
      );
      this.refresh();
      if (!stays) this.watchWindow(at);
      // After the map mode's own close has given the focus back to what it came from.
      setTimeout(() => {
        if (this.alive && this.step === "near")
          this.root.querySelector<HTMLElement>("[data-go='ajouter.near-other']")?.focus();
      }, 0);
      return;
    }
    if (this.step !== "infos") {
      this.other(stays);
      this.onLines();
    }
    next();
  }

  /** « déjà sur la carte ? »: the cameras she has said hers is not. */
  private others = new Set<string>();
  /** What « non, une autre → » goes on to, what « annuler » goes back to. */
  private next: () => void = () => {};
  private undo: (() => void) | null = null;

  /** « non, une autre → ». */
  another(): void {
    for (const n of this.near) this.others.add(n.id);
    this.other();
    // Once the lines are drawn again: it may open one of them.
    const { next } = this;
    setTimeout(() => {
      if (this.alive && this.step === "infos") next();
    }, 0);
    this.onLines();
  }

  /** « annuler » of « déjà sur la carte ? »: the add dropped, or its place as it was. */
  cancel(): void {
    if (!this.undo) {
      this.abandon();
      return;
    }
    this.undo();
    this.other();
    this.onLines();
    void this.locate();
  }

  /** The window she answered in is gone: the keyboard, and a screen reader, on the first line to
   * answer (it was left on the page). */
  private onLines(): void {
    // After the map mode's own close has given the focus back to what it came from.
    setTimeout(() => {
      if (this.alive && this.step === "infos" && !this.dialog && !this.open)
        this.pencil("shape")?.focus({ preventScroll: true });
    }, 0);
  }

  /** The window's height, watched: it is what the window says (the list once drawn, the commune
   * once read). */
  private sizes: ResizeObserver | null = null;

  private watchWindow(at: [number, number]): void {
    const panel = this.root.closest<HTMLElement>("[data-go='shell.panel']");
    if (!panel) return;
    this.sizes?.disconnect();
    // At the next frame: Safari's « ResizeObserver loop », and the first call once it is drawn.
    this.sizes = new ResizeObserver(() => requestAnimationFrame(() => this.clearWindow(at)));
    this.sizes.observe(panel);
  }

  /** On a phone, the point and the cameras listed out from under the window and in the strip of
   * map it leaves (clear.ts), without a zoom. */
  private clearWindow(at: [number, number]): void {
    if (!this.alive || this.step !== "near") return;
    const map = this.ctx.map;
    if (map.isMoving()) {
      map.once("moveend", () => this.clearWindow(at));
      return;
    }
    const box = map.getContainer().getBoundingClientRect();
    const panel = this.root.closest<HTMLElement>("[data-go='shell.panel']");
    if (!panel || panel.offsetWidth < box.width / 2) return;
    const p = map.project(at);
    const to = inStrip(
      p,
      this.near.map((n) => map.project(n.at).sub(p)),
      {
        left: 8,
        top: this.ctx.freePadding().top,
        right: box.width - 8,
        bottom: panel.getBoundingClientRect().top - box.top - 8,
      },
    );
    if (to.x === p.x && to.y === p.y) return;
    // Where the map's centre is on the screen, its own padding counted.
    const centre = map.project(map.getCenter());
    map.easeTo({
      center: at,
      offset: [to.x - centre.x, to.y - centre.y],
      duration: lessMotion() ? 0 : 250,
    });
  }

  /** « non, une autre → » (or no camera near): what is seen. `stays`: the map does not move for it. */
  other(stays = false): void {
    this.sizes?.disconnect();
    this.layer?.remove();
    this.layer = null;
    this.step = "infos";
    this.frame();
    this.refresh();
    if (!isPhone()) return;
    // On a phone, its sheet as high as the lines need it, then the camera in what it leaves to the
    // map: the window it was put with left it lower.
    this.ctx.host.sheet("half");
    this.fit(true, stays);
  }

  /** The camera under the sheet: brought to the middle of the strip, in one movement, at the next
   * frame (the sheet may be given its height twice in this one). A line on the map keeps its own. */
  private middling = false;
  private middle(): void {
    if (this.middling) return;
    this.middling = true;
    requestAnimationFrame(() => {
      this.middling = false;
      if (this.alive && !this.mode && this.step === "infos" && !this.whole)
        intoMiddle(this.ctx, this.at());
    });
  }

  /** The sheet over the whole map: nothing to bring the camera to. */
  private get whole(): boolean {
    return document.body.dataset.sheet === "full";
  }

  /** Put down from there by her hand: what it covered is seen again. */
  private wasWhole = false;
  private lowered = new MutationObserver(() => {
    const was = this.wasWhole;
    this.wasWhole = this.whole;
    if (isPhone() && was && !this.whole) this.middle();
  });

  /** The whole screen given to the lines (not by her hand: a screen too low for a question and the
   * camera). */
  private filled = false;
  /** The height the lines have asked for so far, px. */
  private least = 0;

  /** A phone's sheet, the camera in view over it (G-Ajouter-infos-tel): half the screen, more where
   * the open line needs it (all bottomsheet.ts gives it on a phone lying down); the whole of it
   * where a question and the camera do not fit. Never lower from one question to the next; left as
   * it is once she has pulled it up or put it down, but for `set` (the way in, a line opened on the
   * map). A line on the map leaves it what it does not need. `stays`: the map does not move. */
  private fit(set = false, stays = false): void {
    const { host } = this.ctx;
    const is = document.body.dataset.sheet;
    if (!isPhone() || this.step !== "infos" || focusedField()) return;
    // Pulled up by her: it stays, and comes down to what the open question needs.
    const pulled = !set && is === "full" && !this.filled;
    if (!set && is !== "half" && is !== "full") return;
    const body = host.el;
    const around = [...(body.parentElement?.children ?? [])].reduce(
      (sum, e) => sum + (e === body ? 0 : (e as HTMLElement).offsetHeight),
      0,
    );
    // Two sizes rounded, a px each.
    const open = this.open ? (this.slot(this.open)?.closest("li")?.offsetHeight ?? 0) + 2 : 0;
    const map = this.open !== null && onMap(this.open);
    const pad = this.ctx.freePadding();
    const covered = Number.parseFloat(document.body.style.getPropertyValue("--sheet-covered")) || 0;
    const room = visibleHeight() - pad.top - (pad.bottom - covered) - STRIP;
    const lying = isLandscapePhone();
    const whole = !map && !lying && around + LINE > room;
    if (pulled && (whole || map)) return;
    this.filled = whole;
    if (whole) {
      if (is !== "full") host.sheet("full");
      return;
    }
    if (!map) this.least = Math.max(this.least, around + Math.max(LINE, open));
    const least =
      lying && !map ? visibleHeight() : Math.min(room, map ? around + open : this.least);
    host.sheet(pulled ? "full" : "half", least);
    if (pulled || stays) return;
    // Only where it has grown: a map she has taken elsewhere stays there.
    if (set || this.ctx.freePadding().bottom > pad.bottom) this.middle();
  }

  /** The open line's block, its answers' own questions (the domes, the operators' names) with it:
   * the sheet as high as it needs, at the next frame (Safari's « ResizeObserver loop »). */
  private grown = new ResizeObserver(() => {
    requestAnimationFrame(() => {
      if (this.alive && this.open) this.fit();
    });
  });

  /** The phone turned, Safari's bars gone: its own height. */
  private onSize = (): void => {
    this.least = 0;
    this.fit();
  };

  /** Stops the watch on a turned phone (inview.ts). */
  private unseen: (() => void) | null = null;
  private unhere: (() => void) | null = null;

  openCamera(id: string): void {
    void this.ctx.go({ cam: id });
  }

  /** Nothing sent: back to the map. */
  abandon(): void {
    this.drop();
    void this.ctx.close();
  }

  // --- what is seen -----------------------------------------------------------------------

  /** What the send is worth is read from the place's commune and the build's tables
   * (`asking`: on their way; `later`: out of reach, the send works it out). */
  private game: Preview["game"] = null;
  /** The same where its open line shows it, not validated yet, once the server has said it. */
  private there(): Preview["game"] {
    const p = this.mode?.place();
    return p && this.tabs?.build_id === p.build_id ? (p.game ?? null) : this.game;
  }
  private depName: string | null = null;
  private tabs: GoTables | null = null;
  private known: "asking" | "here" | "later" = "asking";
  private asked = 0;

  /** The API refuses a camera where the place is (in no commune): said on the foot at once, with
   * the way back to the place; its answers stay. */
  offLand = false;

  /** « replacer la caméra ». */
  putBack(): void {
    if (this.open !== "position") this.edit("position");
  }

  /** Nobody is signed in, as far as is known: the API answers nothing of an add. */
  private get alone(): boolean {
    return this.ctx.session().state !== "signed";
  }

  /** The place's commune and the kind a new camera has, from the API that will pay the send; from
   * the map and the build's files where it does not answer (commune.ts). */
  private async locate(): Promise<void> {
    const ask = ++this.asked;
    const m = this.draft.changes.move;
    this.known = "asking";
    this.offLand = false;
    const here = async () => ({
      build_id: this.ctx.meta.build_id,
      game: await placeHere(await communeOnce(this.ctx.map, () => this.communeAt(this.at()))),
    });
    const said = this.alone
      ? here()
      : this.ctx
          .call<Preview>("POST", "/api/modify/preview", {
            add: true,
            lon: m?.lon ?? this.at()[0],
            lat: m?.lat ?? this.at()[1],
          })
          .catch((e) => {
            if (isNetworkError(e)) return here();
            if (ask === this.asked)
              this.offLand = (e as { code?: string })?.code === "outside_communes";
            return null;
          });
    const [tabs, r] = await Promise.all([tables(), said]);
    if (!this.alive || ask !== this.asked) return;
    // Another build's tables say nothing of this one's rarities.
    const ok = r?.game === null || (r?.game && tabs?.build_id === r.build_id);
    this.known = ok ? "here" : "later";
    this.tabs = ok ? tabs : null;
    await this.placeIs(r?.game ?? null, ask);
  }

  /** The place's commune, as the server said it. */
  private async placeIs(game: Preview["game"], ask = ++this.asked): Promise<void> {
    this.game = game;
    this.refresh();
    this.crumbs();
    const c = game?.commune;
    if (!c) return;
    const p = await place(depOf(c.town ?? c.code));
    if (!this.alive || ask !== this.asked) return;
    this.depName = p?.departement?.name ?? null;
    this.crumbs();
  }

  /** The network is back: what the send is worth can be asked. */
  private onOnline = (): void => {
    if (this.known === "later" && this.step !== "place") void this.locate();
  };

  /** What the send will be paid, as the API pays it; null: not known here (`known`). */
  private worth(): Worth | null {
    if (this.known !== "here") return null;
    const game = this.there();
    return worthOf(
      this.shown(),
      {
        kind: game?.kind ?? "unknown",
        owner: "unknown",
        known: {},
        commune: game?.commune?.code ?? null,
        counted: false,
        isNew: true,
      },
      game ? this.tabs : null,
    );
  }

  /** The lines the send tells something of, and what it earns (`later`: worked out by it). */
  tally(): { count: number; points: number | "later" | null } {
    return {
      count: this.shown().informed().length,
      // Refused where it stands: nothing is to be worked out.
      points: this.offLand
        ? null
        : (this.worth()?.total ?? (this.known === "later" ? "later" : null)),
    };
  }

  /** A line's value as the draft holds it, in the sheet's words. */
  private value(d: Draft, info: Info): { value: string; small?: string } {
    const c = d.changes;
    const said = (v: string | undefined, f: (a: string) => string) =>
      v === undefined || v === "unknown" ? t("go.modifier.dunno") : f(v);
    switch (info) {
      case "position":
        return { value: this.street(this.at()) ?? t("go.fiche.no_street") };
      case "shape": {
        const n = typeof c.domes === "number" ? c.domes : undefined;
        return {
          value: c.shape === "unknown" ? t("go.modifier.dunno") : t(`go.fiche.kind.${d.kindNow()}`),
          ...(n !== undefined ? { small: t("go.modifier.count_value", { n }) } : {}),
        };
      }
      case "owner": {
        const op = c.operator;
        if (!op) return { value: t("go.modifier.dunno") };
        if (op.proposed)
          return { value: t("go.modifier.operator.proposed", { name: op.proposed }) };
        return { value: op.name ?? said(op.answer, (a) => t(`go.modifier.owner.${a}`)) };
      }
      case "height":
        return { value: said(c.height, (a) => t(`go.modifier.height.${a}`)) };
      case "direction": {
        const deg = c.direction;
        if (typeof deg !== "number") return { value: t("go.modifier.dunno") };
        return { value: t("go.modifier.map.value", { deg, dir: compassWord(deg) }) };
      }
      default:
        return { value: said(c.tilt, (a) => t(`go.fiche.tilt.${a}`)) };
    }
  }

  /** What the infos step shows: the gauge, the name, the rarity, the six lines. */
  infosVals() {
    const d = this.shown();
    const answered = d.answered();
    const offered = d.offered().filter((i) => !answered.includes(i));
    const informed = d.informed();
    const pending = d.pending().length;
    const worth = this.worth();
    const arc = ARC6.map((p, i) => ({ d: p, cls: i < pending ? "pd" : "" }));
    const small = ARC6_SMALL.map((p, i) => ({ d: p, cls: arc[i].cls }));
    const rar = worth
      ? rarityLook(worth.step ?? "common", t)
      : unknownRarity(t(this.known === "later" ? "go.ajouter.rarity_later" : "go.fiche.reading"));
    const rows = (RULES.infos as Info[]).map((info) => {
      const can = opens(d, info);
      const changed = answered.includes(info);
      const open = this.open === info;
      const auto = offered.includes(info);
      const word = info === "direction" || info === "tilt";
      const live = open ? (this.mode?.live() ?? null) : null;
      const read: { value: string; small?: string } = auto
        ? {
            value: word ? t(`go.modifier.offered.${info}`) : t("go.fiche.offered"),
            ...(word ? { small: t("go.modifier.offered.small") } : {}),
          }
        : live !== null
          ? { value: live }
          : changed
            ? this.value(d, info)
            : {
                value: unsurveyed(info, t),
                // Asked once the shape is known, as the sheet says it.
                ...(can ? {} : { small: t("go.fiche.after_shape") }),
              };
      const small = read.small ?? "";
      const line = t(`go.fiche.line.${info}`);
      const got = informed.includes(info) || auto;
      const pts = can || auto ? (worth?.lines[info] ?? 0) : 0;
      const verb = t(
        `go.fiche.verb.${changed ? (info === "position" ? "move" : "modify") : "survey"}`,
      );
      const shown = small ? `${read.value}, ${small}` : read.value;
      const edit = (e: { preventDefault(): void }) => {
        e.preventDefault();
        this.edit(info);
      };
      return {
        info,
        liCls: open ? "opn" : changed ? "chg" : auto ? "auto" : "",
        ptCls: got ? "pt got" : "pt",
        icon: ICONS[info],
        iconCls: got || live !== null ? "g7 ok" : "g7",
        key: `${line} `,
        value: `${read.value} `,
        small: small ? `${small} ` : "",
        vCls: !changed && !auto && live === null ? "v no" : "v",
        points: pts > 0 ? t("go.fiche.points", { n: pts }) : "",
        label:
          pts > 0
            ? t("go.fiche.row_label", { line, value: shown, verb, points: pts })
            : t("go.fiche.row_label_done", { line, value: shown, verb }),
        cls: "",
        href: can ? "#" : null,
        pencil: can,
        expanded: can ? open : undefined,
        edit: can ? edit : null,
        key9: can
          ? (e: { preventDefault(): void; key: string }) => {
              if (e.key === " ") edit(e);
            }
          : null,
      };
    });
    return {
      kind: kindOf(d.kindNow()),
      stickerSize: gaugeSticker(kindOf(d.kindNow())),
      gaugeLabel: t(pending ? "go.fiche.gauge_pending" : "go.fiche.gauge", { n: 0, m: pending }),
      arc,
      small,
      n: pending,
      ...nameParts(this.nameNow()),
      rename: (e: Event) => {
        e.preventDefault();
        this.askName();
      },
      rar,
      rows,
    };
  }

  /** A row's pencil: its choices in place, or the map for the place and the direction. */
  private edit(info: Info): void {
    if (this.open === info) {
      this.closeLine(true);
      return;
    }
    if (!opens(this.draft, info)) return;
    this.keepShown(() => {
      if (onMap(info)) this.openOnMap(info);
      else this.openLine(info);
    });
  }

  /** `next` once what the line open on the map shows is kept, as « valider » keeps it: before
   * another line opens, before the send. A line that does not take it stays open and says why. */
  private keepShown(next: () => void): void {
    if (!this.mode?.answered()) next();
    else if (this.mode.put(this.draft)) this.answered(false, next);
    else this.mode.refuse();
  }

  private slot(info: Info): HTMLElement | null {
    return this.root.querySelector<HTMLElement>(
      `[data-go='ajouter.slot-line'][data-slot='${info}']`,
    );
  }

  private pencil(info: Info): HTMLElement | null {
    return (
      this.slot(info)?.parentElement?.querySelector<HTMLElement>("[data-go='ajouter.edit']") ?? null
    );
  }

  private openLine(info: Info): void {
    this.closeLine(false);
    const slot = this.slot(info);
    if (!slot) return;
    this.open = info;
    const host: LineHost = {
      draft: this.draft,
      pick: (part: Part, a: string) => {
        this.draft.set(part, a);
        this.refresh();
      },
      pickName: (n) => {
        this.draft.pickName(n);
        this.refresh();
      },
      typeName: (n) => {
        if (this.draft.typeName(n)) this.refresh();
      },
      propose: (name) => {
        if (this.draft.propose(name)) this.refresh();
      },
      operators: () => ({ list: this.operators, failed: this.failed }),
    };
    this.line = mountDc(slot, LineView, { info, host }, lineTemplate, {
      afterRender: drawStickers,
    });
    if (info === "owner" && !this.operatorsAsked) void this.loadOperators();
    this.refresh();
    this.fit();
    this.grown.observe(slot);
    focusLine(slot);
    this.inView = keepInView(slot);
  }

  private openOnMap(info: MapLine): void {
    this.closeLine(false);
    const slot = this.slot(info);
    if (!slot) return;
    this.open = info;
    this.stand(false);
    this.before = { move: this.draft.changes.move, at: this.draft.cam.lngLat };
    this.mode = new MapMode(
      this.mapHost(() => this.answered(true)),
      info,
      slot,
    );
    this.refresh();
    this.grown.observe(slot);
  }

  /** The place as it was when a line opened on the map. */
  private before: { move?: Moved; at: [number, number] } = { at: [0, 0] };

  /** The line open on the map answered (« valider », « envoyer »): closed; the camera put
   * elsewhere, its neighbours and its commune may be others. */
  private answered(focus: boolean, next: () => void = () => {}): void {
    const { move, at } = this.before;
    const said = this.mode?.place();
    this.closeLine(focus);
    if (this.draft.changes.move === move || metresBetween(at, this.at()) < SAME_M) {
      next();
      return;
    }
    if (said && said.build_id === this.tabs?.build_id) void this.placeIs(said.game ?? null);
    else void this.locate();
    this.placed(next, () => {
      this.draft.setMove(move);
      this.draft.cam.lngLat = at;
    });
  }

  private closeLine(focus: boolean): void {
    const was = this.open;
    this.mode?.close();
    this.mode = null;
    this.grown.disconnect();
    this.inView?.();
    this.inView = null;
    this.line?.unmount();
    this.line = null;
    this.open = null;
    this.refresh();
    if (focus && was) this.pencil(was)?.focus();
  }

  /** Every listed name and the ones around (POST /api/operators, the add's place: the camera
   * does not exist yet), or what the device knows of them (modifier/owners.ts). */
  private async loadOperators(): Promise<void> {
    this.operatorsAsked = true;
    this.failed = null;
    const m = this.draft.changes.move;
    const here = () => ownersAround(this.ctx.map, this.ctx.meta.operators, this.at());
    if (this.alone) this.operators = here();
    else
      try {
        const r = await this.ctx.call<Operators>("POST", "/api/operators", {
          lon: m?.lon ?? this.at()[0],
          lat: m?.lat ?? this.at()[1],
          placement: "free",
        });
        if (!Array.isArray(r?.all) || !Array.isArray(r?.near)) throw new Error("operators");
        this.operators = r;
      } catch (e) {
        this.operators = isNetworkError(e) ? here() : null;
        this.failed = this.operators ? null : "error";
      }
    if (!this.alive) return;
    this.line?.update();
    this.line?.view.look();
  }

  /** Escape closes the open line before the shell closes the panel. */
  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !this.open || this.dialog) return;
    e.stopPropagation();
    e.preventDefault();
    this.closeLine(true);
  };

  // --- the name and the send --------------------------------------------------------------

  /** « envoyer »: what the screen shows, its name as it is displayed. The line open on the map is
   * validated first: nothing leaves when it does not take its answer. */
  send(): void {
    if (this.dialog || this.busy) return;
    this.keepShown(() => void this.leave());
  }

  /** The name's window (its pencil): what « renommer » takes is the name, whatever the shape becomes. */
  private askName(): void {
    if (this.dialog || this.busy) return;
    this.dialog = openNames({
      name: this.nameNow(),
      submit: async (name) => {
        this.chosen = name;
        this.said = "";
        return waitingWithAdd(name);
      },
      closed: () => {
        this.dialog = null;
        if (!this.alive) return;
        this.refresh();
        // What opened it (WebKit gives a tapped link no focus to go back to).
        this.root.querySelector<HTMLElement>("[data-go='ajouter.rename']")?.focus();
      },
    });
  }

  /** The add and its answers queued in one transaction, the name with the add; then the
   * camera's sheet, which plays the points (collectSent). */
  private async leave(): Promise<void> {
    const queue = this.queue();
    this.said = queue ? "" : t("go.ajouter.send.closed");
    this.busy = queue !== null;
    this.refresh();
    if (!queue) return;
    const ctx = this.ctx;
    const d = this.draft;
    const items = d.items({
      build_id: ctx.meta.build_id,
      day: today(),
      on_site: await onSite(d.origin(), ctx.meta.participation),
    });
    const add: Sending = items[0];
    const town = this.there()?.commune?.name;
    const place = [this.street(this.at()), town && shortPlace(town)].filter(Boolean).join(", ");
    if (place) add.place = place;
    // The one drawn is the API's own, from the camera and its shape: nothing to say.
    if (this.chosen !== null) add.body.name = this.chosen;
    // Nobody's: it waits here, and the window that publishes it shows it.
    const alone = this.alone;
    if (alone) {
      const about: About = {
        name: this.nameNow(),
        kind: kindOf(d.kindNow()),
        place,
        points: this.worth()?.total ?? null,
      };
      for (const i of items as Sending[]) i.about = about;
    }
    // Answered, refused, or long in coming (the sheet then says what waits).
    const added = new Promise<void>((done) => {
      const end = () => {
        offSent();
        offItems();
        done();
      };
      const offSent = queue.onSent((uuid) => {
        if (uuid === add.uuid) end();
      });
      const offItems = queue.onItems(() => {
        if (queue.refusal(d.cam.id)) end();
      });
      window.setTimeout(end, ADDED_WAIT_MS);
    });
    // Refused while the add is there, its foot says it: not the map's counter too.
    const hush = queue.onRefusal((camera) => camera === d.cam.id);
    await queue.addAll(items);
    collectSent(
      queue,
      items.map((i) => i.uuid),
      d.cam.id,
      true,
    );
    // The API has the camera by the time its sheet asks for it (else the sheet waits and asks).
    if (!alone) await added;
    hush();
    // The API refused it (the queue drops what a 4xx says no to): the draft is there for another
    // try, its name's own rule said.
    const refused = queue.refusal(d.cam.id);
    // Its screen gone while it left, nobody reads the foot: the refusal is kept, and said on
    // the map's counter.
    if (refused && this.alive) {
      queue.forgetRefusal(d.cam.id);
      this.busy = false;
      this.said = whyAddRefused(refused.code);
      this.refresh();
      return;
    }
    this.busy = false;
    this.drop();
    if (refused) return;
    if (this.alive) this.handOver(queue);
    // Replacing the add's step: closing the new camera's sheet must not bring the add back.
    if (this.alive) {
      opensItself(d.cam.id);
      await ctx.go({ cam: d.cam.id }, { replace: true });
      if (alone) askToPublish(ctx, d.cam.id);
      else keyboardInSheet();
    }
  }

  /** The camera as she has drawn it stays on the map while its sheet opens and its send leaves, until
   * the map has it (aftersend.ts): not a hole of the time the network takes. What does not leave,
   * the device's queue draws (modifier/waiting.ts). */
  private handOver(queue: Queue): void {
    const { standing } = this;
    const { id } = this.draft.cam;
    const stays = () => {
      if (queue.taken(id).size) return false;
      const add = queue.waiting(id).find((i) => i.body.kind === "add");
      return !add || add.tries > 0 || queue.needsLogin || queue.limited;
    };
    if (!standing || stays()) return;
    this.standing = null;
    const off = queue.onItems(() => {
      if (stays()) letGo(id);
    });
    keepDrawn(id, () => {
      off();
      standing.remove();
    });
  }

  stop(): void {
    this.alive = false;
    leaveAdd(this.step === "place" || this.done ? null : this.draft.adding);
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("online", this.onOnline);
    window.removeEventListener("resize", this.onSize);
    this.unseen?.();
    this.unhere?.();
    this.lowered.disconnect();
    for (const off of this.unpress) off();
    this.grown.disconnect();
    this.sizes?.disconnect();
    this.dialog?.close();
    this.inView?.();
    this.mode?.close();
    this.line?.unmount();
    this.layer?.remove();
    this.stand(false);
    this.foot?.unmount();
    this.view?.unmount();
    const foot = this.ctx.host.foot;
    if (this.footBox.parentElement === foot) {
      foot.replaceChildren();
      foot.hidden = true;
    }
    this.mode = this.layer = this.view = this.foot = this.line = null;
  }
}

export async function mount(host: HTMLElement, _params: Params, ctx: Ctx): Promise<Mounted> {
  // A build without the questions (before them): nothing to add.
  if (!ctx.meta.participation?.questions) {
    queueMicrotask(() => void ctx.close());
    return { unmount() {} };
  }
  // One left under way on this device is taken up again.
  await keptReady();
  if (!ctx.current()) return { unmount() {} };
  const camera = (ctx as LegacyCtx).legacy?.camera;
  const street = (at: [number, number]) => camera?.street(at) ?? null;
  const add = new Add(
    ctx,
    host,
    // The place's once put, wherever the map is since.
    (at) => {
      const name = streetBy(ctx.map, street, at);
      return name === undefined ? street(at) : name;
    },
    () => camera?.queue() ?? null,
    (at) => camera?.communeAt(at) ?? null,
  );
  add.start();
  return {
    unmount() {
      add.stop();
      delete document.getElementById("go")?.dataset.adding;
    },
  };
}
