// The old screens keep their punk skin inside Surveillance Go's page: theme/punk/ applies
// inside any element carrying data-ui="punk". index.html marks the old containers (#filters,
// #sheet); what the old modules append to the body by themselves (the welcome, the legal
// pages, the score, « Vos contributions », the editor's panels, the register's frame…) and to
// the map's container (the editor's pin, target and tags: participate/overlay.ts) is marked
// here as it arrives. The shell's root (#go), the map, MapLibre's own nodes and the page's own
// nodes are not. Deleted with the last legacy adapter.
const OWN = new Set(["go", "map", "loading"]);

function mark(n: Node): void {
  if (!(n instanceof HTMLElement) || n.dataset.ui || OWN.has(n.id)) return;
  if (n.tagName === "SCRIPT" || n.tagName === "TEMPLATE") return;
  if ([...n.classList].some((c) => c.startsWith("maplibregl-"))) return;
  n.dataset.ui = "punk";
}

function watch(parent: HTMLElement): void {
  for (const n of parent.children) mark(n);
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) mark(n);
  }).observe(parent, { childList: true });
}

export function scopeLegacy(): void {
  watch(document.body);
  const map = document.getElementById("map");
  if (map) watch(map);
}
