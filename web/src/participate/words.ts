// What a contribution says, and what became of it, in the words of the camera's sheet (« demi-boule »,
// « vers 4 m », « sud-est »), for « Vos contributions » and an add's answers. Pure: the words are
// given (`t`), so that tests/mine-words.test.ts goes through every kind, answer and status there is.

type T = (key: string, params?: Record<string, string | number>) => string;

export type Said = {
  kind: string;
  answer: string | null;
  move_m?: number | null;
  direction?: number | null;
  operator_name?: string | null;
  /** A name not listed, under review: said, never shown (the lot of 2026-10-12). */
  operator_proposed?: boolean | string | null;
  /** « Multi-boules »' number of domes (null: none given). */
  dome_count?: number | null;
};

/** What a contribution said, in a few words. `kinds`: the camera's kind each shape answer means
 * (rules/questions.yaml shape.kinds, the meta's `shape_kinds`). */
export function answerWords(c: Said, t: T, kinds: Record<string, string>): string {
  const a = String(c.answer);
  if (a === "unknown" && c.kind !== "name") return t("part.complete.unknown").toLowerCase();
  switch (c.kind) {
    case "move":
      return t("part.mine.moved", { m: c.move_m ?? 0 });
    case "add":
      return t("part.mine.answer.add");
    case "name":
      return c.answer ?? t("part.mine.kind.name"); // as written
    case "shape": {
      const shape = t(`go.fiche.kind.${kinds[a] ?? "unknown"}`);
      return c.dome_count ? t("modify.shape.with_count", { shape, n: c.dome_count }) : shape;
    }
    case "direction":
      return a === "not_visible"
        ? t("part.complete.direction.not_visible").toLowerCase()
        : t(`go.fiche.compass.${Math.round((c.direction ?? 0) / 45) % 8}`);
    case "height":
      // `pole`: the first interface's answer, stored as « vers 4 m » (questions.yaml height.legacy).
      return t(`go.modifier.height.${a === "pole" ? "first" : a}`);
    case "tilt":
      return t(`go.fiche.tilt.${a}`);
    case "operator": {
      const owner = t(`go.modifier.owner.${a}`);
      const name =
        c.operator_name ?? (c.operator_proposed ? t("modify.operator.under_review") : "");
      return name ? t("go.fiche.owner_named", { owner, name }) : owner;
    }
    // « Toujours là ? », and an opinion on another's change (no answer of its own).
    default:
      return t(`part.mine.answer.${c.answer ?? c.kind}`);
  }
}

/** Where a contribution stands: « publiée », « en attente »… `waits`: the team has to decide on it
 * though it is on nobody's map (a name held, a request put back), the API says so. */
export function stateWords(
  c: { kind: string; status: string; answer: string | null; waits?: boolean },
  t: T,
): string {
  // "Je ne sais pas" / "Je ne vois pas": statistics only, no decision awaited.
  const blank = c.answer === "unknown" || c.answer === "not_visible";
  if (blank && c.kind !== "name") return t("part.mine.status.recorded");
  return t(`part.mine.status.${c.waits ? "pending" : c.status}`);
}
