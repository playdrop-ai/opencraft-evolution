/** Doors, stairs, fences and the like in the light of a lamp: rays meet the boxes the world draws, in the plain code and in the shaders of the game, and a leaf counts for the side it stands on. */
import { describe, expect, it } from "vitest";
import { makeState } from "../../src/contract";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { MATTERS, Occupancy, SHAPES, matterOf } from "../../src/render/styles/real/occupancy";
import { dot, float, max, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { SKIN, nameOf } from "../../src/render/styles/real/true-shapes";
import { linksAt, modelOf } from "../../src/world/shapes";
import { V_DOOR_TOP, V_OPEN, V_UPPER } from "../../src/world/variants";
import { Boxes, MIDNIGHT, Rig, luma } from "./light-rig";

type P3 = readonly [number, number, number];
const Y = 70, UP: P3 = [0, 1, 0];
const dice = (seed: number): (() => number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const loaded = (w: Boxes): Occupancy => { const o = new Occupancy(); for (let i = 0; i < 40; i++) o.follow(w.view, 0, 0, 8); return o; };
/** What pixels add for the lamps, as the mean of many frames. */
const direct = (r: Rig, frames = 16): ((...at: { p: P3; n: P3 }[]) => number[]) => {
  const ask = r.ask((p, n) => { const sum = vec3(0).toVar(); r.volume.lamps(p.xyz, n.xyz, float(0), p.w, vec3(0), (dir, light) => { sum.addAssign(light.mul(max(dot(n.xyz, dir), 0))); }); return vec4(sum, 1); });
  return (...at) => { const all = ask(...at.flatMap(({ p, n }) => Array.from({ length: frames }, (_, i) => ({ p, n, w: (i + 0.5) / frames })))); return at.map((_, k) => all.slice(k * frames, (k + 1) * frames).reduce((s, l) => s + l[0] / frames, 0)); };
};

describe("the shapes that lamp light meets", () => {
  it("fill the same space as those the world draws, whatever stands beside them", () => {
    const seen = new Set<number>();
    MATTERS.forEach((m, i) => {
      const first = SHAPES.first[i], { shape } = BLOCKS[m.block]; if (first < 0 || seen.has(first) || shape === "chest" || shape === "bed") return; seen.add(first);
      for (let links = 0; links < (shape === "stair" ? 5 : SHAPES.turns[i] ? 16 : 1); links++) {
        const body = SHAPES.bodies[first + links], parts = modelOf(m.state, links).parts; let off = 0;
        for (let k = 0; k < 4096; k++) {
          const [x, y, z] = [k & 15, (k >> 4) & 15, k >> 8].map((v) => v + 0.5); let mine = false; for (let b = 0; b < body.length; b += 6) mine ||= x > body[b] * 16 && y > body[b + 1] * 16 && z > body[b + 2] * 16 && x < body[b + 3] * 16 && y < body[b + 4] * 16 && z < body[b + 5] * 16;
          if (mine !== parts.some((p) => x > p[0] && y > p[1] && z > p[2] && x < p[3] && y < p[4] && z < p[5])) off++;
        }
        expect(off, `${BLOCKS[m.block].key}, state ${m.state}, links ${links}`).toBe(0); expect(body.length / 6, "in few boxes").toBeLessThanOrEqual(8);
      }
    });
    expect(seen.size).toBeGreaterThan(15);
  });
  it("have a line for every way a block can stand, and all lines fit in a byte", () => {
    for (const b of BLOCKS) for (let v = 0; v < 64; v++) { const s = makeState(b.id, v), m = MATTERS[matterOf(s)]; expect(m.block).toBe(b.id); expect(nameOf(m.state), `${b.key} ${v}`).toBe(nameOf(s)); }
    expect(MATTERS.length).toBeLessThanOrEqual(256);
  });
});

/** A heap of everything that has a shape, with stone among it for fences to lean on. */
function heap(): Boxes {
  const w = new Boxes(Y - 4), luck = dice(11), kinds = ["oak_stairs", "stone_stairs", "stone_stairs", "oak_fence", "oak_fence", "birch_fence", "cobblestone_wall", "cobblestone_wall", "oak_fence_gate", "oak_door", "oak_trapdoor", "stone_slab", "stone"];
  for (let y = Y; y < Y + 5; y++) for (let z = -5; z < 5; z++) for (let x = -5; x < 5; x++) if (luck() < 0.45) { const key = kinds[Math.floor(luck() * kinds.length)]; w.put(x, y, z, key, key === "stone" ? 0 : Math.floor(luck() * 16)); }
  return w;
}
interface Ray { p: P3; d: P3; far: number }
/** Every second one is short, or hardly any would get through. */
const heapRays = (count: number): Ray[] => { const luck = dice(5), at = (): P3 => [luck() * 12 - 6, Y + luck() * 5, luck() * 12 - 6]; return Array.from({ length: count }, (_, i) => { const p = at(), o = at(), q = i % 2 ? o : p.map((v, k) => v + (o[k] - (k === 1 ? Y + 2.5 : 0)) * 0.25), v = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], far = Math.max(0.6, Math.hypot(...v)); return { p, d: [v[0] / far, v[1] / far, v[2] / far] as P3, far }; }); };

describe("a ray toward a lamp", () => {
  const w = heap(), rays = heapRays(2000);
  it("is stopped by just what stands in its way, with fences, walls and corners of stairs as the world joins them", () => {
    const o = loaded(w); let shut = 0, open = 0;
    rays.forEach(({ p, d, far }, i) => {
      let hidden = false, close = false;
      for (let y = Y; y < Y + 5; y++) for (let z = -5; z < 5; z++) for (let x = -5; x < 5; x++) {
        const s = w.get(x, y, z); if (!s) continue; const stone = s === makeState(BLOCK.stone), at = [x, y, z];
        for (const b of modelOf(s, linksAt(w.get, x, y, z, s)).parts) {
          let near = -Infinity, end = Infinity; for (let k = 0; k < 3; k++) { const a = (at[k] + b[k] / 16 - p[k]) / d[k], c = (at[k] + b[k + 3] / 16 - p[k]) / d[k]; near = Math.max(near, Math.min(a, c)); end = Math.min(end, Math.max(a, c)); }
          // Whole blocks are not asked for on the last half metre, and a box around the flame does not hide it.
          const stop = stone ? far - 0.5 : far; if (Math.abs(end - near) < 1e-3 || Math.abs(near) < 1e-3 || Math.abs((stone ? near : end) - stop) < 1e-3) close ||= end > near - 1e-3 && end > 0 && near < far;
          if (near < end && near > SKIN && (stone ? near <= stop : end < stop)) hidden = true;
        }
      }
      // A ray that begins or ends inside of a body is not stopped by the box it is in, and which one that is depends on how the body was put together. Those are not asked here.
      const inside = [0, far].some((t) => { const at = p.map((v, k) => v + d[k] * t), q = at.map(Math.floor) as unknown as P3, s = w.get(...q); return s !== 0 && modelOf(s, linksAt(w.get, ...q, s)).parts.some((b) => [0, 1, 2].every((k) => { const v = (at[k] - q[k]) * 16; return v > b[k] - 0.1 && v < b[k + 3] + 0.1; })); });
      if (close || inside) return; const hit = o.march(...p, ...d, far - 0.5, far); expect(hit !== null, `ray ${i} from ${p}`).toBe(hidden); if (hidden) shut++; else open++;
    });
    expect(shut).toBeGreaterThan(300); expect(open).toBeGreaterThan(100);
  });
  it("goes the same way in the shader", () => {
    const r = new Rig(w, [0.5, Y + 8, 0.5], MIDNIGHT).run(10), { tracer } = r.volume as unknown as { tracer: { seek: (...a: N[]) => N; march: (...a: N[]) => N } };
    const lamp = r.ask((p, n) => vec4(tracer.seek(p.xyz, n.xyz, p.w.sub(0.5).toVar(), float(0.5), vec4(n.xyz.mul(p.w), p.w).toVar()).w)), soft = r.ask((p, n) => tracer.march(p.xyz, n.xyz, p.w, float(0.5)));
    const asked = rays.map(({ p, d, far }) => ({ p, n: d, w: far })), seen = lamp(...asked), plain = soft(...asked), o = r.volume.occupancy; let off = 0, other = 0, hits = 0;
    rays.forEach(({ p, d, far }, i) => { const a = o.march(...p, ...d, far - 0.5, far), b = o.march(...p, ...d, far); if (a) hits++; if ((a !== null) !== seen[i][0] > 0.5) off++; if ((b !== null) !== plain[i][3] > 0.5 || (b && Math.abs(b.t - plain[i][0]) > 1e-3)) other++; });
    // Where a ray grazes an edge by less than a hair the two may differ.
    expect(hits).toBeGreaterThan(500); expect(off, "toward lamps").toBeLessThan(4); expect(other, "soft light").toBeLessThan(4);
  }, 60_000);
  it("notices at once what comes to stand beside a fence, and a gate or a door that swings", () => {
    const b = new Boxes(Y - 1), o = loaded(b), put = (x: number, z: number, key: string | 0, variant = 0): void => { b.put(x, Y, z, key, variant); o.set(x, Y, z, b.get(x, Y, z)); }, free = (p: P3, q: P3): boolean => o.march(...p, q[0] - p[0], q[1] - p[1], q[2] - p[2], 0, 1) === null;
    // Past the post of a lone fence, at the height of its rail.
    put(0, 0, "oak_fence"); expect(free([0.8, Y + 0.45, -1], [0.8, Y + 0.45, 2])).toBe(true); put(1, 0, "stone"); expect(free([0.8, Y + 0.45, -1], [0.8, Y + 0.45, 2])).toBe(false); expect(free([0.8, Y + 0.65, -1], [0.8, Y + 0.65, 2]), "between the rails").toBe(true); put(1, 0, 0); expect(free([0.8, Y + 0.45, -1], [0.8, Y + 0.45, 2])).toBe(true);
    put(0, 0, "oak_fence_gate", 2); expect(free([0.3, Y + 0.5, -1], [0.3, Y + 0.5, 2])).toBe(false); put(0, 0, "oak_fence_gate", 2 | V_OPEN); expect(free([0.3, Y + 0.5, -1], [0.3, Y + 0.5, 2])).toBe(true);
    for (const v of [0, 1, 2, 3, 4, 5, 6, 7]) { put(0, 0, "oak_door", v); const across = [2, 3, 4, 5].includes(v); expect(free([0.5, Y + 0.5, -1], [0.5, Y + 0.5, 2]), `door ${v} along z`).toBe(!across); expect(free([-1, Y + 0.5, 0.5], [2, Y + 0.5, 0.5]), `door ${v} along x`).toBe(across); }
    // From right on the border that a leaf stands at, and from inside of the leaf: only that second one is on neither side of it.
    put(0, 0, "oak_door", 2); for (const near of [1, 1 + 1e-6, 1 + 1e-3]) expect(free([0.5, Y + 0.5, near], [0.5, Y + 0.5, -2]), `from ${near}`).toBe(false); expect(free([0.5, Y + 0.5, 0.9], [0.5, Y + 0.5, -2])).toBe(true);
    put(0, 0, 0); expect(free([0.5, Y + 0.5, -1], [0.5, Y + 0.5, 2])).toBe(true);
  });
});

/** Two rooms in the rock with a wall of one block between them, at z = 0, and a hole in it for a door. A guest holds a torch on the far side, right before that hole. */
const rooms = (): Boxes => new Boxes(110).fill([-3, Y, -5], [3, Y + 3, -1], 0).fill([-3, Y, 1], [3, Y + 3, 5], 0).fill([0, Y, 0], [0, Y + 1, 0], 0);
const FLAME: P3 = [0.39, Y + 1.42, -0.04], EYE: P3 = [0.5, Y + 1.7, 2.5];
const hold = (r: Rig, [x, y, z] = FLAME): Rig => { const { carried } = r.volume; carried.begin(); carried.show(4, "torch", { place: [x, y - 0.35, z], spin: [0, 0, 0, 1], zoom: 1 }); carried.finish(); return r; };
const fit = (w: Boxes, variant: number): void => { w.put(0, Y, 0, "oak_door", variant); w.put(0, Y + 1, 0, "oak_door", variant | V_DOOR_TOP); };

describe("a doorway between a torch and the eye", () => {
  it("is shut by a leaf that stands across it and by no other, whatever the state of the door is called", () => {
    const r = hold(new Rig(rooms(), EYE, MIDNIGHT)).run(8), lit = direct(r), floor: { p: P3; n: P3 }[] = [[0.5, Y, 2.2], [0.45, Y, 2.8]].map(([x, y, z]) => ({ p: [x, y, z] as P3, n: UP }));
    // The side of the doorway behind a leaf is less than a metre from the flame. The last place lies on the side of the guest.
    const jamb = { p: [0, Y + 1.42, 0.4] as P3, n: [1, 0, 0] as P3 }, own = { p: [0.5, Y, -2] as P3, n: UP }, free = lit(...floor, jamb, own); for (const v of free) expect(v).toBeGreaterThan(0.01);
    for (const v of [0, 1, 2, 3, 4, 5, 6, 7]) {
      r.edit((w) => fit(w, v)).run(2); const seen = lit(...floor, jamb, own), across = [2, 3, 4, 5].includes(v);
      seen.slice(0, 2).forEach((l, i) => { if (across) expect(l / free[i], `door ${v}, floor ${i}`).toBeLessThan(1e-4); else expect(l / free[i], `door ${v}, floor ${i}`).toBeGreaterThan(0.9); });
      if (v === 3 || v === 5) expect(seen[2] / free[2], `door ${v}, side of the doorway`).toBeLessThan(1e-4); expect(seen[3] / free[3], `door ${v}, where the guest stands`).toBeGreaterThan(0.95);
    }
  }, 60_000);
  it.each([["high", true], ["medium", false]])("keeps the light that walls hand on to the same side, on %s settings", (_, high) => {
    const r = hold(new Rig(rooms(), EYE, MIDNIGHT, high)).run(80), all = (): number[] => [luma(r.patch([-1, Y, 1.5], [2, Y, 4], UP)), luma(r.patch([0, Y, 1.05], [1, Y, 1.5], UP))], free = all(); for (const v of free) expect(v).toBeGreaterThan(0);
    // The second place is the floor right behind the leaf, where the sill on its other side may be in full light.
    for (const v of [2, 3, 4, 5]) {
      r.edit((w) => fit(w, v)).run(80);
      all().forEach((l, i) => expect(l / free[i], `door ${v}, ${["room", "right behind it"][i]}`).toBeLessThan(0.02));
    }
    // The leaf covers a strip of the sill. Both jambs still pass on most of the light, whether the door is open or hung sideways.
    for (const v of [0, 1, 6, 7]) {
      r.edit((w) => fit(w, v)).run(80);
      expect(all()[0] / free[0], `door ${v}, along the way`).toBeGreaterThan(0.5);
    }
  }, 120_000);
  it("is lit on the side of the leaf where the flame is, however close to it", () => {
    // Carried into the cell of the door itself, between its middle and the leaf. On medium settings the sides of the doorway know only what that cell keeps.
    const r = hold(new Rig(rooms(), EYE, MIDNIGHT, false), [0.3, Y + 1.4, 0.25]); r.edit((w) => fit(w, 3)).run(40);
    expect(luma(r.light({ p: [1, Y + 1.5, 0.5], n: [-1, 0, 0] })[0])).toBeGreaterThan(0.5); expect(luma(r.light({ p: [0.5, Y, -1.5], n: UP })[0]), "on the other side").toBeLessThan(0.01);
  }, 60_000);
  it("hides a flame right behind its leaf from what relief is shaded by", () => {
    const eye: P3 = [0.5, Y + 1.2, 2.5], r = hold(new Rig(rooms(), eye, MIDNIGHT), [0.5, Y + 1.2, 0.77]).run(8), held = (): number => { const keys = new KeyLamps(r.sky); keys.follow(r.volume.sources, r.volume.occupancy, r.eye, { x: 0, y: 0, z: -1 }, 1 / 60, true); return (keys as unknown as { keys: { lamp: unknown }[] }).keys.filter((k) => k.lamp).length; };
    expect(held()).toBe(1); r.edit((w) => fit(w, 2)).run(2); expect(held()).toBe(0); r.edit((w) => fit(w, 3)).run(2); expect(held(), "before the leaf").toBe(1);
  }, 60_000);
});

it("the air near a hatch and a wall is as light or as dark as they leave it", () => {
  const hall = (): Boxes => new Boxes(110).fill([-3, Y, -3], [3, Y + 3, 3], 0), glow = (r: Rig, p: P3): number => { r.volume.share.value = 1; return r.ask((q, n) => vec4(r.volume.halo(q.xyz, n.xyz, n.w, q.w), 1))(...Array.from({ length: 16 }, (_, i) => ({ p, n: [0, 0, 1] as P3, w: (i + 0.5) / 16, v: 0.01 }))).reduce((s, c) => s + c[0] / 16, 0); };
  // Low over a hatch that is shut: it fills less than a fifth of its cell. A torch burns two blocks away.
  const flat = hall(); flat.put(2, Y, 0, "torch"); const a = new Rig(flat, EYE, MIDNIGHT).run(10), over: P3 = [0.5, Y + 0.3, 0.5], open = glow(a, over); expect(open).toBeGreaterThan(0);
  a.edit((w) => w.put(0, Y, 0, "oak_trapdoor")).run(3); expect(glow(a, over) / open, "over a hatch").toBeCloseTo(1, 2);
  // Right behind a wall, with a torch held over its other side, closer than any whole block could be.
  const b = hold(new Rig(hall(), EYE, MIDNIGHT), [0.5, Y + 1.2, 0.28]).run(10), behind: P3 = [0.5, Y + 0.78, 0.7]; expect(glow(b, behind)).toBeGreaterThan(0);
  b.edit((w) => w.fill([-3, Y, 0], [3, Y, 0], "cobblestone_wall")).run(3); expect(glow(b, behind), "behind a wall").toBe(0);
}, 60_000);

it("a fence, a wall and a stair throw the shadow of their own shape", () => {
  const w = new Boxes(110).fill([-4, Y, -4], [6, Y + 4, 4], 0); w.put(0, Y, 0, "torch"); const r = new Rig(w, [0.5, Y + 1.7, 3.5], MIDNIGHT).run(8), lit = direct(r, 32), row = (key: string | 0, variant = 0): void => { r.edit((b) => b.fill([2, Y, -4], [2, Y, 4], key, variant)).run(3); };
  const ground = [3.5, 3.9].flatMap((x) => [0.5, 0.9].map((z) => ({ p: [x, Y, z] as P3, n: UP }))), high = { p: [7, Y + 3, 0.5] as P3, n: [-1, 0, 0] as P3 }, near = { p: [2.25, Y, 0.5] as P3, n: UP }, free = lit(...ground, high, near); for (const v of free) expect(v).toBeGreaterThan(0.01);
  row("cobblestone_wall"); let seen = lit(...ground, high); ground.forEach((g, i) => expect(seen[i] / free[i], `a metre behind a wall, at ${g.p}`).toBeLessThan(0.02)); expect(seen[4] / free[4], "over it").toBeGreaterThan(0.95);
  row("oak_fence"); seen = lit(...ground, high); const part = ground.reduce((s, _, i) => s + seen[i] / free[i] / ground.length, 0); expect(part, "behind a fence").toBeLessThan(0.9); expect(part, "behind a fence").toBeGreaterThan(0.1);
  // The step is high on the far side. The tread is as light as the top of a slab in the same place, and what lies behind it is dark.
  const tread = { p: [2.25, Y + 0.5, 0.5] as P3, n: UP }; row("stone_slab"); const [slab] = lit(tread); expect(slab).toBeGreaterThan(0.01);
  row("stone_stairs"); seen = lit(tread, ...ground); expect(seen[0] / slab, "on the tread").toBeCloseTo(1, 1); ground.forEach((_, i) => expect(seen[i + 1] / free[i], "behind the stairs").toBeLessThan(0.02));
  // Upside down there is room under the step on this side.
  row("stone_stairs", V_UPPER); expect(lit(near)[0] / free[5], "under the step").toBeCloseTo(1, 1);
}, 60_000);
