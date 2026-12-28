/** Cow, pig, sheep and chicken as painted boxes. Our own drawings: proportions, coats and faces are not those of any other game. */
import { clamp01, TAU } from "../../rig/pose";
import { coat, draw, speck, where, type Box, type BoxModel, type Paint, type Spot } from "./box";
import { fourLegs, Q, time } from "./moves";
import type { V3 } from "../../sculpt/prims";

type Bones = BoxModel["bones"];
/** Body, head, four legs and a tail, each hung up at a joint. */
export const frame = (body: V3, head: V3, front: V3, back: V3, tail: V3): Bones => [
  { name: "body", parent: -1, at: body }, { name: "head", parent: 0, at: head },
  { name: "front-left", parent: 0, at: front }, { name: "front-right", parent: 0, at: [-front[0], front[1], front[2]] },
  { name: "back-left", parent: 0, at: back }, { name: "back-right", parent: 0, at: [-back[0], back[1], back[2]] }, { name: "tail", parent: 0, at: tail },
];
/** The same leg four times, its low corner given for the one at the front left. */
export const legs = (w: number, h: number, d: number, front: V3, back: V3, paint: Paint, hind: Paint = paint): Box[] => ([[Q.frontLeft, front, 1, paint], [Q.frontRight, front, -1, paint], [Q.backLeft, back, 1, hind], [Q.backRight, back, -1, hind]] as const)
  .map(([bone, at, s, p]) => ({ bone, at: [at[0] * s - w / 2, 0, at[2] - d / 2], size: [w, h, d], paint: p }));
/** A box on both sides. */
export const pair = (b: Box): Box[] => [b, { ...b, at: [-b.at[0] - b.size[0], b.at[1], b.at[2]] }];
const hoof = (paint: Paint, tones: readonly string[], high = 2): Paint => where((s) => s.y < high || s.side === "bottom", coat(tones, 5), paint);

// --- cow: broad white blaze, black maps, a pink muzzle as wide as its smile ---
const WHITE = coat(["#ece7dc", "#e2dccf", "#f4f0e7", "#d8d1c2"], 1), BLACK = coat(["#2c2827", "#24201f", "#37312f", "#1d1a1a"], 2);
const MAPS: readonly [y: number, z: number, h: number, l: number, side: number][] = [[20.5, 5, 6, 4.5, 1], [14, -1, 4, 3.5, 1], [20.5, -6.5, 5, 4, 1], [21, 0.5, 5.5, 4.5, -1], [14, 6.5, 4.5, 3, -1], [16.5, -7, 7, 3, -1]];
const cowHide = where(({ x, y, z }) => MAPS.some(([cy, cz, h, l, s]) => x * s > -1.5 && Math.hypot((y - cy) / h, (z - cz) / l) + (speck(x, y, z, 9) - 0.5) * 0.34 < 0.86), BLACK, WHITE);
const cow: BoxModel = {
  bones: frame([0, 16, 0], [0, 19, 9], [3.9, 11, 7], [3.9, 11, -7], [0, 21, -10]),
  boxes: [
    { bone: Q.body, at: [-6, 11, -10], size: [12, 11, 20], paint: cowHide },
    { bone: Q.body, at: [-3, 9.5, -8], size: [6, 1.5, 6], paint: coat(["#e3a29b", "#d9938d", "#ecb1a9"], 4), near: true },
    { bone: Q.head, at: [-4, 15, 9], size: [8, 8, 7], paint: draw(where((s) => Math.abs(s.x) < 2 && (s.side === "front" || s.side === "top"), WHITE, BLACK), {
      front: ["........", "........", ".EP..PE.", ".gP..Pg.", "........", "........", "........", "........"],
    }, { E: "#f1ede4", P: "#15110f", g: "#8d877d" }) },
    { bone: Q.head, at: [-3, 13.5, 15], size: [6, 5, 3], paint: draw(coat(["#e0a39b", "#d6958e", "#e8b0a7"], 6), {
      front: ["......", ".n..n.", ".N..N.", "......", "mMMMMm"], left: ["...", "...", "...", "...", "MM."], right: ["...", "...", "...", "...", ".MM"],
    }, { n: "#b46f6b", N: "#6d3a3b", m: "#c27f79", M: "#a4625f" }) },
    ...pair({ bone: Q.head, at: [4, 21, 11], size: [1, 2, 2], paint: coat(["#cfc3a6", "#c2b594"], 7) }), ...pair({ bone: Q.head, at: [5, 22, 11], size: [1, 3, 2], paint: ({ y }) => (y > 24 ? "#6e6353" : y > 23 ? "#a99c7f" : "#d6cbb0") }),
    ...pair({ bone: Q.head, at: [4, 19, 10], size: [4, 2, 1], paint: where(({ side, x }) => side === "front" && Math.abs(x) > 4.6, coat(["#b98380", "#a87370"], 8), BLACK) }),
    ...legs(4, 11, 4, [3.9, 0, 7], [3.9, 0, -7], hoof(where((s) => s.y > 6 + speck(s.x, 0, s.z, 3) * 3, cowHide, WHITE), ["#4a443f", "#3b3632", "#575049"])),
    { bone: Q.tail, at: [-1, 12, -11], size: [2, 9, 1], paint: where((s) => s.y < 15, BLACK, WHITE) }, { bone: Q.tail, at: [-1.5, 10, -11.5], size: [3, 3, 2], paint: BLACK, near: true },
  ],
  move: fourLegs({ full: 1.2, swing: 0.5, graze: [0.95, 7, 0], half: 6, middle: 16, horns: 2, lie: [10, 1], tail: [0.1, 0.5] }),
};

// --- pig: round and low, ears that hang over the brow, mud up to the knees ---
const PINK = coat(["#eca6a0", "#e59a95", "#f1b3ab", "#dc8f8b"], 11), MUD = coat(["#a4705f", "#976553", "#b07c69"], 12);
const pigHide = where(({ x, y, z }) => y < 7.4 + speck(Math.floor(x / 2), 3, Math.floor(z / 2), 4) * 2.4 && z < 3, MUD, PINK);
const pig: BoxModel = {
  bones: frame([0, 9, 0], [0, 10, 7], [2.9, 6, 5.5], [2.9, 6, -5.5], [0, 13, -8.5]),
  boxes: [
    { bone: Q.body, at: [-5, 5, -8.5], size: [10, 9, 16], paint: pigHide },
    { bone: Q.head, at: [-4, 6, 7], size: [8, 8, 7], paint: draw(PINK, { front: ["........", "........", "........", "PE....EP", "PE....EP", "cc....cc", "........", ".MMMMMM."] }, { P: "#1d1517", E: "#fbf4ef", c: "#d98985", M: "#c67873" }) },
    { bone: Q.head, at: [-2, 7, 14], size: [4, 3, 2], paint: draw(coat(["#de8a86", "#d6807d", "#e59590"], 13), { front: ["....", "N..N", "...."] }, { N: "#7e3c42" }) },
    ...pair({ bone: Q.head, at: [2, 11.5, 13], size: [3, 3.5, 1.5], paint: draw(coat(["#dd8f8a", "#d18480"], 14), { front: ["...", "...", "...", ".x."] }, { x: "#bb6d6b" }) }),
    ...legs(4, 6, 4, [2.9, 0, 5.5], [2.9, 0, -5.5], hoof(where((s) => s.y < 3.5 + speck(s.x, 1, s.z, 6) * 1.6, MUD, PINK), ["#5e4540", "#523b37"], 1.5)),
    { bone: Q.tail, at: [-0.5, 11, -10.5], size: [1, 2, 2], paint: coat(["#d98985", "#cf7f7c"], 15) }, { bone: Q.tail, at: [0.5, 12, -11.5], size: [1, 2, 1], paint: coat(["#d98985"], 15), near: true },
  ],
  move: fourLegs({ full: 1.3, swing: 0.55, graze: [0.6, 2.5, 1], half: 5, middle: 9, lie: [5, 1] }),
};

// --- sheep: a cloud on dark legs, with a narrow dark face ---
const WOOL = coat(["#ebe6da", "#e0dacb", "#f5f2e9", "#cfc7b5"], 21, 0.75), FACE = coat(["#4c4744", "#423d3b", "#575250"], 22), SKIN = coat(["#e6d3c1", "#dcc7b4", "#eedccc"], 23);
const sheepHead = (woolly: boolean): Box[] => [
  { bone: Q.head, at: [-3, 13, 9], size: [6, 7, 7], paint: draw(FACE, { front: ["......", "......", "PE..EP", "PE..EP", "......", ".n..n.", ".MMMM."] }, { P: "#120f0e", E: "#d9b65c", n: "#2b2626", M: "#2f2a2a" }) },
  ...(woolly ? [{ bone: Q.head, at: [-3.5, 17.5, 8] as V3, size: [7, 4, 6] as V3, paint: WOOL }] : []),
  ...pair({ bone: Q.head, at: [3, 16, 10], size: [4, 2, 1], paint: draw(FACE, { front: ["....", ".pp."] }, { p: "#7d615d" }) }),
];
const sheepLegs = (cuff: Box["paint"], high: number): Box[] => legs(3, 10, 3, [3, 0, 5.5], [3, 0, -5.5], hoof(where((s) => s.y > high, cuff, FACE), ["#231f1f", "#2c2727"], 1.5));
const sheepMove = fourLegs({ full: 1.2, swing: 0.5, graze: [0.9, 6, 0], half: 6, middle: 14, lie: [9, 1] });
const sheep: BoxModel = {
  bones: frame([0, 14, 0], [0, 17, 8], [3, 10, 5.5], [3, 10, -5.5], [0, 17, -9]),
  boxes: [
    { bone: Q.body, at: [-6, 9, -9], size: [12, 11, 18], paint: WOOL }, { bone: Q.body, at: [-5, 20, -7], size: [10, 1, 14], paint: WOOL },
    ...sheepHead(true), ...sheepLegs(WOOL, 20), ...([[Q.frontLeft, 1, 5.5], [Q.frontRight, -1, 5.5], [Q.backLeft, 1, -5.5], [Q.backRight, -1, -5.5]] as const).map(([bone, s, z]): Box => ({ bone, at: [3 * s - 2.5, 6, z - 2.5], size: [5, 4, 5], paint: WOOL })),
    { bone: Q.tail, at: [-1.5, 12, -11], size: [3, 5, 2], paint: WOOL },
  ],
  move: sheepMove,
};
const shorn: BoxModel = { bones: sheep.bones, boxes: [{ bone: Q.body, at: [-4, 10, -8], size: [8, 8, 16], paint: where((s) => speck(s.x, Math.floor(s.y / 2), Math.floor(s.z / 3), 8) > 0.8, coat(["#d3bba6"], 1), SKIN) }, ...sheepHead(false), ...sheepLegs(SKIN, 7), { bone: Q.tail, at: [-1, 13, -9.5], size: [2, 4, 1.5], paint: SKIN }], move: sheepMove };

// --- chicken: russet with a gold collar and a proud dark tail ---
const RUST = coat(["#b0612f", "#a35627", "#bd6e39", "#944b20"], 31), GOLD = coat(["#dc9a48", "#d08b39", "#e6aa5c"], 32), DARK = coat(["#3a2b2b", "#2f2425", "#4a3632"], 33), RED = coat(["#cf3a32", "#be2f2a", "#dc4a40"], 34), HORN = coat(["#e3a33a", "#d6942d"], 35);
const C = { body: 0, head: 1, legLeft: 2, legRight: 3, wingLeft: 4, wingRight: 5, tail: 6 } as const;
const breast = ({ x, y, z }: Spot): boolean => z > 2 - speck(x, y, 1, 3) * 1.6 && y > 7;
const chicken: BoxModel = {
  bones: [{ name: "body", parent: -1, at: [0, 6.5, 0] }, { name: "head", parent: 0, at: [0, 9, 3] }, { name: "leg-left", parent: -1, at: [1.5, 4, 0] }, { name: "leg-right", parent: -1, at: [-1.5, 4, 0] }, { name: "wing-left", parent: 0, at: [3, 9, 0] }, { name: "wing-right", parent: 0, at: [-3, 9, 0] }, { name: "tail", parent: 0, at: [0, 8, -4] }],
  boxes: [
    { bone: C.body, at: [-3, 4, -4], size: [6, 6, 8], paint: where(breast, GOLD, RUST) },
    { bone: C.head, at: [-2, 8, 2], size: [4, 5, 3], paint: draw(where((s) => s.y < 10, GOLD, RUST), { left: [".P.", ".E.", "...", "...", "..."], right: [".P.", ".E.", "...", "...", "..."] }, { P: "#16100f", E: "#e9b04a" }) },
    { bone: C.head, at: [-1, 10, 5], size: [2, 1, 2], paint: HORN }, { bone: C.head, at: [-1, 8, 5], size: [2, 2, 1], paint: RED },
    { bone: C.head, at: [-0.5, 13, 1.5], size: [1, 2, 4], paint: RED }, { bone: C.head, at: [-0.5, 15, 2.5], size: [1, 1, 1], paint: RED, near: true },
    ...([[C.legLeft, 1], [C.legRight, -1]] as const).flatMap(([bone, s]): Box[] => [{ bone, at: [1.5 * s - 0.5, 0, -0.5], size: [1, 4, 1], paint: HORN }, { bone, at: [1.5 * s - 1, 0, 0.5], size: [2, 0.5, 2], paint: HORN, near: true }]),
    { bone: C.wingLeft, at: [3, 5, -3], size: [1, 4, 6], paint: where((s) => s.z < -1.5 || s.y < 6, DARK, RUST) }, { bone: C.wingRight, at: [-4, 5, -3], size: [1, 4, 6], paint: where((s) => s.z < -1.5 || s.y < 6, DARK, RUST) },
    { bone: C.tail, at: [-1.5, 8, -6], size: [3, 4, 3], paint: DARK }, { bone: C.tail, at: [-0.5, 10, -7], size: [1, 3, 2], paint: DARK, near: true },
  ],
  move(p, b) {
    const speed = b.pace?.speed ?? b.speed, k = Math.min(1, speed), phase = (b.pace?.phase ?? b.stride) * TAU, t = time(b), air = b.pace?.air ?? 0;
    p.turn(C.legLeft, Math.sin(phase) * 0.7 * k - air * 0.6); p.turn(C.legRight, -Math.sin(phase) * 0.7 * k - air * 0.6);
    // The head stays behind and jerks forward with every step.
    const peck = b.action === "eat" ? Math.max(0, Math.sin(b.t * 7)) : 0; p.shift(C.head, 0, -4 * peck, Math.max(0, Math.sin(phase * 2)) * 0.9 * k + peck * 1.5); p.turn(C.head, peck * 0.9, k < 0.1 && !peck ? Math.round(Math.sin(t * 0.8) * 2) * 0.3 : 0);
    const beat = air > 0.1 ? 0.9 + Math.sin(t * 34) * 0.75 : b.action === "hurt" ? 0.8 + Math.sin(b.t * 40) * 0.6 : 0.02 + Math.max(0, Math.sin(t * 0.7) - 0.97) * 14;
    p.turn(C.wingLeft, 0, 0, beat); p.turn(C.wingRight, 0, 0, -beat);
    if (b.action === "rest") { p.shift(C.body, 0, -3, 0); }
    if (b.action === "die") { const e = clamp01(b.t / 0.4) ** 2; p.turn(C.body, 0, 0, (-Math.PI / 2) * e); p.shift(C.body, 0, -3.5 * e, 0); p.turn(C.legLeft, -1.2 * e); p.turn(C.legRight, -1.2 * e); p.shift(C.legLeft, 0, -3 * e, 0); p.shift(C.legRight, 0, -1 * e, 0); }
  },
};
export { cow, pig, sheep, shorn, chicken };
