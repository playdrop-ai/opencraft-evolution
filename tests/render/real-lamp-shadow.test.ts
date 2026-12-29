import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { ActorView, FrameView } from "../../src/contract";
import { SHADOW_LAYER, type RenderContext } from "../../src/render/types";
import { CastFrom, LampShadow } from "../../src/render/styles/real/lamp-shadow";
import type { Lamp } from "../../src/render/styles/real/occupancy";

const flame = (x: number, y = 1.2, z = 0): Lamp => ({ x, y, z, state: 10, r: 0.8, g: 0.6, b: 0.3, foot: 0 });
const actor = (x: number, z: number, id = 2, kind = "cow"): ActorView => ({ x, y: 0, z, id, kind }) as ActorView;
const near = actor(0.5, -2);
const frame = (...actors: ActorView[]): FrameView => ({
  actors: [actor(0, 0, 1, "maker"), ...actors], firstPerson: true, camera: { x: 0, y: 1.55, z: 0, yaw: 0, pitch: 0, fov: 70 },
  drops: [], time: 0, dt: 1 / 60, dayPhase: 0.75, daylight: 0, sunDir: { x: 0, y: 1, z: 0 },
  hush: 0, underwater: false, region: "plains", target: null, held: null,
});

describe("the shadow of something moving near a flame", () => {
  it("does no work for the hidden body or a distant animal", () => {
    const pair = new CastFrom();
    expect(pair.pick(frame(), [flame(1)])).toBe(-1);
    expect(pair.pick(frame(actor(32, 0)), [flame(31)])).toBe(-1);
    expect(pair.pick(frame(near), [flame(-15)])).toBe(-1);
    expect(pair.pick(frame(near), [])).toBe(-1);
    expect(pair.pick({ ...frame(), firstPerson: false }, [flame(1)])).toBe(0);
  });
  it("stays with the same flame through little changes in distance and list order", () => {
    const pair = new CastFrom(), a = flame(1.45), b = flame(-0.5);
    expect(pair.pick(frame(near), [b, a])).toBe(1);
    a.x = 1.6;
    expect(pair.pick(frame(near), [a, b])).toBe(0);
    a.x = 6;
    expect(pair.pick(frame(near), [a, b])).toBe(1);
    expect(pair.pick(frame(near), [a])).toBe(0);
    expect(pair.aim.x).toBe(near.x);
  });
  it("renders within the draw budget, keeps the depth target small and restores the game scene", () => {
    const shadow = new LampShadow(), scene = new THREE.Scene(), standard = new THREE.MeshBasicMaterial(), cast = new THREE.MeshBasicMaterial();
    scene.overrideMaterial = standard;
    function caster(count: number, hasSunBody: boolean) {
      const g = new THREE.InstancedBufferGeometry();
      g.instanceCount = count;
      const mesh = new THREE.Mesh(g, standard);
      mesh.userData.sunTail = hasSunBody;
      mesh.layers.set(SHADOW_LAYER);
      scene.add(mesh);
      return mesh;
    }
    const shared = caster(2, true), tool = caster(1, true), other = caster(1, false);
    const streaming = caster(0, true); // fresh geometry before the first palette row arrives
    scene.add(new THREE.Mesh()); // Visible to the player, absent from both shadow passes.
    let drawn = 0, cleared = 0, side = 0;
    const renderer = {
      info: { render: { drawCalls: 0 } }, autoClear: false,
      clear: () => cleared++, setRenderTarget: (rt: THREE.RenderTarget) => { side = rt.width; },
      render: (s: THREE.Scene, c: THREE.PerspectiveCamera) => {
        expect(s.overrideMaterial).toBe(cast);
        const centre = new THREE.Vector3(near.x, 0.45, near.z).project(c);
        expect(centre.x).toBeCloseTo(0); expect(centre.y).toBeCloseTo(0);
        expect(centre.z).toBeGreaterThan(0); expect(centre.z).toBeLessThan(1);
        expect(shared.geometry.instanceCount).toBe(1);
        expect(tool.visible).toBe(false);
        expect(streaming.visible).toBe(false);
        expect(streaming.geometry.instanceCount).toBe(0);
        expect(other.visible).toBe(drawn === 0);
        renderer.info.render.drawCalls += other.visible ? 2 : 1; drawn++;
      },
    };
    const ctx = { renderer, quality: { tier: "high" } } as unknown as RenderContext;
    const draw = (room: number, lamps: Lamp[]) => shadow.draw(ctx, scene, cast, frame(near), lamps, room);
    expect(draw(10, [])).toBe(0);
    expect(side).toBe(1); expect(cleared).toBe(1);
    const light = flame(1);
    expect(draw(10, [light, flame(4)])).toBe(2);
    expect(shared.geometry.instanceCount).toBe(2);
    expect(tool.visible).toBe(true);
    expect(streaming.geometry.instanceCount).toBe(0);
    expect(side).toBe(512); expect(shadow.bytes).toBe(512 * 512 * 3);
    expect(scene.overrideMaterial).toBe(standard); expect(renderer.autoClear).toBe(false);
    // One frame over budget keeps a still shadow. The receiver must lose it
    // if the light moves, and a smaller crowd must fit on the very next frame.
    expect(draw(1, [light])).toBe(0);
    expect(shadow["source"].value).toBe(0);
    for (let i = 0; i < 4; i++) expect(draw(1, [light])).toBe(0);
    expect(shadow["weight"].value).toBeLessThan(1);
    expect(shadow["weight"].value).toBeGreaterThan(0);
    light.x += 0.2;
    expect(draw(1, [light])).toBe(0);
    expect(shadow["source"].value).toBe(-1);
    expect(shared.geometry.instanceCount).toBe(2);
    other.visible = false;
    expect(draw(1, [light])).toBe(1);
    expect(draw(10, [])).toBe(0);
    expect(drawn).toBe(2);
    shadow.sleep(); expect(shadow.bytes).toBe(3);
    expect(draw(10, [])).toBe(0);
    expect(cleared).toBe(2); expect(drawn).toBe(2);
    shadow.dispose(); cast.dispose(); standard.dispose();
  });
});
