/**
 * A block that is being dug in Real (`cracks.ts`, `strike.ts`), through the pixel stage that draws it, and what flies off it.
 * The block stands alone in the numbers: a plain grey matter, level, so that all there is to see comes from the dig.
 */
import * as THREE from "three/webgpu";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { holdsOf } from "../../src/actors/people/hand-poses";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { makeState, type FrameView, type WorldView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { Particles } from "../../src/render/core/particles";
import { blockPaints } from "../../src/render/moments/paints";
import { CUT, SHAPE } from "../../src/render/moments/shapes";
import { cell } from "../../src/render/styles/real/cell";
import { drawCracks } from "../../src/render/styles/real/cracks";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { BEAT, CONTACT, Strike, breakOf, strikeAt } from "../../src/render/styles/real/strike";
import { Fn, attribute, float, varying, vec3, vec4 } from "../../src/render/styles/real/tsl";
import type { FrameNodes, RenderContext, StyleRenderer } from "../../src/render/types";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

type V3 = [number, number, number];
const AT: V3 = [110, 100, 110], GREY = 0.2, noise = buildNoiseTexture(), mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / Math.max(1, a.length);

function geometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry(); for (const name of ["position", "spot", "way", "block"]) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3), 3)); return g;
}
function matter(nodes: FrameNodes): THREE.NodeMaterial {
  const m = new THREE.NodeMaterial(), wp = varying(attribute("spot", "vec3"), "v_spot"), way = varying(attribute("way", "vec3"), "v_way"), own = varying(attribute("block", "vec3"), "v_block"); m.lights = m.fog = false;
  m.colorNode = Fn(() => {
    const face = way.toVar(), color = vec3(GREY).toVar(), open = float(1).toVar(), normal = way.toVar(), rough = float(0.5).toVar();
    drawCracks({ nodes, noise }, own.toVar(), color, open, normal, rough, face, wp.toVar(), vec4(0.5), vec4(0.5));
    cell.open.assign(open); cell.normal.assign(normal); cell.rough.assign(rough); return vec4(color, 1);
  })(); return m;
}
const looking = (eye: V3, at: V3): THREE.PerspectiveCamera => { const c = new THREE.PerspectiveCamera(); c.position.set(...eye); c.lookAt(...at); c.updateMatrixWorld(true); return c; };

describe("the picture of a dig", () => {
  const nodes = new FrameUniforms().nodes, camera = new THREE.PerspectiveCamera(), stages = new Stages(matter(nodes), geometry(), camera, ["realOpen", "realNormal", "realRough"]);
  const NORMAL: V3[] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], SIDE = 48;
  interface Seen { x: number; y: number; far: number; color: number; open: number; normal: V3; rough: number }
  const stand = (eye: V3, at: V3): void => { camera.position.set(...eye); camera.lookAt(...at); camera.updateMatrixWorld(true); };
  const dig = (w: number): void => { nodes.dig.value.set(...AT, w); };
  /** One side of a block, seen from where the camera stands. `far`: from the middle of the side. */
  function side(face: number, block: V3 = AT): Seen[] {
    const n = SIDE * SIDE, axis = face >> 1, spot = new Float32Array(n * 3), way = new Float32Array(n * 3), own = new Float32Array(n * 3), flat: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const s = ((i % SIDE) + 0.5) / SIDE, r = (Math.floor(i / SIDE) + 0.5) / SIDE, p: V3 = [...block]; p[axis === 0 ? 2 : 0] += s; p[axis === 1 ? 2 : 1] += r; if (!(face & 1)) p[axis] += 1;
      spot.set(p, i * 3); way.set(NORMAL[face], i * 3); own.set(block, i * 3); flat.push([s - 0.5, r - 0.5]);
    }
    const given: Record<string, Numbers> = { v_spot: spot, v_way: way, v_block: own }, { pixel } = stages;
    const out = pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, given[name] ?? new (whole ? Uint32Array : Float32Array)(n * size)])), n);
    return flat.map(([x, y], i) => ({ x, y, far: Math.hypot(x, y), color: out.color[i * 4], open: out.realOpen[i], normal: [out.realNormal[i * 3], out.realNormal[i * 3 + 1], out.realNormal[i * 3 + 2]], rough: out.realRough[i] }));
  }
  const touched = (all: readonly Seen[]): number => mean(all.map((p) => +(Math.abs(p.color - GREY) > GREY * 0.05 || p.open < 0.95)));
  const FRONT: V3 = [110.5, 100.5, 113], MIDDLE: V3 = [110.5, 100.5, 111];
  beforeEach(() => { dig(0); stand(FRONT, MIDDLE); side(4); });

  it("is whole on both kinds of graphics", () => {
    for (const webgl of [false, true]) { const { fragment } = shaderText(matter(nodes), webgl, geometry()); expect(readUnset(fragment), webgl ? "WebGL 2" : "WebGPU").toEqual([]); expect(fragment).not.toMatch(/undefined|NaN/); }
  });
  it("leaves every other block alone, and its own while nobody digs", () => {
    for (const p of side(4)) { expect(p.color).toBeCloseTo(GREY, 6); expect(p.open).toBe(1); }
    dig(0.9); for (const p of side(4, [111, 100, 110])) { expect(p.color).toBeCloseTo(GREY, 6); expect(p.open).toBe(1); expect(p.normal[2]).toBeCloseTo(1, 6); }
  });
  it("marks the struck side at the first blow and no other", () => {
    dig(0.12); expect(touched(side(4))).toBeGreaterThan(0.01);
    for (const face of [0, 1, 2, 3, 5]) expect(touched(side(face)), `side ${face}`).toBe(0);
  });
  it("spreads with every blow, and near the end round the corner too, but far less there", () => {
    const share = [0.12, 0.45, 1].map((w) => { dig(w); return touched(side(4)); }); expect(share[1]).toBeGreaterThan(share[0]); expect(share[2]).toBeGreaterThan(share[1]);
    const round = touched(side(0)); expect(round).toBeGreaterThan(0); expect(round).toBeLessThan(share[2] * 0.75);
  });
  it("has a hollow under the tool: rough fresh matter, less open than the block around it", () => {
    dig(1); const all = side(4), inside = all.filter((p) => p.far < 0.12), rim = all.filter((p) => p.far > 0.42);
    expect(mean(inside.map((p) => p.rough))).toBeGreaterThan(mean(rim.map((p) => p.rough)) + 0.1); expect(mean(inside.map((p) => p.open))).toBeLessThan(mean(rim.map((p) => p.open)) - 0.05);
    for (const p of all) { expect(Number.isFinite(p.color) && Number.isFinite(p.open)).toBe(true); expect(Math.hypot(...p.normal)).toBeCloseTo(1, 4); expect(p.open).toBeGreaterThan(0); expect(p.color).toBeGreaterThan(0); }
  });
  it("is deep: from the right the eye sees the walls on the left, and the other way round", () => {
    dig(1); side(4);   // the bite is made from the front and stays where it is
    const lean = (x: number): number => { stand([x, 100.5, 112.2], MIDDLE); return mean(side(4).filter((p) => p.far < 0.3).map((p) => p.normal[0])); };
    expect(lean(112.5)).toBeGreaterThan(lean(108.5) + 0.02);
  });
  it("leaves the rim of the side whole, also when the blow falls close to it", () => {
    stand([110.95, 100.5, 113], [110.95, 100.5, 111]); dig(1); const all = side(4), hollow = (p: Seen): boolean => p.open < 0.92;
    const rim = all.filter((p) => Math.max(Math.abs(p.x), Math.abs(p.y)) > 0.485), near = all.filter((p) => Math.hypot(p.x - 0.3, p.y) < 0.12); expect(rim.length).toBeGreaterThan(50);
    expect(mean(rim.map((p) => +hollow(p)))).toBeLessThan(mean(near.map((p) => +hollow(p))) * 0.5);
  });
  it("lies where the eye aims on the side, not in its middle", () => {
    stand([110.75, 100.7, 113], [110.75, 100.7, 111]); dig(0.5); const hollow = side(4).filter((p) => p.rough > 0.85 && p.open < 0.95);
    expect(hollow.length).toBeGreaterThan(10); expect(mean(hollow.map((p) => p.x))).toBeGreaterThan(0.08); expect(mean(hollow.map((p) => p.y))).toBeGreaterThan(0.04);
  });
});

describe("the bite", () => {
  const nodes = new FrameUniforms().nodes, world = (state: number): WorldView => ({ get: () => state }) as unknown as WorldView, eye = looking([110.6, 100.6, 113], [110.6, 100.6, 111]);
  let strike: Strike;
  beforeEach(() => { strike = new Strike(nodes); });
  const frame = (dig: number, time: number, face = 4, dt = 1 / 60): FrameView => ({
    dt, firstPerson: true, camera: { x: 110.6, y: 100.6, z: 113, yaw: 0, pitch: 0, fov: 75 }, target: { x: 110, y: 100, z: 110, face, dig }, actors: [{ id: 1, kind: "maker", action: "dig", actionTime: time, x: 110.6, y: 99, z: 113 }],
  }) as unknown as FrameView;
  const place = (): V3 => { const { x, y, z } = strike.at.value; return [x, y, z]; };

  it("is one for each set of uniforms", () => { expect(strikeAt(nodes)).toBe(strikeAt(nodes)); expect(strikeAt(new FrameUniforms().nodes)).not.toBe(strikeAt(nodes)); });
  it("lies on the side the rules name, even when the middle of the picture is elsewhere", () => {
    strike.tell(frame(0.5, 1), eye, world(BLOCK.stone)); expect(place()[2]).toBe(0.5); expect(place()[0]).toBeCloseTo(0.1, 5); expect(place()[1]).toBeCloseTo(0.1, 5);
    // A finger far beside the middle: the side is right, and the place is as near as it may be.
    strike = new Strike(nodes); strike.tell(frame(0.5, 1), looking([110.5, 100.5, 113], [114, 100.5, 111]), world(BLOCK.stone)); expect(place()[2]).toBe(0.5); expect(Math.abs(place()[0])).toBeLessThanOrEqual(0.3);
  });
  it.each([true, false])("uses the actual contact even away from the crosshair (first person %s)", (firstPerson) => {
    const f = frame(0.5, 1);
    f.firstPerson = firstPerson;
    f.target!.point = { x: 110.24, y: 100.72, z: 111 };
    strike.tell(f, looking([112, 102, 115], [110.65, 100.3, 111]), world(BLOCK.stone));
    expect(place()[0]).toBeCloseTo(-0.26);
    expect(place()[1]).toBeCloseTo(0.22);
    expect(place()[2]).toBe(0.5);
  });
  it("uses the middle of the side when the shoulder camera has no contact point", () => {
    strike.tell({ ...frame(0.5, 1), firstPerson: false }, looking([112.5, 102, 115], [111.5, 101, 111]), world(BLOCK.stone)); expect(place()).toEqual([0, 0, 0.5]);
  });
  it("stays where the first blow fell while the hand wanders, and goes when the digging stops", () => {
    strike.tell(frame(0.3, 1), eye, world(BLOCK.stone)); const was = place();
    strike.tell(frame(0.4, 1.1), looking([110.6, 100.6, 113], [110.3, 100.2, 111]), world(BLOCK.stone)); expect(place()).toEqual(was);
    strike.tell({ ...frame(0, 1.2), target: null }, eye, world(BLOCK.stone)); expect(strike.at.value.w).toBe(0);
  });
  it("follows the local swing behind the shoulder even with a partner mining beside the camera", () => {
    const f = frame(0.38, 0.1);
    f.firstPerson = false;
    f.camera.z += 3;
    f.actors = [...f.actors, { ...f.actors[0], id: 2, z: f.camera.z, actionTime: 0.75 }];
    strike.tell(f, eye, world(BLOCK.stone));
    expect(strike.at.value.w).toBe(0);
    f.actors[0].actionTime = 0.19;
    strike.tell(f, eye, world(BLOCK.stone));
    expect(strike.at.value.w).toBeGreaterThan(0);
  });
  it("finishes the old surface as the block breaks and never marks a replacement", () => {
    strike.tell(frame(.92, .14), eye, world(BLOCK.dirt));
    const where = place();
    strike.tell(frame(0, .18), eye, world(0));
    expect(strike.at.value.w).toBe(1);
    expect(place()).toEqual(where);
    strike.tell(frame(0, .2), eye, world(BLOCK.stone));
    expect(strike.at.value.w).toBe(0);
    strike.tell(frame(.85, .48), eye, world(BLOCK.stone));
    for (let i = 0; i < 10; i++) strike.tell(frame(0, .6 + i / 60), eye, world(0));
    expect(strike.at.value.w).toBe(0);
  });
  it("clears the bite immediately on release without a break", () => {
    strike.tell(frame(.73, .65), eye, world(BLOCK.stone));
    expect(strike.at.value.w).toBeGreaterThan(0);
    strike.tell(frame(0, .67), eye, world(BLOCK.stone));
    expect(strike.at.value.w).toBe(0);
  });
  it("gives way at the blows and not between them", () => {
    const seen: number[] = [], dt = 1 / 120, pace = 0.6; for (let i = 1; i <= 160; i++) { const t = i * dt; strike.tell(frame(t * pace, t, 4, dt), eye, world(BLOCK.stone)); seen.push(strike.at.value.w); }
    const at = (t: number): number => seen[Math.round(t / dt) - 1]; expect(at(CONTACT - 0.02)).toBe(0); expect(at(CONTACT + 0.1)).toBeGreaterThan(CONTACT * pace * 0.9);
    expect(at(CONTACT + BEAT - 0.02) - at(CONTACT + 0.15)).toBeLessThan(0.002); expect(at(CONTACT + BEAT + 0.1) - at(CONTACT + BEAT - 0.02)).toBeGreaterThan(BEAT * pace * 0.8);
    for (let i = 1; i < seen.length; i++) { expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]); expect(seen[i]).toBeLessThanOrEqual((i + 1) * dt * pace + 1e-6); }
  });
  it("shows a picture that stands still as far dug as it is", () => { strike.tell(frame(0.15, 0, 4, 0), eye, world(BLOCK.stone)); expect(strike.at.value.w).toBeCloseTo(0.15, 6); });
  it("lands when the arm is furthest out, whatever the hand holds", () => {
    for (const held of ["iron_pickaxe", "dirt", null]) {
      let best = 0, most = -Infinity; for (let t = 0; t < BEAT; t += 0.005) { const ahead = holdsOf({ action: "dig", actionTime: BEAT + t, draw: 0, offhand: null }, held).R!.at[2]; if (ahead > most) { most = ahead; best = t; } }
      expect(Math.abs(best - CONTACT), String(held)).toBeLessThan(0.025);
    }
  });
  it("splits a trunk along its grain, crumbles soil and shows what lies under bark and turf", () => {
    for (const [lies, axis] of [[0, 1], [1, 0], [2, 2]] as const) { const { grain, fresh } = breakOf(makeState(BLOCK.oak_log, lies), 4); for (let i = 0; i < 3; i++) if (i !== axis) expect(grain[i]).toBeGreaterThan(grain[axis] * 3); expect(fresh[3]).toBeGreaterThan(0.5); }
    expect(breakOf(BLOCK.oak_planks, 4).grain[0]).toBeLessThan(1); expect(breakOf(BLOCK.oak_planks, 0).grain[2]).toBeLessThan(1);
    expect(breakOf(BLOCK.dirt, 2).grain[3]).toBe(1); expect(breakOf(BLOCK.grass_block, 2).fresh[3]).toBeGreaterThan(0.5); expect(breakOf(BLOCK.stone, 4)).toEqual({ grain: [1, 1, 1, 0], fresh: [0, 0, 0, 0] });
  });
});

describe("what flies off", () => {
  const light = { lightAt: (_x: number, _y: number, _z: number, out = new THREE.Vector4()) => out.set(1, 0, 0, 0) }, rows = (p: Particles) => p as unknown as Record<"turn" | "place" | "fly", { data: Float32Array }>;
  // What a chip is made of is learned when Real is put together.
  beforeAll(() => { new Particles().attach({ id: "real", objectMaterial: () => new THREE.MeshBasicNodeMaterial() } as unknown as StyleRenderer, new THREE.Group(), {} as RenderContext); });
  const cut = (key: string, kind: "chip" | "chunk" | "dust" = "chip"): number => { const p = new Particles(), paints = blockPaints(BLOCKS[BLOCK[key]]); p.burst(kind, 0, 0, 0, 1, kind === "dust" ? paints.dust : paints.bits, light); return rows(p).turn.data[3]; };
  it("is splinters of wood, clods of soil and shards of stone, and to every other style a chip", () => {
    for (const key of ["oak_log", "birch_planks"]) for (const kind of ["chip", "chunk"] as const) expect(cut(key, kind), key).toBeCloseTo(CUT.splinter, 6);
    expect(cut("dirt")).toBeCloseTo(CUT.clod, 6); expect(cut("stone")).toBe(SHAPE.chip); expect(cut("oak_log", "dust")).toBe(SHAPE.puff);
    for (const c of Object.values(CUT)) expect(Math.round(c)).toBe(SHAPE.chip);
  });
  it("flies as it did: the same number of pieces, on the same ways, for wood and for stone", () => {
    const [a, b] = ["oak_log", "stone"].map((key) => { const p = new Particles(); p.burst("chip", 0, 5, 0, 12, blockPaints(BLOCKS[BLOCK[key]]).bits, light); p.step(1 / 60); return p; });
    expect(a.alive).toBe(b.alive); expect(rows(a).fly.data).toEqual(rows(b).fly.data); expect(rows(a).place.data).toEqual(rows(b).place.data);
  });
});
