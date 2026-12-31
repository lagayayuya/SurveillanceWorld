// « envoyer » without an account (boards G-Publier, G-Bienvenue): the send waits on the device,
// nobody's (participate/queue.ts), and the sign-in window opens to publish it
// (?compte=connexion&cam=…). What the window shows of the camera, and in which words, is read here
// from what waits: no queue needed, a page just back from OpenStreetMap has none yet.
import { hitOnce } from "../../hit.ts";
import { isPhone } from "../../layout.ts";
import { offline } from "../../offline/net.ts";
import { cameraOf, type Item, Queue } from "../../participate/queue.ts";
import type { Ctx } from "../views.ts";

/** A camera whose sends wait for somebody to publish them. */
export type Pending = {
  camera: string;
  uuids: string[];
  /** A new camera; else a correction, a deletion asked for, « toujours là ? ». */
  add: boolean;
  name: string;
  kind: string;
  place: string;
  points: number;
};

/** What waits, by camera, the first queued first. */
export function pendingOf(items: Item[]): Pending[] {
  const all = new Map<string, Pending>();
  const told = new Set<string>();
  for (const i of items) {
    const camera = cameraOf(i);
    if (!camera) continue;
    const p = all.get(camera) ?? {
      camera,
      uuids: [],
      add: false,
      name: "",
      kind: "unknown",
      place: "",
      points: 0,
    };
    p.uuids.push(i.uuid);
    p.add ||= i.body.kind === "add";
    if (i.about) {
      Object.assign(p, { name: i.about.name, kind: i.about.kind, place: i.about.place });
      // One figure a send: its pieces all carry it, an add's have no batch.
      const send = i.body.batch ?? (p.add ? camera : camera + i.body.kind);
      if (!told.has(send)) p.points += i.about.points ?? 0;
      told.add(send);
    }
    all.set(camera, p);
  }
  return [...all.values()];
}

export const pendings = async (): Promise<Pending[]> => pendingOf(await Queue.nobodys());

/** Sent by a visitor: counted once a page, then the window to publish it, over the camera's sheet.
 * Without network nobody can sign in: what waits is said on the camera. */
export function askToPublish(ctx: Pick<Ctx, "session" | "go">, camera: string): void {
  if (ctx.session().state !== "visitor") return;
  hitOnce("send");
  if (!offline()) void ctx.go({ compte: "connexion", cam: camera });
}

/** The sentence's key: where it stays meanwhile. */
export const staysKey = (): string => `go.publier.stays.${isPhone() ? "phone" : "browser"}`;
