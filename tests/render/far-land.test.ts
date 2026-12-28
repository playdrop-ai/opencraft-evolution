/** The coarse land behind the real one: the same hills and trees, never twice, never a hole, and small enough for a phone. */
import { describe, expect, it } from "vitest";
import { SEA, type FrameView, type WorldView } from "../../src/contract";
import { FAR_MOST, HAZE_MOST, airShareAt, hazeMostAt, landEndAt } from "../../src/render/core/hush";
import { FarLand, farReach, gapTo } from "../../src/render/core/far-land";
import { roundTile } from "../../src/render/core/far-round";
import { FACES, farTile, type FarTile } from "../../src/render/core/far-tile";
import { REGION_SIZE } from "../../src/render/core/terrain";
import { profileFor } from "../../src/render/core/quality";
import type { Layout } from "../../src/world/gen/layout";
import { World } from "../../src/world";

const world = new World(7), layout: Layout = world.generator.layout, S = REGION_SIZE;
const phone = profileFor("medium", true), desk = profileFor("high", false);
const corners = (t: FarTile, face: number): number[][] => { const out: number[][] = []; for (let q = t.from[face]; q < t.from[face + 1]; q++) out.push([...t.corners.subarray(q * 12, q * 12 + 12)]); return out; };
const at = (x: number, z: number, yaw = 0): FrameView => ({ camera: { x, y: 60, z, yaw, pitch: 0, fov: 70 }, underwater: false, hush: 0 }) as unknown as FrameView;
const settle = (far: FarLand, frame: FrameView, stands: (rx: number, rz: number) => boolean, quality = phone): void => { for (let i = 0; i < 400; i++) far.step(frame, quality, stands); };

describe("a tile of the far land", () => {
  it("has the height of the real land under it", () => {
    let near = 0, all = 0;
    for (const [rx, rz] of [[0, 0], [-3, 2], [4, -3]]) {
      const tops = corners(farTile(layout, rx, rz), 2);
      for (let z = 2; z < S; z += 4) for (let x = 2; x < S; x += 4) {
        const px = rx * S + x + 0.01, pz = rz * S + z + 0.01, over = tops.filter((c) => px > c[0] && px < c[3] && pz > c[8] && pz < c[2]).map((c) => c[1]);
        const bare = world.generator.terrain(Math.floor(px) >> 4, Math.floor(pz) >> 4), top = bare.tops[((Math.floor(pz) & 15) << 4) | (Math.floor(px) & 15)] + 1;
        expect(over.length, "no hole in the ground").toBeGreaterThan(0);
        all++; if (Math.abs(Math.min(...over) - Math.max(top, SEA)) <= 2) near++;
      }
    }
    expect(near / all).toBeGreaterThan(0.95);
  });
  it("faces the way it says, so that nobody sees it from behind", () => {
    const t = farTile(layout, -2, 1); expect(t.from).toHaveLength(FACES.length + 1); expect(t.from.at(-1)).toBe(t.count);
    FACES.forEach((dir, f) => { for (const c of corners(t, f)) {
      const a = [c[3] - c[0], c[4] - c[1], c[5] - c[2]], b = [c[6] - c[0], c[7] - c[1], c[8] - c[2]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      expect(n[0] * dir[0] + n[1] * dir[1] + n[2] * dir[2], `face ${f}`).toBeGreaterThan(0);
    } });
  });
  it("goes down at its edge, so that nobody looks under it where the real land next door lies lower", () => {
    for (const [rx, rz] of [[0, 0], [-4, -2], [3, 1]]) {
      const t = farTile(layout, rx, rz);
      for (const [f, along, edge] of [[0, 2, (rx + 1) * S], [1, 2, rx * S], [3, 0, (rz + 1) * S], [4, 0, rz * S]]) {
        const hem = corners(t, f).filter((c) => c[along ? 0 : 2] === edge);
        for (let v = 2; v < S; v += 4) {
          const u = (along ? rz : rx) * S + v, here = hem.filter((c) => Math.min(c[along], c[along + 3]) < u && Math.max(c[along], c[along + 3]) > u);
          expect(Math.max(0, ...here.map((c) => c[7] - c[1])), `${rx},${rz} face ${f} at ${v}`).toBeGreaterThanOrEqual(16);
        }
      }
    }
  });
  it("shows something of the next place: trees, towers and landmarks stand on it", () => {
    let tallest = 0, faces = 0; for (let rz = -4; rz < 4; rz++) for (let rx = -4; rx < 4; rx++) { const t = farTile(layout, rx, rz); tallest = Math.max(tallest, t.top); faces += t.count; }
    expect(tallest).toBeGreaterThan(90); expect(faces / 64, "two triangles each").toBeLessThan(370);
  });
});

describe("a tile of round far land", () => {
  it("runs through the middle of the real steps, meets the next tile without a gap, and has no more to draw than the cut one", () => {
    let near = 0, all = 0, round = 0, flat = 0; const edge = new Map<string, number>(), hems = 32;
    for (let rz = -2; rz < 2; rz++) for (let rx = -2; rx < 2; rx++) {
      const t = roundTile(layout, rx, rz), up = corners(t, 2).slice(0, 64); round += t.count; flat += farTile(layout, rx, rz).count;
      expect(t.normals).toHaveLength(t.count * 12); expect(t.shades).toHaveLength(t.count * 12); expect(t.from.at(-1)).toBe(t.count);
      for (const c of up) for (let v = 0; v < 4; v++) {
        const [x, y, z] = c.slice(v * 3, v * 3 + 3), key = `${x},${z}`, had = edge.get(key); if (had !== undefined) expect(y, key).toBeCloseTo(had, 5); edge.set(key, y);
        const bare = world.generator.terrain(x >> 4, z >> 4), top = bare.tops[((z & 15) << 4) | (x & 15)] + 1; all++; if (Math.abs(y - Math.max(top, SEA)) <= 2) near++;
      }
      for (const [f, along, side] of [[0, 2, (rx + 1) * S], [1, 2, rx * S], [3, 0, (rz + 1) * S], [4, 0, rz * S]]) { const hem = corners(t, f).filter((c) => c[along ? 0 : 2] === side && Math.min(c[7] - c[4], c[10] - c[1]) >= 16 - 1e-3); expect(hem.length, `face ${f}`).toBeGreaterThanOrEqual(hems / 4); }
    }
    expect(near / all).toBeGreaterThan(0.95); expect(round / flat).toBeLessThan(1.35);
  });
  it("turns every face outward", () => {
    const t = roundTile(layout, -2, 1); let good = 0;
    for (let q = 0; q < t.count; q++) {
      const c = t.corners.subarray(q * 12, q * 12 + 12), a = [c[6] - c[0], c[7] - c[1], c[8] - c[2]], b = [c[9] - c[3], c[10] - c[4], c[11] - c[5]], n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      let s = 0; for (let v = 0; v < 4; v++) for (let k = 0; k < 3; k++) s += n[k] * t.normals![(q * 4 + v) * 3 + k]; if (s > 0) good++;
    }
    expect(good / t.count).toBeGreaterThan(0.995);
  });
});

describe("the ring of far land", () => {
  it("stands exactly where the real blocks do not", () => {
    const far = new FarLand(), stands = (rx: number, rz: number): boolean => gapTo(10, 10, rx, rz) < 90 && !(rx === 1 && rz === 0);
    far.setWorld(world as unknown as WorldView); settle(far, at(10, 10), stands);
    const shown = new Set([...(far as unknown as { tiles: Map<string, { shown: boolean }> }).tiles].filter(([, t]) => t.shown).map(([k]) => k)), n = Math.ceil(far.reach / S);
    expect(far.reach).toBe(farReach(phone));
    for (let rz = -n; rz <= n; rz++) for (let rx = -n; rx <= n; rx++) {
      const gap = gapTo(10, 10, rx, rz); if (gap >= far.reach) continue;
      expect(shown.has(`${rx},${rz}`), `${rx},${rz} at ${gap | 0}`).toBe(!(stands(rx, rz) && gap < phone.viewDistance - 4));
    }
    far.dispose();
  });
  it("keeps the same buffer on a long walk, and draws little", () => {
    const far = new FarLand(); far.setWorld(world as unknown as WorldView);
    for (let x = 0; x < 900; x += 6) { const f = at(x, x * 0.3, x * 0.01); far.step(f, desk, (rx, rz) => gapTo(x, x * 0.3, rx, rz) < desk.viewDistance); far.show(f, 16 / 9, true); }
    settle(far, at(900, 270), (rx, rz) => gapTo(900, 270, rx, rz) < desk.viewDistance, desk); far.show(at(900, 270), 16 / 9, true);
    const { free, tiles, room } = far as unknown as { free: { count: number }[]; tiles: Map<string, { count: number }>; room: number };
    expect([...tiles.values()].reduce((n, t) => n + t.count, 0) + free.reduce((n, f) => n + f.count, 0), "nothing is lost").toBe(room);
    expect(far.drawn).toBeGreaterThan(500); expect(far.drawn).toBeLessThan(30000);
    far.dispose();
  });
  it("has room on a phone for a minute's walk through woods and broken hills", () => {
    const land = new World(42), far = new FarLand(), near = phone.viewDistance - 4; far.setWorld(land as unknown as WorldView);
    const inner = far as unknown as { tiles: Map<string, { rx: number; rz: number; at: number; count: number }>; free: { at: number; count: number }[]; room: number; position: { array: Float32Array }; tone: { array: Uint8Array } };
    const stands = (x: number) => (rx: number, rz: number): boolean => gapTo(x, -900, rx, rz) < phone.viewDistance;
    settle(far, at(1100, -900), stands(1100));
    let missing = 0, looks = 0;
    for (let x = 1100; x < 1520; x += 7 / 30) {
      // Two calls a picture: a tile that waits its turn on a busy computer is not one that found no room.
      for (let i = 0; i < 2; i++) far.step(at(x, -900), phone, stands(x));
      if (++looks % 10) continue;
      const n = Math.ceil(far.reach / S), cx = Math.floor(x / S), cz = Math.floor(-900 / S);
      for (let rz = cz - n; rz <= cz + n; rz++) for (let rx = cx - n; rx <= cx + n; rx++) { const gap = gapTo(x, -900, rx, rz); if (gap >= near && gap < far.reach - 1 && !far.has(rx, rz)) missing++; }
    }
    expect(missing, "tiles missing, over all looks").toBeLessThan(10);
    const parts = [...inner.tiles.values(), ...inner.free].sort((a, b) => a.at - b.at); let end = 0;
    for (const p of parts) { expect(p.at, "side by side, none over another").toBe(end); end += p.count; }
    expect(end).toBe(inner.room);
    const { layout: own } = land.generator;
    for (const t of inner.tiles.values()) { const made = farTile(own, t.rx, t.rz); expect(inner.position.array.subarray(t.at * 12, (t.at + t.count) * 12), `${t.rx},${t.rz}`).toEqual(made.corners.slice(0, t.count * 12)); expect(inner.tone.array[t.at * 16]).toBe(made.tones[0]); }
    far.dispose();
  });
  it("leaves no hole on the horizon while a change of look cuts it anew, there and back", () => {
    const land = new World(42), far = new FarLand(), stands = (rx: number, rz: number): boolean => gapTo(1300, -900, rx, rz) < phone.viewDistance; far.setWorld(land as unknown as WorldView);
    const { tiles } = far as unknown as { tiles: Map<string, { shown: boolean; round: boolean; count: number }> }, seen = (): string[] => [...tiles].filter(([, t]) => t.shown).map(([k]) => k).sort();
    settle(far, at(1300, -900), stands); const whole = seen(); expect(whole.length).toBeGreaterThan(40);
    for (const round of [true, false]) {
      let steps = 0; do { far.step(at(1300, -900), phone, stands, round); expect(seen()).toEqual(whole); } while ([...tiles.values()].some((t) => t.shown && t.round !== round) && ++steps < 400);
      expect(steps).toBeLessThan(400); for (let i = 0; i < 60; i++) far.step(at(1300, -900), phone, stands, round);
      expect([...tiles.values()].every((t) => t.round === round)).toBe(true); expect([...tiles.values()].reduce((n, t) => n + t.count, 0)).toBeLessThan((far as unknown as { room: number }).room);
    }
    far.dispose();
  });
  it("does not work out a tile again and again that has no room", () => {
    const far = new FarLand(); let worked = 0;
    const counting = new Proxy(layout, { get: (o, k) => { worked++; const v = Reflect.get(o, k); return typeof v === "function" ? v.bind(o) : v; } });
    far.setWorld({ generator: { layout: counting } } as unknown as WorldView); far.step(at(0, 0), phone, () => false);
    const inner = far as unknown as { tiles: Map<string, unknown>; free: unknown[] }; inner.tiles.clear(); inner.free = [{ at: 0, count: 5 }];
    far.step(at(0, 0), phone, () => false); worked = 0;
    for (let i = 0; i < 20; i++) far.step(at(0, 0), phone, () => false);
    expect(worked).toBe(0); expect(inner.tiles.size).toBe(0); far.dispose();
  });
  it("is absent where nobody knows what lies there", () => {
    const far = new FarLand(); far.setWorld({ seed: 1 } as unknown as WorldView); far.step(at(0, 0), phone, () => true); expect(far.reach).toBe(0); far.dispose();
  });
});

describe("the air in front of it", () => {
  it("lets a thing at the end of the real land stand solid, and a far hill keep a quarter of itself", () => {
    for (const q of [phone, desk]) {
      const reach = q.viewDistance, far = farReach(q);
      expect(landEndAt(reach, far)).toBe(0); expect(airShareAt(reach, 1, 0, reach, 0, reach, far)).toBeLessThan(0.62);
      expect(airShareAt(far * 0.79, 1, 0, reach, 0, far * 0.79, far)).toBeLessThanOrEqual(FAR_MOST); expect(airShareAt(far * 0.96, 0, 0, reach, 0, far * 0.96, far)).toBeCloseTo(1, 6);
      let last = 0; for (let d = 0; d <= far; d += 2) { const now = airShareAt(d, 0.9, 0, reach, 0, d, far); expect(now).toBeGreaterThanOrEqual(last - 1e-9); last = now; }
    }
    expect(hazeMostAt(10, 72, 160)).toBe(HAZE_MOST); expect(FAR_MOST).toBeLessThan(0.78);
  });
});
