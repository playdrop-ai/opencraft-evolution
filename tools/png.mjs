/**
 * Packs an 8 bit PNG as tightly as zlib allows, without changing a pixel. Chrome writes its pictures for speed, which makes
 * them about half again as large. A picture without transparent pixels loses its alpha channel.
 *
 *   node tools/png.mjs <file.png> ...     repacks files in place, when that makes them smaller
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { crc32, deflateSync, inflateSync } from "node:zlib";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** The PNG prediction from the left, upper and upper left neighbor. */
const paeth = (a, b, c) => {
  const x = Math.abs(b - c), y = Math.abs(a - c), z = Math.abs(a + b - 2 * c);
  return x <= y && x <= z ? a : y <= z ? b : c;
};
const predict = [() => 0, (a) => a, (a, b) => b, (a, b) => (a + b) >> 1, paeth];

/** Reads an RGB or RGBA picture with 8 bits a channel. */
export function decode(png) {
  if (!png.subarray(0, 8).equals(SIGNATURE)) throw new Error("Not a PNG");
  let head, at = 8;
  const parts = [];
  while (at < png.length) {
    const size = png.readUInt32BE(at), type = png.toString("latin1", at + 4, at + 8), data = png.subarray(at + 8, at + 8 + size);
    if (type === "IHDR") head = data;
    if (type === "IDAT") parts.push(data);
    at += size + 12;
  }
  const width = head.readUInt32BE(0), height = head.readUInt32BE(4), channels = { 2: 3, 6: 4 }[head[9]];
  if (head[8] !== 8 || !channels || head[12]) throw new Error("Only plain RGB and RGBA pictures with 8 bits a channel");
  const raw = inflateSync(Buffer.concat(parts)), row = width * channels, pixels = Buffer.alloc(row * height);
  for (let y = 0; y < height; y++) {
    const from = predict[raw[y * (row + 1)]];
    for (let x = 0, i = y * row; x < row; x++, i++) {
      const left = x >= channels ? pixels[i - channels] : 0, up = y ? pixels[i - row] : 0;
      pixels[i] = raw[y * (row + 1) + 1 + x] + from(left, up, x >= channels && y ? pixels[i - row - channels] : 0);
    }
  }
  return { width, height, channels, pixels };
}

function chunk(type, data) {
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** The same picture in fewer bytes, or the one given if it was already smaller. */
export function repack(png) {
  let { width, height, channels, pixels } = decode(png);
  if (channels === 4) {
    let opaque = true;
    for (let i = 3; opaque && i < pixels.length; i += 4) opaque = pixels[i] === 255;
    if (opaque) {
      const rgb = Buffer.alloc(width * height * 3);
      for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) pixels.copy(rgb, j, i, i + 3);
      [channels, pixels] = [3, rgb];
    }
  }
  const row = width * channels, out = Buffer.alloc((row + 1) * height), tries = predict.map(() => Buffer.alloc(row));
  for (let y = 0; y < height; y++) {
    // Each line takes the prediction that leaves the smallest rests, which is what zlib packs best.
    let best = 0, least = Infinity;
    for (let k = 0; k < predict.length; k++) {
      let sum = 0;
      for (let x = 0, i = y * row; x < row; x++, i++) {
        const left = x >= channels ? pixels[i - channels] : 0, up = y ? pixels[i - row] : 0;
        const rest = (pixels[i] - predict[k](left, up, x >= channels && y ? pixels[i - row - channels] : 0)) & 255;
        tries[k][x] = rest;
        sum += rest < 128 ? rest : 256 - rest;
      }
      if (sum < least) [best, least] = [k, sum];
    }
    out[y * (row + 1)] = best;
    tries[best].copy(out, y * (row + 1) + 1);
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  head[9] = channels === 4 ? 6 : 2;
  const small = Buffer.concat([SIGNATURE, chunk("IHDR", head), chunk("IDAT", deflateSync(out, { level: 9, memLevel: 9 })), chunk("IEND", Buffer.alloc(0))]);
  return small.length < png.length ? small : png;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const file of process.argv.slice(2)) {
    const before = readFileSync(file), after = repack(before);
    if (after !== before) writeFileSync(file, after);
    console.log(`${file}  ${(before.length / 1024).toFixed(0)} to ${(after.length / 1024).toFixed(0)} KiB`);
  }
}
