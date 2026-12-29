/** Light on logs (`ground/trunk.ts`): they stay hewn square and in their place, and still read as wood that has grown round. Asked with that part of the shader and without it. */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { makeState } from "../../src/contract";
import { BASE, alike, blockRig, dot, grid, mean, type Seen, type Side, type Spot, type V3 } from "./block-rig";
import type { Stages } from "./stage-run";

vi.stubGlobal("document", { baseURI: "http://localhost/" });
const without = vi.hoisted(() => ({ on: false }));
vi.mock("../../src/render/styles/real/ground/trunk", async (real) => { const own = await real<typeof import("../../src/render/styles/real/ground/trunk")>(); return { ...own, growRound: (...a: Parameters<typeof own.growRound>) => { if (!without.on) own.growRound(...a); } }; });

const LOG = BLOCK.oak_log, DEG = 180 / Math.PI, X = 110, Z = 110, HIGH = 5, WALLS = [0, 1, 4, 5] as const;
let rig: Awaited<ReturnType<typeof blockRig>>, round: Stages, plain: Stages;
beforeAll(async () => { rig = await blockRig(); round = rig.stages(); without.on = true; plain = rig.stages(); without.on = false; }, 120_000);

const tower = (state = LOG, high = HIGH): (readonly [number, number, number, number])[] => Array.from({ length: high }, (_, i) => [X, BASE + i, Z, state] as const);
/** Along u and along v on a side. */
const right = (o: Side): V3 => (o.face < 2 ? [0, 0, 1] : [1, 0, 0]), out = (o: Side): V3 => { const v: V3 = [0, 0, 0]; v[o.face >> 1] = o.face & 1 ? -1 : 1; return v; };
/** Degrees that a place looks to the right of straight ahead. */
const aside = (p: Seen): number => Math.atan2(dot(p.normal, right(p.spot.side)), dot(p.normal, out(p.spot.side))) * DEG;
const angle = (a: V3, b: V3): number => Math.acos(Math.min(1, dot(a, b))) * DEG;

describe("the light on a log", () => {
  it("turns away toward both edges by no more than a third of a right angle, and leaves shape, faces and arris alone", () => {
    const all = rig.build(tower()), edges: number[] = [], middles: number[] = [];
    for (const f of WALLS) for (let y = 1; y < HIGH; y++) {
      const spots = grid(rig.side(all, X, BASE + y, Z, f), 20, 6), a = rig.ask(round, spots), b = rig.ask(plain, spots);
      a.forEach((p, i) => { expect(p.face).toEqual(b[i].face); const deg = aside(p), { s } = spots[i]; expect(Math.abs(deg)).toBeLessThan(Math.max(Math.abs(aside(b[i])), 30) + 0.6); if (s < 0.12) edges.push(-deg); else if (s > 0.88) edges.push(deg); else if (Math.abs(s - 0.5) < 0.08) middles.push(deg); });
    }
    const what = `edges ${mean(edges).toFixed(1)}, least ${Math.min(...edges).toFixed(1)}, middle ${mean(middles).toFixed(1)}`; expect(mean(edges), what).toBeGreaterThan(19); expect(Math.min(...edges), what).toBeGreaterThan(4); expect(Math.abs(mean(middles)), what).toBeLessThan(5);
    // The front meets the right side: at the very edge both still look their own way.
    const rows = Array.from({ length: 40 }, (_, i) => (i + 0.5) / 10), at = (face: number, s: number): Seen[] => rig.ask(round, rows.map((r): Spot => ({ side: rig.side(all, X, BASE + 1 + Math.floor(r), Z, face), s, r: r % 1 }))), front = at(4, 0.999), beside = at(0, 0.999), part = front.map((p, i) => angle(p.normal, beside[i].normal));
    expect(mean(part), `arris ${mean(part).toFixed(1)}`).toBeGreaterThan(28); expect(Math.min(...part)).toBeGreaterThan(20);
  }, 60_000);

  it("lets a sun from the side run over a face, which lay in one even light before", () => {
    const all = rig.build(tower()), sun: V3 = [0.8, 0.35, 0.6], spots = grid(rig.side(all, X, BASE + 2, Z, 4), 20, 8), long = Math.hypot(...sun), columns = (of: Stages): number[] => { const got = rig.ask(of, spots, sun); return Array.from({ length: 20 }, (_, k) => mean(got.filter((_p, i) => i % 20 === k).map((p) => Math.max(0, dot(p.normal, sun) / long) * p.relief * p.color[1]))); };
    // Away from the edges, where the net bends by itself.
    const inner = (a: number[]): number => { const m = a.slice(4, 16); return Math.max(...m) / Math.min(...m); }, [a, b] = [columns(round), columns(plain)], what = `${inner(b).toFixed(2)} before, ${inner(a).toFixed(2)} now`; expect(inner(b), what).toBeLessThan(1.12); expect(inner(a), what).toBeGreaterThan(1.3); expect(mean(a) / mean(b), what).toBeGreaterThan(0.75); expect(mean(a) / mean(b), what).toBeLessThan(1.1);
  }, 60_000);

  it("makes one thick trunk of four, with no seam between them", () => {
    const all = rig.build([0, 1].flatMap((dx) => [0, 1].flatMap((dz) => [0, 1, 2].map((y) => [X + dx, BASE + y, Z + dz, LOG] as const)))), rows = Array.from({ length: 30 }, (_, i) => (i + 0.5) / 30), at = (x: number, s: number): number[] => rig.ask(round, rows.map((r) => ({ side: rig.side(all, x, BASE + 1, Z + 1, 4), s, r }))).map(aside);
    const [l, r, a, b] = [at(X, 0.03), at(X + 1, 0.97), at(X, 0.9999), at(X + 1, 0.0001)], what = [l, r, a, b].map((v) => mean(v).toFixed(1)).join(" "); expect(-mean(l), what).toBeGreaterThan(18); expect(mean(r), what).toBeGreaterThan(18);
    for (const v of [...a, ...b]) expect(Math.abs(v), what).toBeLessThan(16); a.forEach((v, i) => expect(Math.abs(v - b[i]), what).toBeLessThan(1));
  }, 60_000);

  it("is another on every log of a trunk, and goes on from one to the next", () => {
    const all = rig.build(tower(LOG, 7)), COLS = 24, face = (y: number): Seen[] => rig.ask(round, grid(rig.side(all, X, BASE + y, Z, 4), COLS, 8)), logs = [1, 2, 3, 4, 5].map((y) => face(y).map((p) => p.normal[0]));
    // What all have in common is that they are round. The rest is each one's own.
    const common = logs[0].map((_, i) => mean(logs.map((l) => l[i]))), own = logs.map((l) => l.map((v, i) => v - common[i])), size = Math.sqrt(mean(own.flat().map((v) => v * v))), pairs = [0, 1, 2, 3].map((i) => alike(own[i], own[i + 1])), what = `own ${size.toFixed(3)}, alike ${pairs.map((v) => v.toFixed(2)).join(" ")}`; expect(size, what).toBeGreaterThan(0.03); expect(Math.max(...pairs), what).toBeLessThan(0.75);
    const seam = (y: number, r: number): Seen[] => rig.ask(round, Array.from({ length: COLS }, (_, i) => ({ side: rig.side(all, X, BASE + y, Z, 4), s: (i + 0.5) / COLS, r }))); for (const y of [1, 2, 3, 4]) { const [a, b] = [seam(y, 0.9999), seam(y + 1, 0.0001)]; a.forEach((p, i) => { expect(angle(p.normal, b[i].normal)).toBeLessThan(1); expect(Math.abs(p.color[1] / b[i].color[1] - 1)).toBeLessThan(0.02); expect(Math.abs(p.open - b[i].open)).toBeLessThan(0.02); }); }
  }, 60_000);

  it("turns a log that lies up and down, along both axes, and lies softly on the next", () => {
    for (const [lies, face, dx] of [[1, 4, 1], [2, 0, 0]] as const) {
      const row = [0, 1, 2].flatMap((k) => [0, 1].map((y) => [X + dx * k, BASE + y, Z + (1 - dx) * k, makeState(LOG, lies)] as const)), all = rig.build(row), at = (y: number, r: number): number => mean(rig.ask(round, Array.from({ length: 24 }, (_, i) => ({ side: rig.side(all, X + dx, BASE + y, Z + 1 - dx, face), s: (i + 0.5) / 24, r }))).map((p) => Math.asin(p.normal[1]) * DEG)), [low, joint, over, top] = [at(0, 0.04), at(0, 0.96), at(1, 0.04), at(1, 0.96)], what = `${lies}: ${[low, joint, over, top].map((v) => v.toFixed(1)).join(" ")}`;
      // A rib that runs along both logs leans the two of them alike, so where they meet it is the turn between them that counts.
      expect(top, what).toBeGreaterThan(18); expect(low, what).toBeLessThan(-18); expect(joint, what).toBeGreaterThan(0); expect(over, what).toBeLessThan(0); expect(joint - over, what).toBeGreaterThan(14); expect(joint - over, what).toBeLessThan(top - low - 8);
    }
    const up = rig.build(tower()), still = rig.ask(round, grid(rig.side(up, X, BASE + 2, Z, 4), 10, 10)).map((p) => Math.abs(Math.asin(p.normal[1])) * DEG); expect(Math.max(...still), "one that stands turns to neither").toBeLessThan(3);
  }, 60_000);

  it("leaves a sawn end level and shows its rind where the wood ends, and none between two logs", () => {
    const all = rig.build([[X, BASE, Z, LOG], [X + 1, BASE, Z, LOG]]), o = rig.side(all, X, BASE, Z, 2), inner = grid(o, 16, 16).filter(({ s, r }) => s > 0.2 && r > 0.2 && r < 0.8), [a, b] = [round, plain].map((s) => rig.ask(s, inner)); a.forEach((p, i) => { expect(p.normal).toEqual(b[i].normal); expect(p.color).toEqual(b[i].color); });
    const line = (s: number): number => { const spots = Array.from({ length: 40 }, (_, i) => ({ side: o, s, r: 0.2 + (i / 40) * 0.6 })), [p, q] = [round, plain].map((st) => mean(rig.ask(st, spots).map((v) => v.color[1]))); return p / q; }, what = [0.004, 0.02, 0.06, 0.996].map((s) => line(s).toFixed(2)).join(" "); expect(line(0.004), what).toBeLessThan(0.55); expect(line(0.06), what).toBeGreaterThan(0.98); expect(line(0.996), what).toBeGreaterThan(0.98);
  }, 60_000);

  it("is damp and flares where a trunk leaves the earth, and nowhere on a log above", () => {
    const all = rig.build([[X, BASE, Z, BLOCK.dirt], ...tower().map(([x, y, z, s]) => [x, y + 1, z, s] as const)]), at = (y: number, r: number): { dark: number; open: number; up: number } => { const spots = Array.from({ length: 40 }, (_, i) => ({ side: rig.side(all, X, BASE + y, Z, i % 2 ? 4 : 0), s: 0.15 + (i / 40) * 0.7, r })), [a, b] = [round, plain].map((s) => rig.ask(s, spots)); return { dark: mean(a.map((p, i) => p.color[1] / b[i].color[1])), open: mean(a.map((p, i) => p.open / b[i].open)), up: mean(a.map((p) => p.normal[1])) }; };
    const [foot, knee, next] = [at(1, 0.05), at(1, 0.75), at(2, 0.05)], what = JSON.stringify({ foot, knee, next }); expect(foot.dark, what).toBeLessThan(knee.dark * 0.75); expect(foot.open, what).toBeLessThan(knee.open - 0.15); expect(foot.up, what).toBeGreaterThan(0.15); expect(knee.up, what).toBeLessThan(0.03); expect(Math.abs(next.dark - knee.dark), what).toBeLessThan(0.12); expect(next.up, what).toBeLessThan(0.03);
  }, 60_000);

  it("is the same log under a layer of snow, whose top stays as level as snow lies", () => {
    const all = rig.build([...tower(LOG, 2), [X, BASE + 2, Z, BLOCK.snow_layer]]), ask = (of: Stages, face: number): Seen[] => rig.ask(of, grid(rig.side(all, X, BASE + 1, Z, face), 20, 6).filter(({ r }) => face === 2 || r < 0.6));
    for (const f of WALLS) { const got = ask(round, f), of = (keep: (s: number) => boolean): number => mean(got.filter((p) => keep(p.spot.s)).map(aside)), what = `${f}: ${of((s) => s < 0.12).toFixed(1)} ${of((s) => s > 0.88).toFixed(1)}`; expect(of((s) => s < 0.12), what).toBeLessThan(-16); expect(of((s) => s > 0.88), what).toBeGreaterThan(16); }
    expect(ask(round, 2)).toEqual(ask(plain, 2));
  }, 60_000);

  it("changes no other ground, and costs two reads of a small picture on bark alone", () => {
    for (const block of [BLOCK.stone, BLOCK.dirt, BLOCK.sand, BLOCK.grass_block]) { const spots = rig.build([[X, BASE, Z, block], [X + 1, BASE, Z, block], [X, BASE + 1, Z, block]]).flatMap((o) => grid(o, 7, 7)); expect(rig.ask(round, spots)).toEqual(rig.ask(plain, spots)); }
    const reads = (s: Stages): number => s.pixel.text.match(/textureSample\w*\s*\(/g)?.length ?? 0; expect(reads(round) - reads(plain)).toBe(2);
    // No point moves: but for the numbers three gives to its variables the vertex stage is the same.
    const [a, b] = [round, plain].map((s) => s.vertex.text.replace(/nodeVar\d+/g, "nodeVar")); expect(a).toBe(b);
  }, 60_000);
});
