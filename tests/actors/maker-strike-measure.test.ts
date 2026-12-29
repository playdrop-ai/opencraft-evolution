/** How far the blows of a maker reach, measured: from the eyes to the farthest point on a line of sight that the edge still lies on. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { DIG_AT, STRIKE_AT, type StyleId } from "../../src/contract";
import { strikeReach } from "../../src/sim/hands";
import { itemDef } from "../../src/content/items";
import { LEVEL, type BodyId } from "../../src/actors/people/cast";
import { Mover } from "../../src/actors/people/motion";
import { modelFor, moves, someone } from "./people-kit";

const kit = moves(), HERE = { x: 0, y: 0, z: 0, yaw: 0, zoom: 1 }, PITCHES = [-1.2, -0.8, -0.4, 0, 0.4, 0.8] as const;
async function blow(style: StyleId, body: BodyId, held: string, pitch: number, d: number): Promise<{ off: number; short: number; push: number }> {
  const act = held.endsWith("sword") ? "strike" : "dig", when = act === "strike" ? STRIKE_AT : DIG_AT, c = new THREE.Vector3(0, 1.62 + Math.sin(pitch) * d, Math.cos(pitch) * d), mover = new Mover(kit, await modelFor(body, LEVEL[style]), null, 3);
  mover.step(someone("idle", { held }), 1); for (const t of [0, 0.02, 0.05, when]) mover.step(someone(act, { held, actionTime: t, contact: c }), 1 / 60);
  const { short, push } = mover.striker!.report; return { off: mover.striker!.edge(held, HERE, new THREE.Vector3()).distanceTo(c), short, push };
}
async function reach(style: StyleId, body: BodyId, held: string, pitch: number): Promise<number> {
  let near = 0.4, far = 3; for (let i = 0; i < 9; i++) { const d = (near + far) / 2, { off } = await blow(style, body, held, pitch, d); if (off < 0.004) near = d; else far = d; } return near;
}
/** Metres, for pitches of -1.2, -0.8, -0.4, 0, 0.4 and 0.8 radians. A blow may never lose this reach. */
const REACH: readonly (readonly [style: StyleId, body: BodyId, held: string, metres: readonly number[]])[] = [
  ["pixel", "player", "iron_sword", [1.94, 2.06, 1.96, 1.78, 1.48, 1.19]], ["pixel", "player", "iron_axe", [1.66, 1.79, 1.7, 1.49, 1.17, 0.87]], ["pixel", "player", "iron_pickaxe", [1.72, 1.84, 1.75, 1.55, 1.23, 0.93]],
  ["pixel", "second", "iron_sword", [1.94, 2.06, 1.96, 1.78, 1.48, 1.19]], ["pixel", "second", "iron_axe", [1.66, 1.79, 1.7, 1.49, 1.17, 0.87]], ["pixel", "second", "iron_pickaxe", [1.72, 1.84, 1.75, 1.55, 1.23, 0.93]],
  ["voxel", "player", "iron_sword", [1.89, 1.92, 1.79, 1.62, 1.37, 1.12]], ["voxel", "player", "iron_axe", [1.71, 1.75, 1.61, 1.45, 1.18, 0.93]], ["voxel", "player", "iron_pickaxe", [1.72, 1.76, 1.62, 1.45, 1.19, 0.93]],
  ["voxel", "second", "iron_sword", [1.89, 1.92, 1.78, 1.62, 1.36, 1.11]], ["voxel", "second", "iron_axe", [1.72, 1.75, 1.61, 1.44, 1.17, 0.91]], ["voxel", "second", "iron_pickaxe", [1.72, 1.76, 1.61, 1.44, 1.17, 0.92]],
  ["toon", "player", "iron_sword", [1.87, 1.89, 1.77, 1.6, 1.35, 1.1]], ["toon", "player", "iron_axe", [1.65, 1.67, 1.55, 1.37, 1.1, 0.84]], ["toon", "player", "iron_pickaxe", [1.68, 1.71, 1.58, 1.41, 1.15, 0.89]],
  ["toon", "second", "iron_sword", [1.86, 1.88, 1.75, 1.59, 1.34, 1.1]], ["toon", "second", "iron_axe", [1.63, 1.65, 1.53, 1.35, 1.1, 0.85]], ["toon", "second", "iron_pickaxe", [1.67, 1.69, 1.56, 1.4, 1.14, 0.89]],
  ["real", "player", "iron_sword", [1.9, 1.91, 1.77, 1.57, 1.29, 1.02]], ["real", "player", "iron_axe", [1.74, 1.75, 1.6, 1.39, 1.1, 0.82]], ["real", "player", "iron_pickaxe", [1.74, 1.76, 1.6, 1.4, 1.11, 0.83]],
  ["real", "second", "iron_sword", [1.82, 1.83, 1.68, 1.5, 1.23, 0.98]], ["real", "second", "iron_axe", [1.65, 1.65, 1.51, 1.31, 1.03, 0.78]], ["real", "second", "iron_pickaxe", [1.65, 1.66, 1.51, 1.31, 1.03, 0.78]],
];

it("holds its measured reach in every look, and none of it is rubber", async () => {
  for (const [style, body, held, metres] of REACH) for (const [i, pitch] of PITCHES.entries()) {
    const got = await reach(style, body, held, pitch), name = `${style} ${body} ${held} at ${pitch}`;
    const max = strikeReach(itemDef(held)!.tool!, Math.sin(pitch));
    expect((await blow(style, body, held, pitch, max)).off, name).toBeLessThan(.005);
    expect(got, name).toBeGreaterThan(metres[i] - 0.01); expect(got, name).toBeLessThan(metres[i] + 0.06);
  }
}, 90_000);

it("reports the remaining gap to a distant focus without extending the arm past its joints", async () => {
  const blade = itemDef("iron_sword")!.tool!, range = blade.range;
  expect(range).toBeGreaterThan(strikeReach(blade, 0));
  for (const style of ["pixel", "voxel", "toon", "real"] as StyleId[]) { const b = await blow(style, "player", "iron_sword", 0, range); expect(b.push).toBe(1); expect(b.short, style).toBeGreaterThan(1); expect(Math.abs(b.off - b.short), style).toBeLessThan(0.01); }
});
