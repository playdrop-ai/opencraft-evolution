import { expect, it } from "vitest";
import { CarriedLamps, HandLight } from "../../src/render/styles/real/carried-lamps";
import { vec3, vec4 } from "../../src/render/styles/real/tsl";
import { Boxes, EYE, MIDNIGHT, Rig } from "./light-rig";

const upright = (x: number, y: number, z: number) => ({ place: [x, y, z] as const, spin: [0, 0, 0, 1] as [number, number, number, number], zoom: 1 });

it("moves the source with the actual shaft and the ring of a lantern", () => {
  const lamps = new CarriedLamps();
  lamps.begin();
  lamps.show(4, "torch", { ...upright(1, 3, 5), spin: [0, 0, Math.SQRT1_2, Math.SQRT1_2], zoom: 2 });
  lamps.show(5, "lantern", upright(6, 7, 8));
  lamps.show(9, "iron_sword", upright(0, 0, 0));
  lamps.finish();
  const [torch, lantern] = lamps.current;
  expect(lamps.current).toHaveLength(2);
  expect(torch.x).toBeCloseTo(0.3); expect(torch.y).toBeCloseTo(3); expect(torch.z).toBeCloseTo(5);
  expect(lantern.y).toBeCloseTo(7.09);
  const initial = lamps.version;
  lamps.begin(); lamps.show(5, "lantern", upright(8, 7, 8)); lamps.show(4, "torch", upright(4, 5, 6)); lamps.finish();
  expect(lamps.version).toBe(initial);
  expect(lamps.current[1]).toBe(torch); expect(torch.x).toBe(4);
  lamps.begin(); lamps.show(5, "lantern", upright(8, 7, 8)); lamps.finish();
  expect(lamps.version).toBeGreaterThan(initial);
  expect(lamps.current).toEqual([lantern]);
  lamps.clear(); expect(lamps.current).toHaveLength(0);
});

it("lights an open doorway and stops on the near side when the door closes", () => {
  const world = new Boxes(), lamps = new CarriedLamps();
  const eye = { x: 6.5, y: 84.5, z: 3.5 };
  const carry = (variant: number) => {
    world.put(6, 84, 3, "oak_door", variant);
    lamps.begin();
    // The source has moved into the next cell. Check the entire path, not just the end.
    lamps.show(4, "torch", upright(6.5, 84.15, 4.1), world.view, eye);
    lamps.finish();
    return lamps.current[0].z;
  };
  expect(carry(6)).toBeCloseTo(4.1);
  expect(carry(2)).toBeGreaterThan(3.5);
  expect(carry(2)).toBeLessThan(4);
  expect(carry(6)).toBeCloseTo(4.1);
});

it("brings a light back to this side of a wall when pressed against it", () => {
  const world = new Boxes(), lamps = new CarriedLamps();
  world.put(6, 84, 3, "limestone");
  const pose = upright(6.15, 84.15, 3.5);
  lamps.begin();
  lamps.show(1, "torch", pose, world.view, { x: 5.8, y: 84.5, z: 3.5 });
  lamps.show(2, "torch", pose, world.view);
  lamps.finish();
  expect(lamps.current).toHaveLength(1);
  expect(lamps.current[0].x).toBeLessThan(6);
  expect(lamps.current[0].x).toBeGreaterThan(5.8);
});

it("gives the fallback renderer the nearest visible flame and clears it on the same frame", () => {
  const room = new Boxes(82), light = new HandLight(), eye = { x: 8.5, y: 84.5, z: 20.5 };
  const lamps = light.carried;
  lamps.begin();
  lamps.show(1, "torch", upright(8.5, 84.15, 17.5));
  lamps.show(2, "lantern", upright(13.5, 84.41, 20.5));
  lamps.finish();
  light.update(room.view, eye);
  expect(light.point.value.z).toBeCloseTo(17.5);
  expect(light.light.value.x).toBeGreaterThan(1);
  room.put(8, 84, 19, "limestone");
  light.update(room.view, eye);
  expect(light.point.value.x).toBeCloseTo(13.5);
  room.put(9, 84, 20, "limestone");
  light.update(room.view, eye);
  expect(light.light.value.length()).toBe(0);
  room.put(8, 84, 19, "glass");
  light.update(room.view, eye);
  expect(light.light.value.x).toBeGreaterThan(1);
  lamps.clear();
  light.update(room.view, eye);
  expect(light.light.value.length()).toBe(0);
});

it("lights the floor without a block edit, moves between frames, is blocked by a wall and vanishes when put away", () => {
  const world = new Boxes(82).fill([5, 83, 18], [12, 87, 18], "limestone");
  const rig = new Rig(world, EYE, MIDNIGHT).run(16), lamps = rig.volume.carried;
  const light = rig.ask((p) => {
    const result = vec3(0).toVar();
    rig.volume.lamps(p.xyz, vec3(0, 1, 0), p.w, p.w, vec3(0), (dir, rgb) => result.addAssign(rgb.mul(dir.y.max(0))));
    return vec4(result, 1);
  });
  const samples = () => light(...[[8.5, 83, 20.5], [11.5, 83, 20.5], [8.5, 83, 17.5]].map((p) => ({ p: p as [number, number, number], n: [0, 1, 0] as const })));
  expect(samples()[0][0]).toBe(0);
  const here = (x: number) => {
    lamps.begin(); lamps.show(1, "torch", upright(x, 84.15, 20.5), world.view); lamps.finish();
    rig.run(1);
    return samples();
  };
  const [a, b, through] = here(8.5);
  // Even directly below a moving light there is no upright base.
  expect(a[0]).toBeGreaterThan(1);
  expect(a[0]).toBeGreaterThan(a[2] * 2);
  expect(a[0]).toBeGreaterThan(b[0] * 4);
  expect(through[0]).toBe(0);
  const [c, d] = here(11.5);
  expect(d[0]).toBeGreaterThan(c[0] * 4);
  here(71.5); rig.run(8);
  expect(samples()[1][0]).toBe(0);
  here(11.5); rig.run(8);
  expect(samples()[1][0]).toBeGreaterThan(1);
  lamps.begin(); lamps.finish(); rig.run(1);
  expect(samples()[1][0]).toBe(0);
  expect(rig.volume.occupancy.nearestLamps(...EYE, 16)).toHaveLength(0);
  rig.dispose();
});
