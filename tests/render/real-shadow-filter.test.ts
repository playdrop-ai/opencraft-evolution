/** Real's shadows of the sun: small things keep their foot, and nothing shades itself. The shader itself runs here, see sun-bench.ts. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { shapeAt } from "../../src/render/styles/real/ground/shape";
import { World } from "../../src/world";
import { GROUND_WORDS } from "../../src/world/skin";
import { Bench, box, sunAt, type Place, type Tri, type V3 } from "./sun-bench";

const middle = new THREE.Vector3(0.013, 64.1, 0.007), floor = box([-40, 60, -40], [40, 64, 40]), wall = box([-40, 60, -4], [40, 70, 0]);
/** Half the width in metres and points of a piece of each map, and how it is asked. */
const NEAR = { radius: 3, size: 307, ask: { turns: 4 } }, WIDE = { radius: 6, size: 288, ask: { turns: 4, taps: 9 } }, LAND = { radius: 9, size: 140, ask: { turns: 4, taps: 4, least: 1.5, soft: false, play: 0.15, thin: 0.9 } };
const bench = (light: THREE.Vector3, m: { radius: number; size: number }, halves = false): Bench => new Bench(light, middle, m.radius, m.size, halves);
const grid = (n: number, step: number, place: (a: number, b: number) => Place): Place[] => Array.from({ length: n * n }, (_, i) => place(((i % n) - n / 2) * step + 0.004, (Math.floor(i / n) - n / 2) * step + 0.003));
const onFloor = (a: number, b: number): Place => ({ at: [a, 64, b], face: [0, 1, 0] }), onWall = (a: number, b: number): Place => ({ at: [a, 64.4 + b * 0.5, 0], face: [0, 0, 1] });

describe("the ground in its own map", () => {
  it.each([70, 20, 6, 2])("stays lit where it is flat, with the sun %i degrees high", (height) => {
    const light = sunAt(height), places = grid(28, 0.083, onFloor);
    for (const [name, m] of Object.entries({ NEAR, WIDE, LAND })) expect(Math.min(...bench(light, m).draw(floor).ask(places, m.ask)), name).toBeGreaterThan(0.995);
    expect(Math.min(...bench(light, NEAR, true).draw(floor).ask(places, { turns: 1, soft: false, least: 1.8 })), "WebGL").toBeGreaterThan(0.995);
  });
  it.each([50, 8])("leaves both sides of a leaf lit that stands in the sun, %i degrees high", (height) => {
    const leaf: Tri[] = [[[-3, 62, 0], [3, 62, 0], [3, 67, 0]], [[-3, 62, 0], [3, 67, 0], [-3, 67, 0]]], b = bench(sunAt(height), NEAR).draw(leaf), front = grid(20, 0.07, onWall);
    expect(Math.min(...b.ask(front, NEAR.ask))).toBeGreaterThan(0.995);
    expect(Math.min(...b.ask(front.map(({ at }): Place => ({ at, face: [0, 0, -1] })), NEAR.ask))).toBeGreaterThan(0.995);
  });
});

describe("small things", () => {
  /** How much of the true shadow of a box is there, and how much shade lies beside it, both as shares of the true one. */
  const shadow = (height: number, ground: Tri[], lo: V3, hi: V3, place: (a: number, b: number) => Place): { there: number; beside: number } => {
    const light = sunAt(height, 50), l = [light.x, light.y, light.z], places = grid(76, 0.02, place), got = bench(light, NEAR).draw([...ground, ...box(lo, hi)]).ask(places, NEAR.ask); let n = 0, there = 0, beside = 0;
    places.forEach(({ at }, i) => {
      if (place === onFloor && at[0] > lo[0] && at[0] < hi[0] && at[2] > lo[2] && at[2] < hi[2]) return;
      let near = 0, far = 1e9; for (let k = 0; k < 3; k++) { const p = (lo[k] - at[k]) / l[k], q = (hi[k] - at[k]) / l[k]; near = Math.max(near, Math.min(p, q)); far = Math.min(far, Math.max(p, q)); }
      if (near < far) { n++; there += 1 - got[i]; } else beside += 1 - got[i];
    });
    return { there: there / n, beside: beside / n };
  };
  // With a fixed gap of fourteen centimetres the rail had 0, 22 and 49 parts of a hundred, and the rung 27, 6 and 0.
  it.each([[60, 0.7], [30, 0.7], [12, 0.55]])("a rail of six centimetres throws its shadow, with the sun %i degrees high", (height, least) => { const s = shadow(height, floor, [-2, 64, -0.03], [2, 64.06, 0.03], onFloor); expect(s.there).toBeGreaterThan(least); /* At noon it is three centimetres wide, hardly more than the hardest edge. */ expect(s.beside).toBeLessThan(height > 45 ? 0.8 : 0.4); });
  it.each([[60, 0.4], [30, 0.65], [12, 0.65]])("so does a rung six centimetres before a wall, with the sun %i degrees high", (height, least) => { const s = shadow(height, wall, [-0.4, 64.5, 0.05], [0.4, 64.56, 0.0625], onWall); expect(s.there).toBeGreaterThan(least); expect(s.beside).toBeLessThan(0.6); });
  it.each([60, 30, 12])("a torch stands on its shadow, with the sun %i degrees high", (height) => { const s = shadow(height, floor, [-0.0625, 64, -0.0625], [0.0625, 64.625, 0.0625], onFloor); expect(s.there).toBeGreaterThan(0.85); expect(s.beside).toBeLessThan(0.15); });
  it("edges are sharp close to what throws them and soften with the distance", () => {
    const light = sunAt(60, 90), line = Array.from({ length: 240 }, (_, i): Place => onFloor(0, -1.2 + i * 0.01));
    const width = (high: number): number => { const back = -high / Math.tan(Math.PI / 3), got = bench(light, NEAR).draw([...floor, ...box([-3, 64 + high, -back - 4], [3, 64.1 + high, -back])]).ask(line, { turns: 8 }); return got.filter((v) => v > 0.1 && v < 0.9).length * 0.01; };
    const [near, mid, far] = [0.3, 6, 14].map(width); expect(near).toBeGreaterThan(0); expect(near).toBeLessThan(0.07); expect(mid).toBeGreaterThan(near); expect(far).toBeGreaterThan(mid * 1.5); expect(far).toBeLessThan(0.35);
  });
});

it.each([65, 25, 5])("no light gets into a closed room, with the sun %i degrees high", (height) => {
  // Walls as thick as a door are the thinnest that close a room.
  const t = 0.1875, shell = [...box([-1 - t, 64, -1 - t], [-1, 66, 1 + t]), ...box([1, 64, -1 - t], [1 + t, 66, 1 + t]), ...box([-1, 64, -1 - t], [1, 66, -1]), ...box([-1, 64, 1], [1, 66, 1 + t]), ...box([-1 - t, 66, -1 - t], [1 + t, 66 + t, 1 + t])];
  const rows = Array.from({ length: 24 }, (_, i) => -0.997 + (i * 1.994) / 23), places = rows.flatMap((a) => rows.flatMap((b): Place[] => [{ at: [a, 64, b], face: [0, 1, 0] }, { at: [-1, 65 + b, a], face: [1, 0, 0] }, { at: [a, 65 + b, -1], face: [0, 0, 1] }]));
  // The points of the wide map are four centimetres wide. A sun that hardly rises gets a thread of light under so thin a wall there, twenty metres off.
  for (const [name, m, most] of [["near", NEAR, 0.02], ["wide", WIDE, height < 10 ? 0.1 : 0.02]] as const) expect(Math.max(...bench(sunAt(height), m).draw([...floor, ...shell]).ask(places, m.ask)), name).toBeLessThan(most);
});

describe("worn ground, drawn with finer nets than it is cast with", () => {
  const FINE = [0, 3, 7, 18, 32, 46, 57, 61, 64], CAST = [0, 7, 32, 57, 64], spot: V3 = [96, 71, 96], world = new World(7); world.load(96, 96, 2);
  const sides = [[3, 3], [2, 3], [3, 2], [2, 2]].flatMap(([rx, rz]) => { const { skin: { ground: words } } = world.meshRegion(rx, rz); return Array.from({ length: words.length / GROUND_WORDS }, (_, i) => ({ at: i * GROUND_WORDS, words, x: rx * 32, z: rz * 32 })); });
  type Side = (typeof sides)[number];
  const around = (near: number): Side[] => sides.filter(({ at, words, x, z }) => { const w = words[at]; return Math.max(Math.abs(x + (w & 31) - spot[0]), Math.abs(z + ((w >>> 5) & 31) - spot[2])) < near && ((w >>> 10) & 255) > spot[1] - 9; });
  const shape = (s: Side, rows: readonly number[], away: number) => rows.map((r) => rows.map((q) => shapeAt(s.words, s.at, s.x, s.z, q / 64, r / 64, 0, away)));
  const net = (rows: readonly number[], away: number): Tri[] => around(8).flatMap((s) => { const p = shape(s, rows, away).map((r) => r.map((c) => c.place as V3)), out: Tri[] = []; for (let j = 0; j + 1 < rows.length; j++) for (let i = 0; i + 1 < rows.length; i++) out.push([p[j][i], p[j][i + 1], p[j + 1][i + 1]], [p[j][i], p[j + 1][i + 1], p[j + 1][i]]); return out; });
  const drawn = net(FINE, 2), cast = net(CAST, 100);
  const places = around(3).flatMap((s) => { const p = shape(s, FINE, 2), out: Place[] = []; for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { const c = [p[j][i], p[j][i + 1], p[j + 1][i], p[j + 1][i + 1]], mean = (f: (a: (typeof c)[0]) => readonly number[]): number[] => [0, 1, 2].map((k) => c.reduce((q, a) => q + f(a)[k] / 4, 0)), o = mean((a) => a.out), l = Math.hypot(...o); out.push({ at: mean((a) => a.place) as unknown as V3, face: o.map((q) => q / l) as unknown as V3 }); } return out; });
  // Held against a map four times as fine that holds just what is drawn.
  it.each([30, 10, 4])("is neither spotted nor lets light through, with the sun %i degrees high", (height) => {
    const light = sunAt(height), at = new THREE.Vector3(...spot), mine = places.filter(({ face: f }) => f[0] * light.x + f[1] * light.y + f[2] * light.z > 0.12), want = new Bench(light, at, 6, 1536).draw(drawn, { units: 2, factor: 1.5 }).ask(mine, { turns: 2 }), got = new Bench(light, at, 6, 614).draw(cast, { units: 6, factor: 1 }).ask(mine, { turns: 2 });
    let lit = 0, spots = 0, dark = 0, leaks = 0; want.forEach((w, i) => { if (w > 0.98) { lit++; if (got[i] < 0.9) spots++; } else if (w < 0.02) { dark++; if (got[i] > 0.1) leaks++; } });
    expect(lit).toBeGreaterThan(300); expect(dark).toBeGreaterThan(300); expect(spots / lit).toBeLessThan(0.025); expect(leaks / dark).toBeLessThan(0.025);
  });
});
