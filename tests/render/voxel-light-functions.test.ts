import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { profileFor } from "../../src/render/core/quality";
import { cameraOpen } from "../../src/render/core/surroundings";
import { Fn, float, uniform, vec3, vec4 } from "../../src/render/core/tsl";
import type { RenderContext } from "../../src/render/types";
import { objectMaterial } from "../../src/render/styles/voxel/materials";
import { shade } from "../../src/render/styles/voxel/shade";
import { SunShadow } from "../../src/render/styles/voxel/shadow";
import { shaderText } from "./shader-text";

rememberNodeTypes();

function model(webgl: boolean, metal: number) {
  const nodes = new FrameUniforms().nodes, light = uniform(new THREE.Vector4(0.4, 0.6, 0.1, 0));
  const ctx = { nodes, caps: { backend: webgl ? "webgl2" : "webgpu", mobile: true } } as RenderContext;
  const shadow = new SunShadow(profileFor("medium", true), true);
  const flat = () => new THREE.DataTexture(new Uint8Array(4), 1, 1);
  const stage = { shadow, field: flat(), behind: flat(), cracks: flat() };
  const material = objectMaterial(ctx, { metal, rough: 0.3, lightNode: light, color: "#84716c" }, stage);
  return { ...shaderText(material, webgl, false), nodes, light };
}

// A function built with a layout is shared by future materials, even after
// renderer recovery. A reference to the first shader's uniforms would bind
// the next material to the wrong light or an unrelated texture slot.
describe.each([["WebGPU", false], ["WebGL 2", true]] as const)("Voxel light on %s", (_, webgl) => {
  it("binds the current world, material and player, retaining the RGB lamp wave", () => {
    const first = model(webgl, 0), second = model(webgl, 0.9);
    for (const draw of [first, second]) {
      for (const node of [draw.light, draw.nodes.daylight, draw.nodes.hush, draw.nodes.sunDir, draw.nodes.cameraPos, cameraOpen]) {
        expect(draw.reads(node)).toBe(true);
      }
      const header = draw.fragment.split("\n").find(line => /^(fn|vec3) voxelObjectLight /.test(line));
      expect(header).toMatch(webgl ? /vec3 pulse/ : /pulse : vec3<f32>/);
    }
    expect(second.reads(first.light)).toBe(false);
    expect(second.reads(first.nodes.cameraPos)).toBe(false);
  });

  it("keeps the grazing light on grass independent of actor shaders", () => {
    const material = new THREE.NodeMaterial(), nap = uniform(0.3);
    const nodes = new FrameUniforms().nodes;
    material.fragmentNode = Fn(() => vec4(shade(nodes, {
      albedo: vec3(1), normal: vec3(0, 1, 0), world: vec3(0), rough: float(0.6), metal: float(0),
      ao: vec3(1), sky: float(1), lamp: vec3(0), glow: float(0), thin: float(0), sun: float(1), nap,
    }), 1))();
    const ground = shaderText(material, webgl, false);
    const light = ground.fragment.match(/^(?:fn|vec3) voxelGroundLight [\s\S]*?^}/gm);
    expect(light).toHaveLength(1);
    expect(light![0]).toContain("nap");
    expect(light![0]).not.toMatch(/nodeUniform|object\.|@binding/);
    expect(ground.reads(nap)).toBe(true);
    expect(ground.fragment).not.toContain("voxelObjectLight");
    expect(model(webgl, 0).fragment).not.toContain("voxelGroundLight");
  });

  it("keeps generated functions independent of shader-specific bindings", () => {
    const first = model(webgl, 0.05), second = model(webgl, 1);
    for (const name of ["lampWaves", "hushSkyCover", "voxelDome", "voxelBeforeFilm", "voxelObjectLight"]) {
      const body = (source: string) => source.match(new RegExp("^(?:fn|vec3|float) " + name + " [\\s\\S]*?^}", "gm"));
      const fns = body(first.fragment);
      expect(fns, name).toHaveLength(1);
      expect(fns![0]).not.toMatch(/nodeUniform|object\.|@binding/);
      expect(body(second.fragment)).toEqual(fns);
    }
  });
});
