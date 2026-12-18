// /revue's pre-paint (the suivi), before its code arrives: the page wears Surveillance Go
// (data-ui="go") in the mode chosen (?mode=, the device's choice) or the phone's, so that its
// tokens apply from the first paint; until they load, a dark page takes the system's own
// dark background (no colour written here), so that the empty page does not flash white. A
// file of its own, not inline: /revue's Content-Security-Policy is `script-src 'self'`
// (deploy/preview.caddy). Served as is from web/public (Vite copies it untouched), loaded as
// a classic script in the page's head so that it runs before the first paint.
try {
  const root = document.documentElement;
  root.dataset.ui = "go";
  const q = new URLSearchParams(location.search);
  const mode = q.get("mode") || localStorage.getItem("lacarte.mode") || "auto";
  // The map's own values (carte-prepaint.js, theme.ts modeChoice): sombre, clair, auto.
  const dark =
    mode === "sombre" || (mode !== "clair" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.dataset.mode = dark ? "dark" : "light";
  if (dark) {
    root.style.colorScheme = "dark";
    root.style.setProperty("--page", "Canvas");
  }
} catch {}
