// « Modifier » inside the camera's sheet (G-Modifier, G-Modif-proprio, G-Modif-inclinaison,
// G-Modif-multi): a line's pencil opens it in place (ligne.ts), one line at a time, Escape
// closing the line and not the sheet; what the draft would add drawn dashed in the gauge, the
// lines answered marked, those a new shape offers too; the panel's foot « n modifications
// +points · abandonner · envoyer ». From the first line opened to the send or to « abandonner »
// the sheet is the editor's (FicheSheet.setEditing). The send goes through the queue as the old
// editor's does (draft.ts items), then the sheet plays the points (aftersend.ts). The position
// and the direction open in the sheet too and are answered on the map (carte.ts). A draft whose
// sheet goes is kept on the device (kept.ts) and taken up again with it.
import { shortPlace } from "../../arrondissements.ts";
import { t } from "../../i18n.ts";
import { isNetworkError } from "../../participate/api.ts";
import { metresBetween, onSite } from "../../participate/onsite.ts";
import type { Operators, Questions } from "../../participate/questions.ts";
import { type Contribution, type Sending, today } from "../../participate/queue.ts";
import { askToPublish } from "../connexion/publier.ts";
import { type GoTables, tables } from "../data.ts";
import { type Mounted, mount, View } from "../dc.ts";
import { collectSent, endSent, keyboardInSheet } from "../fiche/aftersend.ts";
import { type FicheSheet, type LineLook, setLineEditor } from "../fiche/fiche.ts";
import { streetBy } from "../fiche/street.ts";
import type { Info } from "../game/rules.ts";
import { RULES } from "../game/rules.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { compassWord, type MapLine, MapMode } from "./carte.ts";
import { type Changes, changesOf, Draft, type DraftCamera, IN_SHEET, type Part } from "./draft.ts";
import { bringIn, keepSeen, type Seen } from "./inview.ts";
import { keep, kept, keptReady } from "./kept.ts";
import lineTemplate from "./ligne.html?raw";
import { drawStickers, focusLine, keepInView, type LineHost, LineView } from "./ligne.ts";
import { ownersAround } from "./owners.ts";
import footTemplate from "./pied.html?raw";
import { Standing, stands } from "./standing.ts";
import { changesWorth, type Worth } from "./worth.ts";

/** What a move that waits puts on the map (participate/index.ts). */
export { keepWaiting } from "./waiting.ts";

type Session = {
  sheet: FicheSheet;
  draft: Draft;
  open: Info | null;
  /** The line last opened: where the focus goes back. */
  last: Info | null;
  line: Mounted<LineView> | null;
  inView: (() => void) | null;
  /** The line answered on the map, open. */
  mode: MapMode | null;
  /** The camera as the draft makes it, on the map until dropped, or sent and shown by the map. */
  standing: Standing | null;
  off: () => void;
  /** The street by the place put is not read yet: the map has not shown it. */
  unread: boolean;
  foot: Mounted<FootView> | null;
  footBox: HTMLElement;
  operators: Operators | null;
  operatorsAsked: boolean;
  failed: "offline" | "error" | null;
  busy: boolean;
};
let session: Session | null = null;
/** The build's tables, once read: what the camera's rarity is worked out from. */
let tabs: GoTables | null = null;

// --- the camera as the draft reads it ------------------------------------------------------

/** The tiles' properties (the old editor's), else what the API's answer says of them. */
function cameraOf(sheet: FicheSheet): DraftCamera {
  const a = sheet.answer();
  const at = sheet.at() ?? [0, 0];
  const props = sheet.props();
  const dirs = [a?.lines.direction?.value ?? []].flat();
  const d = typeof dirs[0] === "number" ? dirs[0] : -1;
  // The API's kind and direction first: the tiles' may be older than a send of this session.
  if (props)
    return {
      id: sheet.id,
      lngLat: at,
      props: {
        ...props,
        ...(a && a.kind !== props.k
          ? { k: a.kind, kc: a.lines.shape.status === "surveyed" ? 2 : 0 }
          : {}),
        ...(a?.lines.direction?.changed ? { d } : {}),
      },
    };
  const codes = RULES.rarity.tile_codes as Record<string, string>;
  const owner = a?.lines.owner;
  const cls =
    owner?.status === "surveyed" && typeof owner.value === "string" ? owner.value : "unknown";
  const tilt = a?.lines.tilt?.value as { cls?: string } | null | undefined;
  return {
    id: sheet.id,
    lngLat: at,
    props: {
      k: a?.kind ?? "unknown",
      kc: a?.lines.shape.status === "surveyed" ? 2 : 0,
      o: codes[cls] ?? "unk",
      hc: a?.lines.height.status === "surveyed" ? 2 : 0,
      d,
      ...(tilt?.cls ? { t: tilt.cls } : {}),
    },
  };
}

/** What was sent about the camera and the map does not show yet, as a draft holds it. */
const waitsOf = (sheet: FicheSheet, from: [number, number]): Changes => {
  const away = sheet.away();
  // A camera whose own add is not there yet is drawn by who added it (ajouter.ts, waiting.ts).
  if (away.some((b) => b.kind === "add")) return {};
  return changesOf(away, (at) => metresBetween(from, at));
};

/** A draft with nothing in it. */
function blank(sheet: FicheSheet, q: Questions): Draft {
  const d = new Draft(cameraOf(sheet), q);
  d.waits = waitsOf(sheet, d.cam.lngLat);
  return d;
}

function sessionFor(sheet: FicheSheet): Session | null {
  if (session?.sheet === sheet) {
    // Nothing begun: from the camera as it is now (a send may have moved or reshaped it).
    const d = session.draft;
    if (!session.open && !d.count() && !d.kept().dunno.length)
      session.draft = blank(sheet, session.draft.q);
    return session;
  }
  const q = sheet.ctx.meta.participation.questions;
  if (!q || !sheet.queue()) return null;
  drop();
  const s: Session = {
    sheet,
    draft: blank(sheet, q),
    open: null,
    last: null,
    line: null,
    inView: null,
    mode: null,
    standing: null,
    off: sheet.onAway(() => {
      if (session === s) follow(s);
    }),
    unread: false,
    foot: null,
    footBox: document.createElement("div"),
    operators: null,
    operatorsAsked: false,
    failed: null,
    busy: false,
  };
  // What she had begun here before the sheet last went.
  const k = kept(sheet.id, author(sheet));
  if (k) s.draft.take(k);
  session = s;
  if (!tabs)
    void tables().then((read) => {
      tabs = read;
      if (read && session === s) refresh(s);
    });
  window.addEventListener("keydown", onKey, true);
  const { map } = sheet.ctx;
  const seen = () => {
    if (session === s && s.unread && !s.mode) refresh(s);
  };
  map.on("idle", seen);
  sheet.onLeave(() => {
    map.off("idle", seen);
    if (session === s) drop();
  });
  return s;
}

/** The session ends: the line closed, the foot and the lines as the sheet reads them. */
function drop(): void {
  const s = session;
  if (!s) return;
  session = null;
  window.removeEventListener("keydown", onKey, true);
  s.inView?.();
  s.mode?.close();
  s.off();
  stand(s, false);
  s.line?.unmount();
  s.foot?.unmount();
  document.body.classList.remove("go-editing");
}

/** Nobody is signed in, as far as is known: the API takes nothing from here. */
const alone = (sheet: FicheSheet): boolean => sheet.ctx.session().state !== "signed";

/** Who drafts: her pseudonym (another account on the same device has its own); "": a visitor. */
const author = (sheet: FicheSheet): string => {
  const who = sheet.ctx.session();
  return who.state === "signed" ? who.me.pseudonym : "";
};

// --- the lines ------------------------------------------------------------------------------

/** The value a line takes from the draft, in the sheet's words. */
function lineValue(d: Draft, info: Info): { value: string; small?: string } {
  const c = d.changes;
  switch (info) {
    case "shape": {
      const n = typeof c.domes === "number" ? c.domes : undefined;
      return {
        value: t(`go.fiche.kind.${d.kindNow()}`),
        ...(n !== undefined ? { small: t("go.modifier.count_value", { n }) } : {}),
      };
    }
    case "owner": {
      const op = c.operator;
      if (!op) return { value: "" };
      // As the sheet says it once sent: who, then the operator's name.
      const name = op.proposed
        ? t("go.modifier.operator.proposed", { name: op.proposed })
        : op.name;
      return { value: t(`go.modifier.owner.${op.answer}`), ...(name ? { small: name } : {}) };
    }
    case "height":
      return { value: t(`go.modifier.height.${c.height}`) };
    case "direction": {
      const deg = c.direction;
      if (typeof deg !== "number") return { value: t("go.modifier.dunno") };
      return { value: t("go.modifier.map.value", { deg, dir: compassWord(deg) }) };
    }
    case "position": {
      const m = c.move;
      if (!m) return { value: "" };
      return { value: movedText(m.at, m.m, streetPut(m.at)) };
    }
    default:
      return { value: t(`go.fiche.tilt.${c.tilt}`) };
  }
}

/** The lines answered on the map (carte.ts). */
const ON_MAP: readonly MapLine[] = ["position", "direction"];
const onMap = (info: Info): info is MapLine => (ON_MAP as readonly Info[]).includes(info);
/** A line the editor opens for the camera as the draft makes it. */
const opens = (d: Draft, info: Info): boolean => info === "position" || d.fields(info).length > 0;

/** The street by a place the map shows: where the camera held is. */
function streetNear(at: [number, number]): string {
  const ctx = session?.sheet.ctx as LegacyCtx | undefined;
  return ctx?.legacy?.camera.street(at) ?? t("go.fiche.no_street");
}

/** The same of a camera put there, wherever the map is now; « … » until it has shown the place
 * (`unread`: the row is written again once it has). */
function streetPut(at: [number, number]): string {
  const s = session;
  if (!s) return "";
  const { map, legacy } = s.sheet.ctx as LegacyCtx;
  const street = streetBy(map, (p) => legacy?.camera.street(p) ?? null, at);
  s.unread = street === undefined;
  return street === undefined ? t("go.fiche.reading") : (street ?? t("go.fiche.no_street"));
}

/** « rue … · à 6 m »: where a move takes the camera, in the sheet's words. */
function movedText(at: [number, number], m: number, street = streetNear(at)): string {
  // Not moved yet: where it stands, nothing to measure.
  return m < 0.5 ? street : t("go.modifier.map.moved", { street, m: Math.round(m) });
}

/** What the send is worth on the camera as the API has it, after what is still on its way; null:
 * the API has not answered (the send works it out). */
function worthNow(s: Session, d: Draft): Worth | null {
  const a = s.sheet.answer();
  if (!a) return null;
  const same = tabs?.build_id === s.sheet.ctx.meta.build_id;
  return changesWorth(d, a, same ? tabs : null, s.sheet.away());
}

/** The draft as « envoyer » sends it: with what the line open on the map shows, not validated yet
 * (none where the line does not take it). */
function shown(s: Session): Draft {
  if (!s.mode?.answered()) return s.draft;
  const d = s.draft.copy();
  return s.mode.put(d) ? d : s.draft;
}

/** The lines as the draft marks them, the gauge's dashed segments, the foot. */
function refresh(s: Session): void {
  s.unread = false;
  const d = shown(s);
  const worth = worthNow(s, d);
  const answered = d.answered();
  const offered = d.offered().filter((i) => !answered.includes(i));
  const looks: Partial<Record<Info, LineLook>> = {};
  for (const info of [...IN_SHEET, ...ON_MAP]) {
    if (!opens(d, info)) continue;
    const changed = answered.includes(info);
    const open = s.open === info;
    // A line open on the map says what is aimed or placed now (G-Viser « 204° sud-ouest »).
    const live = open ? (s.mode?.live() ?? null) : null;
    looks[info] = {
      ...(open ? { cls: "opn" } : changed ? { cls: "chg" } : {}),
      expanded: open,
      points: worth?.lines[info],
      ...(live !== null
        ? { value: live, ok: s.mode?.ready() }
        : changed
          ? { ...lineValue(d, info), ok: true }
          : {}),
    };
  }
  for (const info of offered) {
    const word = info === "direction" || info === "tilt";
    looks[info] = {
      cls: "auto",
      value: word ? t(`go.modifier.offered.${info}`) : t("go.fiche.offered"),
      ...(word ? { small: t("go.modifier.offered.small") } : {}),
      ok: true,
      points: worth?.lines[info],
    };
  }
  s.sheet.setLooks(looks);
  const lines = s.sheet.lines();
  // The gauge: what the send adds to the lines not yet surveyed (G-Modifier « 1 en cours »).
  s.sheet.setPendingLines(
    d.pending().filter((i) => lines?.[i] !== "surveyed" && lines?.[i] !== "offered"),
  );
  s.line?.update();
  stand(s, !s.mode && stands(d));
  keep(s.sheet.id, author(s.sheet), s.draft.count() ? s.draft.kept() : null);
  if (s.open || d.count()) {
    if (!s.foot) s.foot = mount(s.footBox, FootView, { session: s }, footTemplate);
    else s.foot.update();
    s.sheet.setEditing({ kind: d.kindNow(), step: worth?.step ?? null, foot: s.footBox });
  } else {
    s.foot?.unmount();
    s.foot = null;
    s.sheet.setEditing(null);
  }
}

/** The camera drawn as the draft makes it, what was sent before with it, or left as the map has it
 * (nothing changes it; a line answered on the map draws its own). */
function stand(s: Session, on: boolean): void {
  const unsent = Object.keys(s.draft.waits).length > 0 && s.sheet.stuck();
  if (!on) {
    s.standing?.remove();
    s.standing = null;
  } else if (s.standing) s.standing.show(s.draft, false, unsent);
  else {
    const ctx = s.sheet.ctx;
    s.standing = new Standing(ctx.map, s.draft, () => ctx.estimate(), false, unsent);
  }
}

/** Where the open sheet's camera is drawn, for `inview.ts`; null: a line answered on the map keeps
 * it in view itself (carte.ts), or its place is not known. */
function seen(sheet: FicheSheet): Seen | null {
  const s = session?.sheet === sheet ? session : null;
  if (s?.mode) return null;
  if (s?.standing && s.draft.drawn().move)
    return { to: s.draft.origin(), from: s.draft.cam.lngLat };
  const at = sheet.at();
  return at && { to: at };
}

/** The camera drawn elsewhere than the map has it — a draft or a move found again with the sheet or
 * taken up again, a move just sent — is brought into view: the map is framed on its field as it
 * stands today. */
function bringMoved(s: Session): void {
  bringIn(s.sheet.ctx, () => {
    const at = session === s ? seen(s.sheet) : null;
    return at?.from ? at : null;
  });
}

/** What was sent has left the device, was taken back or refused, or is on the map now. */
function follow(s: Session): void {
  const d = s.draft;
  const from = d.cam.lngLat;
  const waits = waitsOf(s.sheet, from);
  // Where it stands is read again with what the map shows, not before: the API says a move first.
  if (!Object.keys(waits).length) d.cam = cameraOf(s.sheet);
  d.waits = waits;
  refresh(s);
}

const pencil = (s: Session, info: Info): HTMLElement | null =>
  s.sheet.slot(info)?.parentElement?.querySelector<HTMLElement>("[data-go='fiche.edit']") ?? null;

function openLine(s: Session, info: Info): void {
  // What the last send played over the map gives way to what is answered now.
  endSent();
  closeLine(s, false);
  const slot = s.sheet.slot(info);
  if (!slot) return;
  s.open = info;
  s.last = info;
  const host: LineHost = {
    draft: s.draft,
    pick: (part, a) => pick(s, part, a),
    pickName: (n) => {
      s.draft.pickName(n);
      refresh(s);
    },
    typeName: (n) => {
      if (s.draft.typeName(n)) refresh(s);
    },
    propose: (name) => {
      if (s.draft.propose(name)) refresh(s);
    },
    operators: () => ({ list: s.operators, failed: s.failed }),
  };
  s.line = mount(slot, LineView, { info, host }, lineTemplate, { afterRender: drawStickers });
  if (info === "owner" && !s.operatorsAsked) void loadOperators(s);
  refresh(s);
  focusLine(slot);
  s.inView = keepInView(slot);
}

/** The position or the direction: the line opened in the sheet, answered on the map. */
function openOnMap(s: Session, info: MapLine): void {
  endSent();
  closeLine(s, false);
  const slot = s.sheet.slot(info);
  if (!slot) return;
  s.open = info;
  s.last = info;
  const ctx = s.sheet.ctx;
  stand(s, false);
  s.mode = new MapMode(
    {
      map: ctx.map,
      draft: s.draft,
      est: () => ctx.estimate(),
      half: () => ctx.host.sheet("half"),
      moveMax: ctx.meta.participation.move_max_m,
      fineFrom: ctx.meta.participation.add?.min_zoom ?? 17,
      moved: movedText,
      done: () => {
        if (session !== s) return;
        closeLine(s, true);
        if (info === "position") s.standing?.land();
      },
      changed: () => {
        if (session === s && s.mode) refresh(s);
      },
    },
    info,
    slot,
  );
  refresh(s);
}

function closeLine(s: Session, focus: boolean): void {
  const was = s.open;
  s.mode?.close();
  s.mode = null;
  s.inView?.();
  s.inView = null;
  s.line?.unmount();
  s.line = null;
  s.open = null;
  refresh(s);
  if (focus && was) pencil(s, was)?.focus();
}

function pick(s: Session, part: Part, a: string): void {
  s.draft.set(part, a);
  refresh(s);
}

/** Every listed name and the ones around (POST /api/operators without `class`), or what the device
 * knows of them (owners.ts). */
async function loadOperators(s: Session): Promise<void> {
  s.operatorsAsked = true;
  s.failed = null;
  const { map, meta } = s.sheet.ctx;
  const here = () => ownersAround(map, meta.operators, s.draft.origin());
  if (alone(s.sheet)) s.operators = here();
  else
    try {
      const r = await s.sheet.ctx.call<Operators>("POST", "/api/operators", { camera: s.sheet.id });
      if (!Array.isArray(r?.all) || !Array.isArray(r?.near)) throw new Error("operators");
      s.operators = r;
    } catch (e) {
      s.operators = isNetworkError(e) ? here() : null;
      s.failed = s.operators ? null : "error";
    }
  if (session !== s) return;
  s.line?.update();
  s.line?.view.look();
}

/** Escape closes the open line, before the shell closes the sheet (its listener captures on
 * the document: this one on the window comes first). */
function onKey(e: KeyboardEvent): void {
  const s = session;
  if (e.key !== "Escape" || !s?.open) return;
  // « renommer » over the sheet: its window closes alone.
  if ((e.target as Element | null)?.closest?.("[data-go='noms']")) return;
  e.stopPropagation();
  e.preventDefault();
  closeLine(s, true);
}

// --- the foot: « n modifications +points · abandonner · envoyer » -------------------------

class FootView extends View<{ session: Session }, object> {
  renderVals() {
    const s = this.props.session;
    const d = shown(s);
    const n = d.count();
    const worth = n ? worthNow(s, d) : null;
    return {
      // Nothing answered yet: nothing to count, nothing to send.
      count: n ? t("go.modifier.foot.count", { n }) : "",
      points: worth?.total ? t("go.modifier.foot.points", { n: worth.total }) : "",
      later: n && !worth ? t("go.modifier.foot.later") : "",
      off: s.busy || !n,
      // One full button at a time: a line answered on the map has its own, « valider ».
      sendCls: s.mode || !n ? "bk" : "bk pri",
      abandon: (e: Event) => {
        e.preventDefault();
        abandon(s);
      },
      send: (e: Event) => {
        e.preventDefault();
        void send(s);
      },
      t: { abandon: t("go.modifier.foot.abandon"), send: t("go.modifier.foot.send") },
    };
  }
}

/** « abandonner »: the draft dropped, nothing asked; the focus back on the last line. */
function abandon(s: Session): void {
  const last = s.last;
  s.draft = blank(s.sheet, s.draft.q);
  closeLine(s, false);
  if (last) pencil(s, last)?.focus();
}

/** What the line open on the map shows, kept as « valider » keeps it: before another line opens,
 * before the send. False: the line does not take it, stays open and says why. */
function keepShown(s: Session): boolean {
  if (!s.mode?.answered()) return true;
  if (!s.mode.put(s.draft)) {
    s.mode.refuse();
    return false;
  }
  closeLine(s, false);
  return true;
}

/** « envoyer »: what the screen shows — the line open on the map validated first, nothing sent when
 * it does not take its answer —, the pieces queued in one transaction (draft.items, as the old
 * editor's send), then the sheet plays the API's answers (collectSent: G-Ajoutee's points). */
async function send(s: Session): Promise<void> {
  const queue = s.sheet.queue();
  if (s.busy || !queue) return;
  if (!keepShown(s) || !s.draft.count()) return;
  s.busy = true;
  s.foot?.update();
  const ctx = s.sheet.ctx;
  const nobody = alone(s.sheet);
  const total = nobody ? (worthNow(s, s.draft)?.total ?? null) : null;
  const items: Sending[] = s.draft.items({
    build_id: ctx.meta.build_id,
    day: today(),
    on_site: await onSite(s.draft.origin(), ctx.meta.participation),
  });
  if (nobody)
    for (const i of items)
      i.about = { name: s.sheet.name(), kind: s.draft.kindNow(), place: placeOf(s), points: total };
  await queue.addAll(items);
  collectSent(
    queue,
    items.map((i) => i.uuid),
    s.sheet.id,
    false,
  );
  s.busy = false;
  if (session !== s) return;
  s.draft = blank(s.sheet, s.draft.q);
  closeLine(s, false);
  keyboardInSheet();
  bringMoved(s);
  if (nobody) askToPublish(ctx, s.sheet.id);
}

/** « rue de Brest, Lyon 2e »: what its sheet says of where it is. */
function placeOf(s: Session): string {
  const town = s.sheet.answer()?.commune?.name;
  return [s.sheet.street(), town && shortPlace(town)].filter(Boolean).join(", ");
}

// --- the seam -----------------------------------------------------------------------------

/** The sheets whose camera is kept in view when the phone is turned. */
const watched = new WeakSet<FicheSheet>();
function watch(sheet: FicheSheet): void {
  if (watched.has(sheet)) return;
  watched.add(sheet);
  sheet.onLeave(keepSeen(sheet.ctx, () => seen(sheet)));
  // What the device keeps, once read (again: another tab may have written it).
  let open = true;
  sheet.onLeave(() => {
    open = false;
  });
  void keptReady().then(() => {
    if (open && session?.sheet !== sheet && kept(sheet.id, author(sheet))) ready(sheet);
  });
}

/** The draft kept for this camera, taken up where it was left; what waits on the device, drawn.
 * Told again when the map's camera
 * comes after the API's: the draft reads what only the map says of it. */
function ready(sheet: FicheSheet): void {
  watch(sheet);
  const at = sheet.at() ?? [0, 0];
  const some =
    session?.sheet === sheet ||
    kept(sheet.id, author(sheet)) !== null ||
    Object.keys(waitsOf(sheet, at)).length > 0;
  const s = some ? sessionFor(sheet) : null;
  if (!s) return;
  s.draft.cam = cameraOf(sheet);
  refresh(s);
  bringMoved(s);
}

/** A refused send's answers, back in the draft: hers to correct, to send again or to drop. */
function resume(sheet: FicheSheet, bodies: Contribution[]): void {
  const s = sessionFor(sheet);
  if (!s) return;
  const from = s.draft.cam.lngLat;
  s.draft.take({ changes: changesOf(bodies, (at) => metresBetween(from, at)), dunno: [] });
  closeLine(s, false);
  bringMoved(s);
  s.foot?.update();
  // The box with « reprendre » is gone: the first line it gave back in view, and the keyboard
  // there, once the sheet has put its own rows away.
  const row = pencil(s, s.draft.answered()[0]);
  row?.focus({ preventScroll: true });
  requestAnimationFrame(() => row?.scrollIntoView({ block: "nearest" }));
}

/** What a line's pencil opens: the shape, who films, the height, the tilt in the sheet; the
 * position and the direction in the sheet and on the map (carte.ts). A line the kind does not
 * ask (offered) opens nothing (false: contributions closed, the old editor says so). */
function editor(sheet: FicheSheet, info: Info): boolean {
  if (onMap(info)) {
    // A direction the new shape offers: nothing to aim.
    if (session?.sheet === sheet && session.draft.offered().includes(info)) return true;
    if (!sheet.at()) return true;
    const s = sessionFor(sheet);
    if (!s) return false;
    if (!opens(s.draft, info)) return true;
    if (s.open === info) closeLine(s, true);
    else if (keepShown(s)) openOnMap(s, info);
    return true;
  }
  const s = sessionFor(sheet);
  if (!s) return false;
  if (!s.draft.fields(info).length) return true;
  if (s.open === info) closeLine(s, true);
  else if (keepShown(s)) openLine(s, info);
  return true;
}

/** main.ts: the sheet's pencils open « Modifier » in place. */
export function install(): void {
  setLineEditor({ open: editor, ready, resume });
}

/** A line open on the map (the position, the direction): a tap or a click there is the line's,
 * not the shell's (no camera chosen, the sheet kept). */
export const mapOpen = (): boolean => session?.mode != null;
