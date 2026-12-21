// « + ajouter » on the new screens (G-Ajouter, G-Ajouter-infos, G-Noms a): the camera's place on
// the map (the map slides under the fixed pin: modifier/carte.ts MapMode, the line « position »
// of an add), « déjà sur la carte ? » when cameras are near (a pick opens its sheet, « non, une
// autre → » goes on), what is seen, the name, the send, the after-send. One screen of the shell's
// panel (on a phone its sheet), `?ajouter`; the steps are this module's. Everything drawn at a
// point of the map lives in the map's container through participate/overlay.ts. Test hooks:
// data-go="ajouter.*".
import type { Map as MlMap } from "maplibre-gl";
import { t } from "../../i18n.ts";
import { KINDS, type Kind } from "../../icons.ts";
import { metresBetween } from "../../participate/onsite.ts";
import { overMap, placeOnMap } from "../../participate/overlay.ts";
import { addedId } from "../../participate/queue.ts";
import { type Mounted as Dc, mount as mountDc, View } from "../dc.ts";
import { factsFromTile, lineText } from "../fiche/model.ts";
import { cameraName } from "../game/names.ts";
import { LIVE_CAMERAS } from "../livelayers.ts";
import { MapMode, ProposedPin } from "../modifier/carte.ts";
import { Draft } from "../modifier/draft.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import "../fiche/fiche.css";
import "../modifier/ligne.css";
import "./ajouter.css";
import template from "./ajouter.html?raw";

/** Where a add's duplicate check looks when the build gives no radius (rules/participation.yaml
 * add.duplicate_m, the old editor's default). */
const DUPLICATE_M = 5;
const SVG = "http://www.w3.org/2000/svg";

export type Step = "place" | "near";

/** A camera near the place: what « déjà sur la carte ? » lists. */
export type Near = {
  id: string;
  at: [number, number];
  m: number;
  kind: Kind;
  name: string;
  sub: string;
};

const kindOf = (k: unknown): Kind =>
  (KINDS as readonly string[]).includes(String(k)) ? (String(k) as Kind) : "unknown";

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
      name: props.name ? String(props.name) : cameraName(id, kind, Number(props.n ?? 0)).text,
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
    for (const n of list) {
      const a = document.createElement("a");
      a.className = "mk7 fr";
      a.href = href(n.id);
      a.dataset.go = "ajouter.near-mark";
      a.dataset.camera = n.id;
      a.setAttribute("aria-label", t("go.ajouter.near.marker", { name: n.name }));
      const sk = stickerSvg(n.kind, { size: 38 });
      sk.classList.add("sk");
      a.append(sk);
      a.addEventListener("click", (e) => {
        e.preventDefault();
        open(n.id);
      });
      this.over.append(a);
      this.marks.push({ el: a, at: n.at });
    }
    overMap(map, this.over);
    map.on("move", this.place);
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
    this.over.remove();
  }
}

// --- the screen -----------------------------------------------------------------------------

type Props = { add: Add };

class AddView extends View<Props, object> {
  renderVals() {
    const a = this.props.add;
    return {
      step: a.step,
      onPlace: a.step === "place",
      onNear: a.step === "near",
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
      t: {
        title: t("go.ajouter.place.title"),
        hint: t("go.ajouter.place.hint"),
        nearLabel: t("go.ajouter.near.label"),
        nearTitle: t("go.ajouter.near.title"),
        cancel: t("go.ajouter.near.cancel"),
        other: t("go.ajouter.near.other"),
      },
    };
  }
}

/** The add under way: its draft, its step, what it drew on the map. */
export class Add {
  step: Step = "place";
  near: Near[] = [];
  readonly draft: Draft;
  private mode: MapMode | null = null;
  private pin: ProposedPin | null = null;
  private layer: NearLayer | null = null;
  private view: Dc<AddView> | null = null;
  private alive = true;

  constructor(
    readonly ctx: Ctx,
    private root: HTMLElement,
    private street: (at: [number, number]) => string | null,
  ) {
    const q = ctx.meta.participation.questions;
    if (!q) throw new Error("ajouter: no questions");
    const uuid = crypto.randomUUID();
    const c = ctx.map.getCenter();
    this.draft = new Draft(
      {
        id: addedId(uuid),
        lngLat: [c.lng, c.lat],
        props: { k: "unknown", kc: 0, d: -1, o: "unk", hc: 0 },
      },
      q,
      uuid,
    );
  }

  start(): void {
    this.view = mountDc(this.root, AddView, { add: this as Add }, template, {
      afterRender: (r) => this.rendered(r),
    });
    this.ctx.host.label(t("go.ajouter.panel_label"));
    this.crumbs();
  }

  private crumbs(): void {
    this.ctx.host.crumbs([
      { label: t("go.fiche.crumb_map"), onPick: () => void this.ctx.close() },
      { label: t("go.ajouter.crumb") },
    ]);
  }

  /** The street and the commune's words for the place (« non lu » when none). */
  where(): string {
    const at = this.draft.changes.move?.at ?? this.draft.cam.lngLat;
    return this.street(at) ?? t("go.fiche.unread");
  }

  /** The view drawn: what the step needs in it (the map mode's slot, the stickers). */
  private rendered(root: Element): void {
    if (!this.alive) return;
    for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
      const kind = slot.dataset.sticker ?? "";
      if (!kind || slot.dataset.drawn === kind) continue;
      slot.replaceChildren(stickerSvg(kind as Kind, { size: Number(slot.dataset.size) || 34 }));
      slot.dataset.drawn = kind;
    }
    const slot = root.querySelector<HTMLElement>("[data-go='ajouter.slot']");
    if (this.step === "place" && slot && !this.mode) this.openPlace(slot);
  }

  private update(): void {
    this.view?.update();
  }

  // --- the place ------------------------------------------------------------------------

  private openPlace(slot: HTMLElement): void {
    const ctx = this.ctx;
    const before = this.draft.changes.move;
    this.layer?.remove();
    this.layer = null;
    this.pin?.show(null);
    this.mode = new MapMode(
      {
        map: ctx.map,
        draft: this.draft,
        est: () => ctx.estimate(),
        half: () => ctx.host.sheet("half"),
        moveMax: ctx.meta.participation.move_max_m,
        moved: (at) => this.street(at) ?? t("go.fiche.unread"),
        done: () => {
          if (!this.alive) return;
          // « valider » posts a new move; « annuler » leaves the add.
          if (this.draft.changes.move === before) this.abandon();
          else this.placed();
        },
        changed: () => undefined,
      },
      "position",
      slot,
    );
  }

  /** The place validated: the cameras near it, else on to what is seen. */
  private placed(): void {
    this.mode?.close();
    this.mode = null;
    const at = this.draft.cam.lngLat;
    this.pin ??= new ProposedPin(this.ctx.map);
    this.pin.show(at);
    const m = this.ctx.meta.participation.add?.duplicate_m ?? DUPLICATE_M;
    this.near = nearby(this.ctx.map, at, m, (id) => this.ctx.live.liveState(id) === "removed");
    if (this.near.length) {
      this.step = "near";
      this.layer = new NearLayer(
        this.ctx.map,
        at,
        m,
        this.near,
        (id) => this.openCamera(id),
        (id) => this.ctx.href({ cam: id }),
      );
      this.update();
      this.root.querySelector<HTMLElement>("[data-go='ajouter.near-other']")?.focus();
      return;
    }
    this.other();
  }

  /** « non, une autre → » (or no camera near): what is seen. */
  other(): void {
    this.layer?.remove();
    this.layer = null;
    this.update();
  }

  openCamera(id: string): void {
    void this.ctx.go({ cam: id });
  }

  /** Nothing sent: back to the map. */
  abandon(): void {
    void this.ctx.close();
  }

  stop(): void {
    this.alive = false;
    this.mode?.close();
    this.layer?.remove();
    this.pin?.remove();
    this.view?.unmount();
    this.mode = this.layer = this.pin = this.view = null;
  }
}

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  // Signed out, or contributions without questions (a build before them): nothing to add.
  if (ctx.session().state !== "signed" || !ctx.meta.participation?.questions) {
    queueMicrotask(() => void ctx.close());
    return { unmount() {} };
  }
  const street = (at: [number, number]) =>
    (
      ctx as Ctx & { legacy?: { camera: { street(at: [number, number]): string | null } } }
    ).legacy?.camera.street(at) ?? null;
  const add = new Add(ctx, host, street);
  add.start();
  const root = document.getElementById("go");
  if (root) root.dataset.adding = "";
  return {
    unmount() {
      if (root) delete root.dataset.adding;
      add.stop();
    },
  };
}
