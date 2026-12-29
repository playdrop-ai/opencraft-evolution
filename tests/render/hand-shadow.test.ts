/** The shadow that one's own hands and what they hold throw on each other in the Real look, held against rays to the sun. */
import * as THREE from "three/webgpu";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { ActorView } from "../../src/contract";
import { serve } from "../actors/people-kit";
import { HandRig } from "./hand-rig";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
let rig: HandRig;
beforeAll(async () => { serve(); rig = await new HandRig().open(); });
afterAll(() => { rig.close(); vi.unstubAllGlobals(); });

type Way = readonly [number, number, number];
const HIGH: Way = [0.4, 0.8, 0.35], BACK: Way = [-0.6, 0.5, -0.4];
/** A place, and four around it as far off as an edge is soft: two points of the map. */
const around = (): [number, number][] => { const d = 2 * rig.map.texel.value; return [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]]; };
const facing =(facet: Float32Array, i: number): number => -(facet[i * 4] * rig.map.away.value.x + facet[i * 4 + 1] * rig.map.away.value.y + facet[i * 4 + 2] * rig.map.away.value.z);

describe("one's own hands in the sun", () => {
  it.each([["iron_pickaxe", {}, HIGH], ["iron_sword", {}, BACK], ["iron_axe", {}, BACK], ["torch", {}, BACK], ["bow", {}, HIGH], [null, {}, BACK], ["iron_sword", { offhand: "shield" }, HIGH]] as [string | null, Partial<ActorView>, Way][])("are as dark and as light as rays say: %s %o", async (held, more, sun) => {
    await rig.show(held, sun, more);
    const casts = rig.casts(), seen = rig.look(casts), share = rig.share(rig.fill(casts), seen), gap = rig.truth(casts, seen, around(), 0.0001), n = 5;
    // Weighed by how squarely the sun meets a facet: that is what one sees of an error. An edge is soft by a point or two, so `deep` and `clear` count only what lies well inside.
    const sum = { all: 0, open: 0, want: 0, clear: 0, bright: 0, deep: 0, leak: 0, close: 0, sealed: 0 };
    for (let i = 0; i < seen.count; i++) {
      const w = facing(seen.facet, i), s = share[i * 2], g = gap.subarray(i * n, i * n + n); if (w < 0.05) continue; sum.all += w; sum.open += w * s; if (!g[0]) sum.want += w;
      if (g.every((x) => !x)) { sum.clear += w; sum.bright += w * s; } else if (g.every((x) => x)) { sum.deep += w; sum.leak += w * s; } if (g[0] && g[0] < 0.001) { sum.close += w; sum.sealed += w * (1 - s); }
    }
    const what = JSON.stringify(sum); expect(seen.count, what).toBeGreaterThan(1000);
    // Most is lost where the sun only grazes the ridge of a blade: there a shadow has to lie deeper to be told from the blade itself.
    expect(Math.abs(sum.open - sum.want) / sum.all, what).toBeLessThan(0.01); expect(sum.bright / sum.clear, what).toBeGreaterThan(0.995); expect(sum.leak, what).toBeLessThan(sum.deep * 0.1 + 0.5);
    // Fingers on a grip: less than a millimetre from what shades them.
    expect(sum.sealed, what).toBeGreaterThan(sum.close * 0.6);
  });

  it("wear their shadows without a flicker on the way", async () => {
    const step = (k: number): Partial<ActorView> => ({ action: "walk", vz: -4, stride: 0.7 + k / 15, actionTime: 0.3 + k / 60, yaw: Math.PI + k * 0.01 });
    await rig.show("iron_pickaxe", HIGH); for (let k = 0; k < 20; k++) rig.frame("iron_pickaxe", HIGH, step(k), { yaw: k * 0.01 });
    let casts = rig.casts(), last: Float32Array | null = null, real: Float32Array | null = null, asked = 0, moved = 0, jumps = 0, still = 0, worst = 0; const skin = rig.look(casts, 3), n = 5;
    for (let k = 20; k < 28; k++) {
      const texel = rig.map.texel.value; rig.frame("iron_pickaxe", HIGH, step(k), { yaw: k * 0.01 }); expect(rig.map.texel.value).toBe(texel);
      casts = rig.casts(); const at = rig.follow(casts, skin), share = rig.share(rig.fill(casts), at), gap = rig.truth(casts, at, around(), 0.0001);
      if (last) for (let i = 0; i < skin.count; i++) if (facing(at.facet, i) > 0.12) {
        const d = Math.abs(share[i * 2] - last[i * 2]); asked++; moved += d; if (d > 0.5) jumps++;
        const both = [...gap.subarray(i * n, i * n + n), ...real!.subarray(i * n, i * n + n)]; if (both.every((x) => !x) || both.every((x) => x)) { still += d; worst = Math.max(worst, d); }
      }
      last = share; real = gap;
    }
    // A spot of skin that no edge passes keeps its light, however the points of the map lie on it. An edge goes over the others in small steps.
    expect(asked).toBeGreaterThan(5000); expect(still / asked).toBeLessThan(0.0003); expect(worst).toBeLessThan(0.2); expect(moved / asked).toBeLessThan(0.006); expect(jumps / asked).toBeLessThan(0.0005);
  });

  it("have all that shows of them inside the map", async () => {
    for (const [held, sun] of [["iron_pickaxe", HIGH], ["bow", BACK]] as const) {
      await rig.show(held, sun); const seen = rig.look(rig.casts(), 8), side = rig.map.points.value * rig.map.texel.value, v = new THREE.Vector3(), edge = 3 * rig.map.texel.value; expect(rig.map.texel.value).toBeLessThan(0.0007);
      for (let i = 0; i < seen.count; i++) { v.fromArray(seen.place, i * 4).sub(rig.map.start.value); for (const axis of [rig.map.right.value, rig.map.down.value]) { expect(v.dot(axis)).toBeGreaterThan(edge); expect(v.dot(axis)).toBeLessThan(side - edge); } }
    }
  });
});
