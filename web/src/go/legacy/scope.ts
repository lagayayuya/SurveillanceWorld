// The old screens keep their punk skin inside Surveillance Go's page: theme/punk/ applies
// inside any element carrying data-ui="punk". index.html marks the old containers (#filters,
// #sheet); what the old modules append to the body by themselves (the welcome, the legal
// pages, the score, « Vos contributions », the editor's panels, the register's frame…) is
// marked here as it arrives. The shell's root (#go), the map and the page's own nodes are not.
// Deleted with the last legacy adapter.
const OWN = new Set(["go", "map", "loading"]);

function mark(n: Node): void {
  if (!(n instanceof HTMLElement) || n.dataset.ui || OWN.has(n.id)) return;
  if (n.tagName === "SCRIPT" || n.tagName === "TEMPLATE") return;
  n.dataset.ui = "punk";
}

export function scopeLegacy(): void {
  for (const n of document.body.children) mark(n);
  new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) mark(n);
  }).observe(document.body, { childList: true });
}
