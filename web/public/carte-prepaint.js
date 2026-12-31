// The map's pre-paint (index.html, every page the map answers: / and the register's /registre/…),
// before its code arrives. A file of its own, not inline, so that the register's paths keep a strict
// Content-Security-Policy (script-src 'self'), as /revue's pre-paint.
// Dark mode (theme.ts): until the tokens arrive with the code, the empty page takes the
// system's own dark background (no colour written here).
// The page's own text (<main id="texte">) is read as it stands without scripts; with them it waits
// for public/carte-chargement.js to say that it is this address's.
document.documentElement.dataset.js = "";
try {
  const q = new URLSearchParams(location.search);
  const mode = q.get("mode") || localStorage.getItem("lacarte.mode") || "auto";
  const dark =
    mode === "sombre" ||
    (mode !== "clair" && matchMedia("(prefers-color-scheme: dark)").matches);
  if (dark) {
    document.documentElement.dataset.dark = "";
    document.documentElement.style.colorScheme = "dark";
    document.documentElement.style.setProperty("--page", "Canvas");
  }
} catch {}
// The manifest, named here and not in the page: on an iPhone Safari reads it as soon as the page names
// it, once, and gives every icon the manifest's address. Without one the icon opens the page it was
// made from, which for « hors ligne » says what this device keeps (go/horsligne/icon.ts); its name and
// its drawing are the head's own. Asked with credentials: behind the preview's password it was
// answered 401.
if (!/iPhone|iPod/.test(navigator.userAgent)) {
  const link = document.createElement("link");
  link.rel = "manifest";
  link.crossOrigin = "use-credentials";
  link.href = document.currentScript.dataset.manifest;
  document.head.append(link);
}
