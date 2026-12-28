/** Nine pieces to a block: stacked bars of metal, cut stones set close, and a heap of coal pressed square. */
import { draw, each, fill, grain, ink, packed, put, shade, strewn, type Tile } from "./tile";

/** Seam, foot, body, lit edge and glint of every metal, in the colours of its ingots. */
const BRIGHT = {
  iron: ["#7d8187", "#aeb2b7", "#cfd2d5", "#e6e8ea", "#fbfcfc"], copper: ["#7a3f2b", "#a85a3e", "#cb7550", "#e39a74", "#f8cda9"], gold: ["#a06d12", "#cf9a22", "#efc63a", "#fbe26b", "#fff7bd"],
} as const;
const BLACK = ["#0c0c0f", "#17171b", "#232328", "#303037", "#4a4b55"] as const;

/** Three courses of bars, each with a lit edge, a shaded foot and its joint somewhere else. */
const STACK = `
  hhhhhhhhhh=hhhhh
  mmmmmmmmmd=hmmmm
  mmmmmmmmmd=hmmmm
  dddddddddd=ddddd
  ================
  hhhh=hhhhhhhhhhh
  mmmd=hmmmmmmmmmm
  mmmd=hmmmmmmmmmm
  dddd=ddddddddddd
  ================
  hhhhhhhhhhhhh=hh
  mmmmmmmmmmmmd=hm
  mmmmmmmmmmmmd=hm
  mmmmmmmmmmmmd=hm
  ddddddddddddd=dd
  ================`;
export type Bar = keyof typeof BRIGHT;
/** Bars of a metal. A streak of light runs over them, so that they shine without being smooth. */
export function bars(metal: Bar): Tile {
  const [seam, foot, body, edge, glint] = BRIGHT[metal], brushed = grain(701, 4, 0, 0.25), spark = ink(`${glint}^9`);
  return each(draw(STACK, { "=": `${seam}^1`, d: `${foot}^5`, m: `${body}^7`, h: `${edge}^9` }), (x, y, i, out) => {
    if (out.high[i] < 60) return;
    if (out.high[i] > 180 && out.high[i] < 240 && (x + y) % 16 === 11) { put(out, i, spark); return; }
    shade(out, i, 0.965 + brushed[i] * 0.07);
  });
}
/** Stones cut to points, one beside the other: four facets fall away from a small flat top. */
export const gems = (): Tile => {
  const [dark, low, right, left, top, flat] = ["#2f9ca3^2", "#4dbfc4^4", "#74d9d9^6", "#a2edea^7", "#d2faf7^8", "#8ae6e4^9"].map(ink);
  return each(fill("#74d9d9"), (x, y, i, out) => {
    const u = (((x + y) % 8) + 8) % 8, v = (((x - y) % 8) + 8) % 8;
    if (u === 7 && v === 0) { put(out, i, dark); return; }
    put(out, i, Math.abs(u - 3.5) < 1.6 && Math.abs(v - 3.5) < 1.6 ? flat : u < 4 ? (v < 4 ? left : top) : v < 4 ? low : right);
  });
};
/** Lumps of coal, pressed until no gap is left. Their broken faces catch a cold light. */
export function lumps(): Tile {
  const heap = packed(strewn(721, 10, 4.2), 0.7), rough = grain(722, 1, 1, 0.7), tones = BLACK.map((c, k) => ink(`${c}^${[1, 3, 5, 7, 9][k]}`));
  return each(fill(BLACK[1]), (_x, _y, i, out) => {
    const lit = heap.lit[i], k = heap.gap[i] ? 0 : lit > 0.5 ? 4 : lit < -0.5 ? 1 : heap.edge[i] > 2.2 && rough[i] > 0.5 ? 3 : 2;
    put(out, i, tones[k]); if (k) shade(out, i, 0.95 + rough[i] * 0.1);
  });
}
