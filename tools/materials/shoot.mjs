/**
 * Takes the pictures of tools/materials/sheet.html:  node tools/materials/shoot.mjs --out <folder> [--names stone,dirt] [--views slab,tiled]
 * Others: --url http://127.0.0.1:5199, --size 512, --blocks astc, --webgl, --w 1400 --h 900. Needs a running `npm run dev` and an installed Chrome.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";

const a = process.argv.slice(2), get = (k, d) => (a.includes(`--${k}`) ? a[a.indexOf(`--${k}`) + 1] : d);
const w = Number(get("w", 1400)), h = Number(get("h", 900)), out = get("out", "captures/materials"), views = get("views", "slab").split(",");
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET, "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--use-angle=metal"] });
try {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(m.type(), m.text().slice(0, 400)); });
  page.on("pageerror", (e) => console.log("page error", String(e).slice(0, 600)));
  await page.goto(`${get("url", "http://127.0.0.1:5199")}/tools/materials/sheet.html?w=${w}&h=${h}${a.includes("--webgl") ? "&webgl" : ""}${a.includes("--size") ? `&size=${get("size")}` : ""}${a.includes("--blocks") ? `&blocks=${get("blocks")}` : ""}`);
  await page.waitForFunction(() => window.sheet, null, { timeout: 90_000 });
  const { missing, ms } = await page.evaluate(() => window.sheet.loaded);
  console.log(`loaded in ${Math.round(ms)} ms, ${await page.evaluate(() => `${window.sheet.stuff.blocks}, ${(window.sheet.stuff.bytes / 1e6).toFixed(0)} MB on the card`)}`, missing.length ? `missing: ${missing}` : "");
  const known = await page.evaluate(() => ({ tiles: window.sheet.tiles, cards: window.sheet.cards }));
  const names = get("names", [...known.tiles, ...known.cards].join(",")).split(",");
  for (const name of names) for (const view of known.cards.includes(name) ? ["cards"] : views) {
    await page.evaluate(([n, v]) => window.sheet.show(n, v), [name, view]);
    await page.screenshot({ path: join(out, `${view === "slab" || view === "cards" ? "" : `${view}-`}${name}.png`) });
  }
} finally { await browser.close(); }
