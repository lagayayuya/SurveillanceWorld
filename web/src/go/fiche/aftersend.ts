// After a send (G-Ajoutee, 2.12): on the map at the camera's point, its sticker locked in by the
// viewfinder's corners, two pings, and the box « « Nom » ajoutée », a line per piece with its
// points and the total (once, 7 s, none of it under reduced motion); by the bar's account button (a
// phone's « ⋯ »), the points the send adds: they count as it is sent. The sheet keeps them with the
// way back (« +60 · annuler », `earnedHere`).
// The editor hands the API's answers here (gameOf), through the sheet (FicheSheet.sent).
import { t } from "../../i18n.ts";
import { isPhone } from "../../layout.ts";
import { onTakenBack } from "../../participate/api.ts";
import { floating, overMap, placeOnMap } from "../../participate/overlay.ts";
import { intoMiddle } from "../modifier/inview.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx } from "../views.ts";
import { boxAt } from "./sentbox.ts";
import { type Game, linesOf, type Piece, type SentLine } from "./sentlines.ts";

export type Sent = {
  camera: string;
  at: [number, number];
  name: string;
  kind: string;
  /** An add (« ajoutée »), else a change (« modifiée »). */
  added: boolean;
  lines: SentLine[];
  total: number;
  /** What the account gains with this send (the bar's « +110 »); null: not told. */
  account: number | null;
  /** Its contributions: taken back, nothing of it is said any more (hideSent). */
  uuids?: string[];
};

/** A phone: this close to the screen's sides, its box has the board's width (px). */
const EDGE = 8;

const SHOWN_MS = 9000;
/** A phone's window at rest once put down (its slide, go/shell.css). */
const SETTLE_MS = 600;
let shown: (() => void) | null = null;
let shownFor: string[] | null = null;
let shownOf: string | null = null;

function el(tag: string, cls: string, text = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** The words of the map's box and of its label (G-Ajoutee .lg7, .bu7 aria-label). */
export function sentWords(s: Sent): { head: string; rows: string[]; label: string } {
  const head = t(s.added ? "go.fiche.sent.added" : "go.fiche.sent.changed", { name: s.name });
  const rows = s.lines.map((l, i) => {
    const line = t(`go.fiche.line.${l.info === "still_there" ? "position" : l.info}`);
    const mark = i === s.lines.length - 1 ? "└" : "├";
    return `${mark} ${l.value ? t("go.fiche.sent.line", { line, value: l.value }) : line}`;
  });
  const label = t(s.total > 0 ? "go.fiche.sent.label" : "go.fiche.sent.label_none", {
    name: head,
    lines: s.lines
      .map(
        (l) =>
          `${t(`go.fiche.line.${l.info}`)}${l.value ? `, ${l.value}` : ""}${l.points ? `, ${t("go.fiche.sent.total", { n: l.points })}` : ""}`,
      )
      .join(" ; "),
    total: s.total,
  });
  return { head, rows, label };
}

/** A phone: the window put down at the bottom, the map whole while the points are played on it;
 * what the returned function does at their end: the window as a sheet opens, unless somebody has
 * touched the screen since (what they look at does not move under their finger). The camera it comes
 * over goes back to the middle of what it leaves of the map. */
function putDown(
  ctx: Pick<Ctx, "map" | "freePadding" | "host" | "current">,
  at: [number, number],
): () => void {
  const was = document.body.dataset.sheet;
  if (!isPhone() || !was || was === "peek") return () => {};
  ctx.host.sheet("peek");
  // It comes up again on its head and what waits, not halfway down on the line last answered.
  ctx.host.el.scrollTop = 0;
  let touched = false;
  const touch = () => {
    touched = true;
  };
  const events = ["pointerdown", "keydown"] as const;
  for (const e of events) window.addEventListener(e, touch, true);
  return () => {
    for (const e of events) window.removeEventListener(e, touch, true);
    if (touched || !ctx.current() || document.body.dataset.sheet !== "peek") return;
    ctx.host.sheet("half");
    intoMiddle(ctx, at);
  };
}

/** The points still played give way: another add begins. */
export const endSent = (): void => shown?.();
/** Another camera's sheet opens: what was said of the one sent before goes with its sheet. */
export const endSentBut = (camera: string): void => {
  if (shownOf !== camera) shown?.();
};

/** Play the after-send on the map (and by the account's button); a second call replaces it. */
export function showSent(
  ctx: Pick<Ctx, "map" | "freePadding" | "host" | "current">,
  s: Sent,
): void {
  shown?.();
  const standUp = putDown(ctx, s.at);
  const map = ctx.map;
  const words = sentWords(s);
  const root = el("div", "bu7 go-sent");
  root.dataset.go = "fiche.sent";
  root.setAttribute("role", "img");
  root.setAttribute("aria-label", words.label);
  const corners = el("span", "vf7");
  for (const c of ["tl", "tr", "bl", "br"]) corners.append(el("i", `c ${c}`));
  const sticker = el("span", "sk7");
  sticker.dataset.go = "fiche.sent-sticker";
  sticker.append(stickerSvg(s.kind as Parameters<typeof stickerSvg>[0], { size: 54 }));
  const box = el("div", "lg7 r");
  box.append(el("span", "h", words.head));
  words.rows.forEach((row, i) => {
    const l = el(
      "span",
      `l l${Math.min(3, i + 1)} in${s.lines[i].offered ? " of" : ""}${s.lines[i].points ? "" : " nil"}`,
    );
    const what = el("i", "");
    what.append(el("span", "", row));
    const n = s.lines[i].points;
    l.append(what, el("b", "", n ? t("go.fiche.points", { n }) : ""));
    box.append(l);
  });
  const total = el("span", "t");
  total.dataset.go = "fiche.sent-total";
  total.append(el("b", "", t("go.fiche.points", { n: s.total })));
  // Nothing earned (her own answer corrected): what changed is said, no « +0 ».
  if (s.total > 0) box.append(total);
  root.append(el("span", "rg r1"), el("span", "rg r2"), corners, sticker, box);
  overMap(map, root);
  const place = () => placeOnMap(map, root, s.at);
  /** The part of the map left free, in its container's pixels. */
  const free = () => {
    const pad = ctx.freePadding();
    const c = map.getContainer();
    const near = (edge: number) => (isPhone() ? Math.min(edge, EDGE) : edge);
    return {
      left: near(pad.left),
      top: pad.top,
      right: c.clientWidth - near(pad.right),
      bottom: c.clientHeight - pad.bottom,
    };
  };
  let seen = true;
  const side = () => {
    const room = free();
    const p = map.project(s.at);
    seen = p.x > room.left && p.x < room.right && p.y > room.top && p.y < room.bottom;
    const size: [number, number] = [box.offsetWidth, box.offsetHeight];
    const at = boxAt(p, size, room, floating(map), isPhone());
    box.style.left = `${at.left}px`;
    box.style.top = `${at.top}px`;
  };
  const again = () => {
    place();
    side();
  };
  // A turned phone keeps the camera it was showing, brought back into what is left of the map; a map
  // resized while it still glides says « resize » alone.
  const turned = () => {
    const room = free();
    const p = map.project(s.at);
    const out = p.x < room.left || p.x > room.right || p.y < room.top || p.y > room.bottom;
    if (seen && out)
      map.panBy([p.x - (room.left + room.right) / 2, p.y - (room.top + room.bottom) / 2], {
        duration: 0,
      });
    again();
  };
  place();
  side();
  // The window goes down: the box follows the room it leaves.
  const until = performance.now() + SETTLE_MS;
  const settle = () => {
    if (shown !== done || performance.now() > until) return;
    side();
    requestAnimationFrame(settle);
  };
  map.on("move", place);
  map.on("moveend", again);
  map.on("resize", turned);

  // The bar: the points the send adds, by the account's button (the shell's).
  let pill: HTMLElement | null = null;
  // A phone has it in its menu: by « ⋯ » then.
  const account = ["shell.account", "shell.menu"]
    .map((hook) => document.querySelector<HTMLElement>(`[data-go='${hook}']`))
    .find((b) => b?.offsetWidth);
  if (account && s.account !== null && s.account > 0) {
    pill = el("span", "pb7 go-sent-pill", t("go.fiche.points", { n: s.account }));
    pill.dataset.go = "fiche.sent-pill";
    pill.setAttribute("aria-hidden", "true");
    const r = account.getBoundingClientRect();
    pill.style.left = `${Math.round(r.right - 2)}px`;
    pill.style.top = `${Math.round(r.bottom - 10)}px`;
    document.body.append(pill);
  }
  const done = () => {
    map.off("move", place);
    map.off("moveend", again);
    map.off("resize", turned);
    root.remove();
    pill?.remove();
    window.clearTimeout(timer);
    if (shown === done) shown = null;
    standUp();
  };
  const timer = window.setTimeout(done, SHOWN_MS);
  shown = done;
  requestAnimationFrame(settle);
  shownFor = s.uuids ?? null;
  shownOf = s.camera;
}

/** What a sheet shows of a send (go/fiche/fiche.ts FicheSheet.sent), the editor's way in. */
export type SentInput = Omit<Sent, "camera" | "at" | "name" | "kind"> & { name?: string };
type Receiver = { id: string; sent(s: SentInput): void };
let receiver: (() => Receiver | null) | null = null;

/** The camera's sheet says how to reach the one open (fiche.ts, at load). */
export function setSentReceiver(get: () => Receiver | null): void {
  receiver = get;
}

/** The cameras this page added: their sheet never says « introuvable », whatever the API
 * answers while the add settles (fiche.ts). */
const addedHere = new Set<string>();
export const wasAddedHere = (camera: string): boolean => addedHere.has(camera);

/** A camera sent and not on the map yet: the add's own drawing of it (ajouter.ts) stays through its
 * sheet's opening, until the map has it (`letGo`: fiche.ts), what waits on the device draws itself
 * (modifier/waiting.ts), or its sheet goes. */
let drawn: { camera: string; stop: () => void } | null = null;
export function keepDrawn(camera: string, stop: () => void): void {
  drawn?.stop();
  drawn = { camera, stop };
}
export function letGo(camera?: string): void {
  if (!drawn || (camera !== undefined && drawn.camera !== camera)) return;
  const { stop } = drawn;
  drawn = null;
  stop();
}

/** What this page's sends about a camera have earned, until taken back. */
export type Earned = { points: number; uuids: string[]; added: boolean };
const earned = new Map<string, Earned>();
export const earnedHere = (camera: string): Earned | null => earned.get(camera) ?? null;
onTakenBack((gone) => {
  for (const [camera, e] of earned)
    if (e.uuids.some((u) => gone.includes(u))) earned.delete(camera);
});

/** The sends already collected: what a page finds on the device, or leaving, is collected too. */
const collected = new Set<string>();
export const isCollected = (uuid: string): boolean => collected.has(uuid);

/** Every piece has answered: the camera's sheet may still be opening. */
const SHEET_MS = 12_000;

type Outbox = {
  readonly items: readonly { uuid: string }[];
  /** What the API has answered of those already gone. */
  readonly answers: ReadonlyMap<string, unknown>;
  taken(camera: string): ReadonlyMap<string, unknown>;
  onSent(w: (uuid: string, body: unknown, answer: unknown) => void): () => void;
  onItems(w: () => void): () => void;
};

/** Sent: the button pressed is gone, and the line answered has no pencil while it leaves. The
 * keyboard goes on in the sheet, not at the top of the page nor on « + ajouter ». */
export function keyboardInSheet(): void {
  document.querySelector<HTMLElement>("[data-go='shell.panel']")?.focus({ preventScroll: true });
}

/** An editor's send: each piece's answer collected as it leaves the queue (Queue.onSent), then
 * given to the camera's sheet once it is open on `camera` — G-Ajoutee's animation and points.
 * Never before every piece has answered: a total in part would be a false one. What waits on the
 * device (offline, the day's limit) is played when it leaves; refused or taken back, nothing. */
export function collectSent(queue: Outbox, uuids: string[], camera: string, added: boolean): void {
  if (added) addedHere.add(camera);
  for (const u of uuids) collected.add(u);
  const games = new Map<string, Game | null>();
  const bodies = new Map<string, Piece>();
  let offs: (() => void)[] = [];
  const off = () => {
    for (const f of offs) f();
    offs = [];
  };
  let back = false;
  const heard = onTakenBack((gone) => {
    if (!gone.some((u) => uuids.includes(u))) return;
    back = true;
    off();
    heard();
  });
  const all = () => {
    off();
    const points = [...games.values()].reduce((a, g) => a + (g?.points ?? 0), 0);
    const was = earned.get(camera);
    if (points > 0 || was)
      earned.set(camera, {
        points: points + (was?.points ?? 0),
        uuids: [...(was?.uuids ?? []), ...uuids],
        added: added || (was?.added ?? false),
      });
    play(performance.now());
  };
  const play = (since: number) => {
    if (back) return;
    const sheet = receiver?.();
    if (sheet?.id !== camera) {
      if (performance.now() - since < SHEET_MS) window.setTimeout(() => play(since), 250);
      else heard();
      return;
    }
    heard();
    const list = uuids.flatMap((u) => games.get(u) ?? []);
    if (!list.length) return;
    const lines = linesOf(
      list,
      {},
      uuids.map((u) => bodies.get(u)),
    );
    if (!lines.length) return;
    sheet.sent({
      added,
      lines,
      total: lines.reduce((a, l) => a + l.points, 0),
      account: list.reduce((a, g) => a + (g.points ?? 0), 0) || null,
      name: list[list.length - 1].camera?.name ?? undefined,
      uuids,
    });
  };
  const took = (uuid: string, body: unknown, answer: unknown) => {
    bodies.set(uuid, body as Piece);
    games.set(uuid, (answer as { game?: Game } | null)?.game ?? null);
    if (games.size === uuids.length) all();
  };
  offs = [
    queue.onSent((uuid, body, answer) => {
      if (uuids.includes(uuid) && !games.has(uuid)) took(uuid, body, answer);
    }),
    // A piece gone without an answer (refused, taken out unsent): nothing to play.
    queue.onItems(() => {
      const held = new Set(queue.items.map((i) => i.uuid));
      if (uuids.every((u) => games.has(u) || held.has(u))) return;
      off();
      heard();
    }),
  ];
  // Gone before anybody listened (the page opened again as they left).
  for (const [uuid, body] of queue.taken(camera))
    if (uuids.includes(uuid) && !games.has(uuid) && queue.answers.has(uuid))
      took(uuid, body, queue.answers.get(uuid));
}

/** Sends taken back (`gone`): the after-send that speaks of one of them goes at once. */
export function hideSent(gone: string[]): void {
  if (gone.some((u) => shownFor?.includes(u))) shown?.();
}
