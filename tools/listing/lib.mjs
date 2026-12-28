/**
 * What the pictures of the store page have in common: one still out of a shot of the film rig, the file that is made of it,
 * a look at a finished file, and the two lanes on which all of it is worked off.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { crc32, deflateSync } from "node:zlib";
import { FrameReader } from "../film/lib/ff.mjs";
import { LINEAR, toByte } from "../film/lib/masks.mjs";
import { recordShot } from "../film/lib/record.mjs";
import { FPS, readShot } from "../film/lib/shot.mjs";
import { recordTogether } from "../film/lib/together.mjs";

/** What the store takes for one picture. */
export const LIMIT = 2 * 1024 * 1024;
/** What we aim at: a little less, so that nobody's rounding lies above it. */
export const MOST = LIMIT - 40_000;

// ---- One still -----------------------------------------------------------------------------------------------------
/**
 * Plays a shot up to `frame` and gives that frame: RGBA, `size` pixels. Everything before it is played and drawn as in the
 * film, so the same print gives the same picture again; only single sparks and chips may fly elsewhere. A shot with `players` is a shared world; `eye` names the player whose
 * window is taken. `fine` is how many times as large it is drawn before it is made smaller, which gives clean edges. The film rig
 * writes takes only as files, so this one goes into a folder of its own and is gone afterwards.
 */
export async function still(print, name, raw, { frame, look, eye, size, folder, fine = 1, say = () => undefined }) {
  // The game never draws more than 1920x1080 by itself, so a finer picture has to ask for it.
  const wide = fine > 1 ? { quality: { maxWidth: Math.max(...size) * fine, maxHeight: Math.min(...size) * fine } } : {};
  const shot = readShot(name, { frames: frame + 1, ...raw, ...wide, ...(raw.players ? {} : { styles: [look] }) }), here = await mkdtemp(join(folder, `${name}-`)), take = join(here, "take"), large = size.map((v) => v * fine);
  try {
    await (raw.players ? recordTogether : recordShot)(print, name, shot, { folder: take, size: large, only: [eye ?? look], from: frame, to: frame + 1, say });
    const reader = new FrameReader({ file: join(take, `${eye ?? look}.mov`), size: large, fps: FPS }), pixels = await reader.next();
    if (!pixels) throw new Error(`${name}: the take has no picture`);
    // The reader hands out the same memory again and again.
    const mine = fine > 1 ? smaller(pixels, size, fine) : Buffer.from(pixels);
    await reader.close();
    return mine;
  } finally { await rm(here, { recursive: true, force: true }); }
}

/** Makes a picture `fine` times smaller. Every new pixel is the mean light of the ones it covers. */
function smaller(from, [w, h], fine) {
  const out = Buffer.alloc(w * h * 4, 255), row = w * fine * 4, n = fine * fine;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) {
    let light = 0;
    for (let v = 0; v < fine; v++) for (let u = 0; u < fine; u++) light += LINEAR[from[(y * fine + v) * row + (x * fine + u) * 4 + c]];
    out[(y * w + x) * 4 + c] = toByte(light / n);
  }
  return out;
}

// ---- The file ------------------------------------------------------------------------------------------------------
const paeth = (a, b, c) => { const x = Math.abs(b - c), y = Math.abs(a - c), z = Math.abs(a + b - 2 * c); return x <= y && x <= z ? a : y <= z ? b : c; };
const GUESS = [() => 0, (a) => a, (a, b) => b, (a, b) => (a + b) >> 1, paeth];
/** About the bits that a difference of 0 to 255 takes in the file: nothing is cheapest by far. */
const BITS = Float32Array.from({ length: 256 }, (_, v) => (v ? 2 + Math.log2(v < 128 ? v : 256 - v) : 0));

/** How restless a picture is around each pixel: the largest difference of light within two pixels. */
function unrest(pixels, [w, h]) {
  const light = new Uint8Array(w * h), low = new Uint8Array(w * h), high = new Uint8Array(w * h), out = new Uint8Array(w * h);
  for (let i = 0; i < light.length; i++) light[i] = (pixels[i * 3] * 77 + pixels[i * 3 + 1] * 150 + pixels[i * 3 + 2] * 29) >> 8;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 255, b = 0;
    for (let u = Math.max(0, x - 2); u <= Math.min(w - 1, x + 2); u++) { const v = light[y * w + u]; if (v < a) a = v; if (v > b) b = v; }
    low[y * w + x] = a; high[y * w + x] = b;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let a = 255, b = 0;
    for (let v = Math.max(0, y - 2); v <= Math.min(h - 1, y + 2); v++) { const i = v * w + x; if (low[i] < a) a = low[i]; if (high[i] > b) b = high[i]; }
    out[y * w + x] = b - a;
  }
  return out;
}

/**
 * An RGB picture as PNG. `slack` says for each pixel how far each of its colours may lie beside the true one. A PNG stores by how
 * much a pixel differs from what its neighbours let one guess; with some slack these differences fall on few values, which pack
 * much better. It stays a picture in full colour, without a palette and without dither, and where the slack is 0 not a bit is lost.
 */
function png(pixels, slack, [w, h]) {
  const row = w * 3, raw = Buffer.alloc((row + 1) * h), kept = Buffer.alloc(row * h), tries = GUESS.map(() => ({ rest: Buffer.alloc(row), kept: Buffer.alloc(row), cost: 0 }));
  for (let y = 0; y < h; y++) {
    const at = y * row;
    for (let k = 0; k < GUESS.length; k++) {
      const { rest: rests, kept: mine } = tries[k], guess = GUESS[k];
      let cost = 0;
      for (let i = 0; i < row; i++) {
        const from = guess(i >= 3 ? mine[i - 3] : 0, y ? kept[at - row + i] : 0, i >= 3 && y ? kept[at - row + i - 3] : 0), want = pixels[at + i], free = slack[y * w + ((i / 3) | 0)], step = 2 * free + 1;
        let is = free ? from + Math.round((want - from) / step) * step : want;
        if (is < 0 || is > 255) is = want;
        const rest = (is - from) & 255;
        mine[i] = is; rests[i] = rest;
        cost += BITS[rest];
      }
      tries[k].cost = cost;
    }
    const best = tries.reduce((a, t, k) => (t.cost < tries[a].cost ? k : a), 0);
    raw[y * (row + 1)] = best; tries[best].rest.copy(raw, y * (row + 1) + 1); tries[best].kept.copy(kept, at);
  }
  const chunk = (type, body) => { const out = Buffer.alloc(12 + body.length); out.writeUInt32BE(body.length, 0); out.write(type, 4, "latin1"); body.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length); return out; };
  const head = Buffer.alloc(13), body = [0, 1].map((strategy) => deflateSync(raw, { level: 9, memLevel: 9, strategy })).reduce((a, b) => (b.length < a.length ? b : a));
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  return { file: Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", body), chunk("IEND", Buffer.alloc(0))]), kept };
}

/** Below this unrest a place counts as calm: skies, water in the distance, plain walls. A step of one is seen there. */
const CALM = 10, FAR = 16;
/**
 * Packs a picture, RGB or RGBA, below `most` bytes and moves its colours as little as that takes: calm places keep every bit, so
 * no bands can come up in a sky, and `far` levels are the most by which a colour in bark, stone or leaves lies beside the true
 * one. `strict` holds 1 for every pixel that must keep every bit wherever it lies, as the squares of the Pixel look in a cut.
 */
function packHere(from, [w, h], { most = MOST, strict } = {}) {
  const n = from.length / (w * h), pixels = Buffer.alloc(w * h * 3), slack = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { pixels[i * 3] = from[i * n]; pixels[i * 3 + 1] = from[i * n + 1]; pixels[i * 3 + 2] = from[i * n + 2]; }
  const wild = unrest(pixels, [w, h]), at = (far) => { for (let i = 0; i < slack.length; i++) slack[i] = strict?.[i] || wild[i] < CALM ? 0 : Math.min(far, Math.round((far * wild[i]) / 40)); return png(pixels, slack, [w, h]); };
  let made = at(0), far = 0;
  if (made.file.length > most) {
    // The least slack that is enough, found by halves: every try takes some seconds.
    let low = 0, high = FAR + 1;
    while (high - low > 1) { const mid = (low + high) >> 1, tried = at(mid); if (tried.file.length > most) low = mid; else { high = mid; made = tried; } }
    if (high > FAR) throw new Error(`This picture does not go below ${most} bytes without being harmed`);
    far = high;
  }
  let off = 0;
  for (let i = 0; i < pixels.length; i++) off += (made.kept[i] - pixels[i]) ** 2;
  return { file: made.file, far, psnr: off ? 10 * Math.log10((255 * 255 * pixels.length) / off) : Infinity };
}

/** The same on a thread of its own: it takes a while, and the browsers of the other lane must not wait for it. */
export const pack = (pixels, size, options) => new Promise((done, fail) => {
  const worker = new Worker(new URL(import.meta.url), { workerData: { pixels, size, options, packing: true } });
  worker.once("message", ({ file, ...rest }) => done({ ...rest, file: Buffer.from(file) })); worker.once("error", fail);
});
if (!isMainThread && workerData?.packing) parentPort.postMessage(packHere(workerData.pixels, workerData.size, workerData.options));

// ---- A look at a finished file -------------------------------------------------------------------------------------
/** What a PNG says about itself: { width, height, alpha, bytes }, or null when it is none. */
export async function lookAt(file) {
  const data = await readFile(file).catch(() => null);
  if (!data || data.length < 33 || data.readUInt32BE(0) !== 0x89504e47 || data.toString("latin1", 12, 16) !== "IHDR" || data.toString("latin1", data.length - 8, data.length - 4) !== "IEND") return null;
  return { width: data.readUInt32BE(16), height: data.readUInt32BE(20), alpha: data[25] === 4 || data[25] === 6, bytes: data.length };
}
/** What the store would refuse in a file, in words. `size` is the size it should have, or null when only its direction is known. */
export async function faults(file, size, way) {
  const seen = await lookAt(file), bad = [];
  if (!seen) return ["is missing or not a whole PNG"];
  const { width, height, bytes, alpha } = seen;
  if (size && (width !== size[0] || height !== size[1])) bad.push(`is ${width}x${height} instead of ${size.join("x")}`);
  if (way && way !== (width > height ? "landscape" : "portrait")) bad.push(`is not ${way}`);
  if (bytes > LIMIT) bad.push(`weighs ${(bytes / 1024).toFixed(0)} KiB, the store takes ${LIMIT / 1024}`);
  if (alpha) bad.push("has transparent pixels");
  return bad;
}

// ---- Working them off ----------------------------------------------------------------------------------------------
/** Works off `jobs` on two lanes, no more: every lane is a browser with a whole world in it. A shared world takes a lane for longer, so it goes first. */
export async function lanes(jobs, work, count = 2) {
  const rest = [...jobs].sort((a, b) => !!b.shot.players - !!a.shot.players);
  await Promise.all(Array.from({ length: count }, async () => { for (let job; (job = rest.shift());) await work(job); }));
}
/** On a machine that is very busy a browser sometimes does not come up in time. Such a picture gets a second chance. */
export const patient = async (job, name, say) => { try { return await job(); } catch (error) { say(`${name}: once more, because: ${error.message.split("\n")[0]}`); return job(); } };
