// « Modifier » inside the camera's sheet (G-Modifier, G-Modif-proprio, G-Modif-inclinaison,
// G-Modif-multi): a line's pencil opens it in place (ligne.ts), one line at a time, Escape
// closing the line and not the sheet; what the draft would add drawn dashed in the gauge, the
// lines answered marked, those a new shape offers too; the panel's foot « n modifications
// +points · abandonner · envoyer ». The send goes through the queue as the old editor's does
// (draft.ts items), then the sheet plays the points (aftersend.ts). The position and the
// direction open in the sheet too and are answered on the map (carte.ts).
import { t } from "../../i18n.ts";
import { isNetworkError } from "../../participate/api.ts";
import { onSite } from "../../participate/onsite.ts";
import type { Listed, Operators } from "../../participate/questions.ts";
import { today } from "../../participate/queue.ts";
import { type Mounted, mount, View } from "../dc.ts";
import { collectSent } from "../fiche/aftersend.ts";
import { type FicheSheet, type LineLook, setLineEditor } from "../fiche/fiche.ts";
import type { Info } from "../game/rules.ts";
import { RULES } from "../game/rules.ts";
import type { LegacyCtx } from "../legacy/hooks.ts";
import { compassWord, type MapLine, MapMode } from "./carte.ts";
import { Draft, type DraftCamera, IN_SHEET, type Part } from "./draft.ts";
import lineTemplate from "./ligne.html?raw";
import { drawStickers, type LineHost, LineView } from "./ligne.ts";
import footTemplate from "./pied.html?raw";
import { Standing, stands } from "./standing.ts";

/** The listed names last received in this session: offline, the search still has them. */
let lastAll: Listed[] = [];

type Session = {
  sheet: FicheSheet;
  draft: Draft;
  open: Info | null;
  /** The line last opened: where the focus goes back. */
  last: Info | null;
  line: Mounted<LineView> | null;
  /** The line answered on the map, open. */
  mode: MapMode | null;
  /** The camera as the draft makes it, on the map until sent or dropped. */
  standing: Standing | null;
  foot: Mounted<FootView> | null;
  footBox: HTMLElement;
  operators: Operators | null;
  operatorsAsked: boolean;
  failed: "offline" | "error" | null;
  busy: boolean;
};
let session: Session | null = null;

// --- the camera as the draft reads it ------------------------------------------------------

/** The tiles' properties (the old editor's), else what the API's answer says of them. */
function cameraOf(sheet: FicheSheet): DraftCamera {
  const a = sheet.answer();
  const at = sheet.at() ?? [0, 0];
  const props = sheet.props();
  // The API's kind first: the tiles' may be older than a send of this session.
  if (props)
    return {
      id: sheet.id,
      lngLat: at,
      props:
        a && a.kind !== props.k
          ? { ...props, k: a.kind, kc: a.lines.shape.status === "surveyed" ? 2 : 0 }
          : props,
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
      d: -1,
      ...(tilt?.cls ? { t: tilt.cls } : {}),
    },
  };
}

function sessionFor(sheet: FicheSheet): Session | null {
  if (session?.sheet === sheet) return session;
  const q = sheet.ctx.meta.participation.questions;
  if (!q || !sheet.queue()) return null;
  drop();
  const s: Session = {
    sheet,
    draft: new Draft(cameraOf(sheet), q),
    open: null,
    last: null,
    line: null,
    mode: null,
    standing: null,
    foot: null,
    footBox: document.createElement("div"),
    operators: null,
    operatorsAsked: false,
    failed: null,
    busy: false,
  };
  session = s;
  window.addEventListener("keydown", onKey, true);
  sheet.onLeave(() => {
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
  s.mode?.close();
  stand(s, false);
  s.line?.unmount();
  s.foot?.unmount();
}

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
      if (op.proposed) return { value: t("go.modifier.operator.proposed", { name: op.proposed }) };
      return { value: op.name ?? t(`go.modifier.owner.${op.answer}`) };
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
      return { value: movedText(m.at, m.m) };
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

/** « rue … · à 6 m »: where a move takes the camera, in the sheet's words. */
function movedText(at: [number, number], m: number): string {
  const ctx = session?.sheet.ctx as LegacyCtx | undefined;
  const street = ctx?.legacy?.camera.street(at) ?? t("go.fiche.unread");
  return t("go.modifier.map.moved", { street, m: Math.round(m) });
}

/** The lines as the draft marks them, the gauge's dashed segments, the foot. */
function refresh(s: Session): void {
  const d = s.draft;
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
      ...(live !== null
        ? { value: live, ok: true }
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
    };
  }
  s.sheet.setLooks(looks);
  const lines = s.sheet.lines();
  // The gauge: what the send adds to the lines not yet surveyed (G-Modifier « 1 en cours »).
  s.sheet.setPendingLines(
    d.pending().filter((i) => lines?.states[i] !== "surveyed" && lines?.states[i] !== "offered"),
  );
  s.line?.update();
  stand(s, !s.mode && stands(d));
  if (d.count()) {
    if (!s.foot) s.foot = mount(s.footBox, FootView, { session: s }, footTemplate);
    else s.foot.update();
    s.sheet.setFoot(s.footBox);
  } else {
    s.foot?.unmount();
    s.foot = null;
    s.sheet.setFoot(null);
  }
}

/** The camera drawn as the draft makes it, or left as the map has it (nothing of it changed; a
 * line answered on the map draws its own). */
function stand(s: Session, on: boolean): void {
  if (!on) {
    s.standing?.remove();
    s.standing = null;
  } else if (s.standing) s.standing.show(s.draft);
  else {
    const ctx = s.sheet.ctx;
    s.standing = new Standing(ctx.map, s.draft, () => ctx.estimate());
  }
}

const pencil = (s: Session, info: Info): HTMLElement | null =>
  s.sheet.slot(info)?.parentElement?.querySelector<HTMLElement>("[data-go='fiche.edit']") ?? null;

function openLine(s: Session, info: Info): void {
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
    propose: (name) => {
      if (s.draft.propose(name)) refresh(s);
    },
    operators: () => ({
      list: s.operators ?? (lastAll.length ? { near: [], all: lastAll } : null),
      failed: s.failed,
    }),
  };
  s.line = mount(slot, LineView, { info, host }, lineTemplate, { afterRender: drawStickers });
  if (info === "owner" && !s.operatorsAsked) void loadOperators(s);
  refresh(s);
  const first =
    slot.querySelector<HTMLElement>("[data-go='modifier.choice'][aria-pressed='true']") ??
    slot.querySelector<HTMLElement>("[data-go='modifier.choice']");
  first?.focus();
}

/** The position or the direction: the line opened in the sheet, answered on the map. */
function openOnMap(s: Session, info: MapLine): void {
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

/** Every listed name and the ones around (POST /api/operators without `class`); offline the
 * session's last list, without the names around. */
async function loadOperators(s: Session): Promise<void> {
  s.operatorsAsked = true;
  s.failed = null;
  try {
    const r = await s.sheet.ctx.call<Operators>("POST", "/api/operators", { camera: s.sheet.id });
    if (!Array.isArray(r?.all) || !Array.isArray(r?.near)) throw new Error("operators");
    s.operators = r;
    lastAll = r.all;
  } catch (e) {
    s.operators = null;
    s.failed = isNetworkError(e) ? "offline" : "error";
  }
  if (session === s) s.line?.update();
}

/** Escape closes the open line, before the shell closes the sheet (its listener captures on
 * the document: this one on the window comes first). */
function onKey(e: KeyboardEvent): void {
  const s = session;
  if (e.key !== "Escape" || !s?.open) return;
  e.stopPropagation();
  e.preventDefault();
  closeLine(s, true);
}

// --- the foot: « n modifications +points · abandonner · envoyer » -------------------------

class FootView extends View<{ session: Session }, object> {
  renderVals() {
    const s = this.props.session;
    const d = s.draft;
    const lines = s.sheet.lines();
    const points = lines ? d.points(lines.points, lines.states) : 0;
    return {
      count: t("go.modifier.foot.count", { n: d.count() }),
      points: points > 0 ? t("go.modifier.foot.points", { n: points }) : "",
      busy: s.busy,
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
  s.draft = new Draft(s.draft.cam, s.draft.q);
  closeLine(s, false);
  if (last) pencil(s, last)?.focus();
}

/** « envoyer »: the pieces queued in one transaction (draft.items, as the old editor's send),
 * then the sheet plays the API's answers (collectSent: G-Ajoutee's points). */
async function send(s: Session): Promise<void> {
  const queue = s.sheet.queue();
  if (s.busy || !queue || !s.draft.count()) return;
  s.busy = true;
  s.foot?.update();
  const ctx = s.sheet.ctx;
  const items = s.draft.items({
    build_id: ctx.meta.build_id,
    day: today(),
    on_site: await onSite(s.draft.origin(), ctx.meta.participation),
  });
  await queue.addAll(items);
  collectSent(
    queue,
    items.map((i) => i.uuid),
    s.sheet.id,
    false,
  );
  s.busy = false;
  if (session !== s) return;
  const last = s.last;
  s.draft = new Draft(cameraOf(s.sheet), s.draft.q);
  closeLine(s, false);
  if (last) pencil(s, last)?.focus();
}

// --- the seam -----------------------------------------------------------------------------

/** What a line's pencil opens: the shape, who films, the height, the tilt in the sheet; the
 * position and the direction in the sheet and on the map (carte.ts). A line the kind does not
 * ask (offered) opens nothing (false: contributions closed, the old editor says so). */
function editor(sheet: FicheSheet, info: Info): boolean {
  if (onMap(info)) {
    // A direction the new shape offers: nothing to aim.
    if (session?.sheet === sheet && session.draft.offered().includes(info)) return true;
    // A move the API's rights forbid (the row shows no pencil; « modifier » of a pending one).
    if (info === "position" && sheet.answer()?.rights?.move?.allowed === false) return true;
    if (!sheet.at()) return true;
    const s = sessionFor(sheet);
    if (!s) return false;
    if (!opens(s.draft, info)) return true;
    if (s.open === info) closeLine(s, true);
    else openOnMap(s, info);
    return true;
  }
  const s = sessionFor(sheet);
  if (!s) return false;
  if (!s.draft.fields(info).length) return true;
  if (s.open === info) closeLine(s, true);
  else openLine(s, info);
  return true;
}

/** main.ts: the sheet's pencils open « Modifier » in place. */
export function install(): void {
  setLineEditor(editor);
}

/** A line open on the map (the position, the direction): a tap or a click there is the line's,
 * not the shell's (no camera chosen, the sheet kept). */
export const mapOpen = (): boolean => session?.mode != null;
