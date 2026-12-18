// The register's reports' small DOM helper (registre.ts, admin.ts, auth.ts): an element, its
// text and its class. The old queue's labels and rows went with the old /revue (the suivi
// words its own: go/suivi/words.ts).

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
