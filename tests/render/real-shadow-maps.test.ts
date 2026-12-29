/** Real's sun maps: they keep still while the sun turns, casters that are not exact are set back, and the shader stays within its budget. */
import { readFileSync } from "node:fs";
import * as THREE from "three/webgpu";
import { beforeEach, describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { float, normalWorld, positionWorld, vec3, vec4 } from "../../src/render/core/tsl";
import { DEPTH } from "../../src/render/styles/real/shadow-filter";
import { SunShadows } from "../../src/render/styles/real/shadows";
import type { SurfaceShader } from "../../src/render/styles/real/surface";
import type { RenderContext } from "../../src/render/types";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { sunAt } from "./sun-bench";

interface Map { target: THREE.RenderTarget; matrix: { value: THREE.Matrix4 }; size: number; dirty: boolean }
const surface = { coverage: () => vec4(1).x } as unknown as SurfaceShader, objects = new THREE.Scene();
let camera: THREE.PerspectiveCamera;
beforeEach(() => { camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 230); });
function shadows(backend: "webgpu" | "webgl2" = "webgpu", mobile = false): SunShadows {
  const quality = profileFor("high", mobile), renderer = { coordinateSystem: backend === "webgpu" ? THREE.WebGPUCoordinateSystem : THREE.WebGLCoordinateSystem, autoClear: true, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true, setRenderTarget: () => undefined, render: () => undefined, clear: () => undefined };
  return new SunShadows({ renderer, caps: { backend, mobile }, quality, nodes: new FrameUniforms().nodes, terrain: new TerrainStore(), world: null, camera, lightAt: () => new THREE.Vector4(1, 0, 0, 0) } as unknown as RenderContext, surface, backend === "webgpu" && !mobile);
}
const mapsIn = (s: SunShadows): Map[] => (s as unknown as { cascades: Map[] }).cascades;
const frame = { actors: [], drops: [], hush: 0, firstPerson: true } as unknown as FrameView;

describe("the unused colour attachment", () => {
  it("keeps all four depths and shares only equal-sized colour across switches", () => {
    const s = shadows(), [near, far] = mapsIn(s), [a, b] = (s as unknown as { land: Map[] }).land;
    const maps = [near, far, a, b], colour = a.target.texture;
    const check = (shared: boolean): void => {
      expect(new Set(maps.map((m) => m.target.depthTexture)).size).toBe(4);
      expect(near.target.texture === colour).toBe(shared);
      expect(b.target.texture).toBe(colour);
      expect(far.target.texture).not.toBe(colour);
      const version = colour.version;
      for (const m of maps) {
        m.target.texture.needsUpdate = true;
        expect(m.target.texture.image).toMatchObject({ width: m.target.width, height: m.target.height });
      }
      expect(colour.version).toBe(version);
    };
    check(true);
    // 768 points a side for one's own hands and a single point until
    // there is something near enough to cast a shadow by a lamp.
    expect(s.lamp?.bytes).toBe(3);
    expect(s.bytes).toBe(2048 ** 2 * 7 + 1536 ** 2 * 3 + 768 ** 2 * 3 + 3);
    for (const sleeping of [false, true]) {
      for (const tier of ["low", "medium", "high"] as const) {
        if (sleeping) s.sleep();
        s.retune(profileFor(tier, false));
        check(tier !== "low"); if (sleeping) expect(s.hands!.target.width).toBe(1);
        s.update(sunAt(20, 35), 0, objects, frame, 60);
        check(tier !== "low");
        for (const m of maps) expect(m.target.width).toBe(m.size);
        expect(s.hands!.target.width).toBe({ low: 1, medium: 512, high: 768 }[tier]);
      }
    }
    s.dispose();
  });
});

describe("the map of one's own hands", () => {
  it("leaves lamps to the simpler path on mobile and WebGL", () => {
    for (const [backend, mobile] of [["webgl2", false], ["webgl2", true], ["webgpu", true]] as const) {
      const s = shadows(backend, mobile); expect(s.lamp).toBeNull(); s.dispose();
    }
  });
  it("is there on a desktop with WebGPU alone", () => { expect(shadows().hands).not.toBeNull(); for (const [backend, mobile] of [["webgl2", false], ["webgl2", true], ["webgpu", true]] as const) expect(shadows(backend, mobile).hands, `${backend} ${mobile}`).toBeNull(); });
  it("is drawn with the others, for as long as the sun is up", () => {
    const s = shadows(), g = new THREE.InstancedBufferGeometry().copy(new THREE.BoxGeometry(0.02, 0.02, 0.02) as never), mesh = new THREE.Mesh(g, new THREE.NodeMaterial()), now = { ...frame, camera: { x: 0, y: 0, z: 0 } } as FrameView; g.instanceCount = 1; new THREE.Group().add(mesh); camera.updateMatrixWorld();
    s.hands!.cast(mesh, (each) => { each([-0.01, -0.01, -0.41, 0.01, 0.01, -0.39], 0); return true; });
    s.update(sunAt(24), 1, objects, now, 60); s.update(sunAt(24), 1, objects, now, 60); expect(s.hands!.on.value).toBe(1); s.update(sunAt(24), 0, objects, now, 60); expect(s.hands!.on.value).toBe(0); s.dispose();
  });
});

describe("the points of a map", () => {
  // Far from the middle of the world, where the least turn of the sun used to move them by any part of a point.
  it("stay where they are around the player while the sun turns", () => {
    const s = shadows(), eye = camera.position.set(3127.4, 71.6, -2210.8), places = [[0, -1.6, 0], [2, -1.6, -3], [-3, 0, 2]].map(([x, y, z]) => new THREE.Vector3(x, y, z).add(eye)); camera.updateMatrixWorld();
    let before: THREE.Vector3[] | null = null, most = 0, moves = 0;
    for (let i = 0; i < 60; i++) {
      const map = mapsIn(s)[0]; s.update(sunAt(20 + i * 0.06, 35 + i * 0.02), 1, objects, frame, 60);
      const now = places.map((p) => { const v = p.clone().applyMatrix4(map.matrix.value); return new THREE.Vector3(v.x * 0.5 * map.size, v.y * 0.5 * map.size, v.z * 65535); });
      if (before) now.forEach((v, k) => { const d = v.clone().sub(before![k]); if (d.lengthSq() > 0) moves++; most = Math.max(most, Math.abs(d.x), Math.abs(d.y)); });
      before = now;
    }
    expect(moves).toBeGreaterThan(20); expect(most).toBeLessThan(1.6);
  });
  it("and are the same ones when the player walks on or looks around", () => {
    const s = shadows(), light = sunAt(24), map = mapsIn(s)[0], place = new THREE.Vector3(1510.3, 70, 890.1); let first: THREE.Vector3 | null = null;
    for (let i = 0; i < 40; i++) {
      camera.position.set(1500 + i * 0.37, 71.6 + Math.sin(i) * 0.4, 890 - i * 0.21); camera.rotation.set(0, i * 0.3, 0); camera.updateMatrixWorld(); s.invalidate(); s.update(light, 1, objects, frame, 60);
      if (map.dirty) continue; // The wide map took this frame.
      const v = place.clone().applyMatrix4(map.matrix.value), now = new THREE.Vector3(v.x * 0.5 * map.size, v.y * 0.5 * map.size, v.z * 65535); first ??= now;
      for (const k of ["x", "y", "z"] as const) { const moved = now[k] - first[k]; expect(Math.abs(moved - Math.round(moved)), `${k} in picture ${i}`).toBeLessThan(0.01); }
    }
  });
});

describe("the map of the land in a busy frame", () => {
  const CLOSE = 20, ALL = 40, light = sunAt(24);
  /** Every near or wide map takes `CLOSE` draws and the land `ALL`, one a piece. `room`: draws left in every frame. */
  function yard(room: number) {
    const s = shadows(), pieces = Array.from({ length: ALL }, () => new THREE.Mesh()), group = new THREE.Group().add(...pieces);
    const sheets = { shadows: group, changed: false, castInto: (_center: THREE.Vector3, _radius: number, _light: THREE.Vector3, coarse = false) => { pieces.forEach((p, i) => { p.visible = coarse || i < CLOSE; }); return 0; } };
    const { ctx, landMap } = s as unknown as { ctx: { renderer: { info: { render: { drawCalls: number } }; render: (scene: THREE.Object3D) => void } }; landMap: { value: THREE.Texture } }, { render } = ctx.renderer.info;
    ctx.renderer.render = (scene) => { scene.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) render.drawCalls++; }); };
    s.useSheets(sheets);
    const step = (edit = false) => { const before = render.drawCalls, land = landMap.value; sheets.changed ||= edit; s.watchTerrain(); s.update(light, 1, objects, frame, room); return { maps: s.draws, land: render.drawCalls - before - s.draws * CLOSE, done: landMap.value !== land }; };
    // The first picture shows everything at once.
    expect(step()).toEqual({ maps: 2, land: ALL, done: true }); expect(step()).toEqual({ maps: 0, land: 0, done: false });
    return { s, step };
  }
  it("waits while an edit has the near or the wide map drawn, and is through soon after", () => {
    const { s, step } = yard(CLOSE + 23), run = Array.from({ length: 24 }, (_, i) => step(i === 0 || i === 3));
    // Both edits in the near map at once, and later once in the wide one.
    expect(run.flatMap((f, i) => (f.maps ? [i] : []))).toEqual([0, 3, 5]);
    for (const [i, f] of run.entries()) if (f.maps) expect(f.land, `picture ${i}`).toBe(0); else expect(f.land, `picture ${i}`).toBeLessThanOrEqual(9);
    // Once with the first edit in it, and once more for the second.
    expect(run.filter((f) => f.done)).toHaveLength(2); expect(run.reduce((n, f) => n + f.land, 0)).toBe(2 * ALL); expect(step()).toEqual({ maps: 0, land: 0, done: false }); s.dispose();
  });
  it("is not put off where the frame has room for both", () => { const { s, step } = yard(CLOSE + 24); expect(step(true)).toMatchObject({ maps: 1, land: 9 }); s.dispose(); });
  it("comes through for someone who digs without a pause, a little in every fourth picture", () => {
    const { s, step } = yard(CLOSE), run = Array.from({ length: 120 }, () => step(true)); let idle = 0, longest = 0;
    for (const f of run) { expect(f.maps).toBe(1); expect(f.land).toBeLessThanOrEqual(3); idle = f.land ? 0 : idle + 1; longest = Math.max(longest, idle); }
    expect(longest).toBe(3); expect(run.filter((f) => f.done).length).toBeGreaterThanOrEqual(2); s.dispose();
  });
});

describe("casters that are not exact", () => {
  const push = (m: THREE.Material): number[] => [Number(m.polygonOffset), m.polygonOffsetUnits, m.polygonOffsetFactor];
  it("are set back before anything is compiled: worn ground and bodies, and nothing else", () => {
    const s = shadows(), ground = new THREE.NodeMaterial(), leaves = new THREE.NodeMaterial(), group = new THREE.Group(); ground.name = "real-ground-shadow"; leaves.name = "real-shadow-leaves"; group.add(new THREE.Mesh(new THREE.BufferGeometry(), ground), new THREE.Mesh(new THREE.BufferGeometry(), leaves));
    s.useSheets({ shadows: group, changed: false, castInto: () => 0 });
    expect(push(ground)[0]).toBe(1); expect(push(s.warmParts().movers as THREE.Material)[0]).toBe(1); expect(push(leaves)[0]).toBe(0);
    // WebGPU takes whole steps only.
    for (const m of [ground, s.warmParts().movers]) { expect(Number.isInteger(m.polygonOffsetUnits)).toBe(true); expect(m.polygonOffsetUnits / 65535 * DEPTH).toBeLessThan(0.05); }
  });
  it("the ground's material still has the name it is found by", () => { expect(readFileSync(new URL("../../src/render/styles/real/ground/index.ts", import.meta.url), "utf8")).toContain('m.name = "real-ground-shadow"'); });
});

describe("the shader", () => {
  const text = (backend: "webgpu" | "webgl2", mobile: boolean, leaves: boolean): string => {
    const s = shadows(backend, mobile), m = new THREE.MeshBasicNodeMaterial(); m.colorNode = vec4(vec3(s.visible(positionWorld, normalWorld, float(0.3), float(1), leaves ? vec3(0, 0.5, 0) : null)), 1); return shaderText(m, backend === "webgl2", false).fragment;
  };
  const count = (t: string, what: RegExp): number => (t.match(what) ?? []).length;
  it.each([false, true])("asks no more of the maps than before, leaves: %s", (leaves) => {
    const t = text("webgpu", false, leaves); expect(readUnset(t)).toEqual([]);
    // 16 places in the near map, 9 in the wide one, 4 in the land; and 9 in each of the first two for what throws the shadow.
    expect(count(t, /textureSampleCompare\w*\s*\(/g)).toBeLessThanOrEqual(29); expect(count(t, /textureLoad\s*\(/g)).toBeLessThanOrEqual(18);
  });
  it.each([["webgl2", false], ["webgl2", true], ["webgpu", true]] as const)("never reads a comparing map plainly where edges are not soft: %s, phone %s", (backend, mobile) => {
    const t = text(backend, mobile, true); expect(readUnset(t)).toEqual([]); expect(count(t, /texelFetch\s*\(|textureLoad\s*\(/g)).toBe(0);
  });
});
