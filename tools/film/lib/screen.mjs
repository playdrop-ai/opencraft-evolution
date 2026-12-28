/** Frames with the interface on: Chrome puts picture and interface together, and its PNG is unpacked here bit for bit. */
import { inflateSync } from "node:zlib";

/** Raw RGBA of an 8-bit RGB or RGBA PNG without interlace, which is what Chrome writes. */
export function readPng(png) {
  let at = 8, width = 0, height = 0, channels = 0;
  const parts = [];
  while (at < png.length) {
    const length = png.readUInt32BE(at), type = png.toString("latin1", at + 4, at + 8), body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = { 2: 3, 6: 4 }[body[9]];
      if (body[8] !== 8 || !channels || body[12]) throw new Error("Only 8-bit RGB and RGBA pictures without interlace");
    } else if (type === "IDAT") parts.push(body);
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(parts)), row = width * channels, out = Buffer.alloc(width * height * 4, 255), line = Buffer.alloc(row), above = Buffer.alloc(row);
  for (let y = 0, from = 0; y < height; y++) {
    const filter = raw[from++];
    for (let i = 0; i < row; i++) {
      const left = i >= channels ? line[i - channels] : 0, up = above[i], corner = i >= channels ? above[i - channels] : 0;
      let add = 0;
      if (filter === 1) add = left; else if (filter === 2) add = up; else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) { const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner); add = a <= b && a <= c ? left : b <= c ? up : corner; }
      line[i] = (raw[from + i] + add) & 255;
    }
    from += row;
    if (channels === 4) line.copy(out, y * row); else for (let x = 0, i = y * width * 4, j = 0; x < width; x++, i += 4, j += 3) { out[i] = line[j]; out[i + 1] = line[j + 1]; out[i + 2] = line[j + 2]; }
    line.copy(above);
  }
  return { width, height, data: out };
}

/** Raw RGBA as a PNG file, for stills. */
export { writePng } from "./png.mjs";

const lines = new WeakMap();
/**
 * One frame of the page with the interface over the picture of one style. Chrome is asked directly and packs its PNG in a
 * hurry: that takes an eighth of a second, a quarter of what the usual screenshot needs, and loses nothing either.
 */
export async function screenFrame(page, style, [w, h]) {
  await page.evaluate((key) => window.__stage.plate(key), style);
  if (!lines.has(page)) lines.set(page, await page.context().newCDPSession(page));
  // On a dense screen, such as a phone's, only this scale gives every pixel once.
  const view = page.viewportSize(), clip = { x: 0, y: 0, ...view, scale: w / view.width };
  const { width, height, data } = readPng(Buffer.from((await lines.get(page).send("Page.captureScreenshot", { format: "png", optimizeForSpeed: true, clip })).data, "base64"));
  if (width !== w || height !== h) throw new Error(`The page is ${width}x${height} instead of ${w}x${h}`);
  return data;
}
/** The depth of the same frame. It has no interface. */
screenFrame.depth = async (page) => Buffer.from(await page.evaluate(async () => { const raw = await window.__stage.picture("depth"); let text = ""; for (let i = 0; i < raw.length; i += 32768) text += String.fromCharCode(...raw.subarray(i, i + 32768)); return btoa(text); }), "base64");
