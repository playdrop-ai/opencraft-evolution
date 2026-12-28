/**
 * node tools/people/cook.mjs <folder of raw bodies> [name …]: makes the small body files of the game out of the raw ones.
 * The raw bodies (10 to 16 MB each, not kept here) come out of PlayDrop's character builder; `bodies/recipes.json` says how.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import http from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { JOBS } from "./bodies/jobs.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)), ROOT = resolve(HERE, "../.."), [raw, ...names] = process.argv.slice(2), OUT = join(ROOT, "src/actors/people/bodies");
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript" };
const MAP = { imports: { three: "/three/build/three.module.js", "three/addons/": "/three/examples/jsm/" } };
const server = http.createServer((q, r) => {
  const u = decodeURIComponent(new URL(q.url, "http://x").pathname);
  if (u === "/") return r.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><script type="importmap">${JSON.stringify(MAP)}</script>`);
  const file = u.startsWith("/raw/") ? join(raw, u.slice(5)) : u.startsWith("/three/") || u.startsWith("/meshoptimizer/") ? join(ROOT, "node_modules", u) : join(HERE, u);
  try { const b = readFileSync(file); r.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(b); } catch { r.writeHead(404).end(); }
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const at = `http://127.0.0.1:${server.address().port}/`;
const browser = process.env.CHROME_WS ? await chromium.connect(process.env.CHROME_WS) : await chromium.launch({ channel: "chrome", args: ["--use-angle=metal"] });
try {
  const page = await browser.newPage();
  page.on("console", (m) => { if (m.type() !== "warning") console.log("  page:", m.text().slice(0, 400)); }); page.on("pageerror", (e) => console.log("  error:", String(e).slice(0, 400)));
  await page.goto(at); mkdirSync(OUT, { recursive: true });
  for (const name of names.length ? names : Object.keys(JOBS)) {
    const t = Date.now(), r = await page.evaluate(async (job) => {
      const { cook } = await import("/cook/page.mjs"), b64 = (b) => new Promise((ok) => { const f = new FileReader(); f.onload = () => ok(String(f.result).split(",")[1]); f.readAsDataURL(new Blob([b])); });
      const o = await cook(job); return { say: o.say, files: Object.fromEntries(await Promise.all(Object.entries(o.files).map(async ([k, v]) => [k, await b64(v)]))), sheets: await Promise.all(o.sheets.map(b64)) };
    }, { name, ...JOBS[name] });
    for (const [kind, b] of Object.entries(r.files)) writeFileSync(join(OUT, `${name}${kind === "phone" ? ".phone" : ""}.glb`), Buffer.from(b, "base64"));
    if (process.env.SHEETS) r.sheets.forEach((s, i) => writeFileSync(join(process.env.SHEETS, `${name}-${["paint", "surface"][i]}.webp`), Buffer.from(s, "base64")));
    console.log(`${name} ${((Date.now() - t) / 1000).toFixed(1)} s\n  ${r.say.join("\n  ")}`);
  }
  await page.close();
} finally { await browser.close(); server.close(); }
