/** The pose texture after a lost graphics device, and the shader of blocks in hands: nothing may be read that was never written. */
import * as THREE from "three/webgpu";
import { Fn, float, ivec2, textureLoad, vec2, vec3, vec4 } from "three/tsl";
import { describe, expect, it } from "vitest";
import { actorNodes } from "../../src/actors/draw/nodes";
import { PosePalette, WIDTH } from "../../src/actors/draw/palette";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { readUnset } from "../render/shader-unset";
import { shaderText } from "../render/shader-text";
import { mockRenderer } from "./hands-gl";

/** One renderer that draws something which reads the texture. `sent` lists the rows of every upload since the last call. */
async function screen(p: PosePalette): Promise<{ draw(): void; sent(): number[] }> {
  const { renderer, pictures } = await mockRenderer(), camera = new THREE.PerspectiveCamera(), scene = new THREE.Scene(), m = new THREE.MeshBasicNodeMaterial();
  camera.position.z = 5; m.colorNode = textureLoad(p.texture, ivec2(0, 0)) as never; scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), m));
  return { draw: () => renderer.render(scene, camera), sent: () => pictures.splice(0).filter(([w]) => w === WIDTH).map(([, h]) => h) };
}
const crowd = (p: PosePalette, bodies: number): void => { p.begin(); for (let i = 0; i < bodies; i++) p.take(20); p.end(); };

describe("the pose texture on a new graphics device", () => {
  it.each([["while the shaders are built", null], ["in a frame without anybody", 0], ["in a frame with one body", 1]] as const)("has room for a whole crowd when it is first used %s", async (_, first) => {
    const p = new PosePalette(56), old = await screen(p);
    crowd(p, 3); old.draw(); crowd(p, 3); old.draw(); expect(old.sent()).toEqual([56, Math.ceil((3 * PosePalette.cost(20)) / WIDTH)]);
    p.renew();
    const next = await screen(p);
    if (first !== null) crowd(p, first);
    // The first upload makes the texture. What is larger later is refused, and all bodies below that row are torn apart.
    next.draw(); expect(next.sent()).toEqual([56]);
    crowd(p, 30); next.draw(); expect(next.sent()).toEqual([Math.ceil((30 * PosePalette.cost(20)) / WIDTH)]);
    crowd(p, 1); next.draw(); expect(next.sent()).toEqual([1]);
  });
});

describe("a block in a hand", () => {
  it.each([["WebGPU", false], ["WebGL 2", true]] as const)("has every value its light reads, on %s", (_, webgl) => {
    for (const look of ["real", "toon"] as const) {
      const n = actorNodes(look, "solid", new PosePalette(4), new FrameUniforms().nodes, (at) => ({ color: vec3(at.uv, at.dx.x), rough: at.dy.y, metal: float(0), open: float(1), glow: float(0), tilt: vec2(at.uv.x, 0.2) }) as never), m = new THREE.NodeMaterial();
      m.positionNode = n.position; m.fragmentNode = Fn(() => vec4(n.color.add(n.normal), n.rough.add(n.metal)))() as never;
      expect(readUnset(shaderText(m, webgl).fragment), look).toEqual([]);
    }
  });
});
