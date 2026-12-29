/** Tools of the Real look, forged for a close eye. The other looks have the same tools and know nothing of that. */
import { describe, expect, it } from "vitest";
import { itemModel } from "../../src/actors/items";
import { makeMesh } from "../../src/actors/mesh/make";
import type { MeshData } from "../../src/actors/mesh/sink";

const TIERS = ["wood", "stone", "iron", "gold", "diamond"], KINDS = ["pickaxe", "axe", "shovel", "hoe", "sword"], TOOLS = TIERS.flatMap((t) => KINDS.map((k) => `${t}_${k}`));
const mesh = (key: string, detail: 0 | 1 | 2 = 0): MeshData => makeMesh(`item:${key}`, "real", detail).solid;
/** Least and most of a tool along an axis, over the parts that one look shows. */
const reach = (key: string, look: "real" | "voxel", axis: number): [number, number] => { const all = itemModel(key).sculpt.groups.filter((g) => !g.looks || g.looks.includes(look)).flatMap((g) => g.add); return [Math.min(...all.map((p) => p.min[axis])), Math.max(...all.map((p) => p.max[axis]))]; };

describe("tools of the Real look", () => {
  it("have skins that look outward, with a sound way out at every corner", () => {
    for (const key of TOOLS) {
      const m = mesh(key), at = (i: number, k: number): number => m.position[i * 3 + k], n = (i: number, k: number): number => m.normal[i * 4 + k] / 32767; let wrong = 0, all = 0;
      for (let i = 0; i < m.position.length / 3; i++) { const l = Math.hypot(n(i, 0), n(i, 1), n(i, 2)); if (!(Math.abs(l - 1) < 0.01)) throw new Error(`${key}: corner ${i} looks nowhere (${l})`); }
      for (let t = 0; t < m.index.length; t += 3) {
        const [a, b, c] = [m.index[t], m.index[t + 1], m.index[t + 2]], u = [0, 1, 2].map((k) => at(b, k) - at(a, k)), v = [0, 1, 2].map((k) => at(c, k) - at(a, k)), f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...f); if (l < 1e-9) continue;
        all++; if (f.reduce((s, x, k) => s + (x / l) * (n(a, k) + n(b, k) + n(c, k)), 0) < 0) wrong++;
      }
      expect(wrong / all, key).toBeLessThan(0.002);
    }
  });
  it("are as long and as wide as in the other looks, so a blow meets what it met before", () => {
    for (const key of TOOLS) for (const axis of [1, 2]) { const [a, b] = reach(key, "real", axis), [c, d] = reach(key, "voxel", axis); expect(Math.abs(a - c), `${key} ${axis}`).toBeLessThan(0.006); expect(Math.abs(b - d), `${key} ${axis}`).toBeLessThan(0.006); }
  });
  it("are drawn as large as they say, and no head is a flat plate with a rim any more", () => {
    for (const key of TOOLS) {
      const m = mesh(key), all = (axis: number): number[] => Array.from({ length: m.position.length / 3 }, (_, i) => m.position[i * 3 + axis]);
      for (const axis of [1, 2]) { const v = all(axis), [c, d] = reach(key, "voxel", axis); expect(Math.abs(v.reduce((a, b) => Math.min(a, b)) - c), `${key} ${axis} least`).toBeLessThan(0.008); expect(Math.abs(v.reduce((a, b) => Math.max(a, b)) - d), `${key} ${axis} most`).toBeLessThan(0.008); }
    }
    // Ways that the skin of a head looks, counted in steps of six degrees about the haft and up and down: the plain head of the other looks has six, one for each side of a block.
    for (const [key, from, to] of [["iron_axe", 0.33, 0.55], ["iron_shovel", 0.42, 0.72], ["iron_hoe", 0.34, 0.47]] as const) {
      const m = mesh(key), ways = new Set<string>(); for (let i = 0; i < m.position.length / 3; i++) { const y = m.position[i * 3 + 1]; if (y < from || y > to || (key !== "iron_shovel" && m.position[i * 3 + 2] < 0.06)) continue; const [x, v, z] = [0, 1, 2].map((k) => m.normal[i * 4 + k] / 32767); ways.add(`${Math.round((Math.atan2(z, x) * 30) / Math.PI)},${Math.round((Math.asin(Math.max(-1, Math.min(1, v))) * 30) / Math.PI)}`); }
      expect(ways.size, key).toBeGreaterThan(24);
    }
  });
  it("cost most before the eye and little some steps away", () => {
    for (const key of TOOLS) { const near = mesh(key).index.length / 3, far = mesh(key, 1).index.length / 3; expect(near, key).toBeLessThan(5200); expect(far, key).toBeLessThan(1700); }
  });
  it("have blades of iron ground in planes that catch the sun one after the other, and edges that have met others", () => {
    const m = mesh("iron_sword"), ways = new Set<number>(); let edge = 0, nick = 1;
    for (let i = 0; i < m.position.length / 3; i++) {
      const [x, y, z] = [0, 1, 2].map((k) => m.position[i * 3 + k]); if (x <= 0 || y < 0.2 || y > 0.6 || Math.abs(z) > 0.043) continue;
      ways.add(Math.round((Math.atan2(m.normal[i * 4 + 2], m.normal[i * 4]) * 180) / Math.PI / 4)); if (x < 0.0006) { edge = Math.max(edge, Math.abs(z)); nick = Math.min(nick, Math.abs(z)); }
    }
    expect(ways.size).toBeGreaterThanOrEqual(5); expect(edge - nick).toBeGreaterThan(0.0015);
  });
  it("have flats with a little belly, so that light rolls over them, and none so round that it is a pipe", () => {
    // Over the broad side of an arm of a pick, and over the bevel of a blade: how far the skin turns from one long side of a face to the other, in degrees.
    const turn = (key: string, from: number, to: number, on: (y: number, z: number) => boolean): number[] => {
      const m = mesh(key), n = (i: number): number[] => [0, 1, 2].map((k) => m.normal[i * 4 + k] / 32767), out: number[] = [];
      for (let t = 0; t < m.index.length; t += 3) { const c = [0, 1, 2].map((k) => m.index[t + k]); if (!c.every((i) => m.position[i * 3] > from && m.position[i * 3] < to && on(m.position[i * 3 + 1], m.position[i * 3 + 2]))) continue; let most = 0; for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const [p, q] = [n(c[a]), n(c[b])]; most = Math.max(most, Math.acos(Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])) * 180 / Math.PI); } out.push(most); }
      return out;
    };
    const arm = turn("iron_pickaxe", 0.012, 0.03, (_y, z) => z > 0.08 && z < 0.16), bevel = turn("iron_sword", 0.0008, 0.0072, (y, z) => y > 0.2 && y < 0.6 && z > 0.02 && z < 0.0385);
    expect(arm.length).toBeGreaterThan(6); expect(bevel.length).toBeGreaterThan(6);
    for (const a of arm) { expect(a).toBeGreaterThan(8); expect(a).toBeLessThan(40); } for (const a of bevel) { expect(a).toBeGreaterThan(4); expect(a).toBeLessThan(12); }
  });
  it("have a point on one side of a pick and a chisel on the other", () => {
    const m = mesh("iron_pickaxe"), wide = (s: number): number => { let w = 0; for (let i = 0; i < m.position.length / 3; i++) if (m.position[i * 3 + 2] * s > 0.282) w = Math.max(w, Math.abs(m.position[i * 3])); return w; };
    expect(wide(1)).toBeGreaterThan(0); expect(wide(1)).toBeLessThan(0.006); expect(wide(-1)).toBeGreaterThan(0.012);
  });
});
