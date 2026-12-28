/**
 * Unpacks the vertices and triangles of a body file, which meshoptimizer has packed (`EXT_meshopt_compression`, attributes of
 * version 0 and triangles of version 1: what `tools/people` writes). Plain code instead of the WebAssembly that comes with three,
 * because a page may forbid WebAssembly, and then nobody would have a body. Written after the reference decoder by Jasper
 * St. Pierre in meshoptimizer, see docs/CREDITS.md.
 */

/** Folded numbers: 0, 1, 2, 3 stand for 0, -1, 1, -2. */
const unfold = (v: number): number => (v >>> 1) ^ -(v & 1);

/** `count` vertices of `stride` bytes. Every byte of a vertex is written as its difference to the vertex before, in blocks, all first bytes before all second ones. */
export function unpackVertices(count: number, stride: number, from: Uint8Array): Uint8Array {
  if (from[0] !== 0xa0) throw new Error(`vertices packed in another way: ${from[0]}`);
  const out = new Uint8Array(count * stride), most = Math.min((8192 / stride) & ~15, 256), last = from.slice(from.length - stride);
  let at = 1;
  for (let first = 0; first < count; first += most) {
    const n = Math.min(count - first, most), groups = (n + 15) >> 4;
    for (let byte = 0; byte < stride; byte++) {
      const heads = at; let value = last[byte]; at += (groups + 3) >> 2;
      for (let g = 0; g < groups; g++) {
        // Sixteen differences in 0, 2, 4 or 8 bits each. The largest number of two or four bits means that a whole byte follows.
        const bits = [0, 2, 4, 8][(from[heads + (g >> 2)] >> ((g & 3) << 1)) & 3], base = at, full = (1 << bits) - 1, end = Math.min(16, n - (g << 4));
        at += bits << 1;
        for (let i = 0; i < 16; i++) {
          let d = 0;
          if (bits === 8) d = from[base + i];
          else if (bits) { d = (from[base + ((i * bits) >> 3)] >> (8 - bits - ((i * bits) & 7))) & full; if (d === full) d = from[at++]; }
          if (i < end) out[(first + (g << 4) + i) * stride + byte] = value = (value + unfold(d)) & 255;
        }
      }
      last[byte] = value;
    }
  }
  if (at !== from.length - Math.max(stride, 32)) throw new Error("packed vertices end too early or too late");
  return out;
}

/** Numbers that were packed as a power of two and 24 bits: turned back into floats, in place. */
export function unpackFloats(bytes: Uint8Array): void {
  const packed = new Int32Array(bytes.buffer), floats = new Float32Array(bytes.buffer);
  for (let i = 0; i < packed.length; i++) { const v = packed[i]; floats[i] = 2 ** (v >> 24) * ((v << 8) >> 8); }
}

/** `count` corners of triangles, `size` bytes each. A triangle names an edge that was there a moment ago and a corner that was too, or the next new one. */
export function unpackTriangles(count: number, size: number, from: Uint8Array): Uint8Array {
  if (from[0] !== 0xe1) throw new Error(`triangles packed in another way: ${from[0]}`);
  const out = size === 2 ? new Uint16Array(count) : new Uint32Array(count), edges = new Uint32Array(32), corners = new Uint32Array(16), pairs = from.length - 16;
  let code = 1, data = 1 + count / 3, next = 0, last = 0, edge = 0, corner = 0;
  const number = (): number => { let n = 0; for (let shift = 0; ; shift += 7) { const b = from[data++]; n |= (b & 127) << shift; if (b < 128) return n; } };
  const keep = (v: number): number => { corners[corner] = v; corner = (corner + 1) & 15; return v; };
  const keepEdge = (a: number, b: number): void => { edges[edge << 1] = a; edges[(edge << 1) + 1] = b; edge = (edge + 1) & 15; };
  const recent = (back: number): number => corners[(corner - 1 - back) & 15];
  const jump = (): number => (last += unfold(number()));
  for (let i = 0; i < count; i += 3) {
    const both = from[code++], e = both >> 4, c = both & 15; let x: number, y: number, z: number;
    if (e < 15) {
      const k = ((edge - 1 - e) & 15) << 1; x = edges[k]; y = edges[k + 1];
      z = c === 0 ? keep(next++) : c < 13 ? recent(c) : keep(c === 13 ? --last : c === 14 ? ++last : jump());
      keepEdge(z, y); keepEdge(x, z);
    } else {
      const seldom = c >= 14, pair = seldom ? from[data++] : from[pairs + c], p = pair >> 4, q = pair & 15;
      if (seldom && pair === 0) next = 0;
      x = c === 15 ? jump() : next++;
      // Where a new corner and one of before meet, both are looked up before any of the three is kept.
      y = p === 0 ? next++ : seldom && p === 15 ? jump() : recent(p - 1);
      z = q === 0 ? next++ : seldom && q === 15 ? jump() : recent(q - 1);
      keep(x); if (p === 0 || (seldom && p === 15)) keep(y); if (q === 0 || (seldom && q === 15)) keep(z);
      keepEdge(y, x); keepEdge(z, y); keepEdge(x, z);
    }
    out[i] = x; out[i + 1] = y; out[i + 2] = z;
  }
  return new Uint8Array(out.buffer);
}
