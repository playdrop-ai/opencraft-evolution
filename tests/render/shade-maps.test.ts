/** Sun shadow maps are drawn again only when something in them changed, and nobody sees it when they are. */
import { beforeEach, describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import { BLOCK } from "../../src/content/blocks";
import type { ActorView, FrameView, MeshBucket, RegionMesh } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { ShadowBeat, bodiesCast } from "../../src/render/core/shadow-beat";
import { cameraOpen } from "../../src/render/core/surroundings";
import { TerrainStore } from "../../src/render/core/terrain";
import type { RenderContext } from "../../src/render/types";
import { SunShadows } from "../../src/render/styles/real/shadows";
import type { SurfaceShader } from "../../src/render/styles/real/surface";
import { ToonLight } from "../../src/render/styles/toon/light";
import { SunShadow } from "../../src/render/styles/voxel/shadow";
import { vec4 } from "../../src/render/core/tsl";

const empty = (): MeshBucket => ({ data: new Uint32Array(0), index: new Uint32Array(0), quads: 0 });
/** One flat quad of ground, 16 blocks wide, at height `y`. */
function ground(y: number): MeshBucket {
  const data: number[] = [];
  for (const [a, b] of [[0, 0], [0, 16], [16, 16], [16, 0]]) data.push(((a * 16) | ((b * 16) << 10) | ((y * 16) << 20)) >>> 0, BLOCK.dirt | (2 << 16), 0xf000, 0);
  return { data: new Uint32Array(data), index: new Uint32Array([0, 1, 2, 0, 2, 3]), quads: 1 };
}
/** Every version is a block deeper than the one before: a region that comes again unchanged is no news to the store. */
const region = (rx: number, rz: number, version = 1): RegionMesh => ({ rx, rz, version, minY: 38, maxY: 42, opaque: ground(41 - version), cutout: empty(), glass: empty(), liquid: empty() });

/** Counts what is drawn into which target. Nothing here needs a graphics card. */
class Counter {
  coordinateSystem = THREE.WebGPUCoordinateSystem; autoClear = true; info = { render: { drawCalls: 0 } };
  target: THREE.RenderTarget | null = null; pictures: THREE.RenderTarget[] = []; cleared: THREE.RenderTarget[] = [];
  hasCompatibility(): boolean { return true; }
  setRenderTarget(t: THREE.RenderTarget | null): void { this.target = t; }
  getRenderTarget(): THREE.RenderTarget | null { return this.target; }
  render(): void { this.info.render.drawCalls++; if (this.target) this.pictures.push(this.target); }
  clear(): void { if (this.target) this.cleared.push(this.target); }
  take(t: THREE.RenderTarget): number { const n = this.pictures.filter((x) => x === t).length; this.pictures = []; return n; }
}

const NOON = { x: 0.1, y: 0.93, z: 0.36 }, LOW = { x: 0.9, y: 0.19, z: 0.36 };
let store: TerrainStore, renderer: Counter, camera: THREE.PerspectiveCamera, ctx: RenderContext, quality = profileFor("high", false);
beforeEach(() => {
  store = new TerrainStore(); store.viewDistance = 144; renderer = new Counter();
  for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) store.setRegion(region(x, z));
  camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.05, 230); camera.rotation.order = "YXZ"; quality = profileFor("high", false);
  ctx = { renderer, caps: { backend: "webgpu", mobile: false }, get quality() { return quality; }, nodes: new FrameUniforms().nodes, terrain: store, world: null, camera, lightAt: () => new THREE.Vector4(1, 0, 0, 0) } as unknown as RenderContext;
  cameraOpen.value = 1;
});

const beast = (x: number, z: number, id = 9): ActorView => ({ id, kind: "cow", x, y: 40, z, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 0, stride: 0, held: null, hurt: 0 }) as unknown as ActorView;
function frame(over: Partial<FrameView> = {}, at = { x: 0, y: 42, z: 0, yaw: 0, pitch: 0 }): FrameView {
  camera.position.set(at.x, at.y, at.z); camera.rotation.set(at.pitch, at.yaw, 0, "YXZ"); camera.updateMatrixWorld();
  return { time: 0, dt: 1 / 60, camera: { ...at, fov: 70 }, sunDir: NOON, firstPerson: true, actors: [], drops: [], hush: 0, ...over } as unknown as FrameView;
}
/** Runs a second and a half of play and says how often a map was drawn. */
const FRAMES = 90;
function play(draw: (f: FrameView) => void, map: () => THREE.RenderTarget, make: (i: number) => FrameView): number {
  for (let i = 0; i < 6; i++) draw(make(0));
  renderer.take(map());
  for (let i = 0; i < FRAMES; i++) draw(make(i));
  return renderer.take(map());
}

describe("Voxel's sun map", () => {
  let shadow: SunShadow, draw: (f: FrameView) => void;
  beforeEach(() => {
    shadow = new SunShadow(quality, true); shadow.adopt(THREE.WebGPUCoordinateSystem);
    const plain = new THREE.MeshBasicNodeMaterial(), view = store.createView({ scene: shadow.scene, materials: { opaque: plain, cutout: plain }, castShadow: { opaque: true, cutout: true } }), objects = new THREE.Scene();
    draw = (f) => shadow.render(renderer as unknown as THREE.WebGPURenderer, f, view, camera, objects, plain);
  });
  it("rests while nothing moves, on a slow beat for the leaves", () => {
    const n = play(draw, () => shadow.target, () => frame());
    expect(n).toBeGreaterThanOrEqual(5); expect(n).toBeLessThanOrEqual(9);
  });
  it("does not care about a creature whose shadow cannot reach it, nor about things on the ground", () => {
    const n = play(draw, () => shadow.target, () => frame({ actors: [beast(0, 70)], drops: [{ id: 1, x: 2, y: 41, z: 2 }] as unknown as FrameView["drops"] }));
    expect(n).toBeLessThanOrEqual(9);
  });
  it("keeps up with a creature that throws its shadow into view, and draws the land for it as well", () => {
    // Land and bodies are two pictures into the same map.
    expect(play(draw, () => shadow.target, (i) => frame({ actors: [beast(i * 0.05, -8)] }))).toBeGreaterThanOrEqual(FRAMES - 2);
  });
  it("shows a dug block in the next picture", () => {
    for (let i = 0; i < 6; i++) draw(frame());
    renderer.take(shadow.target); store.setRegion(region(0, -1, 2));
    draw(frame()); draw(frame());
    expect(renderer.take(shadow.target)).toBeGreaterThanOrEqual(1);
  });
  it("takes the shadow of a creature away with the creature", () => {
    for (let i = 0; i < 9; i++) draw(frame({ actors: [beast(0, -8)] }));
    renderer.take(shadow.target);
    draw(frame()); draw(frame());
    expect(renderer.take(shadow.target)).toBe(1);
  });
  it("is cleared once when a tier has no shadows, and comes back when it has", () => {
    shadow.configure({ ...quality, shadowMapSize: 0, shadowDistance: 0 });
    for (let i = 0; i < 20; i++) draw(frame());
    expect(renderer.cleared.length).toBe(1); expect(renderer.take(shadow.target)).toBe(0);
    shadow.configure(quality); draw(frame());
    expect(renderer.take(shadow.target)).toBeGreaterThan(0);
  });
});

describe("Toon's sun map", () => {
  let light: ToonLight;
  const drawn = (f: FrameView): number => { const due = light.follow(f, 1) !== null; if (due) light.sun.shadow.needsUpdate = false; return due ? 1 : 0; };
  beforeEach(() => { light = new ToonLight(ctx.nodes, 0); light.setQuality(quality); });
  it("is not drawn by three on its own", () => { expect(light.sun.shadow.autoUpdate).toBe(false); });
  it("rests while nothing moves and keeps up with a creature near", () => {
    let still = 0, near = 0;
    for (let i = 0; i < FRAMES; i++) still += drawn(frame());
    for (let i = 0; i < FRAMES; i++) near += drawn(frame({ actors: [beast(0, -8)] }));
    expect(still).toBeLessThanOrEqual(10); expect(near).toBeGreaterThanOrEqual(FRAMES / 2 - 1);
  });
  it("asks again when three did not draw the map it was told to", () => {
    drawn(frame());
    for (let i = 0; i < 30; i++) if (light.follow(frame(), 1)) break;
    expect(light.sun.shadow.needsUpdate).toBe(true);
    expect(light.follow(frame(), 1)).not.toBeNull();
  });
  it("starts without shadows on a weak phone and gets them when the quality is raised", () => {
    const phone = new ToonLight(ctx.nodes, 0); phone.setQuality(profileFor("low", true));
    expect(phone.castsShadows).toBe(false); expect(phone.follow(frame(), 1)).toBeNull();
    phone.setQuality(profileFor("medium", true));
    expect(phone.castsShadows).toBe(true); expect(phone.sun.shadow.mapSize.x).toBe(1024);
    expect(phone.follow(frame(), 1)).not.toBeNull();
  });
});

describe("Real's sun maps", () => {
  const surface = { coverage: () => vec4(1).x } as unknown as SurfaceShader, objects = new THREE.Scene(), noon = new THREE.Vector3(NOON.x, NOON.y, NOON.z).normalize();
  const near = (s: SunShadows): THREE.RenderTarget => (s as unknown as { cascades: { target: THREE.RenderTarget }[] }).cascades[0].target;
  const run = (s: SunShadows) => (f: FrameView): void => s.update(noon, 1, objects, f, 60);
  it("ignores drops, far creatures and the local body underground", () => {
    ctx.lightAt = () => new THREE.Vector4(0, 0, 0, 0);
    const s = new SunShadows(ctx, surface, true), own = { ...beast(0, 0, 1), kind: "maker" } as ActorView;
    const n = play(run(s), () => near(s), () => frame({ actors: [own, beast(0, 70)], drops: [{ id: 1, x: 2, y: 41, z: 2 }] as unknown as FrameView["drops"] }));
    expect(n).toBeLessThanOrEqual(3);
  });
  it("casts the adventurer in daylight even with no other actors, and slows down at rest", () => {
    const s = new SunShadows(ctx, surface, true), own = { ...beast(0, 0, 1), kind: "maker" } as ActorView;
    const solo = () => frame({ actors: [own] });
    expect(play(run(s), () => near(s), solo)).toBeGreaterThan(3);
    expect(play(run(s), () => near(s), solo)).toBeLessThan(FRAMES / 2);
    const walking = play(run(s), () => near(s), (i) => {
      const f = solo(); f.camera.yaw = i * 0.002; return f;
    });
    expect(walking).toBeGreaterThan(FRAMES - 6);
  });
  it("follows a creature near, and one more picture takes its shadow away", () => {
    const s = new SunShadows(ctx, surface, true), draw = run(s);
    expect(play(draw, () => near(s), () => frame({ actors: [beast(0, -6)] }))).toBeGreaterThanOrEqual(FRAMES - 4);
    renderer.take(near(s));
    for (let i = 0; i < 12; i++) draw(frame());
    expect(renderer.take(near(s))).toBe(1);
  });
  it("asks for the same stretch of land along the light whichever way the player looks", () => {
    const s = new SunShadows(ctx, surface, true), low = new THREE.Vector3(LOW.x, LOW.y, LOW.z).normalize(), view = (s as unknown as { view: { cull(c: unknown, o: { center: THREE.Vector3 }): void } }).view, seen: number[] = [], cull = view.cull.bind(view);
    view.cull = (c, o) => { seen.push(new THREE.Vector3().copy(o.center).dot(low)); cull(c, o); };
    for (let i = 0; i < 32; i++) { s.invalidate(); s.update(low, 1, objects, frame({}, { x: 3, y: 50, z: -7, yaw: (i / 32) * Math.PI * 2, pitch: 0 }), 60); }
    expect(seen.length).toBeGreaterThan(16); expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.01);
  });
  it("stops when the tier has no shadows, without a map of no size, and starts again", () => {
    const s = new SunShadows(ctx, surface, true), draw = run(s);
    for (let i = 0; i < 6; i++) draw(frame());
    quality = profileFor("low", true); s.retune(); renderer.take(near(s));
    for (let i = 0; i < 20; i++) draw(frame({ actors: [beast(0, -6)] }));
    expect(renderer.take(near(s))).toBe(0);
    for (const c of (s as unknown as { cascades: { camera: THREE.OrthographicCamera }[] }).cascades) expect(c.camera.projectionMatrix.elements.every(Number.isFinite)).toBe(true);
    quality = profileFor("medium", true); s.retune(); draw(frame());
    expect(near(s).width).toBe(1024);
    for (let i = 0; i < 4; i++) draw(frame());
    expect(renderer.take(near(s))).toBeGreaterThan(0);
  });
});

describe("the beat they share", () => {
  const along = (b: ShadowBeat, l: typeof LOW): number => { const n = Math.hypot(l.x, l.y, l.z); return (b.center.x * l.x + b.center.y * l.y + b.center.z * l.z) / n; };
  it("keeps the middle level with the player along the light, so that turning never drops the shadow of a tall tree", () => {
    const beat = new ShadowBeat(); beat.fit(28);
    const seen: number[] = [];
    for (let i = 0; i < 64; i++) {
      const yaw = (i / 64) * Math.PI * 2, f = frame({ sunDir: LOW } as Partial<FrameView>, { x: 3, y: 50, z: -7, yaw, pitch: 0 });
      beat.renew(); beat.due(f, { x: 3 - Math.sin(yaw) * 17, y: 50, z: -7 - Math.cos(yaw) * 17 }, LOW, 1024, 28, 1);
      seen.push(along(beat, LOW));
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(0.01);
  });
  it("moves in whole texels across the light, so edges do not crawl while walking", () => {
    const beat = new ShadowBeat(); beat.fit(28);
    const cell = (beat.radius * 2) / 1024, way = new THREE.Vector3(LOW.x, LOW.y, LOW.z).normalize(), right = new THREE.Vector3(0, 1, 0).cross(way).normalize();
    for (let i = 0; i < 20; i++) {
      const x = i * 0.37, f = frame({ sunDir: LOW } as Partial<FrameView>, { x, y: 50, z: 0, yaw: 0, pitch: 0 });
      beat.renew(); beat.due(f, { x, y: 50, z: -17 }, LOW, 1024, 28, 1);
      const steps = beat.center.dot(right) / cell;
      expect(Math.abs(steps - Math.round(steps))).toBeLessThan(1e-3);
    }
  });
  it("draws at once when the light jumps and never waits for a map that was given back", () => {
    const beat = new ShadowBeat(), due = (l: typeof LOW): boolean => beat.due(frame(), { x: 0, y: 42, z: 0 }, l, 1024, 28, 1);
    beat.fit(28); expect(due(NOON)).toBe(true); expect(due(NOON)).toBe(false);
    expect(due(LOW)).toBe(true); expect(due(LOW)).toBe(false);
    beat.renew(); expect(due(LOW)).toBe(true);
  });
  it("counts a creature far outside the map when a low sun carries its shadow in", () => {
    const l = new THREE.Vector3(LOW.x, LOW.y, LOW.z).normalize(), f = frame({ actors: [{ ...beast(l.x * 32, l.z * 32), y: 40 + l.y * 32 } as ActorView] });
    expect(bodiesCast(f, { x: 0, y: 41.5, z: 0 }, 20, LOW, 38)).toBe(true);
    expect(bodiesCast(f, { x: 0, y: 41.5, z: 0 }, 20, NOON, 38)).toBe(false);
  });
});
