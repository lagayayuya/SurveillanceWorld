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
import { siteConfig } from "../../config.ts";
import { sheetOpened } from "../../hit.ts";
import { t } from "../../i18n.ts";
import { SITE_INDEX } from "../../index-flag.ts";
import { DETAIL_MIN } from "../../layers.ts";
import { isPhone } from "../../layout.ts";
import { CONTACT } from "../../legal/contact.ts";
import { onNet } from "../../offline/net.ts";
import { ApiError, onTakenBack, takeBack, takeBackAsked } from "../../participate/api.ts";
import { metresBetween, onSite } from "../../participate/onsite.ts";
import {
  type About,
  type Contribution,
  type Item,
  type Queue,
  type Sending,
  today,
} from "../../participate/queue.ts";
import type { Refusal } from "../../participate/refusals.ts";
import { whyAddRefused } from "../ajouter/refus.ts";
import { askToPublish, staysKey } from "../connexion/publier.ts";
import { placeSteps } from "../crumbs.ts";
import { place, tables } from "../data.ts";
import { mount as mountDc, View } from "../dc.ts";
import { cameraName } from "../game/names.ts";
import { communeRarity, ownerClassOfTile } from "../game/rarity.ts";
import type { Info, Step } from "../game/rules.ts";
import { arcs } from "../gauge.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { asks } from "../modifier/draft.ts";
import { addUnderWay, takeUpAdd } from "../modifier/takeup.ts";
import { mountMissing } from "../pages/missing.ts";
import type { Params } from "../router.ts";
import type { Crumb } from "../shell.ts";
import { gaugeSticker, stickerSvg } from "../stickers.ts";
import { onScreen } from "../turned.ts";
import type { Ctx, Mounted } from "../views.ts";
import {
  collectSent,
  earnedHere,
  endSentBut,
  hideSent,
  isCollected,
  letGo,
  type SentInput,
  setSentReceiver,
  showSent,
  wasAddedHere,
} from "./aftersend.ts";
import "./fiche.css";
import template from "./fiche.html?raw";
import footTemplate from "./foot.html?raw";
import type { CameraMap } from "./hooks.ts";
import legendTemplate from "./legend.html?raw";
import {
  ARC6,
  ARC6_SMALL,
  askedOf,
  type CameraAnswer,
  dayText,
  deletionMail,
  depOf,
  type Facts,
  factsFromApi,
  factsFromTile,
  freshEdit,
  historyLine,
  ICONS,
  INFOS,
  type LineStatus,
  lineText,
  metres,
  modifiedOn,
  nameParts,
  originOf,
  publicPoints,
  rarityLook,
  reachTexts,
  removalsOf,
  renamedBy,
  surveyedOf,
  unknownRarity,
  verbOf,
  waitingLine,
} from "./model.ts";
import { keepPresses } from "./press.ts";
import { streetBy } from "./street.ts";

// --- the seams the editor's lot opens a line through -------------------------------------

/** How the editor shows a line (G-Modifier `li.opn`, G-Modif-multi `li.chg`, `li.auto`): its
 * class, whether its choices are unfolded, the value the send gives it; `ok`: it is answered (its
 * icon and its points lit). */
export type LineLook = {
  cls?: "opn" | "chg" | "auto";
  expanded?: boolean;
  value?: string;
  small?: string;
  ok?: boolean;
  /** What the send pays for it, or would (absent: as the sheet has it). */
  points?: number;
};

/** The open sheet, as the editor's lot takes it (docs/interface/sheets.md « Coutures »). */
export type FicheSheet = {
  readonly id: string;
  /** The screen's context (the build's meta, the API). */
  readonly ctx: Ctx;
  /** The send queue (null: contributions closed). */
  queue(): Queue | null;
  /** The lines' states, as the rows show them. */
  lines(): Record<Info, LineStatus> | null;
  /** How the editor draws the lines (none given: as the sheet reads them). */
  setLooks(looks: Partial<Record<Info, LineLook>>): void;
  /** Told once when the sheet goes (unmounted, another camera). */
  onLeave(f: () => void): void;
  /** The empty slot under a line, where an editor opens it (null: no such line drawn). */
  slot(info: Info): HTMLElement | null;
  /** The lines being answered: the gauge draws them dashed after the surveyed ones. */
  setPendingLines(infos: Info[]): void;
  /** The camera is being modified (G-Modifier): `kind`, as the draft makes it; its foot (« n
   * modifications +points · abandonner · envoyer ») takes the panel's. The tabs, the fixed row,
   * the legend and « + ajouter » go meanwhile. `step`: the rarity the draft leaves it with, which
   * its lines' points are worked out from (null: the camera's own). Null: the sheet as one reads
   * it. */
  setEditing(as: { kind: string; step: Step | null; foot: HTMLElement } | null): void;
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
  /** What was sent about the camera and the map does not show yet: still on the device, or on its
   * way. */
  away(): Contribution[];
  /** It waits there (offline, the day's limit, no session), as its lines say. */
  stuck(): boolean;
  /** Told when either changes; the returned function stops it. */
  onAway(f: () => void): () => void;
  /** After a send: the map's animation and the points (G-Ajoutee), from the API's answers. */
  sent(s: SentInput): void;
};

/** What « Modifier » does in the sheet (go/modifier/modifier.ts). */
type LineEditor = {
  /** What a line's pencil opens; false when no session can open (the build asks no questions,
   * contributions closed): nothing opens. */
  open(sheet: FicheSheet, info: Info): boolean;
  /** The sheet is ready (its camera's place and its answer known): a draft kept is taken up. */
  ready(sheet: FicheSheet): void;
  /** Take up a refused send's answers again. */
  resume(sheet: FicheSheet, bodies: Contribution[]): void;
};
let lineEditor: LineEditor | null = null;
/** Told when the editor is there (its module is loaded apart). */
let wake = () => {};
let open: FicheSheet | null = null;

export function setLineEditor(editor: LineEditor | null): void {
  lineEditor = editor;
  wake();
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
  /** « reprendre » asked once, an add being under way: the next one replaces it. */
  replacing: boolean;
  /** « unknown » is not said before the map and the device's queue have been read too. */
  sure: boolean;
  tab: Tab;
  street: string | null;
  localStep: Step;
  pendingLines: Info[];
  looks: Partial<Record<Info, LineLook>>;
  undoing: boolean;
  /** « annuler » a name held came after the team's decision, or did not go through. */
  held: "late" | "stuck" | null;
  /** Those whose « annuler » did not go through. */
  kept: string[];
  /** « demander la suppression »: its two choices, or what « elle me concerne » leaves to read. */
  deletion: "choose" | "mail" | "copied" | null;
  /** « annuler » of a deletion asked for came after the team's decision, or did not go through. */
  deletionHeld: "late" | "stuck" | null;
  /** « Modifier » under way: the kind its draft makes the camera, the rarity it leaves it. */
  editing: { kind: string; step: Step | null } | null;
  /** The basemap has been read around the camera: no street then means none is near. */
  looked: boolean;
  /** The API did not answer: what it alone knows is « non lu ». */
  failed: boolean;
};

let seq = 0;

/** What the sheet says when its camera is not there (go.fiche.*). */
const GONE = { removed: "removed", unknown: "not_found", undone: "add_undone" } as const;

/** The refusals said in their own words (go.fiche.refused.*); the others: « le site ne l'a pas
 * acceptée ». */
const REFUSED = new Set([
  "too_far",
  "outside_region",
  "outside_communes",
  "operator_name",
  "operator_proposed",
  "removed",
  "tier_move_other",
  "removals",
]);
/** A refused send that only answered « toujours là ? »: the foot's to say. */
const onlyStill = (items: Item[]): boolean => items.every((i) => i.body.kind === "verify");
/** Those the « annuler » of the lines leaves: each has its own beside what it says. */
const APART = ["verify", "remove"];
const whyRefused = (code: string): string =>
  // The camera no longer answers to its id: gone, as one the team removed.
  t(
    `go.fiche.refused.${code === "unknown_camera" ? "removed" : REFUSED.has(code) ? code : "other"}`,
  );
/** The after-send waits this long for the map to know the street (ms). */
const STREET_MS = 1500;
/** Twice the same place, but for the rounding of its two sources (the tiles, the API). */
const SAME_M = 0.5;
/** Where a sentence takes a pseudonym: split there, it is a link. */
const SLOT = "\u0001";
/** An address longer than this is written smaller (G-Fiche's fixed row, two lines). */
const LONG_ADDRESS = 34;
/** An origin (« anonyme », a pseudonym of 32 letters at most) by its letters: whole and smaller in a
 * narrow panel, whole and smaller everywhere, then cut where it must be. */
const originClass = (n: number): string =>
  n > 12 ? "lg9 lw9" : n > 10 ? "lg9" : n > 6 ? "md9" : "";

class FicheView extends View<Props, State> {
  ids = { tab1: `fiche-tab1-${++seq}`, tab2: `fiche-tab2-${seq}`, body: `fiche-body-${seq}` };

  constructor(props: Props) {
    super(props);
    this.state = {
      props: null,
      at: null,
      answer: null,
      gone: null,
      replacing: false,
      sure: false,
      tab: props.tab,
      street: null,
      localStep: "common",
      pendingLines: [],
      looks: {},
      undoing: false,
      held: null,
      kept: [],
      deletion: null,
      deletionHeld: null,
      editing: null,
      looked: false,
      failed: false,
    };
  }

  // --- what this page sent about the camera and the API's answer does not show yet -----------

  /** Still on the device, or gone and not read again yet: the sheet shows them as they are,
   * never the values they replace. */
  private going = new Map<string, Contribution>();
  private left = new Set<string>();
  /** What had left when the last reading was asked: it is in its answer. */
  private known = new Set<string>();
  /** The same for the map, which shows them after the sheet has read them (`landed`). */
  readonly away = new Map<string, Contribution>();
  private flying = new Set<string>();

  /** The queue changed: what waits for this camera, what left it. */
  followQueue(queue: Queue): void {
    const gone = queue.taken(this.props.id);
    // A sheet that opens on sends all gone: its first reading, not asked yet, will hold them.
    if (!this.asked && !queue.waiting(this.props.id).length)
      for (const uuid of gone.keys()) this.known.add(uuid);
    const items = this.rest();
    const held = new Set(items.map((i) => i.uuid));
    for (const i of items) {
      this.going.set(i.uuid, i.body);
      this.away.set(i.uuid, i.body);
    }
    // Taken by the API, heard as it was or not: the page loaded again as the network came back, all
    // of it may have left before its map was there, and nobody read it again.
    for (const [uuid, body] of gone) {
      if (this.known.has(uuid)) continue;
      this.going.set(uuid, body);
      this.away.set(uuid, body);
      this.left.add(uuid);
      this.flying.add(uuid);
    }
    for (const uuid of this.going.keys())
      if (!held.has(uuid) && !this.left.has(uuid)) this.going.delete(uuid);
    for (const uuid of this.away.keys())
      if (!held.has(uuid) && !this.flying.has(uuid)) this.away.delete(uuid);
    // A camera only this device knows: where its add puts it.
    const add = this.addWaits();
    if (add?.lon !== undefined && add.lat !== undefined && !this.state.at) {
      const at: [number, number] = [add.lon, add.lat];
      this.setState({ at, street: this.props.cmap.street(at), looked: true, gone: null });
    }
  }

  /** The map has been asked again after the sheet: it shows what the sheet has read. */
  landed(): void {
    for (const uuid of this.flying) {
      if (this.left.has(uuid)) continue;
      this.flying.delete(uuid);
      this.away.delete(uuid);
    }
  }

  /** The API took some of what this page sent since it was last read, and nothing more is about to
   * leave: a reading asked between two pieces would say a camera half told. */
  unread(): boolean {
    return this.left.size > 0 && !this.leaving() && this.state.gone !== "undone";
  }

  /** What waits for this camera is leaving, a piece at a time. */
  leaving(): boolean {
    return this.rest().length > 0 && (this.props.cmap.queue()?.sending === true || !this.stuck());
  }

  /** What still waits for this camera (the queue holds a send whole until its end). */
  private rest(): Item[] {
    const q = this.props.cmap.queue();
    const gone = q?.taken(this.props.id);
    return q?.waiting(this.props.id).filter((i) => !gone?.has(i.uuid)) ?? [];
  }

  /** This camera's own add, still on the device or not read back yet: all that is known of it. */
  addWaits(): Contribution | null {
    return this.told().find((b) => b.kind === "add") ?? null;
  }

  /** What this device alone says of the camera: what is on its way, or its add refused. */
  private told(): Contribution[] {
    const going = [...this.going.values()];
    return going.length ? going : (this.refusedAdd()?.items.map((i) => i.body) ?? []);
  }

  private refusedAdd(): Refusal | null {
    const r = this.props.cmap.queue()?.refusal(this.props.id);
    return r?.items.some((i) => i.body.kind === "add") ? r : null;
  }

  /** The lines on their way, in words. */
  waitingLines(): Partial<Record<Info, { value: string; small: string }>> {
    const kinds = (this.props.ctx.meta.participation?.questions?.shape_kinds ?? {}) as Record<
      string,
      string
    >;
    const out: Partial<Record<Info, { value: string; small: string }>> = {};
    for (const body of this.told()) {
      const l = waitingLine(body, t, kinds, (at) => this.placeText(at));
      if (l) out[l.info] = l;
    }
    return out;
  }

  /** The map has not shown yet where a move takes the camera: its street is read once it has. */
  unseen = false;

  /** Where a move takes the camera: « rue … · à 12 m ». */
  placeText(to: [number, number]): string {
    const from = this.state.at;
    const { ctx, cmap } = this.props;
    const name = streetBy(ctx.map, cmap.street, to);
    this.unseen = name === undefined;
    const street = name === undefined ? t("go.fiche.reading") : (name ?? t("go.fiche.no_street"));
    const m = from ? Math.round(metresBetween(from, to)) : 0;
    return m ? t("go.modifier.map.moved", { street, m }) : street;
  }

  /** Why what waits has not left yet (`publish`: nobody has said it is theirs); "": it is on its
   * way. */
  stuck(): "" | "offline" | "limit" | "login" | "publish" {
    const q = this.props.cmap.queue();
    const items = this.rest();
    if (!q || !items.length) return "";
    if (items.some((i) => q.unclaimed(i))) return "publish";
    if (q.needsLogin) return "login";
    if (q.limited) return "limit";
    return q.offline || items.some((i) => i.tries > 0) ? "offline" : "";
  }

  facts(): Facts | null {
    const { answer, props } = this.state;
    if (answer) return factsFromApi(answer, this.props.ctx.meta.participation?.questions?.height_m);
    return props || this.addWaits() ? factsFromTile(props ?? { k: "unknown" }) : null;
  }

  kind(): string {
    return this.state.answer?.kind ?? String(this.state.props?.k ?? "unknown");
  }

  /** The kind drawn: the one a draft, or a send on its way, makes the camera. */
  kindShown(): string {
    if (this.state.editing) return this.state.editing.kind;
    const kinds = this.props.ctx.meta.participation?.questions?.shape_kinds as
      | Record<string, string>
      | undefined;
    for (const b of this.told())
      if (b.kind === "shape" && kinds?.[String(b.answer)]) return kinds[String(b.answer)];
    return this.kind();
  }

  name(): string {
    const { answer, props } = this.state;
    if (answer?.name) return answer.name;
    if (props?.name) return String(props.name);
    const add = this.addWaits();
    if (add)
      return add.name ?? cameraName(this.props.id, this.kindShown(), add.name_draw ?? 0).text;
    // Before the API's answer: the default name (the tiles' `n` is the build's own numbering,
    // not a name's draw).
    return cameraName(this.props.id, this.kind()).text;
  }

  step(): Step {
    return this.state.editing?.step ?? this.state.answer?.rarity?.step ?? this.state.localStep;
  }

  /** Told when the tab changes, or the commune is known (mount's breadcrumb). */
  onTab: (() => void) | null = null;
  /** Told when her answers were taken back: the foot goes with the camera she had added, and comes
   * back on another's. */
  onUndone: (() => void) | null = null;

  pick(tab: Tab): void {
    if (tab === this.state.tab) return;
    this.unserved = null;
    this.setState({ tab });
    this.onTab?.();
    this.props.ctx.note({ onglet: tab === "history" ? "historique" : null });
  }

  points(facts: Facts): Record<string, number> {
    return this.state.answer?.points ?? publicPoints(facts, this.step());
  }

  /** The lines' rows, each with what it is worth and its pencil where the reader may answer. */
  rows(facts: Facts, waits: Partial<Record<Info, { value: string; small: string }>>) {
    const { ctx } = this.props;
    const s = this.state;
    const q = ctx.meta.participation?.questions;
    const kind = this.kindShown();
    const pts = this.points(facts);
    // Contributions closed, or a build that asks no questions: nothing to answer, nothing to earn.
    const closed = !ctx.site.contributions || !q;
    const stuck = this.stuck() || this.refusedAdd();
    // Not on the map yet: nothing to answer about it before it has left.
    const adding = !s.answer && this.addWaits() !== null;
    return INFOS.map((info) => {
      const f = facts[info];
      const look = s.looks[info] ?? {};
      const wait = look.value === undefined ? waits[info] : undefined;
      const asked = Boolean(q && asks(q, kind, info));
      // A line the camera's own shape offers, and the draft's asks.
      const empty = f.status === "offered" && s.editing !== null && asked;
      const read = lineText(
        info,
        empty ? { status: "empty", value: null } : f,
        t,
        s.street ?? (s.looked ? null : undefined),
      );
      let text = read;
      if (look.value !== undefined)
        text = { value: look.value, small: look.small ?? "", no: false };
      else if (wait)
        text = {
          value: wait.small
            ? t("go.fiche.owner_named", { owner: wait.value, name: wait.small })
            : wait.value,
          small: t(stuck ? "go.fiche.waiting.kept" : "go.fiche.waiting.going"),
          no: false,
        };
      else if (!closed && !asked && f.status === "empty")
        text = { ...read, small: t("go.fiche.after_shape") };
      // What the reader may answer now: not a line its shape offers or does not ask, nor one she
      // has just answered. (Nor before the camera's place
      // is known: a line opened then would start from nowhere.)
      const open = !closed && asked && !wait && look.cls !== "auto";
      const worth =
        (open || look.cls === "auto") && !closed && !adding ? (look.points ?? pts[info] ?? 0) : 0;
      const verb = t(`go.fiche.verb.${verbOf(info, f)}`);
      const value = text.small ? `${text.value}, ${text.small}` : text.value;
      const line = t(`go.fiche.line.${info}`);
      const no = !open || s.at === null || adding;
      const edit = (e: { preventDefault(): void }) => {
        e.preventDefault();
        this.edit(info);
      };
      return {
        info,
        liCls: look.cls ?? "",
        ptCls: look.ok ? "pt got" : "pt",
        icon: ICONS[info],
        iconCls:
          look.ok || (!empty && (f.status === "surveyed" || f.status === "offered"))
            ? "g7 ok"
            : "g7",
        // Trailing spaces, unseen in the grid: the row's text reads as words for the
        // label-in-name check (its name starts with what it shows, WCAG 2.5.3).
        key: `${line} `,
        value: `${text.value} `,
        small: text.small ? `${text.small} ` : "",
        vCls: text.no ? "v no" : "v",
        points: worth > 0 ? t("go.fiche.points", { n: worth }) : "",
        label: no
          ? null
          : worth > 0
            ? t("go.fiche.row_label", { line, value, verb, points: worth })
            : t("go.fiche.row_label_done", { line, value, verb }),
        cls: "",
        href: no ? null : "#",
        pencil: !no || look.cls === "auto",
        expanded: no ? undefined : look.expanded,
        edit: no ? null : edit,
        // A link opens on Enter; Space too, as a disclosure does.
        key9: no
          ? null
          : (e: { preventDefault(): void; key: string }) => {
              if (e.key === " ") edit(e);
            },
      };
    });
  }

  /** The box over the lines: a send refused, or kept on the device; null: none. */
  box() {
    const { cmap, id } = this.props;
    const queue = cmap.queue();
    const act = (key: string, hook: string, f: () => void) => ({
      label: t(key),
      hook: `fiche.${hook}`,
      run: (e: Event) => {
        e.preventDefault();
        f();
      },
    });
    const refused = queue?.refusal(id);
    if (this.state.editing) return null;
    // Said here: opened. Once drawn, not while drawing.
    if (queue && refused && !refused.seen) queueMicrotask(() => queue.seeRefusal(id));
    const add = queue && this.refusedAdd();
    if (add) {
      return {
        hook: "fiche.refused",
        role: "alert",
        title: whyAddRefused(add.code),
        why: "",
        actions: [
          act(
            // An add under way is not replaced by one click.
            this.state.replacing ? "part.mine.resume_confirm" : "go.fiche.refused.resume",
            "refused-resume",
            () => this.resumeAdd(queue, add),
          ),
          act("go.fiche.pending.undo", "refused-close", () => {
            queue.forgetRefusal(id);
            this.lost();
          }),
        ],
      };
    }
    // On a camera gone, nothing is left to take up, and the foot that says a refused « toujours
    // là ? » is not drawn: the box says it.
    const gone =
      this.state.gone !== null || ["removed", "unknown_camera"].includes(refused?.code ?? "");
    // Nor is a deletion asked for taken up in the lines.
    const wrong = refused?.items.every((i) => i.body.kind === "remove");
    const undrawn = this.state.gone !== null && !this.facts();
    if (queue && refused && (undrawn || !onlyStill(refused.items))) {
      return {
        hook: "fiche.refused",
        role: "alert",
        title: t("go.fiche.refused.title", { why: whyRefused(refused.code) }),
        why: "",
        actions: [
          ...(gone || wrong
            ? []
            : [
                act("go.fiche.refused.resume", "refused-resume", () => {
                  this.withEditor((editor, sheet) => {
                    queue.forgetRefusal(id);
                    editor.resume(
                      sheet,
                      refused.items.map((i) => i.body),
                    );
                    return true;
                  });
                }),
              ]),
          act("go.fiche.refused.close", "refused-close", () => queue.forgetRefusal(id)),
        ],
      };
    }
    const stuck = this.stuck();
    const lines = Object.keys(this.waitingLines()).length;
    if (queue && stuck === "publish" && lines) {
      const add = this.addWaits() !== null;
      return {
        hook: "fiche.waiting",
        role: "status",
        title: t(add ? "go.publier.title.add" : "go.publier.title.edit"),
        why: "",
        note: t(staysKey()),
        actions: [
          ...(queue.offline
            ? []
            : [act("go.publier.publish", "waiting-publish", () => this.publish(queue))]),
          act("go.fiche.pending.undo", "waiting-undo", () => void this.takeOut(queue)),
        ],
      };
    }
    if (queue && stuck && stuck !== "publish" && lines) {
      return {
        hook: "fiche.waiting",
        role: "status",
        title: t(`go.fiche.waiting.${stuck}_title`),
        why: t(`go.fiche.waiting.${stuck}`),
        actions: [
          ...(stuck === "login"
            ? [
                act(
                  "go.fiche.waiting.sign_in",
                  "waiting-login",
                  () => void this.props.ctx.go({ compte: "connexion" }),
                ),
              ]
            : []),
          act("go.fiche.pending.undo", "waiting-undo", () => void this.takeOut(queue)),
        ],
      };
    }
    return null;
  }

  /** « +60 » and « annuler » (G-Ajoutee): what this page's sends have earned here, counted as they
   * were sent; « annuler » takes them back, the points with them. */
  earnedLine() {
    const earned = earnedHere(this.props.id);
    if (this.state.editing || !earned || !this.state.answer) return null;
    const { uuids } = earned;
    return {
      points: earned.points ? t("go.fiche.points", { n: earned.points }) : "",
      undoLabel: t(earned.added ? "go.fiche.pending.undo_add" : "go.fiche.pending.undo"),
      undoWord: t("go.fiche.pending.undo"),
      failed: uuids.some((u) => this.state.kept.includes(u)) ? t("go.fiche.still.undo_failed") : "",
      undo: (e: Event) => {
        e.preventDefault();
        void this.takeBack(uuids);
      },
    };
  }

  /** « publier »: the window that does it; an account signed in since has nothing to open. */
  publish(queue: Queue): void {
    const { ctx, id } = this.props;
    if (ctx.session().state === "signed") void queue.publish(id);
    else askToPublish(ctx, id);
  }

  /** A send of the sheet's own (« toujours là ? », a deletion asked for): queued, and shown to
   * whoever has to publish it. */
  async leave(queue: Queue, body: Contribution): Promise<void> {
    const { ctx, id } = this.props;
    const alone = ctx.session().state !== "signed";
    const send: Sending = { uuid: crypto.randomUUID(), body };
    if (alone) {
      const town = this.state.answer?.commune?.name;
      const about: About = {
        name: this.name(),
        kind: this.kind(),
        place: [this.state.street, town && shortPlace(town)].filter(Boolean).join(", "),
        points: null,
      };
      send.about = about;
    }
    await queue.addAll([send]);
    if (alone) askToPublish(ctx, id);
  }

  /** « annuler »: what has left undone, what has not taken out of the queue with it. */
  private async takeBack(uuids: string[]): Promise<void> {
    if (this.state.undoing) return;
    this.setState({ kept: [] });
    const queue = this.props.cmap.queue();
    if (queue) await this.takeOut(queue);
    if (!(await this.undo(uuids))) this.setState({ kept: uuids });
  }

  /** The box of a name of hers the team has to look at before it shows (rules/names.yaml), read
   * by her alone; null: none waits. Beside the points': both stand. */
  heldBox() {
    const [first] = askedOf(this.state.answer, "name");
    const { held } = this.state;
    if (this.state.editing || !(first || held === "late")) return null;
    const act = (key: string, hook: string, f: () => void) => ({
      label: t(key),
      hook: `fiche.${hook}`,
      run: (e: Event) => {
        e.preventDefault();
        f();
      },
    });
    if (held === "late")
      return {
        role: "status",
        title: t("go.fiche.held.late"),
        why: "",
        actions: [act("go.fiche.refused.close", "held-close", () => this.setState({ held: null }))],
      };
    return {
      role: held ? "status" : null,
      title: held
        ? t("go.fiche.still.undo_failed")
        : t("go.fiche.held.title", { name: first.name ?? "" }),
      why: held ? "" : t("go.fiche.held.why"),
      actions: [act("go.fiche.pending.undo", "held-undo", () => void this.unname(first.uuid))],
    };
  }

  private async unname(uuid: string): Promise<void> {
    const got = await this.unask([uuid]);
    if (got) this.setState({ held: got === "done" ? null : got });
  }

  /** The node to focus once drawn: what a press has replaced takes the focus with it. */
  focusNext = "";

  /** « demander la suppression », under the lines: the link, its two choices, or what she asked
   * and « annuler ». « elle me concerne » is a message of hers to the site's address, of which the
   * site keeps nothing; « fausse ou en double » a request the team decides on. None while modified, nor of an add still on its way. */
  deletionVals() {
    const { ctx, cmap, id } = this.props;
    const s = this.state;
    const none = { link: false, open: null, said: "", box: null, acts: [], label: "" };
    if (s.editing || s.gone || this.addWaits()) return none;
    const label = t("go.fiche.delete.ask");
    const act = (key: string, hook: string, f: (e: Event) => void, href = "#") => ({
      label: t(key),
      href,
      hook: `fiche.delete-${hook}`,
      run: (e: Event) => {
        if (href === "#") e.preventDefault();
        f(e);
      },
    });
    const turn = (deletion: State["deletion"], focus: string) => {
      this.focusNext = `fiche.delete${focus}`;
      this.setState({ deletion, deletionHeld: null });
    };
    const undo = act("go.fiche.pending.undo", "undo", () => void this.undelete());
    const queue = cmap.queue();
    const publish =
      queue && !queue.offline && this.stuck() === "publish"
        ? [act("go.publier.publish", "publish", () => this.publish(queue))]
        : [];
    const say = (said: string, acts: (typeof undo)[]) => ({ ...none, said, acts });
    if (s.deletionHeld === "stuck") return say(t("go.fiche.still.undo_failed"), [undo]);
    if (this.rest().some((i) => i.body.kind === "remove")) {
      const why = this.stuck();
      return why
        ? say(t(`go.fiche.still.kept.${why}`), [...publish, undo])
        : say(t("go.fiche.still.going"), []);
    }
    if (this.deletions().length) return say(t("go.fiche.delete.asked"), [undo]);
    const close = act("go.fiche.refused.close", "close", () => turn(null, ""));
    if (s.deletionHeld === "late") return say(t("go.fiche.still.late"), [close]);
    if (s.deletion === "choose") {
      const link = new URL(ctx.href({ cam: id }), location.origin);
      // The camera's place, not the view she has on the map.
      link.hash = s.at ? `18/${s.at[1].toFixed(6)}/${s.at[0].toFixed(6)}` : "";
      const closed = !ctx.site.contributions || !ctx.meta.participation?.questions;
      return {
        ...none,
        label,
        box: { before: label, mail: "", after: "" },
        acts: [
          act(
            "go.fiche.delete.mine",
            "mine",
            // Once the browser has followed the link: the node goes with what replaces it.
            () => window.setTimeout(() => turn("mail", "-mail")),
            deletionMail(CONTACT, link.href, t),
          ),
          ...(closed
            ? []
            : [act("go.fiche.delete.wrong", "wrong", () => void this.askDeletion(cmap.queue()))]),
          close,
        ],
      };
    }
    if (s.deletion) {
      const [before, after] = t("go.fiche.delete.mail", { mail: SLOT }).split(SLOT);
      const word = s.deletion === "copied" ? "go.fiche.delete.copied" : "go.fiche.delete.copy";
      return {
        ...none,
        label,
        // A build without an address says where one is, as the legal pages do.
        box: { before, mail: CONTACT || t("legal.contact.fallback"), after },
        acts: [...(CONTACT ? [act(word, "copy", (e) => void this.copyMail(e))] : []), close],
      };
    }
    return {
      ...none,
      link: true,
      label,
      open: act("go.fiche.delete.ask", "", () => turn("choose", "-mine")).run,
    };
  }
  /** The address copied; refused by the browser, it is selected, for her to copy. */
  private async copyMail(e: Event): Promise<void> {
    const at = (e.currentTarget as Element | null)
      ?.closest(".gpd")
      ?.querySelector("[data-go='fiche.delete-mail'] b");
    try {
      await navigator.clipboard.writeText(CONTACT);
      this.setState({ deletion: "copied" });
    } catch {
      if (at) getSelection()?.selectAllChildren(at);
    }
  }
  /** Her « fausse ou en double » the API holds: read in its answer, or taken since. */
  private deletions(): string[] {
    const sent = [...this.left].filter((u) => this.going.get(u)?.kind === "remove");
    return [...new Set([...sent, ...removalsOf(this.state.answer, true).map((r) => r.uuid)])];
  }
  private async askDeletion(queue: Queue | null): Promise<void> {
    const { ctx, id } = this.props;
    if (!queue) return;
    this.focusNext = "fiche.delete-said";
    this.setState({ deletion: null });
    // Where she stands is not asked: the team decides on the camera, not on her word.
    await this.leave(queue, {
      kind: "remove",
      camera: id,
      build_id: ctx.meta.build_id,
      day: today(),
      on_site: null,
    });
  }
  private async undelete(): Promise<void> {
    const queue = this.props.cmap.queue();
    const here = this.rest().filter((i) => i.body.kind === "remove");
    this.focusNext = "fiche.delete";
    let out = 0;
    for (const i of here) if ((await queue?.remove(i.uuid))?.length) out++;
    if (here.length && out === here.length) return;
    const got = await this.unask([...here.map((i) => i.uuid), ...this.deletions()]);
    if (!got) return;
    if (got !== "done") this.focusNext = "fiche.delete-said";
    this.setState({ deletionHeld: got === "done" ? null : got });
  }

  /** « annuler » of what waits on the device: the lines taken out unsent (« toujours là ? » is the
   * foot's to take back). */
  async takeOut(queue: Queue): Promise<void> {
    const items = queue.waiting(this.props.id);
    const add = items.find((i) => i.body.kind === "add");
    if (!add) {
      for (const i of items.filter((i) => !APART.includes(i.body.kind))) await queue.remove(i.uuid);
      return;
    }
    // The camera itself: its answers go with it (Queue.remove), nothing is left to show.
    if (!(await queue.remove(add.uuid)).length) return;
    this.lost();
  }

  /** « reprendre » an add the API refused: « + ajouter » where it was left, its answers there. */
  private resumeAdd(queue: Queue, { items }: Refusal): void {
    const { ctx, id } = this.props;
    const me = ctx.session();
    const who = me.state === "signed" ? me.me.pseudonym : "";
    if (!this.state.replacing && addUnderWay(who)) {
      this.setState({ replacing: true });
      return;
    }
    if (!takeUpAdd(who, items)) return;
    queue.forgetRefusal(id);
    void ctx.go({ ajouter: "" }, { replace: true });
  }

  /** The camera's add taken back: it is no more. */
  private lost(): void {
    this.setState({ gone: "undone", answer: null, props: null, at: null });
    this.props.cmap.forget(this.props.id);
    this.onUndone?.();
  }

  /** Whether « toujours là ? » is put (the API's word, lacarte.api.asked): not on a camera changed or
   * seen not long ago. The API out of reach, the tiles say when OpenStreetMap last changed it. */
  question(): boolean {
    const { answer, failed, props } = this.state;
    if (answer) return answer.still === undefined || answer.still === "still";
    return failed && props !== null && !freshEdit(props, today());
  }

  /** The camera whose answer is still on the device, or has just left it: whether it is still there
   * is not asked. */
  own(): boolean {
    return Object.keys(this.waitingLines()).length > 0 || earnedHere(this.props.id) !== null;
  }

  renderVals() {
    const { ctx, id } = this.props;
    const s = this.state;
    const facts = this.facts();
    const kind = this.kindShown();
    const name = facts ? this.name() : "";
    // An add still on the device: its lines are all on their way, the map has none.
    const adding = s.answer ? null : this.addWaits();
    const n = facts && !adding ? (s.answer?.surveyed.n ?? surveyedOf(facts)) : 0;
    // Its rarity the API's alone: the page's tables do not count the cameras added since.
    const rar = adding ? unknownRarity(t("go.ajouter.rarity_later")) : rarityLook(this.step(), t);
    const waits = this.waitingLines();
    const pendingN = facts
      ? Math.min(
          new Set([
            ...s.pendingLines,
            ...(Object.keys(waits) as Info[]).filter(
              (i) => adding || (facts[i].status !== "surveyed" && facts[i].status !== "offered"),
            ),
          ]).size,
          6 - n,
        )
      : 0;
    const fills = INFOS.map((_, i) => ({
      part: i < n + pendingN ? 1 : 0,
      cls: i < n ? "on" : "pd",
    }));
    const arc = arcs(ARC6, fills);
    const small = arcs(ARC6_SMALL, fills);
    const rows = facts ? this.rows(facts, waits) : [];
    const editing = s.editing !== null;
    const canRename = nameEditor !== null && s.answer?.rights?.rename?.allowed === true;
    // What only the API knows, before its answer: « … », and « non lu » when it gives none.
    const unread = t(s.answer || s.failed ? "go.fiche.unread" : "go.fiche.reading");
    const history = s.answer?.history ?? [];
    const origin = s.answer ? originOf(s.answer) : null;
    const me = ctx.session();
    const from = !origin
      ? adding
        ? me.state === "signed"
          ? me.me.pseudonym
          : t("go.fiche.origin_anonymous")
        : unread
      : origin.osm
        ? t("go.fiche.origin_osm")
        : (origin.by ?? t("go.fiche.origin_anonymous"));
    const modified = s.answer ? modifiedOn(s.answer.history) : (adding?.day ?? null);
    const town = s.answer?.commune?.name ? shortPlace(s.answer.commune.name) : null;
    const address =
      s.street && town
        ? t("go.fiche.address", { street: s.street, town })
        : (s.street ?? town ?? (adding ? t("go.fiche.no_street") : unread));
    const parts = s.answer?.participants;
    const renamed = renamedBy(history, me.state === "signed" ? me.me.pseudonym : null);
    // A pseudonym as it is written wherever the sheet has one: the way to a public profile, or text.
    const person = (name: string | null | undefined, profile: boolean | undefined) => ({
      name: name ?? "",
      href: name && profile ? ctx.href({ profil: name }) : null,
      text: name && profile ? null : (name ?? ""),
      open: (e: Event) => {
        e.preventDefault();
        if (name) void ctx.go({ profil: name });
      },
    });
    const profiles = new Set(parts?.profiles);
    // Its sentence split where the pseudonym stands.
    const [renamedBefore, renamedAfter] = t(
      renamed?.onSite ? "go.fiche.renamed_by_on_site" : "go.fiche.renamed_by",
      { who: SLOT },
    ).split(SLOT);
    const histRows = history.map((e) => {
      const h = historyLine(e, t, s.street);
      return {
        ...h,
        who: { ...h.who, ...person(h.who.text, h.who.profile), plain: !h.who.signed },
        cls: h.undone ? "un9" : "",
      };
    });
    // A camera gone and drawn by nothing still says what was refused about it.
    const box = facts || s.gone ? this.box() : null;
    const lost = !facts && box?.hook === "fiche.refused" ? box : null;
    const held = facts ? this.heldBox() : null;
    const earned = facts && !box ? this.earnedLine() : null;
    const noBox = { none: true, hook: null, role: null, title: "", why: "", note: "", actions: [] };
    return {
      shown: facts !== null,
      gone: s.gone && (s.sure || s.gone !== "unknown") ? t(`go.fiche.${GONE[s.gone]}`) : "",
      arc,
      small,
      gaugeLabel: pendingN
        ? t("go.fiche.gauge_pending", { n, m: pendingN })
        : t("go.fiche.gauge", { n }),
      kind,
      stickerSize: gaugeSticker(kind),
      // « 4 / 6 relevés » while a line is being answered (G-Modifier): the dashed ones count.
      n: n + pendingN,
      ...nameParts(name),
      // « renommer »: the name and its pencil, one button, only when the API's rights allow it
      // (rights.rename).
      canRename,
      noRename: !canRename,
      rename: (e: Event) => {
        e.preventDefault();
        const sheet = open;
        if (sheet && nameEditor) nameEditor(sheet);
      },
      rar,
      // Drawn even with nothing to say (`none`, hidden), as the box and the tabs are: a node
      // that came or went above the lines would make them anew, and an open one lose its editor.
      renamed: renamed
        ? {
            none: false,
            prior: renamed.prior,
            before: renamedBefore,
            who: person(renamed.by ?? t("go.fiche.renamed_anonymous"), renamed.profile),
            after: renamedAfter,
          }
        : { none: true, prior: "", before: "", who: person(null, false), after: "" },
      // While the camera is modified: the lines alone (G-Modifier), under its name and its pencil.
      editing,
      ids: this.ids,
      bodyRole: editing ? null : "tabpanel",
      tabId: editing ? null : s.tab === "main" ? this.ids.tab1 : this.ids.tab2,
      onMain: s.tab === "main",
      onHistory: s.tab === "history",
      mainCls: s.tab === "main" ? "on" : "",
      historyCls: s.tab === "history" ? "on" : "",
      pickMain: () => this.pick("main"),
      pickHistory: () => this.pick("history"),
      historyCount: s.answer ? t("go.fiche.tab_count", { n: history.length }) : "",
      box: facts && box ? { note: "", ...box, none: false } : noBox,
      lost,
      earns: earned !== null,
      earned: earned ?? {
        points: "",
        undoLabel: "",
        undoWord: "",
        failed: "",
        undo: null,
      },
      held: held ? { hook: "fiche.held", ...held, none: false } : noBox,
      del: this.deletionVals(),
      fig: {
        address,
        addressCls: address.length > LONG_ADDRESS ? "lg9" : "",
        modified: modified ? dayText(modified) : unread,
        origin: person(from, origin?.profile),
        originCls: originClass(from.length),
      },
      rows,
      noGap: !SITE_INDEX || editing,
      hist: {
        people: Boolean(parts && (parts.signed.length || parts.anonymous || parts.osm)),
        signed: (parts?.signed ?? []).map((name) => person(name, profiles.has(name))),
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
        whyLabel: t("go.fiche.pending.why_label"),
      },
      id,
    };
  }

  edit(info: Info): void {
    this.withEditor((editor, sheet) => editor.open(sheet, info));
  }

  /** What was asked of the editor before it could answer: its module or the queue still on the way
   * (a slow network), the tap on the pencil was lost. The last one is done once they are there. */
  unserved: ((editor: LineEditor, sheet: FicheSheet) => boolean) | null = null;
  private withEditor(f: NonNullable<typeof this.unserved>): void {
    this.unserved = lineEditor && open && f(lineEditor, open) ? null : f;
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
    this.onUndone?.();
    await this.props.ctx.live?.refresh();
    return done;
  }

  /** What waits for the team taken back, and only that: `late` when it has decided meanwhile (the
   * reading after says what stands: the camera kept or gone, the name in force or not), `stuck`
   * when it did not go through; null: a gesture is on its way already. */
  async unask(uuids: string[]): Promise<"done" | "late" | "stuck" | null> {
    if (this.state.undoing) return null;
    this.setState({ undoing: true });
    let got: "done" | "late" | "stuck" = "done";
    for (const uuid of uuids) {
      try {
        await takeBackAsked(uuid);
      } catch (e) {
        const decided = e instanceof ApiError && [404, 409].includes(e.status);
        if (!decided) got = "stuck";
        else if (got === "done") got = "late";
      }
    }
    this.setState({ undoing: false });
    await this.reload();
    this.onUndone?.();
    await this.props.ctx.live?.refresh();
    return got;
  }

  /** The readings asked, and the last one answered: an older one that comes after it says what the
   * camera was, not what it is. */
  private asked = 0;
  private read = 0;

  async reload(): Promise<void> {
    const { ctx, id } = this.props;
    // Her add still leaving: all that is known of it is here, and it is read once it is whole.
    if (this.addWaits() && this.leaving()) return;
    const read = [...(this.props.cmap.queue()?.taken(id).keys() ?? [])];
    const turn = ++this.asked;
    try {
      const answer = await ctx.call<CameraAnswer>(
        "GET",
        `/api/camera?camera=${encodeURIComponent(id)}`,
      );
      if (turn < this.read) return;
      this.read = turn;
      // What had left when it was asked is in the answer.
      for (const uuid of read) {
        this.known.add(uuid);
        this.left.delete(uuid);
        this.going.delete(uuid);
      }
      const town = this.state.answer?.commune?.code;
      this.setState({ answer, gone: null, failed: false, ...this.placed(answer) });
      if (answer.commune?.code !== town) this.onTab?.();
    } catch (e) {
      if (turn < this.read) return;
      const status = e instanceof ApiError ? e.status : 0;
      if (status) this.read = turn;
      // An add taken back: the map no longer has it, whatever was read of it before.
      if (status === 404 && this.state.answer?.added) this.lost();
      else if (status === 410) this.setState({ gone: "removed" });
      // The tiles' sheet stays; a camera unknown, or an id that is none's (« 5632485885 », its
      // letter lost: 422, 400 from an older API), says so when nothing is shown.
      else if ([400, 404, 422].includes(status) && !this.state.props && !this.addWaits())
        this.setState({ gone: "unknown" });
      else this.setState({ failed: true });
    }
  }

  /** Where the answer says the camera is, when it is no longer where the sheet has it (a move
   * just sent, another's since the tiles). */
  private placed(answer: CameraAnswer): Partial<State> {
    const at = placeOf(answer);
    const had = this.state.at;
    if (!at || !had || metresBetween(had, at) < SAME_M) return {};
    return { at, street: this.props.cmap.street(at), looked: false };
  }
}

/** The camera's place in the API's answer. */
function placeOf(answer: CameraAnswer | null): [number, number] | null {
  const pos = answer?.lines?.position?.value;
  return Array.isArray(pos) && pos.length === 2 ? (pos as [number, number]) : null;
}

// --- « toujours là ? », the panel's foot ----------------------------------------------------

type FootProps = { sheet: FicheView };
type Still = "present" | "not_found";
type FootState = {
  /** The answer the API took, and what « annuler » takes back. */
  took: { uuid: string; answer: Still } | null;
  busy: boolean;
  /** « annuler » did not go through. */
  stuck: boolean;
  /** The team had decided before « annuler »: the camera stays. */
  late: boolean;
};

class FootView extends View<FootProps, FootState> {
  constructor(props: FootProps) {
    super(props);
    this.state = { took: null, busy: false, stuck: false, late: false };
  }

  /** What the foot says, and what one can do about it; null: the question. Never that it is
   * done before the API took it. */
  said(): { text: string; act: "undo" | "close" | null } | null {
    const v = this.props.sheet;
    const queue = v.props.cmap.queue();
    const refused = queue?.refusal(v.props.id);
    if (this.state.stuck) return { text: t("go.fiche.still.undo_failed"), act: "undo" };
    if (refused && onlyStill(refused.items))
      return {
        text: t("go.fiche.refused.title", { why: whyRefused(refused.code) }),
        act: "close",
      };
    if (this.waits()) {
      const why = v.stuck();
      return why
        ? { text: t(`go.fiche.still.kept.${why}`), act: "undo" }
        : { text: t("go.fiche.still.going"), act: null };
    }
    if (this.state.late) return { text: t("go.fiche.still.late"), act: "close" };
    const took = this.state.took;
    // What she asked of the team waits whenever she comes back: said, and not asked again.
    if (removalsOf(v.state.answer, false).length || took?.answer === "not_found")
      return { text: t("go.fiche.still.asked"), act: "undo" };
    return took ? { text: t("go.fiche.still.thanks"), act: "undo" } : null;
  }

  /** The answer still on the device. */
  waits(): Item | undefined {
    const { cmap, id } = this.props.sheet.props;
    return cmap
      .queue()
      ?.waiting(id)
      .find((i) => i.body.kind === "verify");
  }

  renderVals() {
    const v = this.props.sheet;
    const facts = v.facts();
    const pts = facts ? v.points(facts) : {};
    const p = pts.still_there ?? 0;
    const said = this.said();
    const queue = v.props.cmap.queue();
    const run = (f: () => void) => (e: Event) => {
      e.preventDefault();
      f();
    };
    return {
      eye: ICONS.still,
      ask: !said,
      said: said?.text ?? "",
      points: p > 0 ? t("go.fiche.points", { n: p }) : "",
      yes: run(() => void this.send("present")),
      no: run(() => void this.send("not_found")),
      publish:
        queue && !queue.offline && this.waits() && v.stuck() === "publish"
          ? run(() => v.publish(queue))
          : null,
      undo: said?.act === "undo" ? run(() => void this.cancel()) : null,
      close:
        said?.act === "close"
          ? run(() => {
              if (this.state.late) this.setState({ late: false });
              else v.props.cmap.queue()?.forgetRefusal(v.props.id);
            })
          : null,
      t: {
        group: t("go.fiche.still.group"),
        title: t("go.fiche.still.title"),
        publish: t("go.publier.publish"),
        yes: t("go.fiche.still.yes"),
        no: t("go.fiche.still.no"),
        undo: t("go.fiche.pending.undo"),
        close: t("go.fiche.refused.close"),
      },
    };
  }

  async send(answer: Still): Promise<void> {
    const v = this.props.sheet;
    const { ctx, cmap, id } = v.props;
    const queue = cmap.queue();
    const at = v.state.at;
    if (!queue || !at || this.state.busy) return;
    this.setState({ busy: true, took: null, late: false });
    const body: Contribution = {
      kind: "verify",
      camera: id,
      build_id: ctx.meta.build_id,
      day: today(),
      on_site: await onSite(at, ctx.meta.participation),
      answer,
    };
    await v.leave(queue, body);
    this.setState({ busy: false });
  }

  /** The API took it. */
  taken(uuid: string, answer: Still): void {
    this.setState({ took: { uuid, answer } });
  }

  /** Taken back, from here or elsewhere: no thanks for it any more. */
  forget(uuids: string[]): void {
    const { took } = this.state;
    if (took && uuids.includes(took.uuid)) this.setState({ took: null, stuck: false });
  }

  async cancel(): Promise<void> {
    const v = this.props.sheet;
    const { took } = this.state;
    const here = this.waits()?.uuid;
    // « Non » is a request the team decides on: every one of hers that waits.
    const asked = new Set(removalsOf(v.state.answer, false).map((r) => r.uuid));
    if (took?.answer === "not_found") asked.add(took.uuid);
    const uuid = here ?? [...asked][0] ?? took?.uuid;
    if (!uuid) return;
    const queue = v.props.cmap.queue();
    // Still on the phone: taken out; else undone on the server.
    const kept = queue ? await queue.remove(uuid) : [];
    if (!kept.length && !here && asked.size) {
      const got = await v.unask([...asked]);
      if (got === "stuck") this.setState({ stuck: true });
      else if (got) this.setState({ took: null, stuck: false, late: got === "late" });
      return;
    }
    if (!kept.length && !(await v.undo([uuid]))) {
      this.setState({ stuck: true });
      return;
    }
    this.setState({ took: null, stuck: false });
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
    // Not loaded yet: « … ».
    const wait = t("go.fiche.reading");
    const est = ctx.estimate();
    const shown = ctx.meta.shown_estimates;
    const other = shown.find((i) => i !== est) ?? est;
    const r = reaches[est] ?? [];
    const o = reaches[other] ?? [];
    const words = reachTexts(r, t);
    const num = (m: number | undefined) => (reachTexts(o, t) ? String(metres(m)) : wait);
    // In a wall, or turned to its own: its reaches would say what nobody knows.
    const [unread, otherUnread] = [cmap.unread(est), cmap.unread(other)];
    const said = [
      otherUnread
        ? ""
        : t("go.fiche.legend.other", {
            est: t(`go.fiche.legend.est.${ctx.meta.estimates[other] ?? "cautious"}`),
            a: num(o[2]),
            b: num(o[1]),
            c: num(o[0]),
          }),
      // The API's direction line first (a camera the living layer reshaped has no `d`).
      (answer ? answer.lines.direction?.status === "empty" : cmap.noDirection())
        ? t("go.fiche.legend.no_direction")
        : "",
    ];
    return {
      unread,
      levels: unread
        ? []
        : LEVELS.map((l, i) => ({
            glyph: GLYPHS[i],
            word: t(`go.fiche.legend.${l}`),
            // focus.ts cameraReaches: level 1 detects, 3 identifies.
            reach: words ? words[2 - i] : wait,
          })),
      said: said.filter(Boolean).join(" · "),
      t: {
        unread: t("go.fiche.legend.unread"),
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
  if (id) sheetOpened(id);
  const offs: (() => void)[] = [];
  // The panel whole: the foot, drawn once the camera's place is known, rises under a finger already
  // down on the last thing of the sheet, « annuler » of a deletion, and would take it for « non ».
  // And the deletion's lines, each opening where the last one was pressed, rest a moment.
  let offers = "";
  let offered = 0;
  offs.push(
    keepPresses(host.closest<HTMLElement>("[data-go='shell.panel']") ?? host, (control) =>
      control.closest(".dl9") ? offered : null,
    ),
  );
  endSentBut(id);
  let gapDrawn = false;
  let drawn: FicheView | null = null;
  const tab: Tab = params.onglet === "historique" ? "history" : "main";
  const m = mountDc(host, FicheView, { ctx, id, cmap, tab }, template, {
    afterRender: (root: Element) => {
      drawStickers(root);
      const now = [...root.querySelectorAll<HTMLElement>(".dl9 a")].map((a) => a.dataset.go).join();
      if (now !== offers) offered = performance.now();
      offers = now;
      const next =
        drawn?.focusNext && root.querySelector<HTMLElement>(`[data-go='${drawn.focusNext}']`);
      if (drawn && next) {
        drawn.focusNext = "";
        // Still in what the press replaced, or fallen from it on what holds the sheet; else hers.
        const on = document.activeElement;
        if (!on || on.contains(root) || on.closest(".dl9")) {
          next.focus();
          // Whole: the box is taller than the link it replaces.
          next.closest(".dl9")?.scrollIntoView({ block: "nearest" });
        }
      }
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
  /** The phone's sheet lowered: only its top is left, which says whose sheet it is. */
  const lowered = () => document.body.dataset.sheet === "peek";
  const crumbs = () => {
    if (lowered() && !view.state.gone) {
      ctx.host.crumbs([{ label: view.facts() ? view.name() : t("go.fiche.crumb_camera") }]);
      return;
    }
    const c = view.state.answer?.commune;
    // On a phone the line holds the places and « caméra » alone (R7): ✕ closes to the map.
    const list: Crumb[] = isPhone() ? [] : [{ label: t("go.fiche.crumb_map"), to: {} }];
    const steps = c
      ? placeSteps({
          code: c.code,
          name: c.name ?? null,
          dep: depOf(c.town ?? c.code),
          depName,
          cityName: c.town_name ?? null,
        })
      : [];
    // The narrowest phones: a camera in a city's arrondissement leaves out the département.
    if (steps.length > 2 && isPhone() && window.innerWidth <= 340) steps.shift();
    for (const s of steps)
      list.push({ label: s.label, to: s.dep ? { dep: s.dep } : { insee: s.insee ?? null } });
    list.push({ label: t("go.fiche.crumb_camera") });
    ctx.host.crumbs(list);
    // The département's name, read once the commune is known; out of reach, asked again next time.
    if (c && depName === null)
      void place(depOf(c.town ?? c.code)).then((p) => {
        depName = p?.departement?.name ?? null;
        if (alive && depName) crumbs();
      });
  };
  let depName: string | null = null;
  view.onTab = crumbs;
  view.onUndone = () => settleFrame();
  crumbs();
  let low = lowered();
  const steps = new MutationObserver(() => {
    if (low === lowered()) return;
    low = lowered();
    crumbs();
  });
  steps.observe(document.body, { attributes: true, attributeFilter: ["data-sheet"] });
  offs.push(() => steps.disconnect());

  // The foot: « toujours là ? » (contributions open, the camera on the map).
  const foot = ctx.host.foot;
  const footBox = document.createElement("div");
  const fm = mountDc(footBox, FootView, { sheet: view }, footTemplate);
  let footEl: HTMLElement | null = null;
  // While the camera is modified the map keeps its other buttons (fiche.css: « + ajouter »).
  offs.push(() => document.body.classList.remove("go-editing"));
  const showFoot = () => {
    // Not before the API's answer (or its silence): it says whether the question is put, and to a
    // camera whose place is not known a tap would be lost.
    const ok =
      cmap.queue() !== null &&
      view.state.at !== null &&
      view.state.answer?.removed !== true &&
      !view.state.gone &&
      ((view.question() && !view.own()) || fm.view.said() !== null);
    const el = footEl ?? footBox;
    if (foot.firstElementChild !== el || foot.childElementCount !== 1) foot.replaceChildren(el);
    foot.hidden = !(footEl || ok);
  };

  // The legend box, given back as it was: none for a camera that is not there, nor while one
  // modifies it (G-Modifier).
  const title = document.querySelector("[data-go='shell.legend-title']")?.textContent ?? null;
  const legendBody = ctx.legend(t("go.fiche.legend.title"));
  let legendOn = true;
  const showLegend = () => {
    // Nor for one the map does not hold yet: nothing is computed of what it sees.
    const on =
      !view.state.editing &&
      !view.state.gone &&
      (view.state.answer !== null || view.state.props !== null || !view.addWaits());
    if (on === legendOn) return;
    legendOn = on;
    ctx.legend(on ? t("go.fiche.legend.title") : null);
  };
  /** What stands around the sheet, after what it learned: its foot, the legend. */
  let hear = () => {};
  const settleFrame = () => {
    hear();
    fm.update();
    showFoot();
    showLegend();
  };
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
  const away = new Set<() => void>();
  const sheet: FicheSheet = {
    id,
    ctx,
    queue: () => cmap.queue(),
    lines: () => {
      const facts = view.facts();
      if (!facts) return null;
      return Object.fromEntries(INFOS.map((i) => [i, facts[i].status])) as Record<Info, LineStatus>;
    },
    setLooks: (looks) => view.setState({ looks }),
    away: () => [...view.away.values()],
    stuck: () => view.stuck() !== "",
    onAway: (f) => {
      away.add(f);
      return () => away.delete(f);
    },
    onLeave: (f) => {
      leaving.push(f);
    },
    slot: (info) => host.querySelector<HTMLElement>(`[data-go='fiche.slot'][data-slot='${info}']`),
    setPendingLines: (infos) => view.setState({ pendingLines: infos }),
    setEditing: (as) => {
      footEl = as?.foot ?? null;
      document.body.classList.toggle("go-editing", as !== null);
      // The lines are the sheet's own tab.
      if (as) view.pick("main");
      const had = view.state.editing;
      if (had?.kind !== as?.kind || had?.step !== as?.step || !had !== !as)
        view.setState({ editing: as ? { kind: as.kind, step: as.step } : null });
      settleFrame();
    },
    name: () => view.name(),
    kind: () => view.kind(),
    street: () => view.state.street,
    answer: () => view.state.answer,
    props: () => view.state.props,
    at: () => view.state.at,
    reload: async () => {
      await view.reload();
      settleFrame();
    },
    sent: (s) => {
      void sheet.reload().then(async () => {
        if (!alive) return;
        // Where the API says it is now: a move takes it away from where the map showed it, a
        // camera just added may not be on the map yet.
        const at = placeOf(view.state.answer) ?? view.state.at;
        const facts = view.facts();
        if (!at || !facts) return;
        // The street, as the sheet will say it once the map has it: not « sans rue proche » for a
        // map still drawing itself.
        let street = view.state.street ?? cmap.street(at);
        if (!street && s.lines.some((l) => l.info === "position") && !ctx.map.areTilesLoaded()) {
          await Promise.race([
            new Promise<void>((done) => ctx.map.once("idle", () => done())),
            new Promise<void>((done) => window.setTimeout(done, STREET_MS)),
          ]);
          if (!alive) return;
          street = cmap.street(at);
        }
        // Each line's value in words, as its row says it now.
        const lines = s.lines.map((l) => {
          const info = l.info as Info;
          if (l.value || !(info in facts)) return l;
          const text = lineText(info, facts[info], t, info === "position" ? street : null);
          return { ...l, value: text.value, offered: facts[info].status === "offered" };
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

  /** The map has the camera, all of it: the add's own drawing of it may go (aftersend.ts). */
  const onMap = () => {
    if (!wasAddedHere(id) || view.leaving() || ctx.live?.liveState(id) == null) return;
    ctx.map.once("idle", () => letGo(id));
    ctx.map.triggerRepaint();
  };
  // The device's queue: what waits about this camera is shown as it is, never the values it
  // replaces; once it has left (in this page or a later one), the sheet reads the camera again.
  // It is there once the map is, which may come after the sheet.
  let heard = false;
  hear = () => {
    const queue = cmap.queue();
    if (heard || !queue) return;
    heard = true;
    let asked = 0;
    let told: string | null = null;
    // What a page before left on the device, leaving now: its points are played as it goes. Asked
    // again of each piece gone: the queue may not have been read yet when the sheet opened.
    const collectLeft = () => {
      const left = [
        ...[...queue.taken(id)].map(([uuid, body]) => ({ uuid, body })),
        ...queue.waiting(id),
      ].filter((i) => !APART.includes(i.body.kind) && !isCollected(i.uuid));
      if (left.length)
        collectSent(
          queue,
          [...new Set(left.map((i) => i.uuid))],
          id,
          left.some((i) => i.body.kind === "add"),
        );
    };
    // Once for the pieces of a send, a moment after the last.
    const read = () => {
      clearTimeout(asked);
      asked = window.setTimeout(() => {
        void sheet
          .reload()
          .then(() => ctx.live?.refresh())
          .then(() => {
            crumbs();
            // An add that had waited: on the map from now on.
            if (alive && !view.state.props && view.state.answer) return find();
          })
          .finally(() => {
            view.landed();
            for (const f of away) f();
            onMap();
          });
      }, 200);
    };
    const follow = () => {
      view.followQueue(queue);
      if (view.unread()) read();
      m.update();
      fm.update();
      showFoot();
      showLegend();
      // What did not leave is brought into view: the box is over the line just answered.
      const said = view.stuck() || (queue.refusal(id) ? "refused" : "");
      if (said && said !== told)
        requestAnimationFrame(() =>
          host.querySelector(".gpd:not([hidden])")?.scrollIntoView({ block: "nearest" }),
        );
      told = said;
      for (const f of away) f();
    };
    offs.push(
      queue.onItems(follow),
      queue.onRefusal((camera) => {
        if (camera !== id) return false;
        follow();
        settleFrame();
        return true;
      }),
      queue.onSent((uuid, body) => {
        if (!queue.taken(id).has(uuid)) return;
        collectLeft();
        if (body.kind === "verify" && (body.answer === "present" || body.answer === "not_found"))
          fm.view.taken(uuid, body.answer);
        view.followQueue(queue);
        if (view.unread()) read();
      }),
      () => clearTimeout(asked),
    );
    // As the page knows it (offline/net.ts), which is a moment after the browser's own event: read
    // then, the box of what waits would still be the one without network, « publier » missing.
    offs.push(onNet(follow));
    offs.push(
      onTakenBack((uuids) => {
        fm.view.forget(uuids);
        hideSent(uuids);
        // From « Vos contributions »: the sheet reads the camera again, as after its own.
        if (!view.state.undoing) void sheet.reload();
      }),
    );
    follow();
    collectLeft();
  };
  hear();

  const located = (props: Record<string, unknown>, at: [number, number]) => {
    if (view.state.gone === "undone") return;
    // Found on the map after the API said it did not know it: the sheet stays the map's.
    const gone = view.state.gone === "unknown" ? null : view.state.gone;
    // The API's place first, when it came first: the tiles' may be older than a move.
    const place = placeOf(view.state.answer) ?? at;
    view.setState({ props, at: place, street: cmap.street(place), gone });
    lm.update();
    settleFrame();
    ready();
    onMap();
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

  // The mount returns at once (the router mounts the next screen meanwhile if the address
  // changes); what comes later is dropped once unmounted.
  let alive = true;
  offs.push(() => {
    alive = false;
  });
  // Both known, the queue and the editor there, a draft kept for this camera is taken up again.
  // The API's camera first when it comes first, the map's once it is there.
  let readied: "" | "api" | "map" = "";
  const ready = () => {
    if (!lineEditor || !heard || !view.state.at || !view.state.answer) return;
    const by = view.state.props ? "map" : "api";
    if (readied === by || readied === "map") return;
    readied = by;
    const { unserved } = view;
    view.unserved = null;
    lineEditor.ready(sheet);
    unserved?.(lineEditor, sheet);
  };
  wake = ready;
  offs.push(() => {
    if (wake === ready) wake = () => {};
  });

  // The map goes to the camera when its sheet is opened, not when it is given back (go/router.ts
  // Arrival).
  const mayMove = ctx.arrival === "opened";
  let missing: Mounted | null = null;
  // The map first (the tiles', or the living layer's), then the API.
  const api = view.reload().then(() => {
    crumbs();
    settleFrame();
    if (alive) ready();
  });
  // An add that waits on the device is where it was put: the page loaded again looks there.
  // A link without a place, « mes caméras » of the account: the map looks elsewhere, and holds
  // nothing of this camera to focus. The API's answer gives its place: the map goes there (at
  // once: it may be hundreds of kilometres away), and the focus, still waiting, finds it.
  void api.then(() => {
    if (!alive || (view.state.at && !view.addWaits())) return;
    const at = placeOf(view.state.answer) ?? view.state.at;
    if (!at) return;
    if (mayMove && (!onScreen(ctx.map, at) || ctx.map.getZoom() < DETAIL_MIN))
      ctx.map.jumpTo({
        center: at,
        zoom: Math.max(ctx.map.getZoom(), 18),
        bearing: cmap.angle(id),
      });
    view.setState({ at, street: cmap.street(at) });
    settleFrame();
    ready();
  });
  const find = async () => {
    const f = await cmap.focus(id, wasAddedHere(id), ctx.arrival);
    if (!alive) return;
    if (f && f.geometry.type === "Point") {
      located(f.properties ?? {}, f.geometry.coordinates as [number, number]);
    } else {
      // Her add still leaving, the API would tell half of it: looked for again once it has (`read`).
      if (view.addWaits() && view.leaving()) return;
      const live = await ctx.live?.cameraFeature(id);
      if (!alive) return;
      if (live && live.geometry.type === "Point") {
        const at = live.geometry.coordinates as [number, number];
        located(live.properties ?? {}, at);
        // Out of the view: the map goes there, then focuses it.
        if (!mayMove) return;
        const zoom = Math.max(ctx.map.getZoom(), 18);
        ctx.map.easeTo({ center: at, zoom, bearing: cmap.angle(id) });
        void cmap.focus(id).then(() => alive && lm.update());
      }
    }
  };
  void find();
  offs.push(() => letGo(id));
  // The API does not know it and no map holds it: « introuvable » (a 410 stays « retirée »).
  // Not before the map's tiles are in, where it draws cameras: the API may be the faster of the
  // two. From farther (a link without a place), it holds none: the panel stayed empty meanwhile.
  void api.then(async () => {
    if (!alive) return;
    if (view.state.gone !== "unknown" || view.state.props || wasAddedHere(id)) {
      view.setState({ sure: true });
      return;
    }
    if (ctx.map.getZoom() >= DETAIL_MIN && !ctx.map.loaded())
      await new Promise<void>((done) => ctx.map.once("idle", () => done()));
    // The device's queue, read: an add of its own may wait there. It comes after the map, and each
    // account's own once who is signed in is known: the page loaded again, the API was the faster and
    // the sheet said « introuvable » of the camera whose send was leaving.
    const read = () =>
      ctx.session().state !== "unknown" && (cmap.queue() || !siteConfig().contributions);
    for (let i = 0; i < 25 && alive && !read(); i++) await new Promise((r) => setTimeout(r, 200));
    hear();
    await cmap.queue()?.refresh();
    // Gone from the queue since the API was asked: its send has just left, the API knows it now.
    if (alive && !view.state.props && !view.addWaits()) await sheet.reload();
    if (!alive) return;
    view.setState({ sure: true });
    if (view.state.props || view.state.answer || view.addWaits()) return;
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
        onMap();
      }),
    );
  // A street the basemap loads after the opening.
  const onIdle = () => {
    hear();
    ready();
    const at = view.state.at;
    if (at && !view.state.street) view.setState({ street: cmap.street(at), looked: true });
    if (view.unseen) {
      view.unseen = false;
      m.update();
    }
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
