/**
 * Toon: pours that have no marks of their own. In the land they live from light, pools of tone, waves and glass; on a
 * picture of 40 pixels nothing of that is left, so here a few flat shapes say what the block is.
 */
import { blob, Canvas, cut, oval, slab, stroke, type Shape } from "../styles/toon-shapes";

type Laid = readonly [Shape, string];
const glints = (color: string, wide = 1): Laid[] => [[cut([[1, 9.6], [9.6, 1], [9.6 + 2.6 * wide, 1], [1, 9.6 + 2.6 * wide]]), color], [cut([[6.4, 15], [15, 6.4], [15, 7.6], [7.6, 15]]), color]];
const crest = (x: number, y: number, long: number, color: string, wide = 0.55): Laid => [stroke(x, y, x + long, y, wide, 0.8), color];
const heap = (x: number, y: number, r: number, color: string): Laid => [oval(x, y, r, r * 0.72, 0.2), color];
/** What lies on the ground colour of a pour. */
const QUIET: Readonly<Record<string, () => { ground: string; laid: readonly Laid[] }>> = {
  snow: () => ({ ground: "#e4eef6", laid: [heap(4, 4.4, 2.8, "#f6fafd"), heap(11.6, 10.6, 3.2, "#f6fafd"), crest(8.6, 4.6, 5, "#cddcea", 0.4), crest(1.6, 11.6, 5, "#cddcea", 0.4), [oval(13.4, 3, 0.5, 0.5), "#ffffff"], [oval(6.8, 14, 0.5, 0.5), "#ffffff"]] }),
  ice: () => ({ ground: "#a9d3f1", laid: [...glints("#d3eafc"), [stroke(9, 5, 13.4, 9.4, 0.22, 0.4), "#6d9ecb"], [stroke(10.8, 7.2, 14.4, 6.4, 0.18), "#6d9ecb"]] }),
  clay: () => ({ ground: "#9aa3b0", laid: [heap(5, 5, 3.2, "#adb6c3"), heap(11.8, 11.4, 3, "#adb6c3"), crest(8.6, 5.4, 5.2, "#7d8798", 0.4), crest(2, 12.2, 5, "#7d8798", 0.4)] }),
  mud: () => ({ ground: "#604c40", laid: [heap(5, 5.2, 3.4, "#4a3a32"), heap(11.8, 11.6, 3.2, "#4a3a32"), [stroke(3, 4, 6.6, 3.6, 0.42, -0.3), "#8f7765"], [stroke(10, 10.4, 13.4, 10.2, 0.42, -0.3), "#8f7765"], [oval(11.6, 3.4, 0.7, 0.6), "#745c4c"], [oval(3.4, 12.8, 0.7, 0.6), "#745c4c"]] }),
  water: () => ({ ground: "#3585cb", laid: [crest(1.4, 3.6, 6, "#74bce8"), crest(8.6, 6.4, 6, "#74bce8"), crest(2, 10.4, 6.4, "#74bce8"), crest(8.8, 13.4, 5.4, "#74bce8"), crest(9, 2.4, 4, "#1f64a8", 0.4), crest(3.4, 7, 4, "#1f64a8", 0.4), crest(10, 10, 3.6, "#1f64a8", 0.4)] }),
  lava: () => ({ ground: "#f5832a*9", laid: [
    [blob([[1, 1], [6, 0.8], [7.4, 3], [4.6, 5.4], [1.4, 4.4]]), "#a83213*6"], [blob([[10, 2.4], [14.6, 1.6], [15.2, 6], [12.4, 7.6], [9.6, 5.4]]), "#a83213*6"], [blob([[2, 8.8], [6.6, 8.4], [8, 11.4], [5.6, 14.6], [1.6, 13]]), "#a83213*6"], [blob([[10.6, 10.6], [14.6, 10.2], [15.2, 14], [12, 15.2], [9.6, 13.4]]), "#a83213*6"],
    [stroke(7.6, 7, 9.6, 8.6, 0.8, 0.3, 0.6, 0.6), "#ffd667*9"], [stroke(8, 1.2, 8.6, 3.6, 0.6, 0.2, 0.5, 0.5), "#ffd667*9"], [stroke(1, 6.8, 3.6, 7, 0.5, 0.2, 0.5, 0.5), "#ffd667*9"], [oval(8.8, 14.6, 0.7, 0.6), "#ffd667*9"]] }),
  glowspring: () => ({ ground: "#5fe0be*8", laid: [crest(1.4, 3.4, 6, "#c9ffe3*9"), crest(8.4, 7, 6.2, "#c9ffe3*9"), crest(1.8, 11, 6, "#c9ffe3*9"), crest(9.4, 13.6, 5, "#2fb39f*7", 0.45), crest(9, 2.8, 4.4, "#2fb39f*7", 0.45), [oval(4.6, 6.8, 0.8, 0.8), "#f2fff8*9"], [oval(12.4, 10.2, 0.6, 0.6), "#f2fff8*9"], [oval(6.6, 14, 0.6, 0.6), "#f2fff8*9"]] }),
  amber_glass: () => ({ ground: "#eda649", laid: [...glints("#ffcf7e"), ...frame("#a9612b", "#ffdf9c")] }),
  // One sees through a pane: its ground is only a breath of blue.
  glass: () => ({ ground: "#c9e6ee70", laid: [...glints("#ffffffa0", 0.8), ...frame("#7fb0c0", "#e6f6fa")] }),
};
const frame = (dark: string, light: string): Laid[] => { const ring = (a: number, b: number): Shape => { const o = slab(a, a, 16 - a, 16 - a, 0.2), i = slab(b, b, 16 - b, 16 - b, 0.3); return { box: o.box, deep: (x, y) => Math.min(o.deep(x, y), -i.deep(x, y)) }; }; return [[ring(0, 1.5), dark], [ring(0.3, 1), light]]; };

/** What flows down a side is the same water. */
const still = (name: string): string => name.replace(/_flow$/, "");
export const quiet = (name: string): boolean => Object.hasOwn(QUIET, still(name));
export function quietPicture(name: string, size: number): Uint8Array | null {
  const of = quiet(name) ? QUIET[still(name)]() : null; if (!of) return null;
  const c = new Canvas(size, false, of.ground);
  for (const [s, color] of of.laid) c.lay(s, color);
  return c.bytes();
}
