// « reprendre » an add the API refused (its camera's sheet, « vos contributions »): the draft
// « + ajouter » takes up, its answers there.
import type { Item } from "../../participate/queue.ts";
import { changesOf } from "./draft.ts";
import { keepAdd, keptAdd } from "./kept.ts";

/** An add is under way: « reprendre » asks before it takes its place. */
export const addUnderWay = (who: string): boolean => keptAdd(who) !== null;

/** Keep `items` as the add `who` has under way. Its place; null when they hold no add. */
export function takeUpAdd(who: string, items: Item[]): [number, number] | null {
  const add = items.find((i) => i.body.kind === "add");
  if (!add || add.body.lon === undefined || add.body.lat === undefined) return null;
  const at: [number, number] = [add.body.lon, add.body.lat];
  keepAdd(who, {
    uuid: add.uuid,
    at,
    changes: {
      ...changesOf(
        items.map((i) => i.body),
        () => 0,
      ),
      move: { lon: at[0], lat: at[1], at, m: 0 },
    },
    dunno: [],
    ...(add.body.name_draw ? { draw: add.body.name_draw } : {}),
    ...(add.body.name ? { name: add.body.name } : {}),
  });
  return at;
}
