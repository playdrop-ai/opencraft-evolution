/** Light of a torch and of lava in a closed room, followed by the shaders of the game on the processor. */
import { describe, expect, it } from "vitest";
import { LAMP_CORE } from "../../src/render/styles/real/bounce";
import { farLamps, lampLight } from "../../src/render/styles/real/light";
import { dot, float, max, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { V_UPPER } from "../../src/world/variants";
import { Boxes, EYE, MIDNIGHT, ROOM, Rig, luma, room } from "./light-rig";

type P3 = readonly [number, number, number];
const { y } = ROOM, up = [0, 1, 0] as const, dark = () => room("red_wool", "blue_wool", false);
/** The strongest channel of a torch, as the lamp list holds it. */
const torch = (r: Rig) => r.volume.occupancy.nearestLamps(8, y, 14, 1)[0];
/** What pixels add for the lamps on high settings, as the mean of many frames: each asks another spot of the flame, and by chance one of the lesser lamps. */
const direct = (r: Rig): ((p: P3, n: P3, thin?: number) => number[]) => {
  const ask = r.ask((p, n) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, n.xyz, n.w, p.w, vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dot(n.xyz, dir), 0))); }); return vec4(sum, 1); });
  return (p, n, thin = 0) => ask(...Array.from({ length: 64 }, (_, i) => ({ p, n, w: (i + 0.5) / 64, v: thin }))).reduce((s, l) => s.map((v, c) => v + l[c] / 64), [0, 0, 0, 0]);
};

describe("lamps in a closed room", () => {
  // Where pixels light their lamps one by one (high settings) the volume keeps only what the walls hand on; elsewhere (medium) all of it.
  const fine = new Rig(dark(), EYE).run(40), plain = new Rig(dark(), EYE, undefined, false).run(60), lit = direct(fine);
  it("are missed: without one there is no light at all", () => { for (const r of [fine, plain]) expect(r.patch([1, y, 5], [16, y, 20], up).slice(0, 3)).toEqual([0, 0, 0]); });
  it("light the floor and the walls by their distance, and the walls hand on a part of it: neither is counted twice", () => {
    for (const r of [fine, plain]) r.edit((w) => w.put(8, y, 14, "torch")).run(80);
    const lamp = torch(fine), reach = 1 + 15 * Math.max(lamp.r, lamp.g, lamp.b) ** (1 / 2.2);
    for (const [p, n] of [[[10.5, y, 14.5], up], [[11.5, y, 14.5], up], [[8.5, y, 18.5], up], [[12.5, y, 17.5], up], [[14.5, y, 14.5], up], [[0, y + 2.5, 14.5], [1, 0, 0]], [[17, y + 3.5, 15.5], [-1, 0, 0]], [[8.5, y + ROOM.h, 14.5], [0, -1, 0]]] as [P3, P3][]) {
      // By hand: strength over distance squared, less and less toward its reach, and the angle.
      const to = [lamp.x - p[0], lamp.y - p[1], lamp.z - p[2]], far2 = to[0] ** 2 + to[1] ** 2 + to[2] ** 2, slant = (to[0] * n[0] + to[1] * n[1] + to[2] * n[2]) / Math.sqrt(far2), sum = ((LAMP_CORE * lamp.r) / (far2 + 1)) * (1 - far2 / reach ** 2) * slant;
      const own = lit(p, n)[0], [handed] = fine.light({ p, n }), [all] = plain.light({ p, n }), at = `${p}`;
      expect(own / sum, `${at}: what pixels add`).toBeGreaterThan(0.85); expect(own / sum, at).toBeLessThan(1.1);
      expect(handed[0]).toBeGreaterThan(0); expect(all[0] / (handed[0] + own), `${at}: medium against high`).toBeGreaterThan(0.8); expect(all[0] / (handed[0] + own), at).toBeLessThan(1.25);
    }
  });
  it("throw shadows, and light nothing that looks away from them", () => {
    // The left column stands between the torch and the corner behind it.
    const lamp = torch(fine), behind = [2.2, y + 0, 7.2] as P3, free = [11.5, y, 14.5] as P3; expect(fine.volume.occupancy.march(behind[0], y + 0.01, behind[2], lamp.x - behind[0], lamp.y - y, lamp.z - behind[2], 1)).not.toBeNull();
    expect(lit(free, up)[0]).toBeGreaterThan(1); expect(lit(behind, up)[0]).toBeLessThan(0.02); expect(lit([11.5, y + 3, 14.5], [1, 0, 0])[0]).toBe(0);
  });
  it("take their light along when they go", () => {
    for (const r of [fine, plain]) { const before = luma(r.patch([6, y, 16], [11, y, 19], up)); r.edit((w) => w.put(8, y, 14, 0)).run(80); expect(luma(r.patch([6, y, 16], [11, y, 19], up)) / before).toBeLessThan(0.002); }
  });
});

it("the floor between many torches gets from each of them what its angle leaves, on high settings as on medium", () => {
  // Pixels trace two beams for all of them. Torches on opposite sides must not add up to one that hangs over the middle.
  const Y = 70; for (const [count, wide, at] of [[4, 5, 0.5], [6, 5, 0.5], [8, 7, 2.5]] as const) {
    const w = new Boxes(110).fill([-12, Y, -12], [12, Y + 5, 12], 0); for (let i = 0; i < count; i++) { const a = (i / count) * Math.PI * 2; w.put(Math.round(Math.cos(a) * wide), Y, Math.round(Math.sin(a) * wide), "torch"); }
    const [fine, plain] = [true, false].map((high) => new Rig(w, [0.5, Y + 1.7, 0.5], undefined, high).run(50)), p: P3 = [at, Y, 0.5], own = direct(fine)(p, up)[0], ratio = (fine.light({ p, n: up })[0][0] + own) / plain.light({ p, n: up })[0][0];
    expect(own).toBeGreaterThan(0.1); expect(ratio, `${count} torches`).toBeGreaterThan(0.8); expect(ratio, `${count} torches`).toBeLessThan(1.25);
    // Turf is a little thin, but it lies as flat as the path beside it.
    expect(direct(fine)(p, up, 0.22)[0] / own, "turf against stone").toBeCloseTo(1, 1);
  }
});

it("the bowl of a brazier and the foot of a lantern soften the light immediately below them", () => {
  const w = dark(); w.put(8, y, 14, "brazier");
  const r = new Rig(w, EYE).run(40), lit = direct(r);
  const floor = (x: number) => luma(lit([8.5 + x, y, 14.5], up));
  for (const [key, foot, clear] of [["brazier", 0.2, 1.05], ["lantern", 0.14, 0.6], ["torch", 0.04, 0.24]] as const) {
    r.edit((world) => world.put(8, y, 14, key)).run(12);
    const near = floor(foot), beyond = floor(clear);
    expect(beyond, key).toBeGreaterThan(1);
    expect(near, key).toBeLessThan(beyond * 0.3);
    // The floor still receives light reflected by the room.
    expect(luma(r.light({ p: [8.5, y, 14.5], n: up })[0]), key).toBeGreaterThan(0);
  }
});

it("the wall behind a torch and the ceiling over a lantern are lit by them, on high settings as on medium", () => {
  const Y = 70, w = new Boxes(110).fill([-6, Y, -4], [6, Y + 3, 4], 0); w.put(0, Y + 1, -4, "torch"); w.put(-3, Y + 3, 1, "lantern", V_UPPER);
  const [fine, plain] = [true, false].map((high) => new Rig(w, [0.5, Y + 1.7, 0.5], undefined, high).run(60)), lit = direct(fine);
  for (const [what, p, n] of [["wall", [0.5, Y + 1.6, -4], [0, 0, 1]], ["wall, a little to the side", [0.8, Y + 1.6, -4], [0, 0, 1]], ["ceiling", [-2.5, Y + 4, 1.5], [0, -1, 0]], ["ceiling, a little to the side", [-2.5, Y + 4, 1.9], [0, -1, 0]]] as [string, P3, P3][]) {
    const all = luma(fine.light({ p, n })[0]) + luma(lit(p, n)), ratio = all / luma(plain.light({ p, n })[0]); expect(all, what).toBeGreaterThan(5); expect(ratio, what).toBeGreaterThan(0.6); expect(ratio, what).toBeLessThan(1.6);
  }
});

it("no line runs over a wall where the light of a second torch begins to count", () => {
  // One on each of the long walls. Along its own wall a torch shines at a flat angle, and the one across the room squarely.
  const Y = 70, w = new Boxes(110).fill([-7, Y, -5], [7, Y + 3, 5], 0); w.put(0, Y + 1, -5, "torch"); w.put(0, Y + 1, 5, "torch");
  const r = new Rig(w, [0.5, Y + 1.7, 0.5]).run(44), lit = direct(r), wall = Array.from({ length: 170 }, (_, i) => { const p: P3 = [1.4 + i / 50, Y + 1.5, -5], n: P3 = [0, 0, 1]; return luma(lit(p, n)) + luma(r.light({ p, n })[0]); });
  wall.slice(1).forEach((v, i) => { expect(Math.abs(v / wall[i] - 1), `${1.4 + (i + 1) / 50} along`).toBeLessThan(0.06); });
});

it("ground beyond the lamps that are followed gets about what they would give it, level or not", () => {
  // Three channels as the flood fill holds them, for a torch 0, 2 and 3 blocks up and one to eight blocks away, and by hand what it sends there.
  const r = new Rig(new Boxes(69), [0.5, 71.7, 0.5], MIDNIGHT).run(2), far = r.ask((p, n) => vec4(farLamps(p.xyz, n.y, float(1)), 1)), night = 0.66;
  for (const h of [0, 2, 3]) {
    let off = 0; const steps = [1, 2, 3, 4, 5, 6, 7, 8]; for (const d of steps) {
      const w = [14, 10, 5].map((g) => Math.max(0, g - d - h) / 15), up2 = h + 0.62, far2 = d * d + up2 * up2, reach = 1 + 14, due = ((LAMP_CORE * 0.42) / (far2 + 1)) * Math.max(0, 1 - far2 / reach ** 2) * (up2 / Math.sqrt(far2)), got = luma(far({ p: w as unknown as P3, n: up })[0]);
      off += Math.log2((got + night) / (due + night)) ** 2 / steps.length;
    }
    expect(Math.sqrt(off), `${h} up: stops off, with the light of the night on it`).toBeLessThan(1);
  }
  // A wall looks at the lamps, and nothing is taken from it. Nor where no lamp is followed.
  const level = [0.4, 0.3, 0.1] as P3, plain = r.ask((p) => vec4(lampLight(p.xyz), 1))({ p: level, n: up })[0]; expect(luma(far({ p: level, n: [1, 0, 0] })[0]) / luma(plain)).toBeCloseTo(1, 5); expect(luma(far({ p: level, n: up })[0]) / luma(plain)).toBeCloseTo(0.4, 3);
});

it("a torch on a frozen lake lights the ice around it, on medium settings as on high, and ice that is set or broken there", () => {
  // Lakes freeze at this height, and a flame on the ice burns lower than the middle of the two cells over it.
  const TOP = 40, lake = (): Boxes => { const w = new Boxes(36).fill([-20, 37, -20], [20, 38, 20], "water").fill([-20, 39, -20], [20, 39, 20], "ice"); w.put(0, TOP, 0, "torch"); return w; };
  const [fine, plain] = [true, false].map((high) => new Rig(lake(), [0.5, TOP + 1.7, 3.5], 0.75, high).run(40)), lit = direct(fine);
  for (const far of [1, 1.5, 2, 3, 4]) { const p: P3 = [0.5 + far, TOP, 0.5], ratio = plain.light({ p, n: up })[0][0] / (fine.light({ p, n: up })[0][0] + lit(p, up)[0]); expect(ratio, `${far} m`).toBeGreaterThan(0.75); expect(ratio, `${far} m`).toBeLessThan(1.3); }
  const side = (): number => plain.light({ p: [2, TOP + 0.5, 0.5], n: [-1, 0, 0] })[0][0], top = (): number => plain.light({ p: [2.5, TOP, 0.5], n: up })[0][0], before = top();
  plain.edit((w) => w.put(2, TOP, 0, "ice")).run(30); expect(side(), "the side of a new block of ice").toBeGreaterThan(3); plain.edit((w) => w.put(2, TOP, 0, 0)).run(40); expect(top() / before, "and the lake again when it is broken").toBeCloseTo(1, 1);
});

it("lava lights what stands around it in its own red, less with distance, and not the level floor at its rim", () => {
  const r = new Rig(dark().fill([6, y - 1, 13], [10, y - 1, 16], "lava"), EYE).run(60), column = r.patch([4, y + 1, 12], [6, y + 4, 12], [0, 0, 1]), ceiling = r.patch([6, y + ROOM.h, 13], [11, y + ROOM.h, 17], [0, -1, 0]), far = r.patch([1, y + 5, 0], [16, y + 9, 0], [0, 0, 1]), rim = r.patch([11.2, y, 14], [12, y, 16], up);
  expect(column[0] / column[1]).toBeGreaterThan(4); expect(luma(column)).toBeGreaterThan(luma(far) * 3); expect(luma(ceiling)).toBeGreaterThan(luma(far)); expect(luma(rim)).toBeLessThan(luma(ceiling));
  // A pool of twenty square metres of this radiance, seen from ten metres above its middle, by hand: L * area / distance squared.
  expect(ceiling[0]).toBeGreaterThan(0.4); expect(ceiling[0]).toBeLessThan(1);
});

it("water in a dark hall mirrors no daylight from rock beyond the grid, and out in the open it still does", () => {
  const Y = 40, mirror = (r: Rig, p: P3, d: P3): number => luma(r.ask((a, b) => r.volume.mirrored(a.xyz, b.xyz, float(44), float(0.37), () => float(0)))({ p, n: d })[0]), s = Math.SQRT1_2;
  const hall = new Rig(new Boxes(90).fill([-30, Y, -30], [30, Y + 22, 30], 0), [0.5, Y + 1.7, 0.5]).run(40); for (const d of [[0, 1, 0], [s, s, 0], [0.2, 0.96, 0.2]] as P3[]) expect(mirror(hall, [2.5, Y + 0.1, 2.5], d)).toBeLessThan(1e-4);
  const cliff = new Rig(new Boxes(Y - 1).fill([32, Y, -30], [40, Y + 30, 30], "limestone"), [0.5, Y + 1.7, 0.5]).run(40); expect(mirror(cliff, [2.5, Y + 0.1, 2.5], [0.9, 0.436, 0])).toBeGreaterThan(0.5);
});
