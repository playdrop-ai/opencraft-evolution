/**
 * Chrome renders a small room in a real world. Change its lights, roof and wall
 * colours without leaving, then measure the light on neutral surfaces. The
 * camera, clock and sky stay fixed. All values below are SDR screenshot
 * samples (0–255), including exposure and tone mapping.
 *
 *   node tools/light-room.mjs [--cards] [--webgl2] [--out captures/light] [--url http://127.0.0.1:5199/]
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { decode } from "./png.mjs";
import { QUIET } from "./quiet.mjs";

const { values: { url, out, cards, webgl2 } } = parseArgs({
  options: { url: { type: "string" }, out: { type: "string" }, cards: { type: "boolean" }, webgl2: { type: "boolean" } },
});
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const viewport = { width: 1280, height: 720 };
const cell = (what, x, y, z) => `${what}@${328 + x},${83 + y},${108 + z}`;
const sides = (left, right) => {
  const blocks = [];
  for (let y = 1; y <= 5; y++) for (let z = -8; z <= 0; z++) blocks.push(cell(left, -4, y, z), cell(right, 4, y, z));
  return blocks;
};
const hole = (material) => {
  const blocks = [];
  for (let z = -6; z <= -4; z++) for (let x = -1; x <= 1; x++) blocks.push(cell(material, x, 6, z));
  return blocks;
};
function room() {
  const blocks = sides("red_wool", "blue_wool");
  for (let x = -4; x <= 4; x++) for (let y = 0; y <= 6; y++) for (let z = -9; z <= 2; z++) {
    if (!y || y === 6 || z === -9 || z === 2 || (Math.abs(x) === 4 && z > 0)) blocks.push(cell("limestone", x, y, z));
    else if ((x === -2 && z === -5 && y <= 2) || (x === 1 && z === -6 && y <= 3)) blocks.push(cell("white_wool", x, y, z));
  }
  return blocks;
}

// Skip the hand, coloured walls, light sources and patch of direct sunlight.
const samples = { left: [381, 245, 65, 156], right: [700, 194, 59, 201], floor: [553, 594, 153, 88] };
function sample({ pixels, channels, width }, [x, y, w, h]) {
  const rgb = [0, 0, 0];
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
    for (let c = 0; c < 3; c++) rgb[c] += pixels[(j * width + i) * channels + c];
  }
  return rgb.map((n) => n / (w * h));
}
const luma = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const tint = ([r, , b]) => r - b;
const average = (patches) => (luma(patches.left) + luma(patches.right) + luma(patches.floor)) / 3;

// Edits must reach the mesh and the tracer must revisit nearby faces.
// The meter takes real time to adapt even on displays above 60 Hz.
async function settle(page) {
  await page.evaluate(async () => {
    const start = performance.now();
    for (let i = 0; i < 240 || performance.now() - start < 4200; i++) await new Promise(requestAnimationFrame);
  });
}

async function checkCards(page, base, issues) {
  for (const backend of webgl2 ? ["webgl2"] : ["webgpu", "webgl2"]) {
    const sheet = new URL("tools/light-sheet.html", base);
    sheet.searchParams.set("hour", "noon");
    if (backend === "webgl2") sheet.searchParams.set("backend", "webgl");
    await page.goto(sheet.href, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => window.__light, null, { timeout: 90_000 });
    await settle(page);
    const { actual, readings } = await page.evaluate(async () => ({
      actual: window.__light.core.caps.backend,
      readings: (await window.__light.read()).readings,
    }));
    if (backend !== actual) throw new Error(`Requested ${backend}, started ${actual}`);
    if (out) {
      await page.screenshot({ path: join(out, backend + ".png") });
      await writeFile(join(out, backend + ".json"), JSON.stringify(readings, null, 2) + "\n");
    }
    let last = 0;
    for (const [key, lo, hi] of [["black4up", 1, 110], ["grey18up", 115, 135], ["white80up", 220, 240]]) {
      const card = readings.find((v) => v.name === key);
      if (!card) throw new Error("Missing card " + key);
      const y = luma(card.screen), scene = luma(card.light);
      console.log(backend, key, card.screen.join("/"), "scene light", scene.toFixed(3));
      if (!(y >= lo && y <= hi && Math.max(...card.screen) - Math.min(...card.screen) <= 10))
        issues.add(backend + " " + key + " is too bright, too dark or tinted");
      if (!(Number.isFinite(scene) && scene > last)) issues.add(backend + " scene light out of order at " + key);
      last = scene;
    }
  }
}

async function measure(page, base, issues) {
  // All machines use the same encoding for the comparisons, including HDR displays.
  await page.addInitScript(() => {
    const media = window.matchMedia.bind(window);
    window.matchMedia = (q) => media(q.includes("dynamic-range") ? "not all" : q);
  });
  page.on("pageerror", (e) => issues.add(e.message));
  page.on("console", (e) => { if (e.type() === "error" || /GPUValidation|Invalid (Bind|Buffer)|out of memory/i.test(e.text())) issues.add(e.text()); });
  if (cards) return checkCards(page, base, issues);
  const location = new URL(base);
  location.search = new URLSearchParams({ ...(webgl2 ? { backend: "webgl" } : {}), style: "real", tier: "high", seed: 7, time: 0.25, clock: 13, clean: 1, pos: "328.5,84.62,108.5", look: "0,0" });
  await page.goto(location.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__oce, null, { timeout: 60_000 });
  await page.evaluate(() => Promise.race([
    window.__oce.ready,
    new Promise((_, reject) => setTimeout(() => reject(new Error("The world did not start")), 90_000)),
  ]));
  const stats = await page.evaluate(() => window.__oce.stats());
  if (stats.style !== "real") throw new Error(["Real did not start", ...issues].join("\\n"));
  if (webgl2) {
    if (stats.backend !== "webgl2") throw new Error("Requested WebGL2, started " + stats.backend);
  } else if (stats.backend !== "webgpu" || !stats.extra.bounceMB) throw new Error("This check needs desktop WebGPU with traced lighting");
  console.log("Checking room lighting on", stats.backend);
  const records = {};
  async function take(name, blocks) {
    for (let i = 0; i < blocks.length; i += 60) {
      const chunk = blocks.slice(i, i + 60);
      const changed = await page.evaluate((list) => window.__oce.build(list), chunk);
      if (changed !== chunk.length) throw new Error(`${name} changed only ${changed} of ${chunk.length} blocks`);
    }
    await settle(page);
    const png = await page.screenshot(), image = decode(png);
    if (out) await writeFile(join(out, name + ".png"), png);
    const patches = records[name] = Object.fromEntries(Object.entries(samples).map(([k, rect]) => [k, sample(image, rect)]));
    console.log(name.padEnd(12), average(patches).toFixed(1), ...Object.values(patches).map((rgb) => rgb.map(Math.round).join("/")));
  }

  console.log("Room         luma  left, right and floor RGB");
  await take("sealed", room());
  await take("torch", [cell("torch", 0, 1, -2)]);
  await take("removed", [cell("air", 0, 1, -2)]);
  await take("lava", [cell("lava", 0, 0, -3)]);
  await take("sun", [cell("limestone", 0, 0, -3), ...hole("air")]);
  await take("swapped", sides("blue_wool", "red_wool"));
  await take("slabs", hole("stone_brick_slab"));
  // Only change the item the renderer sees. A permanent block light would
  // mask a carried one, so use the same sealed room with the floor restored.
  await page.evaluate(() => {
    const core = window.__oce.core, render = core.render.bind(core);
    core.render = (frame) => {
      const held = window.carryLamp ? "torch" : null;
      const actors = frame.actors.map((a) => a.kind === "maker" ? { ...a, held, action: "idle" } : a);
      render({ ...frame, actors, held, firstPerson: true });
    };
  });
  async function carry(name, lit, tier) {
    await page.evaluate(({ lit, tier }) => {
      window.carryLamp = lit;
      if (tier) window.__oce.core.setTier(tier);
    }, { lit, tier });
    await take(name, []);
  }
  await carry("held", true);
  await carry("low", true, "low");
  await carry("lowDark", false);
  await take("lowPlaced", [cell("torch", 0, 1, -2)]);
  await take("lowRemoved", [cell("air", 0, 1, -2)]);
  await carry("lowRelit", true);
  await carry("restored", true, "high");
  const { sealed, torch, removed, lava, sun, swapped, slabs } = records;
  const baseLight = average(sealed), rise = (p) => average(p) - baseLight;
  const left = tint(sun.left) - tint(swapped.left), right = tint(swapped.right) - tint(sun.right);
  console.log("Change in red minus blue on each pillar towards the red wall", left.toFixed(2), right.toFixed(2));
  if (out) await writeFile(join(out, "samples.json"), JSON.stringify(records, null, 2) + "\n");

  // Relative checks leave room for another palette or camera response.
  for (const name of ["held", "low", "lowRelit", "restored"]) {
    const dark = name.startsWith("low") ? records.lowDark : slabs;
    if (average(records[name]) - average(dark) < 12) issues.add("The carried torch lost its light at " + name);
  }
  const glow = average(records.lowPlaced) - average(records.lowDark);
  if (glow < 20 || Math.abs(average(records.lowRemoved) - average(records.lowDark)) > 6 + glow * 0.1) {
    issues.add("Check the placed torch and its removal on Low");
  }
  if (rise(torch) < 20) issues.add("The torch did not light its surroundings");
  if (Math.abs(rise(removed)) > 6 + 0.1 * rise(torch)) issues.add("The light did not settle after the torch was removed");
  if (rise(lava) < 8) issues.add("The lava did not light its surroundings");
  if (rise(sun) < 10) issues.add("Opening the roof did not admit daylight");
  if (left < 1 || right < 1) issues.add("The two white pillars did not pick up the colour of their nearer wall");
  if (average(slabs) > average(swapped) - 5) issues.add("Closing the skylight with slabs did not darken the room");
  if (Math.abs(average(slabs) - average(removed)) > 12) issues.add("The sealed room looks different under a roof of slabs and whole blocks");
}

const issues = new Set();
let browser, server, cacheDir;
try {
  if (out) await mkdir(out, { recursive: true });
  if (!url) {
    cacheDir = await mkdtemp(join(tmpdir(), "oce-light-"));
    server = await createServer({ root, cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
    await server.listen();
  }
  browser = await chromium.launch({ channel: "chrome", args: [QUIET, "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--disable-renderer-backgrounding"] });
  await measure(await browser.newPage({ viewport, deviceScaleFactor: 1 }), url ?? server.resolvedUrls.local[0], issues);
} finally {
  await browser?.close();
  await server?.close();
  if (cacheDir) await rm(cacheDir, { force: true, recursive: true });
}
if (issues.size) throw new Error([...issues].join("\n"));
