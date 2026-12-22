// After a send (G-Ajoutee, 2.12): on the map at the camera's point, its sticker locked in by the
// viewfinder's corners, two pings, and the box « « Nom » ajoutée », a line per piece with its
// points, the total and « en attente » (once, 7 s, none of it under reduced motion); by the
// bar's account button, the points the send adds. The sheet itself shows the pending box
// (« en attente de confirmation · modifier · annuler », from GET /api/camera pending_points).
// The editor hands the API's answers here (gameOf), through the sheet (FicheSheet.sent).
import { t } from "../../i18n.ts";
import { isPhone } from "../../layout.ts";
import { onTakenBack } from "../../participate/api.ts";
import { overMap, placeOnMap } from "../../participate/overlay.ts";
import { stickerSvg } from "../stickers.ts";
import type { Ctx } from "../views.ts";
import { boxAt } from "./sentbox.ts";

export type SentLine = { info: string; value: string; points: number };
export type Sent = {
  camera: string;
  at: [number, number];
  name: string;
  kind: string;
  /** An add (« ajoutée »), else a change (« modifiée »). */
  added: boolean;
  lines: SentLine[];
  total: number;
  /** The points wait for a confirmation (G-Ajoutee: « en attente »). */
  pending: boolean;
  /** What the account gains with this send (the bar's « +110 »); null: not told. */
  account: number | null;
  /** Its contributions: taken back, nothing of it is said any more (hideSent). */
  uuids?: string[];
};

/** POST /api/contributions `game` (pipeline/lacarte/api/game.py sent_answer). */
export type Game = {
  points: number;
  lines: Record<string, number>;
  pending: boolean;
  camera?: { name: string | null };
  account?: { points: number; pending: number };
};

const SHOWN_MS = 9000;
let shown: (() => void) | null = null;
let shownFor: string[] | null = null;

function el(tag: string, cls: string, text = ""): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** The lines of a send from its answers: each piece's points by line, summed. */
export function linesOf(games: Game[], values: Record<string, string>): SentLine[] {
  const sum = new Map<string, number>();
  for (const g of games)
    for (const [line, p] of Object.entries(g.lines ?? {})) sum.set(line, (sum.get(line) ?? 0) + p);
  return [...sum].map(([info, points]) => ({ info, value: values[info] ?? "", points }));
}

/** The words of the map's box and of its label (G-Ajoutee .lg7, .bu7 aria-label). */
export function sentWords(s: Sent): { head: string; rows: string[]; label: string } {
  const head = t(s.added ? "go.fiche.sent.added" : "go.fiche.sent.changed", { name: s.name });
  const rows = s.lines.map((l, i) => {
    const line = t(`go.fiche.line.${l.info === "still_there" ? "position" : l.info}`);
    const mark = i === s.lines.length - 1 ? "└" : "├";
    return `${mark} ${l.value ? t("go.fiche.sent.line", { line, value: l.value }) : line}`;
  });
  const label = t("go.fiche.sent.label", {
    name: head,
    lines: s.lines
      .map(
        (l) =>
          `${t(`go.fiche.line.${l.info}`)}${l.value ? `, ${l.value}` : ""}, ${t("go.fiche.sent.total", { n: l.points })}`,
      )
      .join(" ; "),
    total: s.total,
    state: t(s.pending ? "go.fiche.sent.pending" : "go.fiche.sent.counted"),
  });
  return { head, rows, label };
}

/** Play the after-send on the map (and by the account's button); a second call replaces it. */
export function showSent(ctx: Pick<Ctx, "map" | "freePadding">, s: Sent): void {
  shown?.();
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
    const l = el("span", `l l${Math.min(3, i + 1)} in`);
    const what = el("i", "");
    what.append(el("span", "", row));
    l.append(what, el("b", "", t("go.fiche.points", { n: s.lines[i].points })));
    box.append(l);
  });
  const total = el("span", "t");
  total.dataset.go = "fiche.sent-total";
  total.append(el("b", "", t("go.fiche.points", { n: s.total })));
  total.append(document.createTextNode(s.pending ? t("go.fiche.sent.pending") : ""));
  box.append(total);
  root.append(el("span", "rg r1"), el("span", "rg r2"), corners, sticker, box);
  overMap(map, root);
  const place = () => placeOnMap(map, root, s.at);
  const side = () => {
    const pad = ctx.freePadding();
    const origin = map.getContainer().getBoundingClientRect();
    const room = {
      left: pad.left,
      top: pad.top,
      right: origin.width - pad.right,
      bottom: origin.height - pad.bottom,
    };
    // What floats over the map: the controls, the legend's box, « + ajouter ».
    const over = [...document.querySelectorAll<HTMLElement>("[data-go-obstacle], #fabs > *")]
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width && r.height)
      .map((r) => ({
        left: r.left - origin.left,
        right: r.right - origin.left,
        top: r.top - origin.top,
        bottom: r.bottom - origin.top,
      }));
    const size: [number, number] = [box.offsetWidth, box.offsetHeight];
    const at = boxAt(map.project(s.at), size, room, over, isPhone());
    box.style.left = `${at.left}px`;
    box.style.top = `${at.top}px`;
  };
  place();
  side();
  map.on("move", place);
  map.on("moveend", side);

  // The bar: the points the send adds, by the account's button (the shell's).
  let pill: HTMLElement | null = null;
  const account = document.querySelector<HTMLElement>("[data-go='shell.account']");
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
    map.off("moveend", side);
    root.remove();
    pill?.remove();
    window.clearTimeout(timer);
    if (shown === done) shown = null;
  };
  const timer = window.setTimeout(done, SHOWN_MS);
  shown = done;
  shownFor = s.uuids ?? null;
}

/** What a sheet shows of a send (go/fiche/fiche.ts FicheSheet.sent), the editor's way in. */
export type SentInput = Omit<Sent, "camera" | "at" | "name" | "kind"> & { name?: string };
type Receiver = { id: string; sent(s: SentInput): void };
let receiver: (() => Receiver | null) | null = null;

/** The camera's sheet says how to reach the one open (fiche.ts, at load). */
export function setSentReceiver(get: () => Receiver | null): void {
  receiver = get;
}

const WAIT_MS = 6000;

/** The editor's send (participate/modify.ts, until the editor's lot hands the API's answers
 * itself): each piece's answer collected as it leaves the queue (Queue.onSent), then given to
 * the camera's sheet once it is open on `camera` — G-Ajoutee's animation and points. Offline,
 * nothing comes back: nothing is played (the pending box says it once the API has it). */
/** The cameras this page added: their sheet never says « introuvable », whatever the API
 * answers while the add settles (fiche.ts). */
const addedHere = new Set<string>();
export const wasAddedHere = (camera: string): boolean => addedHere.has(camera);

export function collectSent(
  queue: {
    onSent(w: (uuid: string, body: unknown, answer: unknown) => void): () => void;
  },
  uuids: string[],
  camera: string,
  added: boolean,
): void {
  if (added) addedHere.add(camera);
  const games = new Map<string, Game>();
  const start = performance.now();
  let back = false;
  const offs = [
    queue.onSent((uuid, _body, answer) => {
      const g = (answer as { game?: Game } | null)?.game;
      if (uuids.includes(uuid) && g) games.set(uuid, g);
    }),
    // One piece refused, or the send undone at once: nothing to play.
    onTakenBack((gone) => {
      if (gone.some((u) => uuids.includes(u))) back = true;
    }),
  ];
  const off = () => {
    for (const f of offs) f();
  };
  const tick = () => {
    if (back) {
      off();
      return;
    }
    const sheet = receiver?.();
    const all = games.size === uuids.length;
    if ((all || performance.now() - start > WAIT_MS) && games.size && sheet?.id === camera) {
      off();
      const list = [...games.values()];
      const lines = linesOf(list, {});
      const last = list[list.length - 1];
      sheet.sent({
        added,
        lines,
        total: lines.reduce((a, l) => a + l.points, 0),
        pending: list.some((g) => g.pending),
        account: list.reduce((a, g) => a + (g.points ?? 0), 0) || null,
        name: last.camera?.name ?? undefined,
        uuids,
      });
      return;
    }
    if (performance.now() - start > WAIT_MS * 2) {
      off();
      return;
    }
    window.setTimeout(tick, 250);
  };
  window.setTimeout(tick, 250);
}

/** Sends taken back (`gone`): the after-send that speaks of one of them goes at once. */
export function hideSent(gone: string[]): void {
  if (gone.some((u) => shownFor?.includes(u))) shown?.();
}
