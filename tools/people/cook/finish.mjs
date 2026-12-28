/** The last steps of every body, whatever it was made from: a far version, soft shade, small numbers. */
import { MeshoptEncoder } from "/meshoptimizer/meshopt_encoder.js";
import { MeshoptSimplifier } from "/meshoptimizer/meshopt_simplifier.js";
import { openness, weigh } from "./shape.mjs";

/** Share of open sky below which a place is inside something. */
const SHUT = 0.14;
/** Few triangles for far away, out of the same corners. */
export function coarse(m, tris) { return [...MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(m.index), new Float32Array(m.spot), 3, Float32Array.from(m.at), 2, [0.3, 0.3], null, tris * 3, 1, ["Permissive", "Prune"])[0]]; }
/** Soft shade, rounded numbers, an order the card likes. */
export function finish(m, far, slot) {
  const count = m.at.length / 2, spot = new Float32Array(m.spot), look = new Float32Array(m.look), every = new Uint32Array(m.index);
  const sky = openness(spot, look, every);
  // The lining of a sleeve and the like: nobody sees it, but where joints bend it would poke through the cloth as black patches.
  const seen = (list) => { const out = []; for (let i = 0; i < list.length; i += 3) if (Math.max(sky[list[i]], sky[list[i + 1]], sky[list[i + 2]]) > SHUT) out.push(list[i], list[i + 1], list[i + 2]); return out; };
  const index = Uint32Array.from(seen(every)), kept = new Set(index); far = seen(far);
  far = far.filter((_, i) => [0, 1, 2].every((k) => kept.has(far[i - (i % 3) + k])));
  console.log(`  ${(every.length - index.length) / 3} of ${every.length / 3} triangles lie hidden`);
  const [remap, used] = MeshoptEncoder.reorderMesh(index, true, true), move = (a, size, Type, f = (x) => x) => { const o = new Type(used * size); for (let i = 0; i < count; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < size; k++) o[remap[i] * size + k] = f(a[i * size + k]); return o; };
  const farIndex = Uint32Array.from(far, (i) => remap[i]);
  const four = new Float32Array(count * 4), si = new Uint8Array(count * 4), sw = new Uint8Array(count * 4);
  for (let i = 0; i < count; i++) { for (let k = 0; k < 3; k++) four[i * 4 + k] = m.tone[i * 3 + k]; four[i * 4 + 3] = sky[i]; weigh(m.skin[i].map(([b, w]) => [slot.get(b), w])).forEach(([b, w], k) => { si[i * 4 + k] = w ? b : 0; sw[i * 4 + k] = w; }); }
  const wraps = m.at.some((x) => x < 0 || x > 1);
  return { near: index, far: farIndex, attributes: {
    POSITION: { data: move(spot, 3, Float32Array), size: 3, type: "f32", bits: 14 },
    NORMAL: { data: move(look, 3, Int8Array, (x) => Math.round(Math.max(-1, Math.min(1, x)) * 127)), size: 3, type: "i8", normalized: true },
    TEXCOORD_0: wraps ? { data: move(m.at, 2, Float32Array), size: 2, type: "f32", bits: 12 } : { data: move(m.at, 2, Uint16Array, (x) => Math.round(x * 65535)), size: 2, type: "u16", normalized: true },
    COLOR_0: { data: move(four, 4, Uint8Array, (x) => Math.round(Math.sqrt(Math.max(0, Math.min(1, x))) * 255)), size: 4, type: "u8", normalized: true },
    JOINTS_0: { data: move(si, 4, Uint8Array), size: 4, type: "u8" }, WEIGHTS_0: { data: move(sw, 4, Uint8Array), size: 4, type: "u8", normalized: true },
  } };
}
