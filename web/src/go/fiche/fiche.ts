// The camera's sheet (G-Fiche, G-Fiche-histo, G-Fiche-rare, G-Ajoutee, G-Noms c), in the shell's
// panel on ?cam=: the gauge of the six lines around the sticker, « n / 6 relevés », the name,
// the rarity, the tabs fiche / historique, the fixed row (adresse, modifiée, origine), the six
// lines (position, forme, propriétaire, hauteur, direction, inclinaison) with what each is worth
// and its pencil, « toujours là ? » in the panel's foot, the legend box « ce qu'elle peut voir ».
// It opens at once from the map's feature (the tiles', or the living layer's) and is completed
// by GET /api/camera (model.ts). The map's side (the focus, the framing) is main.ts's
// (hooks.ts). The editor's lot opens a line inside the sheet through the seams below
// (currentSheet, setLineEditor). Test hooks: data-go="fiche.*".

import { shortPlace } from "../../arrondissements.ts";
import { t } from "../../i18n.ts";
import { SITE_INDEX } from "../../index-flag.ts";
import { DETAIL_MIN } from "../../layers.ts";
import { ApiError, takeBack } from "../../participate/api.ts";
import { onSite } from "../../participate/onsite.ts";
import { type Contribution, type Queue, today } from "../../participate/queue.ts";
import { placeSteps } from "../crumbs.ts";
import { place, tables } from "../data.ts";
import { mount as mountDc, View } from "../dc.ts";
import { cameraName } from "../game/names.ts";
import { communeRarity, ownerClassOfTile } from "../game/rarity.ts";
import type { Info, Step } from "../game/rules.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { mountMissing } from "../pages/missing.ts";
import type { Params } from "../router.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx, Mounted } from "../views.ts";
import { type SentInput, setSentReceiver, showSent, wasAddedHere } from "./aftersend.ts";
import "./fiche.css";
import template from "./fiche.html?raw";
import footTemplate from "./foot.html?raw";
import type { CameraMap } from "./hooks.ts";
import legendTemplate from "./legend.html?raw";
import {
  ARC6,
  type CameraAnswer,
  dayText,
  depOf,
  type Facts,
  factsFromApi,
  factsFromTile,
  historyLine,
  ICONS,
  INFOS,
  type LineStatus,
  lineText,
  modifiedOn,
  originOf,
  publicPoints,
  rarityLook,
  reachText,
  renamedBy,
  surveyedOf,
  verbOf,
} from "./model.ts";

// --- the seams the editor's lot opens a line through -------------------------------------

/** How the editor shows a line (G-Modifier `li.opn`, G-Modif-multi `li.chg`, `li.auto`): its
 * class, whether its choices are unfolded, the value the send gives it, its icon lit. */
export type LineLook = {
  cls?: "opn" | "chg" | "auto";
  expanded?: boolean;
  value?: string;
  small?: string;
  ok?: boolean;
};

/** The open sheet, as the editor's lot takes it (docs/interface/sheets.md « Coutures »). */
export type FicheSheet = {
  readonly id: string;
  /** The screen's context (the build's meta, the API). */
  readonly ctx: Ctx;
  /** The send queue (null: contributions closed). */
  queue(): Queue | null;
  /** The lines' states and the points each is worth to the reader, as the rows show them. */
  lines(): { states: Record<Info, LineStatus>; points: Record<string, number> } | null;
  /** How the editor draws the lines (none given: as the sheet reads them). */
  setLooks(looks: Partial<Record<Info, LineLook>>): void;
  /** Told once when the sheet goes (unmounted, another camera). */
  onLeave(f: () => void): void;
  /** The empty slot under a line, where an editor opens it (null: no such line drawn). */
  slot(info: Info): HTMLElement | null;
  /** The lines being answered: the gauge draws them dashed after the surveyed ones. */
  setPendingLines(infos: Info[]): void;
  /** Replace the panel's foot (« n modifications +points · abandonner · envoyer »); null puts
   * « toujours là ? » back. */
  setFoot(el: HTMLElement | null): void;
  /** The camera's name as the sheet shows it, its kind, the street it stands in. */
  name(): string;
  kind(): string;
  street(): string | null;
  /** The API's answer once in (the lines' values and statuses, the points, the rights). */
  answer(): CameraAnswer | null;
  /** The feature the map gave (the tiles' properties, or the living layer's). */
  props(): Record<string, unknown> | null;
  /** Where the camera is (null: not yet known). */
  at(): [number, number] | null;
  /** Ask the API again and redraw (after a send, an undo). */
  reload(): Promise<void>;
  /** After a send: the map's animation and the points (G-Ajoutee), from the API's answers. */
  sent(s: SentInput): void;
};

type LineEditor = (sheet: FicheSheet, info: Info) => boolean;
let lineEditor: LineEditor | null = null;
let open: FicheSheet | null = null;

/** What a line's pencil opens (go/modifier/modifier.ts); false when no session can open (the
 * build asks no questions, contributions closed): nothing opens. */
export function setLineEditor(editor: LineEditor | null): void {
  lineEditor = editor;
}
type NameEditor = (sheet: FicheSheet) => void;
let nameEditor: NameEditor | null = null;
/** The renaming's lot (go/ajouter/renommer.ts): what the name's pencil opens. The pencil shows
 * only once it is set and the API's rights allow a rename. */
export function setNameEditor(editor: NameEditor | null): void {
  nameEditor = editor;
}
/** The camera's sheet open now, if any. */
export const currentSheet = (): FicheSheet | null => open;
setSentReceiver(() => open);

// --- the view ------------------------------------------------------------------------------

type Tab = "main" | "history";
type Props = { ctx: Ctx; id: string; cmap: CameraMap; tab: Tab };
type State = {
  props: Record<string, unknown> | null;
  at: [number, number] | null;
  answer: CameraAnswer | null;
  gone: "removed" | "unknown" | "undone" | null;
  tab: Tab;
  street: string | null;
  localStep: Step;
  pendingLines: Info[];
  looks: Partial<Record<Info, LineLook>>;
  undoing: boolean;
};

let seq = 0;

/** What the sheet says when its camera is not there (go.fiche.*). */
const GONE = { removed: "removed", unknown: "not_found", undone: "add_undone" } as const;

class FicheView extends View<Props, State> {
  ids = { tab1: `fiche-tab1-${++seq}`, tab2: `fiche-tab2-${seq}`, body: `fiche-body-${seq}` };

  constructor(props: Props) {
    super(props);
    this.state = {
      props: null,
      at: null,
      answer: null,
      gone: null,
      tab: props.tab,
      street: null,
      localStep: "common",
      pendingLines: [],
      looks: {},
      undoing: false,
    };
  }

  facts(): Facts | null {
    const { answer, props } = this.state;
    return answer ? factsFromApi(answer) : props ? factsFromTile(props) : null;
  }

  kind(): string {
    return this.state.answer?.kind ?? String(this.state.props?.k ?? "unknown");
  }

  name(): string {
    const { answer, props } = this.state;
    if (answer?.name) return answer.name;
    if (props?.name) return String(props.name);
    // Before the API's answer: the default name (the tiles' `n` is the build's own numbering,
    // not a name's draw).
    return cameraName(this.props.id, this.kind()).text;
  }

  step(): Step {
    return this.state.answer?.rarity?.step ?? this.state.localStep;
  }

  /** Told when the tab changes (the phone's header: mount's breadcrumb). */
  onTab: (() => void) | null = null;
  /** Told when the sheet's camera is no more (its add taken back): the foot goes. */
  onGone: (() => void) | null = null;

  pick(tab: Tab): void {
    if (tab === this.state.tab) return;
    this.setState({ tab });
    this.onTab?.();
    this.props.ctx.note({ onglet: tab === "history" ? "historique" : null });
  }

  points(facts: Facts): Record<string, number> {
    return this.state.answer?.points ?? publicPoints(facts, this.step());
  }

  renderVals() {
    const { ctx, id } = this.props;
    const s = this.state;
    const facts = this.facts();
    const kind = this.kind();
    const name = facts ? this.name() : "";
    const n = facts ? (s.answer?.surveyed.n ?? surveyedOf(facts)) : 0;
    const pts = facts ? this.points(facts) : {};
    const rar = rarityLook(this.step(), t);
    const pendingN = Math.min(s.pendingLines.length, 6 - n);
    const arc = ARC6.map((d, i) => ({
      d,
      cls: i < n ? "on" : i < n + pendingN ? "pd" : "",
    }));
    // The API's rights: a move the reader may not make shows no pencil (rights.move).
    const rights = s.answer?.rights ?? null;
    // Contributions closed, or a build that asks no questions: no line opens, no pencil.
    // Nor before the camera's place is known: a line opened then would start from nowhere.
    const closed = !ctx.site.contributions || !ctx.meta.participation?.questions || s.at === null;
    const forbidden = (info: Info) =>
      closed || (info === "position" && rights?.move?.allowed === false);
    const rows = facts
      ? INFOS.map((info) => {
          const f = facts[info];
          const look = s.looks[info] ?? {};
          const read = lineText(info, f, t, info === "position" ? s.street : null);
          const text =
            look.value !== undefined
              ? { value: look.value, small: look.small ?? "", no: false }
              : read;
          const p = pts[info] ?? 0;
          const verb = t(`go.fiche.verb.${verbOf(info, f)}`);
          const value = text.small ? `${text.value}, ${text.small}` : text.value;
          const line = t(`go.fiche.line.${info}`);
          const edit = (e: { preventDefault(): void }) => {
            e.preventDefault();
            this.edit(info);
          };
          const no = forbidden(info);
          return {
            info,
            liCls: look.cls ?? "",
            icon: ICONS[info],
            iconCls: look.ok || f.status === "surveyed" || f.status === "offered" ? "g7 ok" : "g7",
            // Trailing spaces, unseen in the grid: the row's text reads as words for the
            // label-in-name check (its name starts with what it shows, WCAG 2.5.3).
            key: `${line} `,
            value: `${text.value} `,
            small: text.small ? `${text.small} ` : "",
            vCls: text.no ? "v no" : "v",
            points: p > 0 ? t("go.fiche.points", { n: p }) : "",
            label:
              p > 0
                ? t("go.fiche.row_label", { line, value, verb, points: p })
                : t("go.fiche.row_label_done", { line, value, verb }),
            cls: "",
            href: no ? null : "#",
            pencil: !no,
            expanded: no ? undefined : look.expanded,
            edit: no ? null : edit,
            // A link opens on Enter; Space too, as a disclosure does.
            key9: no
              ? null
              : (e: { preventDefault(): void; key: string }) => {
                  if (e.key === " ") edit(e);
                },
          };
        })
      : [];
    const history = s.answer?.history ?? [];
    const origin = s.answer ? originOf(s.answer) : null;
    const modified = s.answer ? modifiedOn(s.answer.history) : null;
    const town = s.answer?.commune?.name ? shortPlace(s.answer.commune.name) : null;
    const address =
      s.street && town
        ? t("go.fiche.address", { street: s.street, town })
        : (s.street ?? town ?? t("go.fiche.unread"));
    const parts = s.answer?.participants;
    const me = ctx.session();
    const renamed = renamedBy(history, me.state === "signed" ? me.me.pseudonym : null);
    const histRows = history.map((e) => {
      const h = historyLine(e, t, s.street);
      return {
        ...h,
        who: { ...h.who, plain: !h.who.signed },
        cls: h.undone ? "un9" : "",
      };
    });
    const pending = s.answer?.pending_points ?? null;
    return {
      shown: facts !== null,
      gone: s.gone ? t(`go.fiche.${GONE[s.gone]}`) : "",
      arc,
      gaugeLabel: pendingN
        ? t("go.fiche.gauge_pending", { n, m: pendingN })
        : t("go.fiche.gauge", { n }),
      kind,
      // « 4 / 6 relevés » while a line is being answered (G-Modifier): the dashed ones count.
      n: n + pendingN,
      name,
      // « renommer »: the name's pencil, only when the API's rights allow it (rights.rename).
      canRename: nameEditor !== null && s.answer?.rights?.rename?.allowed === true,
      rename: (e: Event) => {
        e.preventDefault();
        const sheet = open;
        if (sheet && nameEditor) nameEditor(sheet);
      },
      rar,
      renamed: renamed
        ? {
            prior: renamed.prior,
            text: t(renamed.onSite ? "go.fiche.renamed_by_on_site" : "go.fiche.renamed_by", {
              who: renamed.by ?? t("go.fiche.renamed_anonymous"),
            }),
          }
        : null,
      ids: this.ids,
      tabId: s.tab === "main" ? this.ids.tab1 : this.ids.tab2,
      onMain: s.tab === "main",
      onHistory: s.tab === "history",
      mainCls: s.tab === "main" ? "on" : "",
      historyCls: s.tab === "history" ? "on" : "",
      pickMain: () => this.pick("main"),
      pickHistory: () => this.pick("history"),
      historyCount: s.answer ? t("go.fiche.tab_count", { n: history.length }) : "",
      pending: pending?.uuids.length ? pending : null,
      pendingModify: (e: Event) => {
        e.preventDefault();
        this.edit("position");
      },
      pendingUndo: (e: Event) => {
        e.preventDefault();
        void this.undo(pending?.uuids ?? []);
      },
      fig: {
        address,
        modified: modified ? dayText(modified) : t("go.fiche.unread"),
        origin: !origin
          ? t("go.fiche.unread")
          : origin.osm
            ? t("go.fiche.origin_osm")
            : (origin.by ?? t("go.fiche.origin_anonymous")),
      },
      rows,
      noGap: !SITE_INDEX,
      hist: {
        people: Boolean(parts && (parts.signed.length || parts.anonymous || parts.osm)),
        signed: parts?.signed ?? [],
        anonymous: parts?.anonymous
          ? t(
              parts.anonymous > 1
                ? "go.fiche.history.anonymous_many"
                : "go.fiche.history.anonymous_n",
              { n: parts.anonymous },
            )
          : "",
        osm: parts?.osm ?? false,
        some: histRows.length > 0,
        none: s.answer !== null && histRows.length === 0,
        rows: histRows,
        empty: t("go.fiche.history.empty"),
      },
      t: {
        of6: t("go.fiche.of6"),
        renameAria: t("go.ajouter.name.rename_aria", { name }),
        tabs: t("go.fiche.tabs"),
        tabMain: t("go.fiche.tab_main"),
        tabHistory: t("go.fiche.tab_history"),
        address: t("go.fiche.fig.address"),
        modified: t("go.fiche.fig.modified"),
        origin: t("go.fiche.fig.origin"),
        participants: t("go.fiche.history.participants"),
        osm: t("go.fiche.history.osm"),
        pendingTitle: t("go.fiche.pending.title"),
        pendingWhyLabel: t("go.fiche.pending.why_label"),
        pendingWhy: t("go.fiche.pending.why"),
        pendingModify: t("go.fiche.pending.modify"),
        pendingUndo: t("go.fiche.pending.undo"),
      },
      id,
    };
  }

  edit(info: Info): void {
    const sheet = open;
    if (this.loginFirst()) return;
    if (sheet) lineEditor?.(sheet, info);
  }

  /** Signed out: the login window, before anything is typed or said to be noted. What was sent
   * without an account waited on the device for one, with a « merci » (2026-12-22). True when it
   * opened; unknown (the API out of reach) goes on: the device keeps the send. */
  loginFirst(): boolean {
    if (this.props.ctx.session().state !== "visitor") return false;
    void this.props.ctx.go({ compte: "connexion" });
    return true;
  }

  /** Take the sends back, published on receipt or still waiting for the team (« non », a
   * deletion asked for); false when one stands. */
  async undo(uuids: string[]): Promise<boolean> {
    if (this.state.undoing || !uuids.length) return false;
    this.setState({ undoing: true });
    let done = true;
    for (const uuid of uuids) {
      try {
        await takeBack(uuid);
      } catch {
        // Already counted, or gone: the API's answer below says what stands.
        done = false;
      }
    }
    this.setState({ undoing: false });
    await this.reload();
    await this.props.ctx.live?.refresh();
    return done;
  }

  async reload(): Promise<void> {
    const { ctx, id } = this.props;
    try {
      const answer = await ctx.call<CameraAnswer>(
        "GET",
        `/api/camera?camera=${encodeURIComponent(id)}`,
      );
      this.setState({ answer, gone: null });
    } catch (e) {
      // Silent: the tiles' sheet stays; a camera gone or unknown says so when nothing is shown.
      if (e instanceof ApiError && (e.status === 410 || e.status === 404) && !this.state.props)
        this.setState({ gone: e.status === 410 ? "removed" : "unknown" });
      if (e instanceof ApiError && e.status === 410) this.setState({ gone: "removed" });
      // An add taken back: the map no longer has it, whatever was read of it before.
      if (e instanceof ApiError && e.status === 404 && this.state.answer?.added) {
        this.setState({ gone: "undone", answer: null, props: null, at: null });
        this.props.cmap.forget(id);
        this.onGone?.();
      }
    }
  }
}

// --- « toujours là ? », the panel's foot ----------------------------------------------------

type FootProps = { sheet: FicheView };
type FootState = { said: string; undo: string | null; busy: boolean };

class FootView extends View<FootProps, FootState> {
  constructor(props: FootProps) {
    super(props);
    this.state = { said: "", undo: null, busy: false };
  }

  renderVals() {
    const v = this.props.sheet;
    const facts = v.facts();
    const pts = facts ? v.points(facts) : {};
    const p = pts.still_there ?? 0;
    return {
      eye: ICONS.still,
      ask: !this.state.said,
      said: this.state.said,
      points: p > 0 ? t("go.fiche.points", { n: p }) : "",
      yes: (e: Event) => {
        e.preventDefault();
        void this.send("present");
      },
      no: (e: Event) => {
        e.preventDefault();
        void this.send("not_found");
      },
      undo: this.state.undo
        ? (e: Event) => {
            e.preventDefault();
            void this.cancel();
          }
        : null,
      t: {
        group: t("go.fiche.still.group"),
        title: t("go.fiche.still.title"),
        yes: t("go.fiche.still.yes"),
        no: t("go.fiche.still.no"),
        undo: t("go.fiche.pending.undo"),
      },
    };
  }

  async send(answer: "present" | "not_found"): Promise<void> {
    const v = this.props.sheet;
    const { ctx, cmap, id } = v.props;
    const queue = cmap.queue();
    const at = v.state.at;
    if (!queue || !at || this.state.busy || v.loginFirst()) return;
    this.setState({ busy: true });
    const body: Contribution = {
      kind: "verify",
      camera: id,
      build_id: ctx.meta.build_id,
      day: today(),
      on_site: await onSite(at, ctx.meta.participation),
      answer,
    };
    const uuid = await queue.add(body);
    this.setState({
      busy: false,
      said: t(answer === "present" ? "go.fiche.still.thanks" : "go.fiche.still.asked"),
      undo: uuid,
    });
    await queue.flush("verify");
    if (!queue.items.some((i) => i.uuid === uuid)) {
      await v.reload();
      await ctx.live?.refresh();
    }
  }

  async cancel(): Promise<void> {
    const uuid = this.state.undo;
    if (!uuid) return;
    const v = this.props.sheet;
    const queue = v.props.cmap.queue();
    // Still on the phone: taken out; else undone on the server.
    const kept = queue ? await queue.remove(uuid) : [];
    if (!kept.length && !(await v.undo([uuid]))) {
      this.setState({ said: t("go.fiche.still.undo_failed") });
      return;
    }
    this.setState({ said: "", undo: null });
  }
}

// --- the legend box: « ce qu'elle peut voir » ---------------------------------------------

type LegendProps = { sheet: FicheView };
const GLYPHS = ["█", "▒", "░"];
const LEVELS = ["identifies", "recognises", "detects"];

class LegendView extends View<LegendProps, { n: number }> {
  renderVals() {
    const { ctx, cmap } = this.props.sheet.props;
    const answer = this.props.sheet.state.answer;
    const reaches = cmap.reaches();
    const est = ctx.estimate();
    const shown = ctx.meta.shown_estimates;
    const other = shown.find((i) => i !== est) ?? est;
    const r = reaches[est] ?? [];
    const o = reaches[other] ?? [];
    const num = (m: number | undefined) =>
      m === undefined || !Number.isFinite(m) ? "?" : String(Math.ceil(m - 1e-9));
    return {
      levels: LEVELS.map((l, i) => ({
        glyph: GLYPHS[i],
        word: t(`go.fiche.legend.${l}`),
        // focus.ts cameraReaches: level 1 detects, 3 identifies.
        reach: reachText(r[2 - i], t),
      })),
      other: t("go.fiche.legend.other", {
        est: t(`go.fiche.legend.est.${ctx.meta.estimates[other] ?? "cautious"}`),
        a: num(o[2]),
        b: num(o[1]),
        c: num(o[0]),
      }),
      // The API's direction line first (a camera the living layer reshaped has no `d`).
      noDirection: (answer ? answer.lines.direction?.status === "empty" : cmap.noDirection())
        ? t("go.fiche.legend.no_direction")
        : "",
      t: {
        mine: t("go.fiche.legend.street_mine"),
        other: t("go.fiche.legend.street_other"),
        infoLabel: t("go.fiche.legend.info_label"),
        info: t("go.fiche.legend.info"),
      },
    };
  }
}

// --- the route -------------------------------------------------------------------------------

function drawStickers(root: Element): void {
  for (const slot of root.querySelectorAll<HTMLElement>("[data-sticker]")) {
    const kind = slot.dataset.sticker ?? "";
    if (!kind || slot.dataset.drawn === kind) continue;
    slot.replaceChildren(
      stickerSvg(kind as Parameters<typeof stickerSvg>[0], {
        size: Number(slot.dataset.size) || 30,
      }),
    );
    slot.dataset.drawn = kind;
  }
}

export function mount(host: HTMLElement, params: Params, ctx: Ctx): Mounted {
  const cmap = (ctx as LegacyCtx).legacy.camera;
  const id = params.cam;
  const offs: (() => void)[] = [];
  let gapDrawn = false;
  let drawn: FicheView | null = null;
  const tab: Tab = params.onglet === "historique" ? "history" : "main";
  const m = mountDc(host, FicheView, { ctx, id, cmap, tab }, template, {
    afterRender: (root: Element) => {
      drawStickers(root);
      const at = drawn?.state.at;
      const slot = root.querySelector<HTMLElement>("[data-go='fiche.registre']");
      if (SITE_INDEX && slot && at && !gapDrawn) {
        const gap = cmap.gap(id, at);
        if (gap) slot.replaceChildren(gap);
        gapDrawn = true;
      }
    },
  });
  const view = m.view;
  drawn = view;
  ctx.host.label(t("go.fiche.panel_label"));
  const crumbs = () => {
    const c = view.state.answer?.commune;
    const list: { label: string; onPick?: () => void }[] = [
      { label: t("go.fiche.crumb_map"), onPick: () => void ctx.close() },
    ];
    if (c)
      for (const s of placeSteps({
        code: c.code,
        name: c.name ?? null,
        dep: depOf(c.town ?? c.code),
        depName,
        cityName: c.town_name ?? null,
      }))
        list.push({
          label: s.label,
          onPick: () => void ctx.go(s.dep ? { dep: s.dep } : { insee: s.insee ?? null }),
        });
    list.push({ label: t("go.fiche.crumb_camera") });
    ctx.host.crumbs(list);
  };
  let depName: string | null = null;
  view.onTab = crumbs;
  view.onGone = () => showFoot();
  crumbs();

  // The foot: « toujours là ? » (contributions open, the camera on the map).
  const foot = ctx.host.foot;
  const footBox = document.createElement("div");
  const fm = mountDc(footBox, FootView, { sheet: view }, footTemplate);
  let footEl: HTMLElement | null = null;
  const showFoot = () => {
    // Not before the camera's place is known: its answer says whether its author stands there,
    // and a tap before that would be lost.
    const ok =
      cmap.queue() !== null &&
      view.state.at !== null &&
      view.state.answer?.removed !== true &&
      !view.state.gone;
    foot.replaceChildren(footEl ?? footBox);
    foot.hidden = !(footEl || ok);
  };

  // The legend box, given back as it was.
  const title = document.querySelector("[data-go='shell.legend-title']")?.textContent ?? null;
  const legendBody = ctx.legend(t("go.fiche.legend.title"));
  const saved = [...legendBody.childNodes];
  const legendBox = document.createElement("div");
  legendBody.replaceChildren(legendBox);
  const lm = mountDc(legendBox, LegendView, { sheet: view }, legendTemplate);
  offs.push(() => {
    lm.unmount();
    const b = ctx.legend(title);
    b.replaceChildren(...saved);
  });
  offs.push(
    ctx.onEstimate(() => {
      lm.update();
    }),
  );

  const leaving: (() => void)[] = [];
  const sheet: FicheSheet = {
    id,
    ctx,
    queue: () => cmap.queue(),
    lines: () => {
      const facts = view.facts();
      if (!facts) return null;
      const states = {} as Record<Info, LineStatus>;
      for (const info of INFOS) states[info] = facts[info].status;
      return { states, points: view.points(facts) };
    },
    setLooks: (looks) => view.setState({ looks }),
    onLeave: (f) => {
      leaving.push(f);
    },
    slot: (info) => host.querySelector<HTMLElement>(`[data-go='fiche.slot'][data-slot='${info}']`),
    setPendingLines: (infos) => view.setState({ pendingLines: infos }),
    setFoot: (el) => {
      footEl = el;
      showFoot();
    },
    name: () => view.name(),
    kind: () => view.kind(),
    street: () => view.state.street,
    answer: () => view.state.answer,
    props: () => view.state.props,
    at: () => view.state.at,
    reload: async () => {
      await view.reload();
      fm.update();
      showFoot();
    },
    sent: (s) => {
      void sheet.reload().then(() => {
        // A camera just added may not be in the tiles nor the living layer yet: the API's own
        // position then.
        const pos = view.state.answer?.lines?.position?.value;
        const at =
          view.state.at ??
          (Array.isArray(pos) && pos.length === 2 ? (pos as [number, number]) : null);
        const facts = view.facts();
        if (!at || !facts) return;
        // Each line's value in words, as its row says it now.
        const lines = s.lines.map((l) => {
          const info = l.info as Info;
          if (l.value || !(info in facts)) return l;
          const text = lineText(
            info,
            facts[info],
            t,
            info === "position" ? view.state.street : null,
          );
          return { ...l, value: text.value };
        });
        showSent(ctx, {
          ...s,
          lines,
          camera: id,
          at,
          name: s.name ?? view.name(),
          kind: view.kind(),
        });
      });
    },
  };
  open = sheet;

  const located = (props: Record<string, unknown>, at: [number, number]) => {
    if (view.state.gone === "undone") return;
    // Found on the map after the API said it did not know it: the sheet stays the map's.
    const gone = view.state.gone === "unknown" ? null : view.state.gone;
    view.setState({ props, at, street: cmap.street(at), gone });
    lm.update();
    showFoot();
    void tables().then((tabs) => {
      if (!tabs) return;
      const code = cmap.communeAt(at);
      const step = communeRarity(
        String(props.k ?? "unknown"),
        ownerClassOfTile(String(props.o ?? "unk")),
        code,
        tabs,
        Number(props.n ?? 0) >= 0,
      );
      view.setState({ localStep: step });
    });
  };

  let missing: Mounted | null = null;
  // The map first (the tiles', or the living layer's), then the API.
  const api = view.reload().then(() => {
    const c = view.state.answer?.commune;
    if (c) {
      void place(depOf(c.town ?? c.code)).then((p) => {
        depName = p?.departement?.name ?? null;
        crumbs();
      });
      crumbs();
    }
    fm.update();
    showFoot();
  });
  // The mount returns at once (the router mounts the next screen meanwhile if the address
  // changes); what comes later is dropped once unmounted.
  let alive = true;
  offs.push(() => {
    alive = false;
  });
  // A link without a place, « mes caméras » of the account: the map looks elsewhere, and holds
  // nothing of this camera to focus. The API's answer gives its place: the map goes there (at
  // once: it may be hundreds of kilometres away), and the focus, still waiting, finds it.
  void api.then(() => {
    if (!alive || view.state.at) return;
    const pos = view.state.answer?.lines?.position?.value;
    if (!Array.isArray(pos) || pos.length !== 2) return;
    const at = pos as [number, number];
    if (!ctx.map.getBounds().contains(at) || ctx.map.getZoom() < DETAIL_MIN)
      ctx.map.jumpTo({ center: at, zoom: Math.max(ctx.map.getZoom(), 18) });
    view.setState({ at, street: cmap.street(at) });
    showFoot();
  });
  void (async () => {
    const f = await cmap.focus(id);
    if (!alive) return;
    if (f && f.geometry.type === "Point") {
      located(f.properties ?? {}, f.geometry.coordinates as [number, number]);
    } else {
      const live = await ctx.live?.cameraFeature(id);
      if (!alive) return;
      if (live && live.geometry.type === "Point") {
        const at = live.geometry.coordinates as [number, number];
        located(live.properties ?? {}, at);
        // Out of the view: the map goes there, then focuses it.
        ctx.map.easeTo({ center: at, zoom: Math.max(ctx.map.getZoom(), 18) });
        void cmap.focus(id).then(() => alive && lm.update());
      }
    }
  })();
  // The API does not know it and no map holds it: « introuvable » (a 410 stays « retirée »).
  // Not before the map's tiles are in: the API may be the faster of the two.
  void api.then(async () => {
    if (!alive || view.state.gone !== "unknown" || view.state.props || wasAddedHere(id)) return;
    if (!ctx.map.loaded()) await new Promise<void>((done) => ctx.map.once("idle", () => done()));
    if (!alive || view.state.props) return;
    const held =
      ctx.live?.liveState(id) != null ||
      ctx.map
        .querySourceFeatures("detail", { sourceLayer: "cameras" })
        .some((f) => String(f.properties?.id ?? "") === id);
    if (held) return;
    m.unmount();
    missing = mountMissing(host, ctx, "camera");
  });
  offs.push(
    ctx.onSession(() => {
      void sheet.reload();
    }),
  );
  if (ctx.live)
    offs.push(
      ctx.live.on(() => {
        lm.update();
      }),
    );
  // A street the basemap loads after the opening.
  const onIdle = () => {
    const at = view.state.at;
    if (at && !view.state.street) view.setState({ street: cmap.street(at) });
    lm.update();
  };
  ctx.map.on("idle", onIdle);
  offs.push(() => ctx.map.off("idle", onIdle));

  return {
    update(p: Params) {
      view.pick(p.onglet === "historique" ? "history" : "main");
    },
    unmount() {
      if (open === sheet) open = null;
      for (const f of leaving.splice(0)) f();
      for (const off of offs) off();
      fm.unmount();
      foot.replaceChildren();
      foot.hidden = true;
      (missing ?? m).unmount();
      cmap.blur(id);
    },
  };
}
