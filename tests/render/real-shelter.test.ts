import { describe, expect, it } from "vitest";
import { makeState, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { Occupancy } from "../../src/render/styles/real/occupancy";
import { followSky, SkyAccess } from "../../src/render/styles/real/shelter";

it("adjusts smoothly under leaves and opens the iris quickly when the roof closes", () => {
  expect(followSky(1, 0, 0, true)).toBe(0);
  expect(followSky(1, 0, 0, false)).toBe(1);
  expect(followSky(0, 1 / 32, 1 / 60, false)).toBeLessThan(.0013);
  for (const hz of [20, 30, 60, 120]) {
    let visible = 1;
    for (let i = 0; i < hz; i++) visible = followSky(visible, 0, 1 / hz, false);
    expect(visible).toBeGreaterThan(0);
    expect(visible).toBeLessThan(.022);
    for (let i = 0; i < hz; i++) visible = followSky(visible, 1, 1 / hz, false);
    expect(visible).toBeGreaterThan(.978);
    expect(visible).toBeLessThan(1);
  }
});

const eye = { x: 0.5, y: 62.5, z: 0.5 };
const stone = makeState(BLOCK.stone);

function room(): Occupancy {
  const grid = new Occupancy();
  const world: WorldView = {
    seed: 1, isLoaded: () => true, light: () => 0xf000, top: () => 65,
    get(x, y, z) {
      if (Math.abs(x) > 4 || Math.abs(z) > 4 || y < 60 || y > 65) return 0;
      if (x === 0 && z === 0 && y === 60) return makeState(BLOCK.lava);
      if (Math.abs(x) === 4 || Math.abs(z) === 4 || y === 60 || y === 65) return stone;
      return 0;
    },
  };
  for (let i = 0; i < 40; i++) grid.follow(world, 0, 0, 8);
  return grid;
}

describe("Real camera exposure", () => {
  it("keeps an enclosed room dark to the sky even with flood light coming through the floor", () => {
    const access = new SkyAccess(), grid = room();
    expect(access.at(grid, eye, 0.32, false)).toBe(0);
    for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) grid.set(x, 65, z, 0);
    let visible = 0;
    for (let i = 0; i < 8; i++) visible = access.at(grid, eye, 0.8, false);
    expect(visible).toBeGreaterThan(0.12);
    expect(visible).toBeLessThan(0.8);
    expect(access.at(grid, { ...eye, y: 70 }, 1, true)).toBe(1);
    expect(access.at(grid, eye, 0.8, true)).toBe(visible);
  });

  it("keeps a single skylight visible when walking across the room", () => {
    const access = new SkyAccess(), grid = room();
    grid.set(0, 65, 0, 0);
    // Seen from below, the 1 by 1 opening at the top is 3.5 m away.
    // Its solid angle is four rectangular quadrants of side 0.5.
    const exact = 4 * Math.atan(0.25 / (3.5 * Math.sqrt(3.5 ** 2 + 0.5))) / (2 * Math.PI);
    expect(Math.abs(access.at(grid, eye, 1, true) - exact)).toBeLessThan(0.003);
    let last = access.at(grid, { ...eye, x: -1 }, 1, true);
    for (let i = 1; i <= 60; i++) {
      const visible = access.at(grid, { ...eye, x: -1 + i * 0.05 }, 1, false);
      expect(visible).toBeGreaterThan(0);
      expect(Math.abs(visible - last)).toBeLessThan(0.007);
      last = visible;
    }
    grid.set(0, 65, 0, stone);
    for (let i = 0; i < 8; i++) last = access.at(grid, eye, 1, false);
    expect(last).toBe(0);
  });

  it("samples the horizon and zenith in each update after a cut", () => {
    const access = new SkyAccess();
    let up = 0, side = 0;
    const sky = { march: (_x: number, _y: number, _z: number, _dx: number, dy: number) => {
      if (dy < 0.1) side++;
      if (dy > 0.9) up++;
      return null;
    } };
    expect(access.at(sky, eye, 1, true)).toBe(1);
    for (let i = 0; i < 8; i++) {
      up = side = 0;
      expect(access.at(sky, eye, 1, false)).toBe(1);
      expect(Math.min(up, side)).toBeGreaterThan(0);
    }
  });

  it("uses the world's estimate until the tracer is warm, then samples immediately", () => {
    const access = new SkyAccess();
    let calls = 0;
    const closed = { march: () => { calls++; return { id: BLOCK.stone, t: 1, axis: 1 }; } };
    expect(access.at(null, eye, 0.5, false)).toBeCloseTo(0.5 ** 1.6);
    expect(access.at(closed, eye, 1, false)).toBe(0);
    const first = calls;
    access.at(closed, eye, 1, false);
    expect(calls - first).toBeLessThan(first);
    expect(access.at(null, eye, 1, false)).toBe(1);
    expect(access.at(closed, eye, 1, false)).toBe(0);
  });

  it("admits filtered light under trees and never raises a low estimate", () => {
    const canopy = { march: () => ({ id: BLOCK.oak_leaves, t: 3, axis: 1 }) };
    const access = new SkyAccess();
    expect(access.at(canopy, eye, 1, false)).toBeCloseTo(0.25);
    expect(access.at(canopy, eye, 0.1, false)).toBeCloseTo(0.1 ** 1.6);
    expect(access.at(canopy, eye, 0, true)).toBe(0);
  });
});
