// The filters by property: « que reste-t-il à relever ? » and the operator's name, which the panel
// draws (go/filtres/), and the rows of older links (?f=), which it does not. The panel's one rule
// (filters.ts): the choices of one question add up, the questions cross. They act at every zoom,
// like the others.
// Attributes come packed in `fl` (see FLAG_BITS in pipeline/lacarte/tiles.py) and `op`
// (operator index), on cameras, bands and PTZ outlines.
import type { ExpressionSpecification } from "maplibre-gl";
import { personOperator } from "./go/game/names";
import { t } from "./i18n";

export type FilterMeta = {
  operators: string[];
  flag_bits: Record<string, number>;
  segment_bits: Record<string, number>;
  identify_beyond_m: number;
};
type Props = Record<string, unknown>;

type Question = "remain" | "can";
const QUESTIONS: readonly Question[] = ["remain", "can"];
type Row = {
  id: string;
  /** Its question: what is left to survey there, or what the camera can do (older links). */
  group: Question;
  label: string;
  test: (p: Props, est: number) => boolean;
  expr: (est: number) => ExpressionSpecification;
};

const FRESH = ["lt1", "1to3", "gt3", "never"];

const fl = (p: Props) => Number(p.fl ?? 0);
const bitOn = (v: number, b: number) => Math.floor(v / 2 ** b) % 2 === 1;
const bitExpr = (b: number): ExpressionSpecification => [
  "==",
  ["%", ["floor", ["/", ["get", "fl"], 2 ** b]], 2],
  1,
];
export const bucketExpr: ExpressionSpecification = ["%", ["get", "fl"], 4];
export const freshBucket = (p: Props) => fl(p) % 4;

/** Accent- and case-insensitive form for the operator search. */
export const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export class AdvancedFilters {
  readonly rows: Row[];
  active = new Set<string>();
  operatorQuery = "";
  open = false;
  private meta: FilterMeta;

  constructor(meta: FilterMeta) {
    this.meta = meta;
    const bits = meta.flag_bits;
    const bit = (id: string, group: Question, name: string): Row => ({
      id,
      group,
      label: t(`adv.${id}`, { m: meta.identify_beyond_m }),
      test: (p) => bitOn(fl(p), bits[name]),
      expr: () => bitExpr(bits[name]),
    });
    this.rows = [
      ...FRESH.map(
        (f, i): Row => ({
          id: `fresh_${f}`,
          group: "remain",
          label: t(`adv.fresh_${f}`),
          test: (p) => freshBucket(p) === i,
          expr: () => ["==", bucketExpr, i],
        }),
      ),
      bit("maybe_gone", "remain", "maybe_gone"),
      {
        // Verified gone (a validated "introuvable", tiles `gm`): hidden unless this row is
        // on; such a camera films nothing, so no street passes it (no segment bit).
        id: "gone",
        group: "remain",
        label: t("adv.gone"),
        test: (p) => p.gm !== undefined && p.gm !== null,
        expr: () => ["has", "gm"],
      },
      bit("legacy_import", "remain", "legacy_import"),
      bit("direction_unknown", "remain", "direction_unknown"),
      bit("type_unknown", "remain", "type_unknown"),
      bit("height_unknown", "remain", "height_unknown"),
      bit("in_building", "remain", "in_building"),
      bit("plate_reading", "can", "plate_reading"),
      bit("ptz", "can", "ptz"),
      bit("night_vision", "can", "night_vision"),
      bit("analytics", "can", "analytics"),
      {
        id: "identifies_far",
        group: "can",
        label: t("adv.identifies_far", { m: meta.identify_beyond_m }),
        test: (p, est) => bitOn(fl(p), bits[`identifies_far_${est}`]),
        expr: (est) => bitExpr(bits[`identifies_far_${est}`]),
      },
    ];
  }

  /** The build's operators by their number in the tiles, a private person's name blank
   * (rules/names.yaml operator_persons): the filters neither propose nor find it. Made once,
   * the first time the filters are asked for them. */
  private get byNumber(): string[] {
    this.names ??= this.meta.operators.map((name) => (personOperator(name) ? "" : name));
    return this.names;
  }
  private names: string[] | null = null;

  /** The operators' names the filters propose, in the build's order. */
  get named(): string[] {
    this.proposed ??= this.byNumber.filter((name) => name !== "");
    return this.proposed;
  }
  private proposed: string[] | null = null;

  /** Operator indices whose name contains the query (ignoring accents and case). */
  operatorIds(): number[] {
    const q = fold(this.operatorQuery.trim());
    if (!q) return [];
    const ids: number[] = [];
    this.byNumber.forEach((name, i) => {
      if (fold(name).includes(q)) ids.push(i);
    });
    return ids;
  }

  get isActive(): boolean {
    return this.active.size > 0 || this.operatorQuery.trim() !== "";
  }

  /** Map filter for the active rows, or null when nothing restricts. */
  expression(est: number): ExpressionSpecification | null {
    const parts: ExpressionSpecification[] = [];
    for (const group of QUESTIONS) {
      const on = this.rows.filter((r) => r.group === group && this.active.has(r.id));
      if (on.length === 1) parts.push(on[0].expr(est));
      else if (on.length > 1) parts.push(["any", ...on.map((r) => r.expr(est))]);
    }
    if (this.operatorQuery.trim()) {
      parts.push(["in", ["get", "op"], ["literal", this.operatorIds()]]);
    }
    if (!parts.length) return null;
    return parts.length === 1 ? parts[0] : ["all", ...parts];
  }

  /** Active rows as segment-bit names (tiles.SEGMENT_BITS), one list per question; the
   * operator search has no bit. */
  bitGroups(est: number): string[][] {
    const out: string[][] = [];
    for (const group of QUESTIONS) {
      const on = this.rows.filter((r) => r.group === group && this.active.has(r.id));
      if (on.length) {
        out.push(on.map((r) => (r.id === "identifies_far" ? `identifies_far_${est}` : r.id)));
      }
    }
    return out;
  }

  /** The same test as expression(), on one camera's properties. */
  matches(p: Props, est: number, operatorIds: Set<number>): boolean {
    for (const group of QUESTIONS) {
      const on = this.rows.filter((r) => r.group === group && this.active.has(r.id));
      if (on.length && !on.some((r) => r.test(p, est))) return false;
    }
    if (this.operatorQuery.trim() && !this.matchesOperator(p, operatorIds)) return false;
    return true;
  }

  matchesOperator(p: Props, ids: Set<number>): boolean {
    return p.op !== undefined && ids.has(Number(p.op));
  }

  /** URL form: active row ids, and the operator query. */
  toParams(): Record<string, string | null> {
    return {
      f: this.active.size ? [...this.active].join(",") : null,
      op: this.operatorQuery.trim() || null,
    };
  }

  fromParams(f: string | null, op: string | null): void {
    const known = new Set(this.rows.map((r) => r.id));
    this.active = new Set((f ?? "").split(",").filter((id) => known.has(id)));
    this.operatorQuery = op ?? "";
    this.open = this.isActive;
  }
}
