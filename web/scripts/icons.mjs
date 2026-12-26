// The site's icons (board G-Logo), drawn from the logo's square SVG (public/logo/icone-clair.svg,
// icone-sombre.svg) into public/: favicon-16 and -32 in light and dark, on nothing (the browser's
// tab shows through); apple-touch-icon (180), icon-192 and -512 (the manifest's, vite.config.ts)
// on the mode's ground, a phone painting an icon's transparency black; og.jpg (1200 × 630: the
// dark logo and the site's name, VT323, from the catalogue); favicon.ico. The outputs are versioned; run again
// when the logo changes: node scripts/icons.mjs
// Drawn by Chromium's canvas (Playwright, already the benches' dependency): no new tool.
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const web = new URL("..", import.meta.url);
/** The SVG at `px` pixels, so that the browser draws it at the size asked. */
const svg = (name, px) => {
  const text = readFileSync(new URL(`public/logo/icone-${name}.svg`, web), "utf8");
  const sized = text.replace("<svg ", `<svg width="${px}" height="${px}" `);
  return `data:image/svg+xml;base64,${Buffer.from(sized).toString("base64")}`;
};
const font = `data:font/woff2;base64,${readFileSync(new URL("src/theme/fonts/vt323.woff2", web)).toString("base64")}`;
const name = JSON.parse(readFileSync(new URL("src/locales/fr.json", web), "utf8"))["app.name"];

/** Each output: its file, size, drawing, its ground (null: none) and the share of its height the
 * logo takes; og.jpg adds the name beside the logo. */
const OUT = [
  ["favicon-16.png", 16, 16, "clair", null, 1],
  ["favicon-32.png", 32, 32, "clair", null, 1],
  ["favicon-16-dark.png", 16, 16, "sombre", null, 1],
  ["favicon-32-dark.png", 32, 32, "sombre", null, 1],
  ["apple-touch-icon.png", 180, 180, "clair", "#fff", 0.93],
  ["icon-192.png", 192, 192, "clair", "#fff", 0.93],
  ["icon-512.png", 512, 512, "clair", "#fff", 0.93],
  ["og.jpg", 1200, 630, "sombre", "#000", 0.93],
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [file, w, h, tone, ground, share] of OUT) {
  const og = file === "og.jpg";
  const side = Math.round(h * share);
  const src = svg(tone, side);
  const data = await page.evaluate(
    async ({ w, h, side, src, ground, og, font, name }) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      if (ground) {
        g.fillStyle = ground;
        g.fillRect(0, 0, w, h);
      }
      // The rod hangs from the top edge, as in the site's bar; og.jpg: the logo on the left.
      g.drawImage(img, og ? 10 + (h - side) / 2 : (w - side) / 2, 0, side, side);
      if (!og) return c.toDataURL("image/png");
      // og.jpg: the name on the logo's right, « GO » green.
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
    { w, h, side, src, ground, og, font, name },
  );
  writeFileSync(new URL(`public/${file}`, web), Buffer.from(data.split(",")[1], "base64"));
  console.log(file, `${w}×${h}`);
}
await browser.close();

// favicon.ico, which a browser asks for by itself where no page names an icon (the licences' text, an
// answer of the API): the light 16 and 32 px, legible on both grounds, as they are (an .ico holds PNGs).
const pngs = [16, 32].map((px) => [px, readFileSync(new URL(`public/favicon-${px}.png`, web))]);
const head = Buffer.alloc(6 + 16 * pngs.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(pngs.length, 4);
let offset = head.length;
for (const [i, [px, png]] of pngs.entries()) {
  const at = 6 + 16 * i;
  head.writeUInt8(px, at);
  head.writeUInt8(px, at + 1);
  head.writeUInt16LE(1, at + 4);
  head.writeUInt16LE(32, at + 6);
  head.writeUInt32LE(png.length, at + 8);
  head.writeUInt32LE(offset, at + 12);
  offset += png.length;
}
writeFileSync(new URL("public/favicon.ico", web), Buffer.concat([head, ...pngs.map(([, b]) => b)]));
console.log("favicon.ico", pngs.map(([px]) => px).join(", "));
