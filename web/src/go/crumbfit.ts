// The breadcrumb's names on one line (shell.ts): what each one keeps when there is no room for all.
// Counted in letters, the breadcrumb's font having one width: a name the browser cuts by the pixel
// leaves up to a letter of blank before its « › ».

/** A step cut to less says nothing. */
const LEAST = 3;

/** How many letters each name keeps, their « … » included, in `room` letters: the steps before the
 * last give way, the longest first; the last one only when that is not enough. `from`: the first
 * that may, 1 when the breadcrumb starts by « carte », never cut. */
export function keep(lengths: number[], room: number, from = 1): number[] {
  const kept = [...lengths];
  const last = kept.length - 1;
  let over = kept.reduce((sum, n) => sum + n, 0) - room;
  while (over > 0) {
    let longest = -1;
    for (let i = from; i < last; i++)
      if (kept[i] > LEAST && (longest < 0 || kept[i] > kept[longest])) longest = i;
    if (longest < 0) break;
    kept[longest]--;
    over--;
  }
  if (over > 0 && last > 0) kept[last] = Math.max(LEAST, kept[last] - over);
  return kept;
}

/** The names of `nav` cut to what its width holds; `from`: keep's. */
export function fitCrumbs(nav: HTMLElement, from: number): void {
  const steps = [...nav.children].filter(
    (e) => !e.hasAttribute("aria-hidden") && e.getClientRects().length,
  );
  const names = steps.map((e) => (e.firstElementChild ?? e) as HTMLElement);
  for (const n of names) n.style.width = "";
  const width = nav.clientWidth;
  if (names.length < 2 || !width) return;
  // Whole just above: a letter's width.
  const letter = names[0].getBoundingClientRect().width / (names[0].textContent ?? "").length;
  const gap = Number.parseFloat(getComputedStyle(nav).columnGap) || 0;
  const between = (steps.length - 1) * (letter + 2 * gap);
  const lengths = names.map((n) => (n.textContent ?? "").length);
  keep(lengths, Math.floor((width - between) / letter), from).forEach((n, i) => {
    // A hair more than its letters: rounded down, the box would lose the last one.
    if (n < lengths[i]) names[i].style.width = `${n * letter + 0.2}px`;
  });
}
