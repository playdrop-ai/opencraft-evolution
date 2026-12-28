/** The bodies of players, zombies and skeletons, and the armor that is bent for them. */
import { describe, expect, it } from "vitest";
import { classicSheet } from "../../src/actors/armor/classic";
import { figureOf, forgeSuit } from "../../src/actors/armor";
import { bodyFiles, BODIES, LEVELS, modelFor, openBody, sizeOf } from "./people-kit";

/** Most triangles close by and far away, and most bytes of a file, for each level. */
const MOST: Record<number, { near: number; far: number; kB: number; phone?: { near: number; kB: number } }> = {
  1: { near: 120, far: 120, kB: 16 }, 3: { near: 2400, far: 2400, kB: 100 }, 4: { near: 17000, far: 3600, kB: 360, phone: { near: 9500, kB: 210 } }, 5: { near: 27000, far: 5500, kB: 720, phone: { near: 12500, kB: 460 } },
};
const each = LEVELS.flatMap((level) => BODIES.map((body) => [body, level] as const));

describe("the bodies", () => {
  it("are all there: four people in every level, and lighter ones for phones in the two heavy levels", () => {
    expect(bodyFiles().sort()).toEqual(LEVELS.flatMap((l) => BODIES.flatMap((b) => (l > 3 ? [`${b}${l}.glb`, `${b}${l}.phone.glb`] : [`${b}${l}.glb`]))).sort());
  });
  it.each(each)("%s of level %i stands on its feet, looks out at 1.62 m and fits a hole of two blocks", async (body, level) => {
    for (const small of level > 3 ? [false, true] : [false]) {
      const m = await modelFor(body, level, small), most = MOST[level], p = m.mesh.attributes.position, near = m.mesh.index; let low = 9, high = -9, wide = 0;
      for (let t = 0; t < near.count; t++) { const i = near.getX(t); low = Math.min(low, p.getY(i)); high = Math.max(high, p.getY(i)); wide = Math.max(wide, Math.abs(p.getZ(i))); }
      expect(m.level).toBe(level);
      expect(low).toBeGreaterThan(-0.02); expect(low).toBeLessThan(0.03); expect(high).toBeGreaterThan(1.68); expect(high).toBeLessThan(1.95); expect(wide).toBeLessThan(0.45);
      expect(m.sockets.eye.y + m.skeleton.restPos[5].y).toBeCloseTo(1.62, 2);
      expect(m.size[0]).toBeLessThanOrEqual(small ? most.phone!.near : most.near); expect(m.size[1]).toBeLessThanOrEqual(most.far); expect(m.mesh.arm.count).toBeGreaterThan(30);
      expect(sizeOf(`${body}${level}${small ? ".phone" : ""}.glb`) / 1024).toBeLessThan(small ? most.phone!.kB : most.kB);
    }
  });
  it.each(each)("every corner of %s of level %i hangs on bones that are there, with shares that make one whole", async (body, level) => {
    const f = await openBody(`${body}${level}.glb`), moving = Number(f.extras.moving);
    for (const { attributes: { JOINTS_0: j, WEIGHTS_0: w, POSITION: p } } of f.meshes) for (let i = 0; i < p.data.length / p.stride; i++) {
      let all = 0; for (let k = 0; k < 4; k++) { const share = w.data[i * w.stride + k]; all += share; if (share && j.data[i * j.stride + k] >= moving) throw new Error(`corner ${i} hangs on a bone that is not sent`); }
      if (all !== 255) throw new Error(`corner ${i} adds up to ${all}`);
    }
  });
});

describe("armor", () => {
  it.each(each)("fits %s of level %i: four pieces, sound sheets, few triangles", async (body, level) => {
    const m = await modelFor(body, level), s = forgeSuit(level, figureOf(m)), n = s.corners, all = [s.near, s.far], phone = forgeSuit(level, figureOf(m), true);
    expect(s.spot.every(Number.isFinite) && s.look.every(Number.isFinite)).toBe(true);
    for (const list of all) expect(list.every((i) => i < n)).toBe(true);
    expect(new Set(Array.from({ length: n }, (_, i) => s.kind[i * 4]))).toEqual(new Set([0, 1, 2, 3]));
    expect(s.near.length / 3).toBeLessThan({ 1: 200, 3: 5200, 4: 10000, 5: 13500 }[level]!); if (level > 3) expect(phone.near.length / 3).toBeLessThan(5600); if (level > 1) expect(s.far.length).toBeLessThan(s.near.length * 0.5);
    // Shares of a corner make one whole to the last digit, or it would drift away far from the middle of the world.
    const pull = m.suit.attributes.pull.array, bones = m.suit.attributes.bones.array;
    for (let i = 0; i < n; i++) { expect(pull[i * 4] + pull[i * 4 + 1] + pull[i * 4 + 2] + pull[i * 4 + 3]).toBe(255); for (let k = 0; k < 4; k++) if (pull[i * 4 + k]) expect(bones[i * 4 + k]).toBeLessThan(m.bones.length); }
    // Head, chest, legs, feet, from the top down, and nothing under the ground.
    const mid = [0, 1, 2, 3].map((piece) => { let y = 0, c = 0; for (let i = 0; i < n; i++) if (s.kind[i * 4] === piece) { y += s.spot[i * 3 + 1]; c++; } return y / c; });
    expect(mid[0]).toBeGreaterThan(mid[1]); expect(mid[1]).toBeGreaterThan(mid[2]); expect(mid[2]).toBeGreaterThan(mid[3]);
    for (let i = 1; i < s.spot.length; i += 3) if (s.spot[i] < (level === 1 ? -0.06 : -0.04)) throw new Error(`armor ${s.spot[i]} m under the ground`);
  });
  it("leaves the face free in every level", async () => {
    const drawn = classicSheet();
    for (const [body, level] of each) {
      const m = await modelFor(body, level), s = forgeSuit(level, figureOf(m)), eye = m.sockets.eye.clone().add(m.skeleton.restPos[5]), mid = m.skeleton.restPos[5].x;
      // The people of the Real look stand with their weight on one leg, so their heads are a little beside the middle. Straight ahead of each eye no triangle of the helmet may lie.
      for (const x of [mid - 0.035, mid + 0.035]) for (let t = 0; t < s.near.length; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => s.near[t + k] * 3), p = s.spot; if (s.kind[s.near[t] * 4] !== 0 || (p[a + 2] + p[b + 2] + p[c + 2]) / 3 < eye.z - 0.03) continue;
        const e = (i: number, j: number) => (p[j] - p[i]) * (eye.y - p[i + 1]) - (p[j + 1] - p[i + 1]) * (x - p[i]), side = [e(a, b), e(b, c), e(c, a)];
        if (!side.every((v) => v > 0) && !side.every((v) => v < 0)) continue;
        // In the Pixel look the helmet is a box whose drawing is open there.
        const all = side[0] + side[1] + side[2], spot = (k: number) => [0, 1, 2].reduce((n, c) => n + s.kind[s.near[t + c] * 4 + k] * side[(c + 1) % 3] / all, 0);
        if (level > 1 || drawn.data[(Math.floor(spot(3)) * drawn.width + Math.floor(spot(2))) * 4 + 3] > 0) throw new Error(`the helmet of ${body} ${level} hides an eye`);
      }
    }
  });
});
