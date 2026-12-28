/**
 * Draws achievement icons in the installed Chrome. The illustrated app icon stays in place by default. Outputs use paths that
 * catalogue.json names and tools/package.mjs reads, so there is one copy of each.
 *
 *   node tools/badges/build.mjs                             achievements/<key>.png
 *   ... --only icon,wayspark --out captures/alternates        the procedural lantern icon and one achievement
 *   ... --drafts                                             also what is not in the package, into captures/badges: another
 *                                                            app icon, and badges of no achievement yet
 *   ... --out <folder>                                       write below another folder instead of the project root
 *   ... --sheet <file.png>                                   also all on one sheet: large, 64 and 48 pixels, dark and light
 *
 * The app icon is 1024 x 1024 and opaque, a badge 512 x 512 with transparent corners.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";
import { BADGES, drawBadge, PROPOSALS } from "./badges.mjs";
import { CSS, restart } from "./kit.mjs";
import { repack } from "../png.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../.."), args = process.argv.slice(2);
const FLAGS = ["--drafts"], VALUES = ["--only", "--sheet", "--out"], opt = {};
for (let i = 0; i < args.length; i++) {
  if (FLAGS.includes(args[i])) opt[args[i]] = true;
  else if (VALUES.includes(args[i]) && args[i + 1]) opt[args[i]] = args[++i];
  else throw new Error(`Unknown option ${args[i]}`);
}
const out = resolve(opt["--out"] ?? root), only = opt["--only"]?.split(",") ?? null, drafts = opt["--drafts"] === true;

const app = JSON.parse(await readFile(join(root, "catalogue.json"), "utf8")).apps[0];
for (const a of app.achievements) if (!BADGES.some((b) => b.key === a.key)) throw new Error(`No drawing for achievement ${a.key}`);
for (const b of BADGES) if (!app.achievements.some((a) => a.key === b.key)) throw new Error(`${b.key} is not in catalogue.json`);
for (const p of PROPOSALS) if (app.achievements.some((a) => a.key === p.key)) throw new Error(`${p.key} is in catalogue.json now: move it from PROPOSALS to BADGES`);

const ICON = app.listing.icon, DRAFTS = "captures/badges";
const jobs = [
  ...(only?.includes("icon") ? [{ name: "icon", path: ICON, icon: "icon" }] : []),
  ...BADGES.map((b) => ({ name: b.key, path: app.achievements.find((a) => a.key === b.key).icon, badge: b })),
  ...(drafts ? [...["icon-a-wayspark"].map((n) => ({ name: n, path: `${DRAFTS}/${n}.png`, icon: n })), ...PROPOSALS.map((b) => ({ name: b.key, path: `${DRAFTS}/proposal-${b.key}.png`, badge: b }))] : []),
].filter((j) => !only || only.includes(j.name));
if (only) for (const n of only) if (!jobs.some((j) => j.name === n)) throw new Error(`Nothing is called ${n}`);

const browser = await chromium.launch({ channel: "chrome", headless: true, args: [QUIET] });
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } }), made = [];
  if (jobs.some((j) => j.icon)) for (const file of ["engine.js", "subjects.js"]) await page.addScriptTag({ path: join(root, "tools/badges/icons", file) });
  // App icons first: showing a badge replaces the page's content, but keeps its scripts.
  for (const j of [...jobs].sort((a, b) => Number(!!b.icon) - Number(!!a.icon))) {
    let png;
    if (j.icon) png = Buffer.from((await page.evaluate((n) => renderEvolution(ICONS[n](), 2), j.icon)).split(",")[1], "base64");
    else {
      restart();
      await page.setContent(`<style>*{margin:0}body{background:transparent}${CSS}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${drawBadge(j.badge)}</svg>`);
      png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: 512, height: 512 } });
    }
    png = repack(png);
    await mkdir(dirname(join(out, j.path)), { recursive: true });
    await writeFile(join(out, j.path), png);
    made.push({ ...j, src: `data:image/png;base64,${png.toString("base64")}` });
    console.log(`${j.path.padEnd(42)} ${(png.length / 1024).toFixed(0).padStart(4)} KiB`);
  }
  if (opt["--sheet"]) {
    const icons = made.filter((j) => j.icon), badges = made.filter((j) => j.badge), img = (j, px) => `<img src="${j.src}" width="${px}" height="${px}"${j.icon ? ` style="border-radius:22.5%"` : ""}>`;
    const row = (px) => `<div style="display:flex;gap:16px;margin-top:16px">${[...icons, ...badges].map((j) => img(j, px)).join("")}</div>`;
    const side = (bg) => `<div style="background:${bg};padding:16px"><div style="display:flex;flex-wrap:wrap;gap:16px">${icons.map((j) => img(j, 496)).join("")}${badges.map((j) => img(j, 240)).join("")}</div>${row(64)}${row(48)}</div>`;
    const sheet = await browser.newPage({ viewport: { width: 1808, height: 900 } });
    await sheet.setContent(`<style>*{margin:0}</style>${side("#15181f")}${side("#f4f3ef")}`);
    await writeFile(resolve(opt["--sheet"]), await sheet.screenshot({ fullPage: true }));
  }
} finally { await browser.close(); }
