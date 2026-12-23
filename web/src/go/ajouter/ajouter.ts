// « + ajouter » on the new screens (G-Ajouter, G-Ajouter-infos, G-Noms a): the camera's place on
// the map (the camera itself, « ? » until its shape is said, put where it stands:
// modifier/carte.ts MapMode, the line « position » of an add), « déjà sur la carte ? » when cameras are near (a pick opens its sheet, « non, une
// autre → » goes on), what is seen (the sheet's lines, answered in place as « Modifier »'s are),
// the name, the send, the after-send. One screen of the shell's panel (on a phone its sheet),
// `?ajouter`; the steps are this module's. Everything drawn at a point of the map lives in the
// map's container through participate/overlay.ts. Test hooks: data-go="ajouter.*".
import type { Map as MlMap } from "maplibre-gl";
import { shortPlace } from "../../arrondissements.ts";
import { t } from "../../i18n.ts";
import type { Kind } from "../../icons.ts";
import { isPhone } from "../../layout.ts";
import { isNetworkError, type Preview } from "../../participate/api.ts";
import { metresBetween, onSite } from "../../participate/onsite.ts";
import { overMap, placeOnMap } from "../../participate/overlay.ts";
import type { Listed, Operators } from "../../participate/questions.ts";
import { addedId, type Queue, today } from "../../participate/queue.ts";
import { placeSteps } from "../crumbs.ts";
import { type GoTables, place, tables } from "../data.ts";
import { type Mounted as Dc, mount as mountDc, View } from "../dc.ts";
import { collectSent, endSent } from "../fiche/aftersend.ts";
import {
  ARC6,
  depOf,
  factsFromTile,
  ICONS,
  lineText,
  rarityLook,
  unknownRarity,
} from "../fiche/model.ts";
import { cameraName } from "../game/names.ts";
import { type Info, RULES } from "../game/rules.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { LIVE_CAMERAS } from "../livelayers.ts";
import { compassWord, type MapLine, MapMode } from "../modifier/carte.ts";
import { Draft, type Part } from "../modifier/draft.ts";
import { type KeptAdd, keepAdd, keptAdd } from "../modifier/kept.ts";
import { lessMotion } from "../modifier/lifted.ts";
import lineTemplate from "../modifier/ligne.html?raw";
import { drawStickers, focusLine, keepInView, type LineHost, LineView } from "../modifier/ligne.ts";
import { Standing } from "../modifier/standing.ts";
import { type Worth, worthOf } from "../modifier/worth.ts";
import type { Params } from "../router.ts";
import { gaugeSticker, stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import "../fiche/fiche.css";
import "../modifier/ligne.css";
import "./ajouter.css";
import template from "./ajouter.html?raw";
import { type Dialog, kindOf, type NameChoice, openNames } from "./noms.ts";
import footTemplate from "./pied.html?raw";
import { whyAddRefused } from "./refus.ts";

/** Where an add's duplicate check looks when the build gives no radius (rules/participation.yaml
 * add.duplicate_m, the old editor's default). */
const DUPLICATE_M = 5;
const SVG = "http://www.w3.org/2000/svg";
/** The add's answer awaited before the camera's sheet opens (ms): the sheet asks the API. */
const ADDED_WAIT_MS = 3000;
/** The listed names last received in this session: offline, the search still has them. */
let lastAll: Listed[] = [];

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
    const r = Math.abs(this.map.project(east).x - p.x);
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
        a.abandon();
      },
      other: (e: Event) => {
        e.preventDefault();
        a.other();
      },
      ...infos,
      t: {
        title: t("go.ajouter.place.title"),
        hint: t("go.ajouter.place.hint"),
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
        a.ask();
      },
      t: { abandon: t("go.ajouter.foot.abandon"), send: t("go.ajouter.foot.send") },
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
  private line: Dc<LineView> | null = null;
  private inView: (() => void) | null = null;
  private open: Info | null = null;
  private operators: Operators | null = null;
  private operatorsAsked = false;
  private failed: "offline" | "error" | null = null;
  private dialog: Dialog | null = null;
  /** The name: the n-th draw, or one written. */
  private nameN = 0;
  private custom: string | null = null;
  private alive = true;
  /** The add taken up again (kept.ts). */
  private back: KeptAdd | null = null;
  private done = false;

  constructor(
    readonly ctx: Ctx,
    private root: HTMLElement,
    private street: (at: [number, number]) => string | null,
    private queue: () => Queue | null,
  ) {
    const q = ctx.meta.participation.questions;
    if (!q) throw new Error("ajouter: no questions");
    // One left under way here (the page loaded again, Back, a camera looked at): taken up again.
    // The map elsewhere: she adds another.
    const kept = keptAdd(this.who());
    this.back = kept && ctx.map.getBounds().contains(kept.at) ? kept : null;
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
      this.nameN = this.back.draw;
      this.custom = this.back.name ?? null;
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
      draw: this.nameN,
      ...(this.custom === null ? {} : { name: this.custom }),
      ...(this.step === "near" ? { near: true } : {}),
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
    const list: { label: string; onPick?: () => void }[] = [
      { label: t("go.fiche.crumb_map"), onPick: () => void this.ctx.go({}) },
    ];
    if (c)
      for (const s of placeSteps({
        code: c.code,
        name: c.name,
        dep: depOf(c.town ?? c.code),
        depName: this.depName,
        cityName: c.town_name,
      }))
        list.push({
          label: s.label,
          onPick: () => void this.ctx.go(s.dep ? { dep: s.dep } : { insee: s.insee ?? null }),
        });
    list.push({ label: t("go.ajouter.crumb") });
    this.ctx.host.crumbs(list);
  }

  start(): void {
    endSent();
    this.frame();
    this.view = mountDc(this.root, AddView, { add: this as Add }, template, {
      afterRender: (r) => this.rendered(r),
    });
    this.ctx.host.label(t("go.ajouter.panel_label"));
    this.crumbs();
    window.addEventListener("keydown", this.onKey, true);
    window.addEventListener("online", this.onOnline);
    // The sheet the send opens: its code here before the network may go.
    void import("../fiche/fiche.ts").catch(() => {});
    if (!this.back) return;
    if (!this.back.near) {
      void this.locate();
      this.other();
      // Its street is read on the map, which may still be coming.
      this.ctx.map.once("idle", () => {
        if (this.alive) this.refresh();
      });
    } else if (this.ctx.map.loaded()) this.placed();
    // The cameras around are the map's, once it has them.
    else
      this.ctx.map.once("idle", () => {
        if (this.alive && this.step === "near" && !this.layer) this.placed();
      });
  }

  /** « rue de Brest, Lyon 2e »: the place's street (« sans rue proche » when none) and its commune,
   * once known. */
  where(): string {
    const street = this.street(this.at()) ?? t("go.fiche.no_street");
    const commune = this.game?.commune?.name;
    return commune ? `${street}, ${shortPlace(commune)}` : street;
  }

  private at(): [number, number] {
    return this.draft.changes.move?.at ?? this.draft.cam.lngLat;
  }

  /** A line is being answered on the map. */
  get onMap(): boolean {
    return this.mode !== null;
  }

  nameNow(): string {
    const d = this.draft;
    return this.custom ?? cameraName(d.cam.id, d.kindNow(), this.nameN).text;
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
    if (this.step !== "infos") return;
    const foot = this.ctx.host.foot;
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

  private openPlace(slot: HTMLElement): void {
    const before = this.draft.changes.move;
    this.mode = new MapMode(
      this.mapHost(() => {
        // « valider » posts a new move; « annuler » leaves the add.
        if (this.draft.changes.move === before) this.abandon();
        else this.placed();
      }),
      "position",
      slot,
    );
  }

  private mapHost(done: () => void) {
    const ctx = this.ctx;
    return {
      map: ctx.map,
      draft: this.draft,
      est: () => ctx.estimate(),
      half: () => ctx.host.sheet("half"),
      moveMax: ctx.meta.participation.move_max_m,
      moved: (at: [number, number]) => this.street(at) ?? t("go.fiche.no_street"),
      done: () => {
        if (this.alive) done();
      },
      changed: () => {
        // Not while the mode is being made (it says its value from its start).
        if (this.alive && this.mode && this.step === "infos") this.refresh();
      },
    };
  }

  /** The place validated: the cameras near it, else on to what is seen. */
  private placed(): void {
    this.mode?.close();
    this.mode = null;
    const at = this.draft.cam.lngLat;
    void this.locate();
    const m = this.ctx.meta.participation.add?.duplicate_m ?? DUPLICATE_M;
    this.near = nearby(this.ctx.map, at, m, (id) => this.ctx.live.liveState(id) === "removed");
    if (this.near.length) {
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
      this.clearWindow(at, m);
      // After the map mode's own close has given the focus back to what it came from.
      setTimeout(() => {
        if (this.alive && this.step === "near")
          this.root.querySelector<HTMLElement>("[data-go='ajouter.near-other']")?.focus();
      }, 0);
      return;
    }
    this.other();
  }

  /** The place and its radius out from under the window, on a phone taller than the place's. */
  private clearWindow(at: [number, number], m: number): void {
    const map = this.ctx.map;
    const panel = this.root.closest<HTMLElement>("[data-go='shell.panel']");
    if (!panel || panel.offsetWidth < map.getContainer().clientWidth / 2) return;
    const p = map.project(at);
    const south = map.project([at[0], at[1] - m / 110_574]);
    const over = Math.min(south.y, p.y + 90) - (panel.offsetTop - 12);
    if (over > 0) map.panBy([0, over], { duration: lessMotion() ? 0 : 250 });
  }

  /** « non, une autre → » (or no camera near): what is seen. */
  other(): void {
    this.layer?.remove();
    this.layer = null;
    this.step = "infos";
    this.frame();
    // The lines to read and answer: a phone's sheet opens full (a line on the map brings it to half).
    this.overHalf();
    this.ctx.host.sheet("full");
    this.refresh();
  }

  /** On a phone, the place in the middle of the strip a half sheet leaves to the map: the window it
   * was put with left it lower, under the sheet as soon as she lowers it to see the map. */
  private overHalf(): void {
    if (!isPhone()) return;
    const { map, host } = this.ctx;
    host.sheet("half");
    const pad = this.ctx.freePadding();
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    const p = map.project(this.at());
    map.panBy([p.x - w / 2, p.y - (pad.top + h - pad.bottom) / 2], { duration: 0 });
  }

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
  private depName: string | null = null;
  private tabs: GoTables | null = null;
  private known: "asking" | "here" | "later" = "asking";
  private asked = 0;

  /** The place's commune and the kind a new camera has, from the API that will pay the send. */
  private async locate(): Promise<void> {
    const ask = ++this.asked;
    const m = this.draft.changes.move;
    this.known = "asking";
    const [tabs, r] = await Promise.all([
      tables(),
      this.ctx
        .call<Preview>("POST", "/api/modify/preview", {
          add: true,
          lon: m?.lon ?? this.at()[0],
          lat: m?.lat ?? this.at()[1],
        })
        .catch(() => null),
    ]);
    if (!this.alive || ask !== this.asked) return;
    // Another build's tables say nothing of this one's rarities.
    const ok = r?.game === null || (r?.game && tabs?.build_id === r.build_id);
    this.known = ok ? "here" : "later";
    this.game = r?.game ?? null;
    this.tabs = this.game ? tabs : null;
    this.refresh();
    this.crumbs();
    const c = this.game?.commune;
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
    return worthOf(
      this.draft,
      {
        kind: this.game?.kind ?? "unknown",
        owner: "unknown",
        known: {},
        commune: this.game?.commune?.code ?? null,
        counted: false,
        isNew: true,
      },
      this.tabs,
    );
  }

  /** The lines the send tells something of, and what it earns (`later`: worked out by it). */
  tally(): { count: number; points: number | "later" | null } {
    return {
      count: this.draft.informed().length,
      points: this.worth()?.total ?? (this.known === "later" ? "later" : null),
    };
  }

  /** A line's value as the draft holds it, in the sheet's words. */
  private value(info: Info): { value: string; small?: string } {
    const d = this.draft;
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
    const d = this.draft;
    const answered = d.answered();
    const offered = d.offered().filter((i) => !answered.includes(i));
    const informed = d.informed();
    const pending = d.pending().length;
    const worth = this.worth();
    const arc = ARC6.map((p, i) => ({ d: p, cls: i < pending ? "pd" : "" }));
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
            ? this.value(info)
            : {
                value: t("go.fiche.not_surveyed"),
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
      n: pending,
      name: this.nameNow(),
      rename: (e: Event) => {
        e.preventDefault();
        this.askName(false);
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
    if (onMap(info)) this.openOnMap(info);
    else this.openLine(info);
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
      propose: (name) => {
        if (this.draft.propose(name)) this.refresh();
      },
      operators: () => ({
        list: this.operators ?? (lastAll.length ? { near: [], all: lastAll } : null),
        failed: this.failed,
      }),
    };
    this.line = mountDc(slot, LineView, { info, host }, lineTemplate, {
      afterRender: drawStickers,
    });
    if (info === "owner" && !this.operatorsAsked) void this.loadOperators();
    this.refresh();
    focusLine(slot);
    this.inView = keepInView(slot);
  }

  private openOnMap(info: MapLine): void {
    this.closeLine(false);
    const slot = this.slot(info);
    if (!slot) return;
    this.open = info;
    this.stand(false);
    const before = this.draft.changes.move;
    this.mode = new MapMode(
      this.mapHost(() => {
        this.closeLine(true);
        // Put elsewhere: its commune, and with it what it is worth, may be another.
        if (this.draft.changes.move !== before) void this.locate();
      }),
      info,
      slot,
    );
    this.refresh();
  }

  private closeLine(focus: boolean): void {
    const was = this.open;
    this.mode?.close();
    this.mode = null;
    this.inView?.();
    this.inView = null;
    this.line?.unmount();
    this.line = null;
    this.open = null;
    this.refresh();
    if (focus && was) this.pencil(was)?.focus();
  }

  /** Every listed name and the ones around (POST /api/operators, the add's place: the camera
   * does not exist yet). */
  private async loadOperators(): Promise<void> {
    this.operatorsAsked = true;
    this.failed = null;
    const m = this.draft.changes.move;
    try {
      const r = await this.ctx.call<Operators>("POST", "/api/operators", {
        lon: m?.lon ?? this.at()[0],
        lat: m?.lat ?? this.at()[1],
        placement: "free",
      });
      if (!Array.isArray(r?.all) || !Array.isArray(r?.near)) throw new Error("operators");
      this.operators = r;
      lastAll = r.all;
    } catch (e) {
      this.operators = null;
      this.failed = isNetworkError(e) ? "offline" : "error";
    }
    if (this.alive) this.line?.update();
  }

  /** Escape closes the open line before the shell closes the panel. */
  private onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || !this.open || this.dialog) return;
    e.stopPropagation();
    e.preventDefault();
    this.closeLine(true);
  };

  // --- the name and the send --------------------------------------------------------------

  /** « envoyer »: the name first (the draw; « garder » sends). */
  ask(): void {
    this.askName(true);
  }

  /** The name's dialog: from « envoyer » it sends once kept; from the pencil it only keeps. */
  private askName(send: boolean): void {
    if (this.dialog || this.busy) return;
    const d = this.draft;
    const trigger = document.activeElement as HTMLElement | null;
    this.dialog = openNames({
      mode: "draw",
      kind: kindOf(d.kindNow()),
      where: this.where(),
      start: this.nameN,
      drawn: (n) => cameraName(d.cam.id, d.kindNow(), n).text,
      submit: async (choice) => {
        this.choose(choice);
        return send ? this.send(choice) : null;
      },
      closed: () => {
        this.dialog = null;
        if (!this.alive) return;
        this.refresh();
        if (trigger?.isConnected) trigger.focus();
      },
    });
  }

  private choose(choice: NameChoice): void {
    if ("text" in choice) this.custom = choice.text;
    else {
      this.custom = null;
      this.nameN = choice.draw;
    }
  }

  /** The add and its answers queued in one transaction, the name with the add; then the
   * camera's sheet, which plays the points (collectSent). */
  private async send(choice: NameChoice): Promise<string | null> {
    const queue = this.queue();
    if (!queue) return t("go.ajouter.send.closed");
    this.busy = true;
    this.refresh();
    const ctx = this.ctx;
    const d = this.draft;
    const items = d.items({
      build_id: ctx.meta.build_id,
      day: today(),
      on_site: await onSite(d.origin(), ctx.meta.participation),
    });
    const add = items[0];
    if ("text" in choice) add.body.name = choice.text;
    else if (choice.draw > 0) add.body.name_draw = choice.draw;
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
    // Refused while the dialog is there, the dialog says it: not the map's counter too.
    const hush = queue.onRefusal((camera) => camera === d.cam.id);
    await queue.addAll(items);
    collectSent(
      queue,
      items.map((i) => i.uuid),
      d.cam.id,
      true,
    );
    // The API has the camera by the time its sheet asks for it (else the sheet waits and asks).
    await added;
    hush();
    // The API refused it (the queue drops what a 4xx says no to): the draft is there for another
    // try, and the name's own rule is said by the name.
    const refused = queue.refusal(d.cam.id);
    if (refused) {
      queue.forgetRefusal(d.cam.id);
      this.busy = false;
      this.refresh();
      return whyAddRefused(refused.code);
    }
    this.busy = false;
    this.drop();
    // Replacing the add's step: closing the new camera's sheet must not bring the add back.
    if (this.alive) await ctx.go({ cam: d.cam.id }, { replace: true });
    return null;
  }

  stop(): void {
    this.alive = false;
    window.removeEventListener("keydown", this.onKey, true);
    window.removeEventListener("online", this.onOnline);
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

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  // Signed out, or a build without the questions (before them): nothing to add.
  if (ctx.session().state !== "signed" || !ctx.meta.participation?.questions) {
    queueMicrotask(() => void ctx.close());
    return { unmount() {} };
  }
  const camera = (ctx as LegacyCtx).legacy?.camera;
  const add = new Add(
    ctx,
    host,
    (at) => camera?.street(at) ?? null,
    () => camera?.queue() ?? null,
  );
  add.start();
  return {
    unmount() {
      add.stop();
      delete document.getElementById("go")?.dataset.adding;
    },
  };
}
