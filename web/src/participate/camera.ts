// What the participation knows of a camera and of its rules: the build's participation rules
// (rules/*.yaml through tiles/meta.json), the camera a contribution is about (its tile
// attributes, as the questions read them: questions.ts Asked), who films, and the bearing from
// a camera to a point (go/modifier/carte.ts aims a direction with it).
import type { Asked } from "./questions";

export type Rules = {
  placement: { facade: string[]; free: string[]; choose: string[] };
  add?: { min_zoom: number; refetch_m: number; duplicate_m: number };
  capture_m: number;
  move_max_m: number;
  nearby_m: number;
  on_site_m: number;
  on_site_max_age_s?: number;
  on_site_max_accuracy_m?: number;
  proposals_min_zoom?: number;
};

/** A camera as a contribution targets it: its id, its tile feature's id, where it stands, its
 * mounting and kind. */
export type MoveTarget = {
  id: string;
  fid: number;
  lngLat: [number, number];
  mg: string;
  k: string;
};

/** The tile attributes the questions read (questions.ts Asked) with the target; `added`: a
 * camera just added, in no build yet, with no current field. */
export type CompleteTarget = MoveTarget & Asked & { added?: boolean };

export type OperatorClass = "public" | "business" | "household";

/** Bearing in whole degrees (0-359, clockwise from north) from a to b. */
export function bearing(a: [number, number], b: [number, number]): number {
  const rad = Math.PI / 180;
  const [l1, p1, l2, p2] = [a[0] * rad, a[1] * rad, b[0] * rad, b[1] * rad];
  const y = Math.sin(l2 - l1) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l2 - l1);
  return Math.round((Math.atan2(y, x) / rad + 360) % 360) % 360;
}
