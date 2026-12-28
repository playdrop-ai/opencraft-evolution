/** Raw RGBA as a PNG file, for stills. */
import { crc32, deflateSync } from "node:zlib";

export function writePng(rgba, [width, height]) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0, i = 0, j = 0; y < height; y++) { raw[j++] = 0; for (let x = 0; x < width; x++, i += 4) { raw[j++] = rgba[i]; raw[j++] = rgba[i + 1]; raw[j++] = rgba[i + 2]; } }
  const chunk = (type, body) => {
    const out = Buffer.alloc(12 + body.length);
    out.writeUInt32BE(body.length, 0); out.write(type, 4, "latin1"); body.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw, { level: 3 })), chunk("IEND", Buffer.alloc(0))]);
}
