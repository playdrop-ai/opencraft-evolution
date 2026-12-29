/**
 * The optics of water in Real, asked of the shaders themselves (`fire-rig.ts` runs them on the processor): waves keep their steepness however far off they are, nothing
 * throws back more light than falls on it, and a mirrored ray finds what stands in the picture and does not take the front of one thing for the back of another.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { SIGHT, follow, lobe, mirrorsFromBelow, mirrorsRough } from "../../src/render/styles/real/optics";
import { float, max, min, select, step, vec2, vec4, type N } from "../../src/render/styles/real/tsl";
import { TRAINS, WRAP, waves } from "../../src/render/styles/real/waves";
import { ask, cameraFor, type V3 } from "./fire-rig";
import { skyOn } from "./real-sky";

/** Even numbers from 0 to 1 that are the same in every run. */
const even = (i: number, k: number): number => { const x = (i + 1) * [0.7548776662466927, 0.5698402909980532, 0.6180339887498949, 0.8191725133961645][k]; return x - Math.floor(x); };
const list = (count: number, of: (i: number) => readonly number[]): Float32Array => { const out = new Float32Array(count * 4); for (let i = 0; i < count; i++) out.set(of(i), i * 4); return out; };

describe("waves", () => {
  const COUNT = 6000, all = TRAINS.reduce((sum, [, , s]) => sum + s / 1000, 0);
  /** `where`: place and time. `pixel`: how far the place moves from one pixel to the next, sideways and away from the eye. */
  const sea = (where: Float32Array, side: number, away: number): Float32Array => ask(where.length / 4, [where], (p) => { const { lean, lost } = waves(p.xy, p.z, vec2(side, 0), vec2(0, away), { long: float(1), short: float(1), bend: p.w, bendShort: p.w.mul(1.7).fract() }); return vec4(lean, lost, 0); });
  it("are as steep in all from far off as from close by: what a pixel cannot hold comes back as roughness", () => {
    const where = list(COUNT, (i) => [even(i, 0) * WRAP, even(i, 1) * WRAP, even(i, 2) * 900, even(i, 3)]);
    for (const [side, away] of [[0.001, 0.001], [0.01, 0.05], [0.03, 0.4], [0.1, 3], [2, 2]]) {
      const s = sea(where, side, away); let seen = 0, lost = 0; for (let i = 0; i < COUNT; i++) { seen += (s[i * 4] ** 2 + s[i * 4 + 1] ** 2) / COUNT; lost += s[i * 4 + 2] / COUNT; }
      expect((seen + lost) / all, `${side} by ${away} m`).toBeGreaterThan(0.93); expect((seen + lost) / all, `${side} by ${away} m`).toBeLessThan(1.07);
      if (side < 0.002) expect(lost / all).toBeLessThan(0.02); if (side > 1) expect(seen / all).toBeLessThan(0.01);
    }
  });
  it("lie the same far out as in the middle of the world, and have no seam where they meet themselves", () => {
    const near = list(400, (i) => [even(i, 0) * 60 + 2, even(i, 1) * 60 + 2, 3, 0.4]), far = list(400, (i) => [near[i * 4] + WRAP * 300, near[i * 4 + 1] - WRAP * 280, 3, 0.4]), a = sea(near, 0.001, 0.001), b = sea(far, 0.001, 0.001);
    // 19 km out a place itself is only known to a millimetre or two.
    for (let i = 0; i < 400; i++) for (const c of [0, 1]) expect(Math.abs(a[i * 4 + c] - b[i * 4 + c])).toBeLessThan(0.05);
    const seam = sea(list(200, (i) => [i % 2 ? WRAP + 1e-3 : WRAP - 1e-3, Math.floor(i / 2) * 0.61, 5, 0.2]), 0.001, 0.001);
    for (let i = 0; i < 200; i += 2) expect(Math.hypot(seam[i * 4] - seam[i * 4 + 4], seam[i * 4 + 1] - seam[i * 4 + 5])).toBeLessThan(0.03);
  });
});

describe("what water throws back", () => {
  it("is two parts in a hundred straight down and all at a flat angle, less when it is rough, and everything from below beyond the angle at which light gets out", () => {
    const cos = [1, 0.8, 0.663, 0.655, 0.3, 0.05, 0.001], got = ask(cos.length, [list(cos.length, (i) => [cos[i], 0, 0, 0])], (p) => vec4(mirrorsRough(p.x, float(0)), mirrorsRough(p.x, float(0.024)), mirrorsFromBelow(p.x), 0)), at = (i: number): number[] => [...got.subarray(i * 4, i * 4 + 3)];
    expect(at(0)[0]).toBeCloseTo(0.02, 3); expect(at(0)[2]).toBeCloseTo(0.0201, 3); expect(at(6)[0]).toBeGreaterThan(0.98);
    // At five hundredths a sheet mirrors most of what falls on it, and a windy lake not half of that.
    expect(at(5)[1]).toBeLessThan(at(5)[0] * 0.6); expect(at(5)[1]).toBeGreaterThan(0.1);
    // The angle is that of cos = 0.6593.
    expect(at(2)[2]).toBeLessThan(0.75); for (const i of [3, 4, 5, 6]) expect(at(i)[2]).toBeCloseTo(1, 5);
  });
  it("is never more light than fell in, neither close by nor far off, however low the eye", () => {
    const COUNT = 20_000;
    for (const wide of [0.0006, 0.02]) for (const nv of [0.06, 0.3, 0.95]) {
      // Facets are drawn as often as the slopes of the lobe have them, so that few of them say all.
      const eye = [Math.sqrt(1 - nv * nv), nv, 0], s = Math.sqrt(wide / 2), rows: number[][] = [], weight: number[] = [];
      for (let i = 0; i < COUNT; i++) {
        const r = Math.sqrt(-2 * Math.log(1 - even(i, 0) * 0.99999)) * s, t = even(i, 1) * Math.PI * 2, long = Math.hypot(r, 1), h = [(r * Math.cos(t)) / long, 1 / long, (r * Math.sin(t)) / long], vh = eye[0] * h[0] + eye[1] * h[1], nl = 2 * vh * h[1] - nv;
        const c = h[1] * h[1], slopes = Math.exp(-(1 - c) / (c * wide)) / (Math.PI * wide * c * c); rows.push([h[1], nv, vh > 0 ? nl : -1, wide]); weight.push((4 * Math.max(vh, 0)) / (slopes * h[1]));
      }
      const got = ask(COUNT, [list(COUNT, (i) => rows[i])], (p) => vec4(lobe(p.x, p.y, p.z, p.w))); let sum = 0; for (let i = 0; i < COUNT; i++) sum += (got[i * 4] * weight[i]) / COUNT;
      expect(sum, `slopes ${wide}, eye at ${nv}`).toBeLessThan(1.03); expect(sum, `slopes ${wide}, eye at ${nv}`).toBeGreaterThan(nv > 0.2 ? 0.8 : 0.35);
    }
  });
  it("lets the veins of light around a glowing spring be bright and few", () => {
    const sky = skyOn(buildNoiseTexture()), COUNT = 20_000, got = ask(COUNT, [list(COUNT, (i) => [even(i, 0) * 900, even(i, 1) * 900, even(i, 2) * 2000, 0])], (p) => vec4(sky.net(vec4(p.x, 0, p.y, 0).xyz, p.z)));
    let mean = 0, most = 0; for (let i = 0; i < COUNT; i++) { mean += got[i * 4] / COUNT; most = Math.max(most, got[i * 4]); }
    expect(most).toBeGreaterThan(0.8); expect(mean).toBeGreaterThan(0.0088); expect(mean).toBeLessThan(0.0132);
  });
});

describe("a mirrored ray in the picture", () => {
  const EYE: V3 = [0, 1.6, 0], END = 300, camera = cameraFor({ eye: EYE, at: [0, 1.6, -1], w: 160, h: 90 }), clip = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), TAN = Math.tan((70 * Math.PI) / 360), WIDE = TAN * (160 / 90);
  const seenAt = (p: V3): [number, number] => { const v = new THREE.Vector4(...p, 1).applyMatrix4(clip); return [v.x / v.w / 2 + 0.5, 0.5 - v.y / v.w / 2]; };
  /** A lake at height 0 with its bed a metre below, behind it a wall three metres high and ten metres off or a hill of forty metres far away, and if asked a board that hangs close before the eye. */
  const depth = (board: boolean, hill = 0) => (at: N): N => {
    const x = at.x.mul(2).sub(1).mul(WIDE), y = float(1).sub(at.y.mul(2)).mul(TAN), bed = select(y.lessThan(-1e-3), float(2.6).div(max(y.negate(), 1e-3)), float(END)), away = hill || 10, wall = select(y.mul(away).add(1.6).lessThan(hill ? 40 : 3), float(away), float(END)), land = min(bed, wall);
    return board ? mixed(land, float(3), step(x.abs(), 0.5).mul(step(0.595, at.y)).mul(step(at.y, 0.667))) : land;
  };
  const mixed = (a: N, b: N, k: N): N => select(k.greaterThan(0.5), b, a);
  /** From a place on the lake along the mirrored line of sight, or any other way, at eight starts. */
  const send = (from: V3, board = false, toward?: V3, hill = 0): { u: number; v: number; sure: number; open: number }[] => {
    const down = toward ? null : new THREE.Vector3(...from).sub(new THREE.Vector3(...EYE)).normalize(), way = toward ? new THREE.Vector3(...toward).normalize() : new THREE.Vector3(down!.x, -down!.y, down!.z), a = new THREE.Vector4(...from, 1).applyMatrix4(clip), b = new THREE.Vector4(way.x, way.y, way.z, 0).applyMatrix4(clip);
    const got = ask(8, [list(8, () => a.toArray()), list(8, () => b.toArray()), list(8, (i) => [(i + 0.5) / 8, 0, 0, 0])], (p, q, n) => { const f = follow(p, q, float(SIGHT), n.x, float(END), depth(board, hill)); return vec4(f.at, f.sure, f.open); });
    return Array.from({ length: 8 }, (_, i) => ({ u: got[i * 4], v: got[i * 4 + 1], sure: got[i * 4 + 2], open: got[i * 4 + 3] }));
  };
  it("meets the wall where a mirror would show it", () => {
    const [u, v] = seenAt([0, 1.6, -10]); for (const f of send([0, 0, -5])) { expect(f.sure).toBeGreaterThan(0.9); expect(f.open).toBe(0); expect(Math.hypot(f.u - u, f.v - v)).toBeLessThan(0.02); }
  });
  it("goes over the wall into the sky, and does not take its rim for a hit", () => {
    // The top of the wall stands at 0.4 of the picture. What is given instead is the sky far above it, and less of that so near the rim.
    for (const f of send([0, 0, -2.5])) { expect(f.open).toBe(1); expect(f.v).toBeLessThan(0.06); expect(f.sure).toBeLessThan(0.5); }
  });
  it("does not promise the sky when it leaves the picture before it: a roof may hang there", () => {
    // Steeper, so that it goes out at the top, two metres off, with nothing but sky behind its last look.
    for (const f of send([0, 0, -1.8])) { expect(f.open).toBe(0); expect(f.sure).toBe(0); }
  });
  it("meets a hill far beyond the lake", () => {
    // Every start of the looks has to meet it, or it would flicker.
    for (const away of [60, 110, 180, 224]) { const [u, v] = seenAt([0, ((away - 20) * 1.6) / 20, -away]); for (const f of send([0, 0, -20], false, undefined, away)) { expect(f.sure, `${away} m`).toBeGreaterThan(0.9); expect(f.open).toBe(0); expect(Math.hypot(f.u - u, f.v - v), `${away} m`).toBeLessThan(0.02); } }
  });
  it("finds the sky itself where the picture holds it", () => {
    // Almost level, over a wall that is lower than the ray by then: the sky stands where all lines of that way meet.
    const [u, v] = [0.5, 0.5 - 0.35 / TAN / 2]; for (const f of send([0, 2.4, -5], false, [0, 0.35, -1])) { expect(f.open).toBe(1); expect(f.sure).toBeGreaterThan(0.9); expect(Math.hypot(f.u - u, f.v - v)).toBeLessThan(1e-3); }
  });
  it("passes behind what hangs before it, and does not take that for what it mirrors", () => {
    for (const f of send([0, 0, -5], true)) { expect(f.open).toBe(0); if (f.sure > 0.05) expect(f.v).toBeLessThan(0.595); }
  });
  it("knows nothing beyond the rim of the picture, nor of the side that is turned away from the eye", () => {
    for (const f of send([3, 0, -5], false, [1, 0.12, -0.1])) expect(f.sure).toBeLessThan(0.05); for (const f of send([0, 0, -5], false, [0, 0.4, 1])) expect(f.sure).toBe(0);
  });
});
