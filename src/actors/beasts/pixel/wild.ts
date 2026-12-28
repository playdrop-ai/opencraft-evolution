/** Horse, wolf, spider and fish as painted boxes. */
import { clamp01, ease, TAU } from "../../rig/pose";
import { coat, draw, speck, where, type Box, type BoxModel } from "./box";
import { frame, legs, pair } from "./farm";
import { fourLegs, Q, time } from "./moves";

// --- horse: a bay with black points, a white star and two white socks ---
const BAY = coat(["#8f5530", "#84492a", "#9a6038", "#784225"], 41), MANE = coat(["#27201f", "#1f1919", "#322927"], 42), DUSK = coat(["#33272a", "#2a2023", "#3d2f30"], 43), SOCK = coat(["#e9e3d8", "#ddd6c9"], 44), HOOF = coat(["#3a332f", "#2f2926"], 45);
const horseLeg = (sock: boolean) => where((s) => s.y < 2 || s.side === "bottom", HOOF, where((s) => sock && s.y < 5.5 + speck(s.x, 0, s.z, 3), SOCK, where((s) => s.y < 8 + speck(s.x, 0, s.z, 2) * 2, DUSK, BAY)));
const horseWalk = fourLegs({ full: 1.6, swing: 0.5, graze: [1.25, 5, 1], half: 5, middle: 18, lie: [12, 0], tail: [0.18, 0.95] });
const horse: BoxModel = {
  bones: frame([0, 18, 0], [0, 21, 8], [2.9, 14, 7.5], [2.9, 14, -8], [0, 22, -11]),
  boxes: [
    { bone: Q.body, at: [-5, 13, -11], size: [10, 10, 21], paint: BAY },
    // The neck is one leaning column, built of steps that stand forward as they rise.
    { bone: Q.head, at: [-2.5, 19, 6], size: [5, 6, 8], paint: BAY }, { bone: Q.head, at: [-2, 24, 8], size: [4, 6, 7], paint: BAY },
    { bone: Q.head, at: [-1, 21, 4.5], size: [2, 5, 3], paint: MANE }, { bone: Q.head, at: [-1, 25, 6.5], size: [2, 7, 2.5], paint: MANE },
    { bone: Q.head, at: [-3, 27, 9], size: [6, 6, 8], paint: draw(BAY, { left: ["........", "...PE...", "...PP...", "........", "........", "........"], right: ["........", "...EP...", "...PP...", "........", "........", "........"], front: ["..WW..", "..WW..", "...W..", "......", "......", "......"] }, { P: "#130f0e", E: "#d9d2c6", W: "#eee8dd" }) },
    { bone: Q.head, at: [-2.5, 26.5, 17], size: [5, 5, 4], paint: draw(where((s) => s.z > 18.2, DUSK, BAY), { front: [".....", "N...N", ".....", "MMMMM", "....."] }, { N: "#0f0b0c", M: "#201719" }) },
    { bone: Q.head, at: [-1, 33, 10], size: [2, 1, 6], paint: MANE }, ...pair({ bone: Q.head, at: [1, 33, 9.5], size: [2, 3, 1], paint: draw(BAY, { front: ["..", ".i", ".i"] }, { i: "#4a2d22" }) }),
    ...legs(4, 14, 4, [2.9, 0, 7.5], [2.9, 0, -8], horseLeg(false), horseLeg(true)),
    { bone: Q.tail, at: [-1.5, 9, -14], size: [3, 14, 3], paint: MANE },
  ],
  move(p, b) {
    horseWalk(p, b);
    // It rears on its hind legs.
    if (b.action === "special") { const e = Math.sin(Math.min(1, b.t / 1.1) * Math.PI); p.turn(Q.body, -0.75 * e); p.shift(Q.body, 0, 4.5 * e, -2 * e); p.turn(Q.backLeft, 0.75 * e); p.turn(Q.backRight, 0.75 * e); p.turn(Q.frontLeft, -0.9 * e); p.turn(Q.frontRight, -0.5 * e); p.turn(Q.head, 0.3 * e); }
  },
};

// --- wolf: grey over cream, a dark saddle, amber eyes ---
const GREY = coat(["#8e8a84", "#827e79", "#9a968f", "#74706c"], 51), CREAM = coat(["#dad2c4", "#cfc6b6", "#e4ddd0"], 52), SOOT = coat(["#4f4b4a", "#454241", "#5b5755"], 53);
const pelt = where((s) => s.side === "top" || s.y > 11.6 + speck(s.x, 0, s.z, 1), SOOT, where((s) => s.y < 8.6 + speck(s.x, 1, s.z, 2), CREAM, GREY));
const wolfWalk = fourLegs({ full: 1.6, swing: 0.6, graze: [0.7, 4, 1], half: 3, middle: 10, lie: [6, 0], tail: [0.55, 1.35], sits: true });
const wolf: BoxModel = {
  bones: frame([0, 10, 0], [0, 12, 6], [1.8, 7, 4.5], [1.8, 7, -5.5], [0, 12, -7]),
  boxes: [
    { bone: Q.body, at: [-3, 7, -7], size: [6, 6, 8], paint: pelt }, { bone: Q.body, at: [-4, 6.5, 0], size: [8, 7, 6], paint: pelt },
    // The collar of a tame one is a row of its own fur until it is dyed.
    { bone: Q.body, at: [-3.5, 8, 6], size: [7, 6, 1], paint: GREY, dye: () => true },
    { bone: Q.head, at: [-3, 9, 7], size: [6, 6, 4], paint: draw(where((s) => s.y < 11 || (s.side === "front" && s.y < 12.5 && Math.abs(s.x) > 1), CREAM, GREY), { front: ["..SS..", "..SS..", "PA..AP", "......", "......", "......"] }, { S: "#5b5755", P: "#17130f", A: "#e0a63c" }) },
    { bone: Q.head, at: [-1.5, 9, 11], size: [3, 3, 3], paint: draw(where((s) => s.side === "top" || s.y > 11.2, GREY, CREAM), { front: ["NNN", ".M.", "..."], top: ["...", "...", "NNN"], left: ["...", "...", "MM."], right: ["...", "...", ".MM"] }, { N: "#1c1819", M: "#4b3f3d" }) },
    ...pair({ bone: Q.head, at: [1, 15, 8], size: [2, 2, 1], paint: draw(SOOT, { front: ["..", "pp"] }, { p: "#b08d86" }) }),
    ...legs(2, 7, 2, [1.8, 0, 4.5], [1.8, 0, -5.5], where((s) => s.y < 1, SOOT, where((s) => s.y < 5 || s.z > 5, CREAM, GREY))),
    { bone: Q.tail, at: [-1, 4, -8], size: [2, 8, 2], paint: where((s) => s.y < 6, SOOT, GREY) },
  ],
  move: wolfWalk,
};

// --- spider: brown and hairy, two large eyes over four small ones, a pale dart on its back ---
const HAIR = coat(["#4a3c30", "#3f3329", "#564638", "#33291f"], 61), PALE = coat(["#a08a68", "#93805f", "#ad9775"], 62), HULL = coat(["#5a4938", "#4d3e30", "#665340"], 63);
const S = { body: 0, rear: 1, head: 2, leg: 3 } as const;
/** Where each leg leaves the body, how far it points ahead, and when it steps: neighbours never at the same time. */
const LEGS = [[3, 0.75, 0], [1.2, 0.25, 0.5], [-0.8, -0.28, 0], [-2.8, -0.8, 0.5]] as const;
const spider: BoxModel = {
  bones: [{ name: "body", parent: -1, at: [0, 7, 0] }, { name: "rear", parent: 0, at: [0, 8, -3.5] }, { name: "head", parent: 0, at: [0, 7, 4] },
    ...[1, -1].flatMap((s) => LEGS.map(([z], i) => ({ name: `leg-${s > 0 ? "left" : "right"}-${i}`, parent: 0, at: [3 * s, 7, z] as const })))],
  boxes: [
    { bone: S.body, at: [-3.5, 4.5, -3.5], size: [7, 5, 8], paint: where((s) => s.side === "top" && Math.abs(s.x) < 1, PALE, HULL) },
    { bone: S.rear, at: [-5, 4, -14], size: [10, 9, 11], paint: where((s) => s.side === "top" && (Math.abs(s.x) < 1 && s.z > -9 || (Math.abs(Math.abs(s.x) - (s.z + 14) * 0.28) < 0.8 && Math.floor(-s.z) % 3 !== 0)), PALE, HAIR) },
    { bone: S.head, at: [-3, 5, 4], size: [6, 5, 4], paint: draw(where((s) => s.side === "top" && Math.abs(s.x) < 1, PALE, HAIR), { front: ["......", "GG..GG", "GK..KG", "......", "g.gg.g"] }, { G: "#9fc9b4", K: "#0d1512", g: "#6f8f80" }) },
    ...pair({ bone: S.head, at: [0.5, 2.5, 6.5], size: [2, 3, 2], paint: coat(["#241a15", "#2e221b"], 64) }), ...pair({ bone: S.head, at: [0.5, 1.5, 7.5], size: [1, 1.5, 1], paint: coat(["#0f0b0a"], 65), near: true }),
    ...[1, -1].flatMap((side) => LEGS.flatMap(([z], i): Box[] => { const bone = S.leg + i + (side > 0 ? 0 : 4), at = (x: number, w: number) => (side > 0 ? 3 + x : -3 - x - w); return [{ bone, at: [at(0, 7), 6.2, z - 1], size: [7, 2, 2], paint: where((s) => Math.floor(Math.abs(s.x) / 2) % 3 === 0, PALE, HAIR) }, { bone, at: [at(7, 9), 6.2, z - 1], size: [9, 2, 2], paint: where((s) => Math.floor(Math.abs(s.x) / 2) % 3 === 0, HULL, HAIR) }]; })),
  ],
  move(p, b) {
    const speed = b.pace?.speed ?? b.speed, k = Math.sqrt(Math.min(1, speed / 1.6)), phase = (b.pace?.phase ?? b.stride) * TAU, t = time(b), die = b.action === "die" ? ease(b.t / 0.5) : 0, low = b.action === "rest" ? ease(b.t / 0.5) : 0, hit = b.action === "strike" ? Math.sin(Math.min(1, b.t / 0.45) * Math.PI) : 0;
    p.shift(S.body, 0, Math.sin(t * 1.3) * 0.15 + hit * 2.5 - 1.5 * low, hit * 3.5); p.turn(S.body, -hit * 0.35, 0, die * Math.PI); if (die) p.shift(S.body, 0, -1.2 * die, 0);
    p.turn(S.rear, 0.12 + Math.sin(t * 1.3) * 0.02); p.turn(S.head, b.regard ? b.regard.pitch * b.regard.k : 0, b.regard ? Math.max(-0.5, Math.min(0.5, b.regard.yaw)) * b.regard.k : 0);
    for (const s of [1, -1]) LEGS.forEach(([, ahead, when], i) => {
      const step = phase + (when + (s > 0 ? 0 : 0.5)) * TAU, up = Math.max(0, Math.sin(step)) * 0.26 * k, sweep = Math.cos(step) * 0.34 * k, lift = i === 0 ? hit * 0.9 : 0;
      // The legs lean down from the hip until their tips touch the ground, and curl up over a dead one.
      p.splay(S.leg + i + (s > 0 ? 0 : 4), s * (-0.4 + 0.12 * low + up + lift - die * 0.9), -s * (ahead + sweep));
    });
  },
};

// --- fish: a silver roach with red fins ---
const F = { front: 0, back: 1, tail: 2 } as const;
const SCALE = where((s) => s.side === "top" || s.y > 3.1, coat(["#4e6b66", "#456058", "#587870"], 71), where((s) => s.y < 1, coat(["#e8e9e0", "#dcded4"], 72), coat(["#b7c4bd", "#a8b7b0", "#c7d2cb"], 73))), FIN = coat(["#c8573c", "#b94c33", "#d66a4c"], 74);
const fish: BoxModel = {
  bones: [{ name: "front", parent: -1, at: [0, 2, 0] }, { name: "back", parent: 0, at: [0, 2, -0.5] }, { name: "tail", parent: 1, at: [0, 2, -3] }],
  boxes: [
    { bone: F.front, at: [-1, 0, -0.5], size: [2, 4, 4], paint: draw(SCALE, { left: ["....", ".E..", "..g.", "...."], right: ["....", "..E.", ".g..", "...."] }, { E: "#121414", g: "#8b3f36" }) },
    { bone: F.back, at: [-1, 0.5, -3], size: [2, 3, 2.5], paint: SCALE }, { bone: F.tail, at: [-0.5, 0, -5.5], size: [1, 4, 2.5], paint: where((s) => s.z > -4 && (s.y < 1 || s.y > 3), FIN, FIN) },
    { bone: F.front, at: [-0.5, 4, -1], size: [1, 1, 2.5], paint: FIN }, { bone: F.front, at: [-0.5, -1, 0], size: [1, 1, 1.5], paint: FIN },
  ],
  move(p, b) {
    const phase = (b.pace?.phase ?? b.stride) * TAU, k = 0.35 + 0.65 * Math.min(1, (b.pace?.speed ?? b.speed) / 0.8), die = b.action === "die" ? clamp01(b.t / 0.6) : 0, out = b.action === "fall" ? 2 : 1, w = b.action === "fall" ? time(b) * 18 : phase;
    p.turn(F.front, -(b.pace?.rise ?? b.rise) * 0.3, Math.sin(w) * 0.12 * k * out, die * Math.PI * 0.5); p.turn(F.back, 0, Math.sin(w - 0.9) * 0.3 * k * out); p.turn(F.tail, 0, Math.sin(w - 1.7) * 0.5 * k * out);
  },
};
export { horse, wolf, spider, fish };
