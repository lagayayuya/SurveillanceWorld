// The site's icons (board G-Logo), generated from the four logo images (1000 × 1000 PNG:
// clair-allume, clair-eteint, sombre-allume, sombre-eteint, kept outside the repository) into
// public/: favicon-16 and -32 in light and dark, apple-touch-icon (180), icon-192 and -512
// (the manifest's, vite.config.ts), og.jpg (1200 × 630: the dark logo and the site's name,
// VT323, from the catalogue). The outputs are versioned; run again when the logo changes:
//   node scripts/icons.mjs <folder holding the four images>
// Drawn by Chromium's canvas (Playwright, already the benches' dependency): no new tool.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const dir = process.argv[2];
if (!dir) {
  console.error("usage: node scripts/icons.mjs <logo folder>");
  process.exit(2);
}
const web = new URL("..", import.meta.url);
const png = (name) => {
  for (const file of [`logo-${name}.png`, `${name}.png`])
    try {
      return `data:image/png;base64,${readFileSync(`${dir}/${file}`).toString("base64")}`;
    } catch {}
  throw new Error(`${name}.png missing in ${dir}`);
};
const light = png("clair-allume");
const dark = png("sombre-allume");
const font = `data:font/woff2;base64,${readFileSync(new URL("src/theme/fonts/vt323.woff2", web)).toString("base64")}`;
const name = JSON.parse(readFileSync(new URL("src/locales/fr.json", web), "utf8"))["app.name"];

/** Each output: its file, size, image, and for og.jpg the name beside the logo. */
const OUT = [
  ["favicon-16.png", 16, 16, light],
  ["favicon-32.png", 32, 32, light],
  ["favicon-16-dark.png", 16, 16, dark],
  ["favicon-32-dark.png", 32, 32, dark],
  ["apple-touch-icon.png", 180, 180, light],
  ["icon-192.png", 192, 192, light],
  ["icon-512.png", 512, 512, light],
  ["og.jpg", 1200, 630, dark],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, w, h, src] of OUT) {
  const og = file === "og.jpg";
  const data = await page.evaluate(
    async ({ w, h, src, og, font, name }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.imageSmoothingQuality = "high";
      // Halved steps down to the size: a sharper small icon than one big step.
      const target = og ? h : w;
      let from = img;
      for (let s = Math.round(img.width / 2); s > target; s = Math.round(s / 2)) {
        const t = document.createElement("canvas");
        t.width = t.height = s;
        t.getContext("2d").drawImage(from, 0, 0, s, s);
        from = t;
      }
      if (!og) {
        g.drawImage(from, 0, 0, w, h);
        return c.toDataURL("image/png");
      }
      // og.jpg: the logo's black, the logo on the left, the name on its right, « GO » green.
      g.fillStyle = "#000";
      g.fillRect(0, 0, w, h);
      g.drawImage(from, 10, 0, h, h);
      const face = new FontFace("VT323", `url(${font})`);
      await face.load();
      document.fonts.add(face);
      const [first, ...rest] = name.toUpperCase().split(" ");
      const x = h + 20;
      g.font = "100px VT323";
      const size = Math.min(150, Math.floor((100 * (w - x - 40)) / g.measureText(first).width));
      g.font = `${size}px VT323`;
      g.textBaseline = "middle";
      g.fillStyle = "#f1ecf6";
      g.fillText(first, x, h / 2 - size * 0.42);
      g.fillStyle = "#3dff7a";
      g.fillText(rest.join(" "), x, h / 2 + size * 0.48);
      return c.toDataURL("image/jpeg", 0.88);
    },
    { w, h, src, og, font, name },
  );
  writeFileSync(new URL(`public/${file}`, web), Buffer.from(data.split(",")[1], "base64"));
  console.log(file, `${w}×${h}`);
}
await browser.close();
