import { expect, it } from "vitest";
import { makeState } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { TerrainStore } from "../../src/render/core/terrain";
import { FLAMES, lampAt } from "../../src/render/core/camps";
import { PlacedLights } from "../../src/render/styles/real/placed-lights";
import { meshBuffers } from "../../src/world/protocol";
import { V_DIMMED, V_UPPER, V_WALL } from "../../src/world/variants";
import { World } from "../../src/world/world";

it("lights only fixtures in the mesh being drawn, including fixtures over chunk boundaries", () => {
  const w = new World(5), terrain = new TerrainStore(), lights = new PlacedLights();
  w.load(-16, -16, 4);
  const eye = { x: -16.5, y: 104, z: -2.5 };
  const keys = [...FLAMES.keys()];
  const states = keys.map((id) => makeState(id, id === BLOCK.torch ? V_WALL | 2 : id === BLOCK.lantern ? V_UPPER : 0));
  const put = (i: number, state: number): void => { w.setBlock(-18 + i, 104, -1, state); };
  const wanted = states.map((s, i) => lampAt(-18 + i, 104, -1, s));
  states.forEach((s, i) => put(i, s));
  const first = w.meshRegion(-1, -1);
  expect(meshBuffers(first)).toContain(first.skin.fixtures!.buffer);
  terrain.setRegion({ ...first, version: 1 });
  lights.update(terrain, eye);
  for (const l of wanted) expect(lights.lamps).toContainEqual(l);
  const count = lights.lamps.length, version = lights.version;
  const torch = keys.indexOf(BLOCK.torch), hearth = keys.indexOf(BLOCK.campfire);
  put(torch, 0);
  put(hearth, makeState(BLOCK.campfire, V_DIMMED));
  // A later edit is already known to the simulation, but not visible yet.
  lights.update(terrain, eye);
  expect(lights.version).toBe(version);
  expect(lights.lamps).toContainEqual(wanted[torch]);
  terrain.setRegion({ ...w.meshRegion(-1, -1), version: 2 });
  lights.update(terrain, eye);
  expect(lights.lamps).toHaveLength(count - 2);
  expect(lights.lamps).not.toContainEqual(wanted[torch]);
  expect(lights.lamps).not.toContainEqual(wanted[hearth]);
  expect(lights.lamps).toContainEqual(wanted[keys.indexOf(BLOCK.lantern)]);
  const removed = lights.version;
  terrain.setRegion({ ...first, version: 1 });
  lights.update(terrain, eye);
  expect(lights.version).toBe(removed);
  put(torch, states[torch]);
  put(hearth, states[hearth]);
  terrain.setRegion({ ...w.meshRegion(-1, -1), version: 3 });
  lights.update(terrain, eye);
  expect(lights.lamps).toHaveLength(count);
  terrain.clear();
  lights.update(terrain, eye);
  expect(lights.lamps).toEqual([]);
  terrain.dispose();
});

it("limits the lamps in a dense build and keeps the ones closest to the eye", () => {
  const fixtures = new Uint32Array(32 * 32 * 2);
  for (let i = 0; i < 1024; i++) fixtures.set([i | (64 << 10), BLOCK.torch], i * 2);
  const empty = new Uint32Array();
  const r = { key: "0,0", x: 0, z: 0, minY: 64, maxY: 65, version: 1,
    skin: { fixtures, built: 0, cut: 0, open: 0, ground: empty, leaves: empty, plants: empty } };
  const terrain = { stamp: 1, land: () => [r] }, lights = new PlacedLights();
  for (const x of [0, 31, 0]) {
    lights.update(terrain, { x, y: 64, z: 16 });
    expect(lights.lamps.length).toBeLessThan(512);
    expect(lights.lamps).toContainEqual(lampAt(x, 64, 16, BLOCK.torch));
    expect(lights.lamps).not.toContainEqual(lampAt(31 - x, 64, 16, BLOCK.torch));
  }
});
