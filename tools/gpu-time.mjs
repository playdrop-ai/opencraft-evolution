#!/usr/bin/env node
/**
 * Time individual passes on a local WebGPU device. Browser timestamps may be
 * rounded. Pass intervals can overlap, particularly on a tiled GPU. Never add them.
 *
 *   node tools/gpu-time.mjs --view forest --size 1600x900 --frames 120
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { QUIET } from "./quiet.mjs";

const { values } = parseArgs({ options: {
  url: { type: "string" }, view: { type: "string", default: "plains" }, size: { type: "string", default: "1600x900" },
  frames: { type: "string", default: "120" }, out: { type: "string" },
} });
const [width, height] = values.size.split("x").map(Number), frames = Number(values.frames);
if (![width, height, frames].every((n) => Number.isSafeInteger(n) && n > 0) || frames > 1200) throw new Error("Use a size like 1600x900 and 1–1200 frames.");
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const { seed, views } = JSON.parse(await readFile(join(root, "tools/views/seed-7.json"), "utf8"));
const view = views.find((v) => v.name === values.view);
if (!view) throw new Error("Unknown view. See tools/views/seed-7.json.");

// This function runs in the test tab. The shipping renderer pays nothing.
async function timeFrames(count) {
  const core = window.__oce.core, renderer = core.device.renderer, device = renderer.backend.device;
  if (!device?.features.has("timestamp-query")) throw new Error("The WebGPU device has no timestamp queries.");
  const draw = core.render, create = device.createCommandEncoder;
  const capacity = 2048, size = capacity * 8;
  const queries = device.createQuerySet({ type: "timestamp", count: capacity });
  const buffer = device.createBuffer({ size, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const results = [], pending = [], times = [], starts = [], ends = [];
  const render = renderer.render;
  let passName = '';
  let frame = -1, inDraw = false, passes = [], timer;
  // Every pass contributes two timestamps. Resolve on the same queue before
  // reusing the slots. Read back batches without blocking between frames.
  function resolve() {
    if (!passes.length) return;
    const batch = passes;
    passes = [];
    const bytes = batch.length * 16;
    const result = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = create.call(device);
    encoder.resolveQuerySet(queries, 0, batch.length * 2, buffer, 0);
    encoder.copyBufferToBuffer(buffer, 0, result, 0, bytes);
    device.queue.submit([encoder.finish()]);
    pending.push(result.mapAsync(GPUMapMode.READ).then(() => {
      const stamps = new BigUint64Array(result.getMappedRange());
      for (const [i, { frame, label }] of batch.entries()) {
        const ns = stamps[i * 2 + 1] - stamps[i * 2];
        if (ns < 0) throw new Error("The timestamp counter went backwards. Run the test again.");
        const row = results[frame];
        const start = Number(stamps[i * 2]) / 1e6, end = Number(stamps[i * 2 + 1]) / 1e6;
        starts[frame] = Math.min(starts[frame] ?? Infinity, start);
        ends[frame] = Math.max(ends[frame] ?? -Infinity, end);
        (row[label] ??= []).push(Number(ns) / 1e6);
      }
    }).finally(() => result.destroy()));
  }
  try {
    // Leave all other devices and encoders alone, including the browser UI.
    renderer.render = function (scene, camera) {
      const old = passName;
      passName = scene.isQuadMesh || scene.name?.startsWith("real-") ? scene.name || scene.material?.name || "" : "";
      try { return render.call(this, scene, camera); }
      finally { passName = old; }
    };
    device.createCommandEncoder = function (options) {
      const encoder = create.call(this, options);
      if (!inDraw) return encoder;
      for (const name of ["beginRenderPass", "beginComputePass"]) {
        const begin = encoder[name];
        encoder[name] = function (spec = {}) {
          if (spec.timestampWrites) throw new Error("There is another GPU timer running.");
          const start = passes.length * 2;
          if (start + 2 > capacity) throw new Error("Too many passes in one frame.");
          const target = renderer.getRenderTarget();
          const label = name === "beginComputePass" ? spec.label || options?.label || "compute"
            : target?.depthTexture?.name?.startsWith("real-shadow") ? target.depthTexture.name
            : passName || target?.texture?.name || spec.label || "display";
          passes.push({ frame, label });
          return begin.call(this, { ...spec, timestampWrites: { querySet: queries, beginningOfPassWriteIndex: start, endOfPassWriteIndex: start + 1 } });
        };
      }
      return encoder;
    };
    await new Promise((done, fail) => {
      timer = setTimeout(() => fail(new Error("The game stopped drawing")), 30_000 + 150 * count);
      core.render = function (view) {
        frame++;
        results.push({});
        times.push(performance.now());
        const angle = frame * 0.025;
        const camera = { ...view.camera, yaw: view.camera.yaw + Math.sin(angle) * 0.66, pitch: view.camera.pitch + Math.sin(2 * angle) * 0.18 };
        try {
          inDraw = true;
          draw.call(this, { ...view, camera });
          inDraw = false;
          if (passes.length >= capacity / 4 || frame + 1 === count) resolve();
          if (frame + 1 === count) { core.render = draw; done(); }
        } catch (error) { core.render = draw; fail(error); }
      };
    });
    await Promise.all(pending);
    const { backend, tier, scale, style } = window.__oce.stats();
    const relative = (list) => list.map((t) => t - list[0]);
    return { backend, tier, scale, style, results, times: relative(times), ends: relative(ends), spans: starts.map((t, i) => ends[i] - t) };
  } finally {
    core.render = draw;
    renderer.render = render;
    device.createCommandEncoder = create;
    clearTimeout(timer);
    queries.destroy();
    buffer.destroy();
  }
}

function report(data) {
  const { backend, tier, scale, style, results } = data;
  if (style !== "real" || scale !== 1 || backend !== "webgpu" || tier !== "high") throw new Error("The device did not stay at full resolution in Real high on WebGPU.");
  if (!data.spans.some((x) => x > 0)) throw new Error("No GPU time measured.");
  console.log(values.view, values.size, results.length, "frames in Real high, GPU milliseconds per pass. Intervals overlap.");
  const summary = (label, samples) => {
    samples.sort((a, b) => a - b);
    const at = (q) => samples[Math.floor(q * samples.length)];
    return { label, count: samples.length, mean: samples.reduce((a, b) => a + b, 0) / samples.length, median: at(0.5), p95: at(0.95) };
  };
  const labels = [...new Set(results.flatMap(Object.keys))];
  const rows = labels.map((k) => summary(k, results.flatMap((r) => r[k] ?? []))).sort((a, b) => b.mean - a.mean);
  const gaps = (list) => list.slice(1).map((v, i) => v - list[i]);
  rows.push(summary("GPU frame span", data.spans));
  if (results.length > 1) rows.push(summary("GPU completion interval", gaps(data.ends)), summary("Render start interval", gaps(data.times)));
  console.log("Pass                       Count      Mean    Median     95th");
  for (const { label, count, ...numbers } of rows) console.log(label.padEnd(26), String(count).padStart(5), ...Object.values(numbers).map((v) => v.toFixed(3).padStart(8)));
}

let browser, server, cacheDir;
try {
  if (!values.url) {
    cacheDir = await mkdtemp(join(tmpdir(), "oce-gpu-"));
    server = await createServer({ root, cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false, watch: null } });
    await server.listen();
  }
  browser = await chromium.launch({ channel: "chrome", args: [QUIET, "--enable-unsafe-webgpu", "--ignore-gpu-blocklist", "--disable-renderer-backgrounding"] });
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 }), errors = new Set();
  page.on("pageerror", (e) => errors.add(e.message));
  page.on("console", (m) => { if (m.type() === "error" || /GPUValidation|Invalid (Bind|Buffer)|out of memory/i.test(m.text())) errors.add(m.text()); });
  const url = new URL(values.url ?? server.resolvedUrls.local[0]);
  url.search = new URLSearchParams({ style: "real", tier: "high", seed, pos: view.pos.join(","), look: view.look.join(","), time: view.time ?? 0.25, clean: 1 });
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => window.__oce, null, { timeout: 60_000 });
  await page.evaluate(() => window.__oce.ready);
  await page.evaluate((blocks) => {
    const core = window.__oce.core;
    core.resolution.configure(1, 1000 / 60);
    core.resized = true;
    if (blocks && window.__oce.build(blocks) !== blocks.length) throw new Error("Could not build the scene.");
  }, view.put);
  await page.waitForTimeout(5000);
  const data = await page.evaluate(timeFrames, frames);
  if (errors.size) throw new Error([...errors].join("\n"));
  report(data);
  if (values.out) await writeFile(values.out, JSON.stringify({ view: values.view, width, height, ...data }, null, 2) + "\n");
} finally {
  await browser?.close();
  await server?.close();
  if (cacheDir) await rm(cacheDir, { force: true, recursive: true });
}
