/** Placing, digging and diving: a new block sits down with weight in every look, cracks show from the first blows, and water closes over the eye with a burst. */
import * as THREE from "three/webgpu";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { STYLES, type FrameView, type SimEvent, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { POOL, Particles } from "../../src/render/core/particles";
import { Moments } from "../../src/render/moments/moments";
import { GONE, MEET, away, frameGeometry, frames } from "../../src/render/moments/settle";
import { SHAPE, shapeGeometry } from "../../src/render/moments/shapes";
import { CRACKS } from "../../src/render/styles/real/cracks";
import { mockRenderer } from "../actors/hands-gl";

vi.setConfig({ testTimeout: 90_000 });
const flat = (extra: Record<string, number> = {}): WorldView => ({
  get: (x: number, y: number, z: number) => extra[`${x},${y},${z}`] ?? (y < 10 ? BLOCK.stone : 0), light: () => 0xf000, isLoaded: () => true, top: () => 9,
} as unknown as WorldView);
const light = (_x: number, _y: number, _z: number, out = new THREE.Vector4()): THREE.Vector4 => out.set(1, 0, 0, 0);
const frame = (over: Partial<FrameView> = {}, vy = 0): FrameView => ({
  time: 1, dt: 1 / 60, dayPhase: 0.25, daylight: 1, sunDir: { x: 0.4, y: 0.8, z: 0.2 }, hush: 0, region: "plains", underwater: false, target: null, held: null, drops: [], cords: [], firstPerson: true,
  actors: [{ id: 1, kind: "maker", x: 0, y: 11, z: 0, yaw: 0, pitch: 0, vx: 0, vy, vz: 0, action: "fall", actionTime: 0, stride: 0, held: null, hurt: 0, tint: 0 }], camera: { x: 0, y: 12, z: 0, yaw: 0, pitch: 0, fov: 75 }, ...over,
}) as unknown as FrameView;
const put = (block: number, x = 0, y = 10, z = -3): SimEvent => ({ type: "blockChanged", by: 1, edit: { x, y, z, state: block, before: 0 } });

describe("a placed block", () => {
  let loose: Particles, m: Moments;
  const fresh = (calm = false, extra: Record<string, number> = {}) => { loose = new Particles(); loose.setLimit(POOL); m = new Moments(loose, light); m.asks = false; m.calm = calm; m.setWorld(flat(extra)); m.step(frame(), 1 / 60, 1); };
  beforeEach(() => fresh());
  /** Where everything loose is, `[x, y, z]`. */
  const spots = (): number[][] => { const row = (loose as unknown as { place: { data: Float32Array } }).place.data; return Array.from({ length: loose.alive }, (_, i) => [...row.slice(i * 4, i * 4 + 3)]); };

  it("gets its frame at once, for a third of a second, and it falls into place", () => {
    m.handle(put(BLOCK.stone_bricks)); expect(m.seat.since).toBe(0);
    let last = away(0); expect(last).toBe(1);
    for (let t = 0.005; t < MEET; t += 0.005) { expect(away(t)).toBeLessThan(last); last = away(t); }
    expect(away(MEET)).toBe(0); expect(away(1)).toBe(0); expect(MEET).toBeLessThan(0.1); expect(GONE).toBeLessThan(0.4);
    // Falling: it covers more way in the second half than in the first.
    expect(away(0) - away(MEET / 2)).toBeLessThan(away(MEET / 2) - away(MEET));
    for (let i = 0; i < 60; i++) m.step(frame({ time: 1 + i / 60 }), 1 / 60, 1);
    expect(m.seat.since).toBe(Infinity);
  });
  it("throws a skirt of dust and crumbs, more than twice as much as a flower does", () => {
    const before = loose.alive; m.handle(put(BLOCK.stone_bricks)); const brick = loose.alive - before;
    expect(brick).toBeGreaterThanOrEqual(24);
    fresh(); const none = loose.alive; m.handle(put(BLOCK.poppy)); expect((loose.alive - none) * 2).toBeLessThan(brick);
    fresh(); const from = loose.alive; m.handle(put(BLOCK.stone_bricks)); for (const [, y] of spots().slice(from)) expect(y).toBeLessThan(10.2);
  });
  it("has no moving frame for a flower or for players who asked for less motion, but still a little dust", () => {
    m.handle(put(BLOCK.poppy)); expect(m.seat.since).toBe(Infinity); expect(frames("plant")).toBe(false); expect(frames("cube")).toBe(true);
    fresh(true); const none = loose.alive; m.handle(put(BLOCK.stone_bricks)); expect(m.seat.since).toBe(Infinity); expect(loose.alive).toBeGreaterThan(none);
  });
  it("is left alone when it is broken, or when nobody put it there", () => {
    m.handle({ type: "blockChanged", by: 1, edit: { x: 0, y: 9, z: -3, state: 0, before: BLOCK.stone } }); expect(m.seat.since).toBe(Infinity);
    m.handle({ ...put(BLOCK.stone_bricks), by: 0 } as SimEvent); expect(m.seat.since).toBe(Infinity);
  });
  it("is framed in the language of each look, and cheaply", () => {
    for (const id of STYLES) {
      const g = frameGeometry(id), spot = g.getAttribute("spot"), n = (g.index?.count ?? spot.count) / 3;
      expect(n, id).toBeGreaterThan(100); expect(n, id).toBeLessThan(1500);
      if (id === "real") continue;
      // Every piece belongs to an edge of the block: at least two of its three coordinates are on the outside.
      for (let i = 0; i < spot.count; i++) expect([spot.getX(i), spot.getY(i), spot.getZ(i)].filter((v) => Math.abs(Math.abs(v) - 0.5) < 0.07).length, id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("water closes over the eye", () => {
  const lake = (): WorldView => ({ ...flat(), get: (_x: number, y: number) => (y < 6 ? BLOCK.stone : y < 16 ? BLOCK.water : 0) }) as unknown as WorldView;
  const dive = (vy: number, calm = false, firstPerson = true): number => {
    const loose = new Particles(); loose.setLimit(POOL); const m = new Moments(loose, light); m.asks = false; m.calm = calm; m.setWorld(lake());
    for (let i = 0; i < 4; i++) m.step(frame({ firstPerson }, vy), 1 / 60, 1);
    const before = loose.alive; m.step(frame({ underwater: true, firstPerson }, vy * 0.4), 1 / 60, 1);
    return loose.alive - before;
  };
  it("with a burst that grows with the fall", () => {
    expect(dive(0)).toBeGreaterThan(15); expect(dive(-6)).toBeGreaterThan(dive(0)); expect(dive(-14)).toBeGreaterThan(dive(-6)); expect(dive(-14)).toBeGreaterThan(70);
  });
  it("more quietly for players who asked for less motion, and not at all when seen from outside", () => {
    expect(dive(-14, true)).toBeLessThan(dive(-14) / 2); expect(dive(-14, true)).toBeGreaterThan(5); expect(dive(-14, false, false)).toBeLessThan(10);
  });
  it("only at the moment itself, not when a game starts under water", () => {
    const loose = new Particles(); loose.setLimit(POOL); const m = new Moments(loose, light); m.asks = false; m.setWorld(lake());
    m.step(frame({ underwater: true }), 1 / 60, 1); expect(loose.alive).toBeLessThan(10);
  });
});

describe("what loose things look like", () => {
  it("lets Toon's shards wear a rim of brass, and nothing close to the eye fill the view", async () => {
    const { renderer, shaders } = await mockRenderer(), camera = new THREE.PerspectiveCamera(); camera.position.z = 5;
    const text: Record<string, string> = {};
    for (const id of STYLES) {
      const loose = new Particles(), scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root); loose.setLimit(POOL);
      loose.attach({ id, objectMaterial: (look: { key: string; positionNode: unknown; colorNode: unknown }) => { const m = new THREE.MeshBasicNodeMaterial(); m.positionNode = look.positionNode as never; m.colorNode = look.colorNode as never; return m; } } as never, root, {} as never);
      loose.burst("chip", 0, 0, 0, 5, [[1, 0, 0]] as never, { lightAt: light } as never);
      root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.visible = true; });
      shaders.length = 0; renderer.render(scene, camera); text[id] = shaders.join("\n");
      expect(text[id], id).toContain("cameraPosition");
    }
    // #ffdf9a in linear light: the wire of an enamel block.
    const brass = new THREE.Color("#ffdf9a"), said = (t: string) => t.includes(brass.g.toFixed(4).slice(0, 5)) && t.includes(brass.b.toFixed(4).slice(0, 5));
    expect(said(text.toon)).toBe(true); expect(said(text.voxel)).toBe(false);
  });
  it("cuts Toon's shards with a flat rim that the brass can sit on, and tips well above it", () => {
    const g = shapeGeometry("toon"), part = (g.userData.parts as Record<number, { start: number; count: number }>)[SHAPE.chip], p = g.getAttribute("position"), high = Array.from({ length: part.count }, (_, i) => Math.abs(p.getY(part.start + i)));
    expect(high.filter((y) => y < 0.055).length).toBeGreaterThan(part.count / 2); expect(Math.max(...high)).toBeGreaterThan(0.12);
    for (const y of high) expect(y < 0.055 || y > 0.075).toBe(true);
  });
});

describe("cracks in Real", () => {
  const ease = (from: number, to: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
  const share = (w: number, far: number) => { const reach = Math.sqrt(w) * CRACKS.spread + CRACKS.from; return ease(reach, reach - CRACKS.soft, far); };
  it("stand in the middle of a side from the first blows, half a block from the middle of the block", () => {
    expect(share(0.05, 0.5)).toBeGreaterThan(0.3); expect(share(0.15, 0.5)).toBeGreaterThan(0.95); expect(share(0.3, 0.5)).toBe(1);
  });
  it("reach the corners only at the end, and never shrink", () => {
    const corner = Math.sqrt(0.75);
    expect(share(0.3, corner)).toBe(0); expect(share(1, corner)).toBeGreaterThan(0.6);
    for (let w = 0; w < 1; w += 0.05) for (const far of [0.5, 0.6, 0.7, corner]) expect(share(w + 0.05, far)).toBeGreaterThanOrEqual(share(w, far));
  });
});
