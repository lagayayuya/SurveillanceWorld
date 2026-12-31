// The filters (C-Filtres): the panel of `?filtres` (the shell's panel host: 500 px at the right,
// the phone's sheet at full height): on a phone the map's legend first, with Standard / Prudent (a wide
// screen has them over its map), then « N caméras à l'écran » and « tout réafficher · n
// cachées », what the map shows of the choices at this zoom, qui filme ?, quelle forme ?, que
// reste-t-il à relever ?, quel exploitant ?, « seulement mes caméras »; in the foot « tout
// effacer » and « voir les N caméras » (back to the map). The state and the map's filtering are filters.ts's (FilterPanel, one per map,
// reached by the map: filtersOf); the panel is one of its skins, drawn again at each render
// (the map's idle and zoom). The address keeps them (`?qui`, `?forme`, `?f`,
// `?op`, `?est`).
import type { FilterPanel, FilterView, MyCamera } from "../../filters.ts";
import { filtersOf } from "../../filters.ts";
import { communesDrawn, onHandover } from "../../handover.ts";
import { t } from "../../i18n.ts";
import { mount as mountDc, View } from "../dc.ts";
import { int } from "../numbers.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import { dropOutline } from "./behind.ts";
import "./filtres.css";
import template from "./filtres.html?raw";
import { MapLegend } from "./legende.ts";
import {
  hiddenCount,
  kindTiles,
  mapNote,
  NOTES,
  operatorExamples,
  remainChips,
  toggledKinds,
  toggledOps,
  type WhoId,
  whoChips,
} from "./model.ts";

type Props = { ctx: Ctx; panel: FilterPanel };
type State = { v: FilterView | null; signed: boolean; estimate: number };
type Mine = { camera: string | null; lng?: number | null; lat?: number | null };

const count = (n: number | null): string | null => (n === null ? null : int(n));
/** A choice's look: pressed, or none in view (out of reach). */
const look = (c: { on: boolean; off: boolean }) => (c.on ? "on" : c.off ? "z" : "");

class FiltersView extends View<Props, State> {
  renderVals() {
    const { panel } = this.props;
    const v = this.state.v;
    const pick = (f: () => void) => (e: { preventDefault(): void }) => {
      e.preventDefault();
      f();
    };
    const who = v
      ? whoChips(v).map((c) => ({
          ...c,
          n: count(c.n),
          cls: look(c),
          label: t(`go.filtres.who.${c.id}`),
          pick: () => c.off || panel.setOps(toggledOps(v, c.id as WhoId)),
        }))
      : [];
    const tiles = v ? kindTiles(v) : [];
    const kinds = tiles.map((k) => ({
      ...k,
      n: count(k.n),
      cls: look(k),
      // « panora-mique » may break: seven to a row leave a word 57 px.
      label: k.id === "panorama" ? t("go.filtres.kind.panorama") : t(`go.commune.kind.${k.id}`),
      pick: () => v && !k.off && panel.setKinds(toggledKinds(v, k.id)),
    }));
    const remain = v
      ? remainChips(v).map((c) => ({
          ...c,
          n: count(c.n),
          cls: look(c),
          label: t(`go.filtres.remain.${c.id}`),
          pick: () => c.off || panel.toggleAdv(c.id, !c.on),
        }))
      : [];
    const hidden = v ? hiddenCount(v) : 0;
    const examples = v ? operatorExamples(v) : "";
    const note = v ? mapNote(v, communesDrawn()) : null;
    const shown = v?.shown ?? null;
    const { meta } = this.props.ctx;
    return {
      estimates: meta.shown_estimates.map((i) => ({
        label: t(`estimate.${meta.estimates[i]}.short`),
        on: i === this.state.estimate,
        cls: i === this.state.estimate ? "on" : "",
        pick: () => panel.setEstimate(i),
      })),
      t: {
        title: t("go.filtres.title"),
        hypothesis: t("go.shell.hypothesis"),
        onScreen:
          !v || v.counted === "ok" || v.counted === "wait"
            ? t("go.filtres.on_screen", { n: shown ?? 2 })
            : t(`go.filtres.uncounted.${v.counted}`),
        retry: t("go.filtres.retry"),
        unknown: t("go.filtres.operator_unknown"),
        who: t("go.filtres.who"),
        kind: t("go.filtres.kind"),
        clear: t("go.filtres.clear"),
        remain: t("go.filtres.remain"),
        operator: t("go.filtres.operator"),
        operatorHint: examples
          ? t("go.filtres.operator_hint", { names: examples })
          : t("go.filtres.operator_hint_none"),
        also: t("go.filtres.also"),
        mine: t("go.filtres.mine"),
        signin: t("go.filtres.signin"),
      },
      shown: count(shown) ?? (!v || v.counted === "wait" ? "…" : null),
      waiting: shown === null && (!v || v.counted === "wait"),
      failed: v?.counted === "failed",
      retry: pick(() => panel.retry()),
      hidden: !v?.active
        ? null
        : hidden
          ? t("go.filtres.reshow", { n: hidden })
          : t("go.filtres.reshow_all"),
      note: note && t(`go.filtres.note.${note}`),
      // The longest of them, unseen: the line keeps its height whichever is said.
      noteRoom: NOTES.map((n) => t(`go.filtres.note.${n}`)).reduce((a, b) =>
        b.length > a.length ? b : a,
      ),
      operatorUnknown: v?.operatorUnknown ?? false,
      reset: pick(() => panel.reset()),
      who,
      kinds,
      kindsOn: tiles.some((k) => k.on),
      clearKinds: pick(() => panel.setKinds([])),
      remain,
      operator: v?.operatorQuery ?? "",
      operators: v?.operators ?? [],
      typeOperator: (e: { target: EventTarget | null }) =>
        panel.setOperator((e.target as HTMLInputElement).value),
      mine: v?.mine ?? false,
      mineBox: v?.mine ? "[x]" : "[ ]",
      signedOut: !this.state.signed,
      toggleMine: (e: { target: EventTarget | null }) =>
        void this.toggleMine((e.target as HTMLInputElement).checked),
      signin: pick(() => void this.props.ctx.go({ compte: "connexion" })),
    };
  }

  /** « Seulement mes caméras »: the cameras the account added, changed or saw on site
   * (GET /api/me/contributions), read again at each press. */
  async toggleMine(on: boolean): Promise<void> {
    const { ctx, panel } = this.props;
    if (!on) {
      panel.setMine(null);
      return;
    }
    try {
      const r = await ctx.call<{ contributions: Mine[] }>("GET", "/api/me/contributions");
      // The latest contribution first (the API's order): its place is the camera's.
      const mine = new Map<string, MyCamera>();
      for (const c of r.contributions)
        if (c.camera && !mine.has(c.camera))
          mine.set(c.camera, {
            id: c.camera,
            at: typeof c.lng === "number" && typeof c.lat === "number" ? [c.lng, c.lat] : null,
          });
      panel.setMine([...mine.values()]);
    } catch {
      // Unread (signed out meanwhile, offline): every camera, the box released.
      panel.setMine(null);
    }
  }
}

/** Every shape's sticker drawn in its slot (once per kind). */
function drawStickers(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
    const kind = slot.dataset.sticker ?? "";
    if (!kind || slot.dataset.drawn === kind) continue;
    slot.replaceChildren(
      stickerSvg(kind as Parameters<typeof stickerSvg>[0], {
        size: Number(slot.dataset.size) || 34,
      }),
    );
    slot.dataset.drawn = kind;
  }
}

/** The foot: « tout effacer », « voir les N caméras » (« voir la carte » when there is none to
 * see, or no number to give). */
function drawFoot(foot: HTMLElement, panel: FilterPanel, ctx: Ctx): (v: FilterView) => void {
  const clear = document.createElement("a");
  clear.className = "o3b";
  clear.href = "#";
  clear.dataset.go = "filters.clear";
  clear.textContent = t("go.filtres.clear_all");
  clear.addEventListener("click", (e) => {
    e.preventDefault();
    panel.reset();
  });
  const see = document.createElement("a");
  see.className = "o3b pri w";
  see.href = ctx.href({});
  see.dataset.go = "filters.see";
  see.addEventListener("click", (e) => {
    e.preventDefault();
    void ctx.close();
  });
  const box = document.createElement("div");
  box.className = "o3ft go-filtres-foot";
  box.append(clear, see);
  foot.replaceChildren(box);
  foot.hidden = false;
  return (v) => {
    const text = v.shown ? t("go.filtres.see", { n: v.shown }) : t("go.filtres.see_map");
    if (see.textContent !== text) see.textContent = text;
  };
}

export function mount(host: HTMLElement, _params: Params, ctx: Ctx): Mounted {
  const panel = filtersOf(ctx.map);
  if (!panel) return { unmount() {} };
  ctx.host.crumbs([{ label: t("go.filtres.crumb_map"), to: {} }, { label: t("go.filtres.crumb") }]);
  ctx.host.label(t("go.filtres.label"));
  ctx.host.sheet("full");
  let mineOn = false;
  const m = mountDc(host, FiltersView, { ctx, panel }, template, {
    afterRender: (root: Element) => {
      drawStickers(root);
      // The box's state is the filters' (a property, not the attribute: the template's).
      const box = root.querySelector<HTMLInputElement>("[data-go='filters.mine'] input");
      if (box) box.checked = mineOn;
    },
  });
  const foot = drawFoot(ctx.host.foot, panel, ctx);
  const signed = () => ctx.session().state === "signed";
  m.view.setState({ signed: signed(), estimate: panel.estimate });
  const offSession = ctx.onSession(() => {
    m.view.setState({ signed: signed() });
    if (!signed() && m.view.state.v?.mine) panel.setMine(null);
  });
  const offSkin = panel.addSkin({
    counts: true,
    render: (v) => {
      mineOn = v.mine;
      m.view.setState({ v, estimate: panel.estimate });
      foot(v);
    },
  });
  // The colours of the view of the moment, as the box over a wide screen's map says them.
  const slot = (hook: string) => host.querySelector(`[data-go='filters.${hook}']`) as HTMLElement;
  const legend = new MapLegend(
    ctx.map,
    () => slot("legend-body"),
    (title) => {
      slot("legend-title").textContent = title;
    },
    ctx.meta.area_classes ?? [],
    false,
  );
  // The tallest it has been is kept: a choice that says less moves nothing under the finger.
  const body = slot("legend-body");
  let tallest = 0;
  const heights = new ResizeObserver(() => {
    if (body.offsetHeight <= tallest) return;
    tallest = body.offsetHeight;
    body.style.minHeight = `${tallest}px`;
  });
  heights.observe(body);
  const offs = [panel.addSkin(legend), onHandover(() => legend.draw()), () => heights.disconnect()];
  return {
    unmount() {
      offSkin();
      for (const off of offs) off();
      legend.gone();
      offSession();
      dropOutline();
      m.unmount();
    },
  };
}
