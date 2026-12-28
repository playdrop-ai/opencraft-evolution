/**
 * The frame that all badges share: the head of a Waylamp seen from above. A dish, a round-cornered lens, and four
 * prongs, one at each corner, with a flame on every prong that has been woken.
 * Value rises in two ways that read at 48 pixels: the metal follows the game's own ladder (stone, copper, diamond,
 * then the gold of a lit Waylamp) and one more flame burns at every step.
 */
import { box, C, fill, INK, inside, line, oval, poly } from "./kit.mjs";

export const TIERS = [
  { name: "stone", metal: C.shale, trim: C.bronze, flames: 1 },
  { name: "copper", metal: C.verdel, trim: ["#7a3f22", "#b8693a", "#dd9150", "#f5c08a", "#ffe3c2"], flames: 2 },
  { name: "diamond", metal: C.sky, trim: C.brass, flames: 3 },
  { name: "waylamp", metal: C.gold, trim: C.gold, flames: 4, rays: true },
  // Only for the fifth lamp: the last tool metal, and a fifth flame below, where that lamp stands.
  { name: "umbrite", metal: ["#2a1a52", "#4a2f8c", "#7a54bd", "#b39ae0", "#e6dcfa"], trim: C.gold, flames: 5, rays: true },
];
/** Top left, top right, bottom right, bottom left: the order in which prongs wake. */
const PRONGS = [[84, 84], [428, 84], [428, 428], [84, 428]], FIFTH = [256, 456];
const OUT = 38, BAND = 36, R = 112;
const outer = box(OUT, OUT, 512 - OUT * 2, 512 - OUT * 2, R);
const IN = OUT + BAND, lens = box(IN, IN, 512 - IN * 2, 512 - IN * 2, R - BAND + 8);

/** Sky in flat pools, a glow behind the subject, and steps of land along the lower edge. */
export function field({ sky, land, glow, at = [256, 240], r = 150, steps = true }) {
  const [a, b, c] = sky;
  let s = fill(box(0, 0, 512, 512), a) + fill(poly([[0, 512], [0, 214], [180, 150], [360, 120], [512, 40], [512, 512]]), b);
  if (c) s += fill(poly([[0, 512], [0, 340], [140, 292], [300, 262], [512, 196], [512, 512]]), c);
  if (glow) s += fill(oval(at[0], at[1], r * 1.28), glow[0], { opacity: 0.55 }) + fill(oval(at[0], at[1], r), glow[1] ?? glow[0], { opacity: 0.8 });
  if (steps && land) {
    const far = [[60, 512], [60, 336], [128, 336], [128, 362], [186, 362], [186, 388], [330, 388], [330, 368], [390, 368], [390, 344], [460, 344], [460, 512]];
    const near = [[60, 512], [60, 384], [112, 384], [112, 404], [172, 404], [172, 422], [352, 422], [352, 408], [408, 408], [408, 390], [460, 390], [460, 512]];
    s += fill(poly(far), land[1]) + fill(poly(near), land[0]) + line(poly(far.slice(1, -1), false), C.brass[2], 4, { opacity: 0.55 }) + line(poly(near.slice(1, -1), false), C.brass[2], 4, { opacity: 0.75 });
  }
  return s;
}

function prong([x, y], lit, t) {
  const m = t.metal, r = t.rays ? 45 : 41;
  let s = fill(oval(x, y, r + 8), INK) + fill(oval(x, y, r), m[1]);
  s += inside(oval(x, y, r), fill(poly([[x - r, y + r * 0.5], [x + r * 0.5, y - r], [x - r, y - r]]), m[3]) + fill(poly([[x + r, y - r * 0.4], [x + r, y + r], [x - r * 0.4, y + r]]), m[0]));
  s += fill(oval(x, y, r - 9), INK);
  if (lit) s += fill(oval(x, y, r - 13), C.glow[0]) + fill(oval(x, y, r - 17), C.glow[1]) + fill(oval(x - 1, y - 2, r - 23), C.glow[3]);
  else s += fill(oval(x, y, r - 13), "#2b2540") + fill(oval(x - 6, y - 7, 6), "#6a6486");
  return s;
}

/** A whole badge: field and subject inside the lens, band and prongs around it. */
export function badge({ tier, field: back, subject }) {
  const t = TIERS[tier], m = t.metal;
  let s = "";
  if (t.rays) {   // light leaves the frame on all four sides
    const spikes = (grow, base) => [[-84, 24], [0, 42], [84, 24]].map(([x, h]) => poly([[256 + x - 36 - grow, 44], [256 + x, 34 - h - grow * 1.2 + base], [256 + x + 36 + grow, 44]])).join("");
    s += [0, 90, 180, 270].map((a) => `<g transform="rotate(${a} 256 256)">${line(spikes(0, 0), INK, 16) + fill(spikes(0, 0), C.glow[1]) + fill(spikes(-14, 6), C.glow[3])}</g>`).join("");
  }
  s += line(outer, INK, 18) + fill(outer, m[2]);
  s += inside(outer, fill(poly([[0, 0], [512, 0], [0, 512]]), m[3]) + fill(poly([[0, 0], [300, 0], [0, 300]]), m[4], { opacity: 0.55 }) + fill(poly([[512, 512], [512, 170], [170, 512]]), m[1]));
  // Marks in the middle of each side, like the notches in a Waylamp's plinth.
  const mark = (a) => `<g transform="rotate(${a} 256 256)">${tier === 0
    ? line("M224 56h24M264 56h24", m[0], 7)
    : fill(poly([[256 - 34, 56], [256, 42], [256 + 34, 56], [256, 70]]), INK) + fill(poly([[256 - 24, 56], [256, 47], [256 + 24, 56], [256, 65]]), t.rays ? C.glow[3] : t.trim[2]) + (tier === 2 ? line("M196 56h10M306 56h10", t.trim[1], 8) : "")}</g>`;
  s += [0, 90, 180, 270].map(mark).join("");
  s += line(lens, INK, 16) + line(lens, t.trim[2], 5);
  s += inside(lens, back + subject + fill(poly([[60, 60], [250, 60], [60, 210]]), "#ffffff", { opacity: 0.07 }));
  s += (t.flames > 4 ? [...PRONGS, FIFTH] : PRONGS).map((p, i) => prong(p, i < t.flames, t)).join("");
  return t.rays ? `<g transform="translate(256 256) scale(0.9) translate(-256 -256)">${s}</g>` : s;
}
