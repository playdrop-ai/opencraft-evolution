/**
 * Pictures of the generated land, made in plain Node without a browser, to judge a change of src/world/gen by eye.
 *
 *   node tools/landmap.mjs map  <seed> <file.png> [size=2048] [scale=2] [x=0] [z=0]   from above, `scale` blocks to a pixel
 *   node tools/landmap.mjs cut  <seed> <file.png> [z=0] [x=-256] [length=512]          a cut through the land, 3 pixels to a block
 *   node tools/landmap.mjs view <seed> <file.png> [x y|g z yaw pitch] [far=160]        what somebody sees there; without a place, the first view
 *   node tools/landmap.mjs count <seed> [chunks=12]                                    how many blocks of each kind a chunk holds
 *
 * The colours are plain ones of this tool, near to what the blocks are called. They say nothing about any look of the game.
 */
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { pathToFileURL, fileURLToPath } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "esbuild";
import { repack } from "./png.mjs";

const HEIGHT = 128, SEA = 40;
/** Red, green and blue by block. What is missing here shows in pink, so a new block cannot hide. */
const TONES = {
  grass_block: [104, 152, 66], dirt: [126, 92, 62], coarse_dirt: [118, 88, 62], forest_floor: [106, 76, 46], snowy_grass: [226, 234, 238], snow_block: [242, 247, 250], snow_layer: [240, 246, 250], ice: [160, 196, 230],
  sand: [218, 206, 160], red_sand: [196, 108, 48], gravel: [136, 130, 126], clay: [156, 164, 176], farmland: [100, 66, 40], mud: [78, 70, 62],
  stone: [128, 128, 128], cobblestone: [112, 112, 112], mossy_cobblestone: [98, 114, 88], granite: [154, 106, 88], diorite: [186, 186, 188], andesite: [134, 136, 134], limestone: [196, 190, 170], dark_stone: [70, 70, 76],
  sandstone: [212, 198, 148], red_sandstone: [184, 96, 42], obsidian: [28, 22, 40], bedrock: [40, 40, 40],
  oak_log: [104, 82, 50], birch_log: [214, 214, 206], spruce_log: [62, 42, 24], oak_leaves: [58, 110, 34], birch_leaves: [112, 150, 70], spruce_leaves: [48, 82, 54],
  oak_planks: [166, 134, 82], birch_planks: [196, 178, 122], spruce_planks: [116, 86, 50], oak_fence: [160, 128, 78], spruce_fence: [110, 82, 48],
  coal_ore: [44, 44, 44], iron_ore: [206, 162, 132], copper_ore: [196, 118, 82], gold_ore: [246, 218, 82], diamond_ore: [96, 228, 226], umbrite_ore: [150, 70, 210], glow_crystal: [255, 208, 110],
  short_grass: [112, 164, 72], fern: [84, 134, 58], dandelion: [248, 218, 50], poppy: [214, 40, 34], cornflower: [78, 110, 214], red_mushroom: [206, 44, 38], brown_mushroom: [150, 112, 82], sugar_cane: [150, 192, 98], dead_bush: [130, 92, 48],
  cactus: [66, 118, 40], pumpkin: [216, 124, 26], berry_bush: [66, 104, 52], lily_pad: [40, 110, 48], vines: [52, 104, 36],
  stone_bricks: [122, 122, 122], mossy_stone_bricks: [106, 118, 94], thatch: [178, 152, 74], hay_bale: [190, 160, 52], bookshelf: [150, 112, 66], glass_pane: [200, 220, 226], ladder: [150, 116, 70], cobblestone_wall: [110, 110, 110],
  crafting_table: [138, 96, 54], furnace: [104, 104, 104], chest: [160, 112, 44], bed: [180, 40, 40], lantern: [250, 200, 110], campfire: [250, 150, 50], signal_flag: [230, 90, 40], waylamp_dark: [70, 90, 110], brazier: [80, 76, 74],
  white_wool: [234, 236, 236], red_wool: [176, 46, 38], yellow_wool: [244, 198, 40], green_wool: [94, 124, 22], blue_wool: [60, 68, 170], water: [54, 98, 190], lava: [232, 92, 20], glowspring: [70, 220, 200],
};

const work = mkdtempSync(join(tmpdir(), "landmap-")), out = join(work, "world.mjs");
await build({ stdin: { contents: `export * from "./src/world/index.ts"; export { BLOCKS } from "./src/content/blocks.ts";`, resolveDir: fileURLToPath(new URL("..", import.meta.url)), loader: "ts" }, bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
const { Generator, BLOCKS } = await import(pathToFileURL(out));
rmSync(work, { recursive: true });
const tone = BLOCKS.map((b) => TONES[b.key] ?? (b.key.includes("stone") ? TONES[b.key.replace(/_(slab|stairs)$/, "")] ?? TONES[b.key.replace(/_(slab|stairs)$/, "s")] ?? TONES.stone : b.key.includes("slab") || b.key.includes("stairs") ? TONES.oak_planks : [255, 60, 200]));
const id = Object.fromEntries(BLOCKS.map((b) => [b.key, b.id])), thin = BLOCKS.map((b) => ["plant", "ladder", "flat", "crop", "torch"].includes(b.shape));

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc = (b) => { let c = 0xffffffff; for (const v of b) c = crcTable[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function save(file, width, height, rgb) {
  const chunk = (type, data) => { const o = Buffer.alloc(data.length + 12); o.writeUInt32BE(data.length); o.write(type, 4, "latin1"); data.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + data.length)), 8 + data.length); return o; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  const rows = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) Buffer.from(rgb.buffer, y * width * 3, width * 3).copy(rows, y * (width * 3 + 1) + 1);
  writeFileSync(file, repack(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))])));
  console.log(`${file}  ${width} x ${height}`);
}

const [mode, seedText, ...rest] = process.argv.slice(2), seed = Number(seedText), g = new Generator(seed), started = performance.now();
const chunks = new Map();
/** Finished chunks, the last few hundred of them. */
const chunkAt = (cx, cz) => { const k = `${cx},${cz}`; let c = chunks.get(k); if (!c) { if (chunks.size > 900) chunks.delete(chunks.keys().next().value); chunks.set(k, (c = g.chunk(cx, cz))); } return c; };
const cell = (x, y, z) => (y < 0 || y >= HEIGHT ? 0 : chunkAt(x >> 4, z >> 4)[(y << 8) | ((z & 15) << 4) | (x & 15)]);

if (mode === "map") {
  const [size = 2048, scale = 2, mx = 0, mz = 0] = rest.slice(1).map(Number), n = Math.floor(size / scale), rgb = new Uint8Array(n * n * 3), high = new Float32Array(n * n), kinds = new Int32Array(n * n), deep = new Uint8Array(n * n);
  const x0 = mx - size / 2, z0 = mz - size / 2;
  for (let cz = Math.floor(z0 / 16); cz * 16 < z0 + size; cz++) for (let cx = Math.floor(x0 / 16); cx * 16 < x0 + size; cx++) {
    const b = g.chunk(cx, cz);
    for (let z = 0; z < 16; z += scale) for (let x = 0; x < 16; x += scale) {
      const px = (cx * 16 + x - x0) / scale, pz = (cz * 16 + z - z0) / scale;
      if (px < 0 || pz < 0 || px >= n || pz >= n) continue;
      let y = 126; while (y > 0 && (b[(y << 8) | (z << 4) | x] === 0 || (thin[b[(y << 8) | (z << 4) | x] & 1023] && !deep[0] && (b[(y << 8) | (z << 4) | x] & 1023) !== id.lily_pad))) y--;
      const i = pz * n + px; high[i] = y; kinds[i] = b[(y << 8) | (z << 4) | x] & 1023;
      if (kinds[i] === id.water) { let d = 0; while (b[((y - d) << 8) | (z << 4) | x] === id.water) d++; deep[i] = d; }
    }
  }
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const i = z * n + x, [r, gr, b] = tone[kinds[i]], slope = high[i] - high[Math.max(0, z - 1) * n + Math.max(0, x - 1)];
    const lit = deep[i] ? 1.1 - deep[i] * 0.05 : Math.max(0.45, Math.min(1.5, 0.82 + (high[i] - SEA) / 190 + Math.max(-3, Math.min(3, slope)) * 0.09));
    rgb[i * 3] = Math.min(255, r * lit); rgb[i * 3 + 1] = Math.min(255, gr * lit); rgb[i * 3 + 2] = Math.min(255, b * lit);
  }
  const dot = (x, z, c, r) => { const px = Math.round((x - x0) / scale), pz = Math.round((z - z0) / scale); for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (px + a >= 0 && pz + b >= 0 && px + a < n && pz + b < n && Math.max(Math.abs(a), Math.abs(b)) >= r - 1) rgb.set(c, ((pz + b) * n + px + a) * 3); };
  dot(0, 0, [255, 255, 255], 5); for (const w of g.layout.waylamps) dot(w.x, w.z, [255, 40, 40], 5);
  for (const l of g.layout.landmarksIn(x0, z0, size)) dot(l.x, l.z, { house: [255, 160, 0], watch: [255, 255, 0], shrine: [255, 0, 255], hut: [0, 255, 200], camp: [255, 120, 120] }[l.kind], 3);
  save(rest[0], n, n, rgb);
} else if (mode === "cut") {
  const [z = 0, x0 = -256, length = 512] = rest.slice(1).map(Number), s = 3, w = length * s, h = HEIGHT * s, rgb = new Uint8Array(w * h * 3);
  for (let x = 0; x < length; x++) for (let y = 0; y < HEIGHT; y++) {
    const v = cell(x0 + x, y, z) & 1023, c = v ? tone[v] : [176, 208, 240];
    let dark = v === 0 && y < 100 ? 1 : 0; if (dark) for (let k = y + 1; k < HEIGHT; k++) if (cell(x0 + x, k, z)) { dark = 2; break; }
    for (let a = 0; a < s; a++) for (let b = 0; b < s; b++) rgb.set(dark === 2 ? [30, 30, 36] : c, (((HEIGHT - 1 - y) * s + a) * w + x * s + b) * 3);
  }
  save(rest[0], w, h, rgb);
} else if (mode === "view") {
  const [px, up, pz, yaw, pitch, reach] = rest.slice(1).map(Number), { spawn, look } = g.layout, first = px === undefined || Number.isNaN(px);
  // A height that is no number, such as "g", stands on the ground there.
  let py = up; if (!first && Number.isNaN(up)) { py = 126; while (thin[cell(px, py - 1, pz) & 1023] || BLOCKS[cell(px, py - 1, pz) & 1023].family === "leaf" || !cell(px, py - 1, pz)) py--; py += 1.62; }
  const ex = first ? spawn.x : px + 0.5, ey = first ? spawn.y + 1.62 : py, ez = first ? spawn.z : pz + 0.5, far = reach || 160, W = 960, H = 540, rgb = new Uint8Array(W * H * 3);
  const lx = first ? look.x : -Math.sin((yaw * Math.PI) / 180), lz = first ? look.z : -Math.cos((yaw * Math.PI) / 180), tilt = first ? -0.06 : ((pitch ?? 0) * Math.PI) / 180, cp = Math.cos(tilt), sp = Math.sin(tilt), tan = Math.tan((70 / 2) * (Math.PI / 180));
  const LIT = [0.78, 0.78, 1, 0.5, 0.66, 0.66];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const u = ((i + 0.5) / W * 2 - 1) * tan * (W / H), v = (1 - (j + 0.5) / H * 2) * tan, dx = lx * (cp - sp * v) - lz * u, dy = sp + cp * v, dz = lz * (cp - sp * v) + lx * u;
    let x = Math.floor(ex), y = Math.floor(ey), z = Math.floor(ez), t = 0, face = 0, mist = 0, c = null;
    const ix = Math.abs(1 / dx), iy = Math.abs(1 / dy), iz = Math.abs(1 / dz);
    let tx = (dx > 0 ? x + 1 - ex : ex - x) * ix, ty = (dy > 0 ? y + 1 - ey : ey - y) * iy, tz = (dz > 0 ? z + 1 - ez : ez - z) * iz;
    for (;;) {
      if (tx < ty && tx < tz) { t = tx; tx += ix; x += dx > 0 ? 1 : -1; face = dx > 0 ? 1 : 0; } else if (ty < tz) { t = ty; ty += iy; y += dy > 0 ? 1 : -1; face = dy > 0 ? 3 : 2; } else { t = tz; tz += iz; z += dz > 0 ? 1 : -1; face = dz > 0 ? 5 : 4; }
      if (t > far || (y >= HEIGHT && dy > 0) || y < 0) break;
      const s = cell(x, y, z) & 1023;
      if (!s) continue;
      if (BLOCKS[s].shape === "layer" || BLOCKS[s].shape === "flat") { const h = ey + dy * t - y; if (face !== 2 && h > 0.13) continue; }
      if (thin[s] && s !== id.lily_pad) {
        // Two crossed cards, cut in stripes, are enough to see where something grows.
        const hx = ex + dx * t - x, hz = ez + dz * t - z, a = (hz - hx) / (dx - dz), b = (1 - hx - hz) / (dx + dz), k = Math.min(a > 1e-6 ? a : 9, b > 1e-6 ? b : 9), qx = hx + dx * k, qy = ey + dy * (t + k) - y, high = BLOCKS[s].key === "sugar_cane" || BLOCKS[s].shape === "ladder" ? 1 : 0.7;
        if (k > 2 || qx < 0.1 || qx > 0.9 || qy < 0 || qy > high || (Math.floor(qx * 16) + (Math.floor(qy * 5) & 1)) % 3 === 0) continue;
        c = tone[s].map((n) => n * 0.95); break;
      }
      const fx = ex + dx * t, fy = ey + dy * t, fz = ez + dz * t, a = Math.floor((face < 2 ? fz : fx) * 16), b = Math.floor((face === 2 || face === 3 ? fz : fy) * 16);
      if (BLOCKS[s].family === "leaf" && t < 40 && ((a * 7 + b * 13 + (a >> 2) * 5) & 7) === 0) continue;
      const grain = 0.94 + (((a * 73856093) ^ (b * 19349663)) & 7) / 64;
      let base = tone[s];
      if ((s === id.grass_block || s === id.snowy_grass) && face !== 2) base = fy - Math.floor(fy) > 0.8 ? tone[s] : tone[id.dirt];
      // Corner shade from the three cells beside the face would cost more than it tells; one step under an overhang does.
      let open = 1; for (let k = 1; k < 24 && open === 1; k++) if (cell(x + (face === 0 ? 1 : face === 1 ? -1 : 0), y + k + (face === 2 ? 0 : 0), z + (face === 4 ? 1 : face === 5 ? -1 : 0)) & 1023 && !thin[cell(x + (face === 0 ? 1 : face === 1 ? -1 : 0), y + k, z + (face === 4 ? 1 : face === 5 ? -1 : 0)) & 1023]) open = 0.62;
      c = base.map((n) => n * LIT[face] * grain * open); break;
    }
    const sky = [150 + 40 * (1 - Math.max(0, dy)), 190 + 24 * (1 - Math.max(0, dy)), 240]; mist = c ? Math.min(1, (t / far) ** 2 * 0.8) : 1;
    rgb.set(sky.map((n, k) => Math.min(255, c ? c[k] * (1 - mist) + n * mist : n)), (j * W + i) * 3);
  }
  save(rest[0], W, H, rgb);
} else if (mode === "count") {
  const n = Number(rest[0] ?? 12), sum = new Float64Array(BLOCKS.length);
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) for (const s of g.chunk(cx * 7 - n * 3, cz * 7 - n * 3)) sum[s & 1023]++;
  for (const b of BLOCKS) if (sum[b.id]) console.log(b.key.padEnd(22), (sum[b.id] / n / n).toFixed(2));
} else throw new Error("map, cut, view or count");
console.log(`${((performance.now() - started) / 1000).toFixed(1)} s`);
