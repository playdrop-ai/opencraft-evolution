/** Emberwisp, Hushling and the Dimming as painted boxes. What burns or is torn comes on flat plates with holes. */
import { clamp01, ease, pulse, spell } from "../../rig/pose";
import { drawnIn, gust, spit } from "../../dangers/blows";
import { coat, draw, speck, where, type Box, type BoxModel, type Paint } from "./box";

// --- emberwisp: a coal with a hot stare, in four plates of fire that change their picture ---
const COAL = coat(["#2c2422", "#231c1b", "#382b28", "#1b1514"], 71);
const EMBERS: Record<string, string> = { o: "#c8480f", y: "#ffc23c", w: "#fff0b4", r: "#7d2410" };
/** One picture of fire: a column of its own height at every texel across, hot below and red at the tip. */
const fire = (tall: number, seed: number): Paint => (s) => {
  const mid = 1 - Math.abs((s.u + 0.5) / s.w - 0.5) * 1.5, h = tall * (0.42 + 0.58 * mid) * (0.55 + 0.75 * speck(s.u, seed, s.side === "left" || s.side === "right" ? 5 : 1, seed)), y = s.h - s.v - 0.5, k = y / h;
  if (k > 1 || (k > 0.7 && speck(s.u, s.v, seed, 9) > 0.62)) return "";
  const heat = k + (speck(s.u, s.v, seed, 4) - 0.5) * 0.26;
  return heat < 0.08 ? "#ffe89a" : heat < 0.36 ? "#ffc23a" : heat < 0.7 ? "#ff8f1e" : heat < 0.9 ? "#ef5f14" : "#b8330c";
};
const E = { coal: 0, one: 1, two: 2 } as const;
const plates = (bone: number, seed: number): Box[] => [
  { bone, at: [-5, 1, -3.2], size: [10, 13, 0.02], paint: fire(13, seed), glow: 1 }, { bone, at: [-3.4, 1, -4], size: [0.02, 10, 7], paint: fire(9, seed + 3), glow: 1 }, { bone, at: [3.4, 1, -4], size: [0.02, 10, 7], paint: fire(9, seed + 5), glow: 1 },
  { bone, at: [-3.5, 1, 3], size: [7, 4, 0.02], paint: fire(3.6, seed + 7), glow: 1 },
];
export const emberwisp: BoxModel = {
  bones: [{ name: "coal", parent: -1, at: [0, 4.5, 0] }, { name: "one", parent: -1, at: [0, 1, 0] }, { name: "two", parent: -1, at: [0, 1, 0] }],
  boxes: [
    { bone: E.coal, at: [-2.5, 2, -2.5], size: [5, 5, 5], glow: (s) => (s.side === "front" && s.v > 0 && s.v < 3 && s.u !== 2 ? 1 : 0), paint: draw(COAL, { front: ["..r..", "y...y", "ow.wo", ".....", "r..r."], left: [".....", ".r...", ".oo..", "...r.", "....."], right: [".....", "...r.", "..oo.", ".r...", "....."], back: ["..o..", ".oo..", "...r.", ".r...", "....."], top: [".....", ".ro..", "..or.", ".....", "....."] }, EMBERS) },
    ...plates(E.one, 11), ...plates(E.two, 23),
  ],
  move(p, b) {
    const dead = b.action === "die" ? ease(b.t / 0.6) : 0, go = clamp01(b.speed / 2.4), hit = spit(b).out, up = (Math.round(Math.sin(b.t * 1.7) * 2) / 2 + 1.5) * (1 - dead);
    p.shift(E.coal, 0, up - 2 * dead, hit * 2); p.turn(E.coal, 0.12 * go - 0.3 * hit, 0, 0);
    // Two pictures in turn, as a flip book.
    const now = Math.floor(b.t * 6) % 2;
    for (const f of [E.one, E.two]) { const on = (f === E.one) === (now === 0) && dead < 0.95 ? 1 : 0.0001; p.shift(f, 0, up, hit * 2); p.turn(f, -0.35 * go); p.stretch(f, on, on * (1 - dead) * (1 + hit * 0.4), on); }
  },
};

// --- hushling: grave cloth in stiff folds, a hood with nobody in it, one cold drop ---
const ASH = coat(["#5b5660", "#514c57", "#666069", "#47424d"], 72), DEEP = coat(["#3d3944", "#35313c", "#46414e"], 73), VOID = coat(["#0c0a0f", "#100d14"], 74), BONE = coat(["#a49d94", "#968f86", "#b1aaa0"], 75);
/** Folds run down cloth, and dirt gathers at its hem. */
const folds = (from: number, to: number, seed: number, light: Paint, deep: Paint): Paint => (s) => { const fold = speck(s.side === "left" || s.side === "right" ? s.z : s.x, s.side.length, seed, 5), k = (s.y - to) / (from - to); return k < 0.2 + fold * 0.35 || fold > 0.74 ? deep(s) : light(s); };
/** Torn along the lower edge: every column ends where it likes. */
const torn = (deep: number, seed: number, below: Paint): Paint => (s) => (s.side === "top" || s.side === "bottom" ? (s.side === "bottom" ? "" : below(s)) : s.h - s.v - 0.5 < deep * speck(Math.floor(s.u / 1.4), seed, s.side.length, 6) * 1.25 ? "" : below(s));
const H = { body: 0, head: 1, low: 2, armLeft: 3, armRight: 4 } as const;
const sleeve = (bone: number, x: number): Box[] => [
  { bone, at: [x - 1.5, 15.5, -1], size: [3, 3, 8], paint: folds(19, 12, 4, ASH, DEEP) }, { bone, at: [x - 1.5, 11, 1], size: [3, 5, 5], paint: torn(4, x + 7, folds(19, 11, 6, ASH, DEEP)) },
  { bone, at: [x - 1, 16, 7], size: [2, 1, 2], paint: BONE }, { bone, at: [x - 1.5, 16, 9], size: [1, 1, 3], paint: where((s) => s.z > 11, DEEP, BONE) }, { bone, at: [x + 0.5, 16, 9], size: [1, 1, 3], paint: where((s) => s.z > 11, DEEP, BONE) },
];
export const hushling: BoxModel = {
  bones: [{ name: "body", parent: -1, at: [0, 19, 0] }, { name: "head", parent: 0, at: [0, 20, 0] }, { name: "low", parent: 0, at: [0, 11, 0] }, { name: "arm-left", parent: 0, at: [4.5, 18, 0] }, { name: "arm-right", parent: 0, at: [-4.5, 18, 0] }],
  boxes: [
    { bone: H.head, at: [-3.5, 20, -3.5], size: [7, 7, 7], glow: (s) => (s.side === "front" && s.u === 3 && s.v > 2 && s.v < 5 ? 1 : 0), paint: draw(folds(27, 18, 2, ASH, DEEP), { front: [".......", "..vvv..", ".vvvvv.", ".vvcvv.", ".vvwvv.", ".vvvvv.", "..vvv.."] }, { v: "#0b090e", c: "#7fbfc2", w: "#d4f4ee" }) },
    { bone: H.head, at: [-2, 26, -5], size: [4, 2, 4], paint: ASH },
    { bone: H.body, at: [-3.5, 10, -2.5], size: [7, 10, 5], paint: draw(folds(20, 8, 1, ASH, DEEP), { front: ["..vvv..", "..vvv..", "...v...", "...v...", "...v..."] }, { v: "#0d0b10" }) },
    { bone: H.low, at: [-4.5, 1.5, -3.5], size: [9, 9.5, 7], paint: torn(5.5, 3, folds(14, 2, 3, ASH, DEEP)) }, { bone: H.low, at: [-3.5, 0, -2.5], size: [7, 9, 5], paint: torn(6, 8, DEEP) }, { bone: H.low, at: [-3, 0, -6], size: [6, 10, 0.02], paint: torn(8, 5, DEEP) },
    { bone: H.low, at: [-3.5, 9, -2.4], size: [7, 1, 5], paint: VOID }, ...sleeve(H.armLeft, 4.5), ...sleeve(H.armRight, -4.5),
  ],
  move(p, b) {
    const { t, action } = b, go = clamp01(b.speed / 2.2), dead = action === "die" ? ease(t / 1.1) : 0, slow = Math.sin(t * 0.8), heed = spell(t, 8.5, 4, 2.4, 0.18) * (1 - go), hit = action === "strike" ? pulse(t, 0.28, 0.8, 0.35) : 0, hurt = action === "hurt" ? pulse(t, 0.04, 0.6, 0.5) : 0, drink = action === "special" ? ease(t / 0.8) : 0;
    p.shift(H.body, 0, (1 + slow) * (1 - dead) - 16 * dead, 4 * hit); p.turn(H.body, 0.16 * go + 0.25 * hit - 0.35 * hurt + 0.15 * drink, 0, slow * 0.03); p.stretch(H.body, 1 + 0.3 * dead, 1 - 0.75 * dead, 1 + 0.3 * dead);
    p.turn(H.head, 0.1 * heed, Math.sin(t * 0.4) * 0.25 * (1 - go), 0.4 * heed + 0.3 * dead); p.turn(H.low, 0.3 * go + 0.06 * Math.sin(t * 0.8 - 1) + 0.4 * hurt, 0, 0.05 * Math.sin(t * 0.7 - 1));
    for (const [arm, i] of [[H.armLeft, 0], [H.armRight, 1]] as const) p.turn(arm, 0.75 * (1 - go) - 0.1 * go - 0.9 * hit - 0.8 * drink + Math.sin(t * 1.2 + i * 2) * 0.08, 0, 0);
  },
};

// --- dimming: a tower of singed cloth, a pale mask with four slits, arms to the ground, feathers of a moth ---
const FELT = coat(["#7d756b", "#726a61", "#887f75", "#665f57"], 81), SOOT = coat(["#443e3b", "#3a3532", "#4e4743"], 82), CHAR = coat(["#211d1c", "#1a1716", "#2b2624"], 83), SHIN = coat(["#7a6d60", "#6c6055", "#887a6b"], 84), MASK = coat(["#dcd2bf", "#d0c5b1", "#e5dccb"], 85);
const singed = (seed: number): Paint => (s) => { const n = speck(s.side === "left" || s.side === "right" ? Math.floor(s.z / 2) : Math.floor(s.x / 2), 0, seed, 5), y = s.y + (n - 0.5) * 9; return y < 11 || (s.side === "top" && s.y < 47) ? CHAR(s) : y < 27 || n > 0.78 ? SOOT(s) : FELT(s); };
/** A dying glow along the burnt edge. */
const glowing = (deep: number, seed: number): Paint => { const cut = torn(deep, seed, singed(seed)); return (s) => { const c = cut(s); return c && !cut({ ...s, v: s.v + 1 }) && s.v + 1 < s.h && speck(s.u, s.v, seed, 8) > 0.5 ? "#e0561a" : c; }; };
const D = { body: 0, head: 1, low: 2, hem: 3, armLeft: 4, armRight: 5, foreLeft: 6, foreRight: 7, feelLeft: 8, feelRight: 9 } as const;
/** Four slits that lean apart, cold inside. */
const FACE = ["....mmmm....", "..mmmmmmmm..", ".mmmmmmmmmm.", ".mmmkmmkmmm.", "mmmmkmmkmmmm", "mkmmcmmcmmkm", "mkmmcmmcmmkm", "mckmcmmcmkcm", "mmckcmmckcmm", ".mckcmmckcm.", ".mmckmmkcmm.", "..mmkmmkmm..", "..mmmmmmmm..", "...mssssm...", "...ssssss...", "....ssss...."];
const feather: Paint = (s) => { const q = s.side === "back" ? s.w - 1 - s.u : s.u, rib = Math.round(4 + 8 * ((q + 0.5) / s.w) ** 0.6), y = s.h - 1 - s.v, wide = 1 + 4 * Math.sin(Math.PI * Math.min(1, (q + 2) / s.w)); if (y === rib) return "#4a3f38"; return Math.abs(y - rib) <= wide && (q + (y > rib ? 0 : 1)) % 2 === 0 ? "#8a7a69" : ""; };
const arm = (up: number, fore: number, x: number): Box[] => [
  { bone: up, at: [x - 3.5, 31, -3.5], size: [7, 17, 7], paint: glowing(7, x + 30) }, { bone: up, at: [x - 2, 26, -2], size: [4, 12, 4], paint: SHIN }, { bone: fore, at: [x - 1.5, 9, -1.5], size: [3, 18, 3], paint: where((s) => s.y < 11, CHAR, SHIN) }, { bone: fore, at: [x - 2.5, 7, -1], size: [5, 3, 2], paint: CHAR },
  ...[-2.5, -0.5, 1.5].map((o): Box => ({ bone: fore, at: [x + o, 1, 0], size: [1, 6, 1], paint: CHAR })), { bone: fore, at: [x - 0.5, 3, -2], size: [1, 5, 1], paint: CHAR },
];
export const dimming: BoxModel = {
  bones: [{ name: "body", parent: -1, at: [0, 44, -3] }, { name: "head", parent: 0, at: [0, 50, 2] }, { name: "low", parent: 0, at: [0, 28, -2] }, { name: "hem", parent: 2, at: [0, 15, -2] }, { name: "arm-left", parent: 0, at: [15, 46, 0] }, { name: "arm-right", parent: 0, at: [-15, 46, 0] }, { name: "fore-left", parent: 4, at: [15, 27, 0] }, { name: "fore-right", parent: 5, at: [-15, 27, 0] }, { name: "feel-left", parent: 1, at: [2, 63, 8] }, { name: "feel-right", parent: 1, at: [-2, 63, 8] }],
  boxes: [
    { bone: D.head, at: [-7, 50, -4], size: [14, 14, 13], paint: where((s) => s.side === "front", CHAR, singed(1)) },
    { bone: D.head, at: [-6, 48, 9], size: [12, 16, 2], glow: (s) => (s.side === "front" && FACE[s.v]?.[s.u] === "c" ? 0.9 : 0), paint: (s) => { const c = s.side === "front" ? FACE[s.v]?.[s.u] : "m"; return c === "." ? "" : c === "k" ? "#17120f" : c === "c" ? "#cfeee8" : c === "s" ? CHAR(s) : MASK(s); } },
    { bone: D.body, at: [-13, 39, -11], size: [26, 12, 16], paint: singed(2) }, { bone: D.body, at: [-11, 27, -10], size: [22, 13, 14], paint: singed(3) },
    { bone: D.low, at: [-13, 14, -11], size: [26, 14, 18], paint: singed(4) }, { bone: D.hem, at: [-15, 2, -13], size: [30, 14, 22], paint: glowing(9, 5) }, { bone: D.hem, at: [-12, 0, -10], size: [24, 14, 16], paint: torn(9, 9, CHAR) },
    ...arm(D.armLeft, D.foreLeft, 15), ...arm(D.armRight, D.foreRight, -15),
    { bone: D.feelLeft, at: [2, 60, 8], size: [18, 18, 0.02], paint: feather }, { bone: D.feelRight, at: [-20, 60, 8], size: [18, 18, 0.02], paint: (s) => feather({ ...s, u: s.w - 1 - s.u }) },
  ],
  move(p, b) {
    const { t, action } = b, on = (a: typeof action) => action === a, go = clamp01(b.speed / 2.2), dead = on("die") || on("rest") ? ease(t / 2.4) : 0, { up, slap } = gust(b), reel = on("hurt") ? pulse(t, 0.06, 0.8, 0.6) : 0, over = on("special") ? ease(t / 0.9) : 0, breath = Math.sin(t * 1.15);
    const vanish = dead ? drawnIn(t) : 0, span = 1 - 0.99 * vanish;
    p.shift(D.body, 0, (1.5 + 1.5 * breath) * (1 - dead) - 5 * over - 19 * vanish, 5 * slap - 6 * reel);
    p.stretch(D.body, span, span, span);
    p.turn(D.body, 0.06 + 0.1 * go - 0.14 * up + 0.34 * slap - 0.3 * reel + 0.28 * over, 2.8 * vanish, 0.03 * Math.sin(t * 0.62));
    p.turn(D.head, 0.12 + 0.05 * breath + 0.2 * over - 0.2 * reel, 0.14 * Math.sin(t * 0.5), 0.3 * spell(t, 9.5, 5, 2.6, 0.25) * (on("idle") ? 1 : 0)); p.turn(D.low, 0.1 * go + 0.04 * Math.sin(t * 0.8 - 1) - 0.2 * slap - 0.18 * over, 0, 0); p.turn(D.hem, 0.14 * go + 0.05 * Math.sin(t * 0.8 - 1.8), 0, 0);
    for (const [a, f, s] of [[D.armLeft, D.foreLeft, 1], [D.armRight, D.foreRight, -1]] as const) { const high = s < 0 ? up : up * 0.4, hit = s < 0 ? slap : slap * 0.4; p.turn(a, 0.1 + Math.sin(b.stride * 1.4 + s) * 0.3 * go + Math.sin(t * 0.9 + s) * 0.05 - 2 * high - 0.8 * hit - 0.7 * over, 0, s * (0.12 + 0.5 * over * (1 - ease((t - 0.7) / 0.8)))); p.turn(f, -0.55 - 0.4 * high + 0.3 * hit - 0.3 * over); }
    for (const [f, s] of [[D.feelLeft, 1], [D.feelRight, -1]] as const) p.turn(f, 0.08 * Math.sin(t * 1.3) - 0.3 * slap, s * 0.35, s * 0.06 * Math.sin(t * 1.1));
  },
};
