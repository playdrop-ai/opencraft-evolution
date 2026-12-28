/** Shader text written by three, with and without our memory for node types. Runs without a graphics card. */
import * as THREE from "three/webgpu";
import { beforeAll, expect, it } from "vitest";
import { decodeTerrain, swayPosition } from "../../src/render/core/decode";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { Fn, If, float, mix, select, sin, vec3, vec4 } from "../../src/render/core/tsl";
import type { N } from "../../src/render/types";
import { shaderText } from "./shader-text";

/** A material as the styles write them: the shared vertex, a function with a branch, and a chain that uses each step several times. */
function material(steps: number): THREE.NodeMaterial {
  const v = decodeTerrain(), m = new THREE.NodeMaterial();
  m.positionNode = swayPosition(v, float(2));
  m.fragmentNode = Fn(() => {
    let c: N = vec3(v.sky, v.ao, v.uv.x);
    for (let i = 0; i < steps; i++) c = mix(c, sin(c.mul(1.3).add(c.zxy)), c.x.mul(0.5));
    const out = vec4(c, 1).toVar();
    If(v.block.greaterThan(4), () => { out.rgb.assign(select(v.face.equal(2), c.bgr, vec3(v.blockLight.x))); });
    return out;
  })();
  return m;
}
/** How often three worked a type out. Our memory sits in front of this counter. */
let worked = 0;
function write(m: THREE.NodeMaterial, webgl: boolean): { text: string; work: number } {
  worked = 0;
  const { vertex, fragment } = shaderText(m, webgl);
  return { text: `${vertex}\n${fragment}`, work: worked };
}

const shaders = [false, true], short = material(3), middle = material(6), before: { text: string; work: number }[][] = [];
beforeAll(() => {
  const proto = THREE.OperatorNode.prototype as unknown as { getNodeType(...a: unknown[]): string }, work = proto.getNodeType;
  proto.getNodeType = function (...a) { worked++; return work.apply(this, a); };
  for (const webgl of shaders) before.push([write(short, webgl), write(middle, webgl)]);
  rememberNodeTypes();
});

it("changes no letter of a shader, in WebGPU and in WebGL 2", () => {
  for (const [i, webgl] of shaders.entries()) {
    expect(before[i][1].text.length).toBeGreaterThan(1500);
    expect(write(short, webgl).text).toBe(before[i][0].text);
    expect(write(middle, webgl).text).toBe(before[i][1].text);
  }
});

it("works types out in proportion to the shader; without it three more steps cost many times as much", () => {
  for (const [i, webgl] of shaders.entries()) {
    expect(before[i][1].work / before[i][0].work).toBeGreaterThan(8);
    const now = write(middle, webgl).work;
    expect(now / write(short, webgl).work).toBeLessThan(3);
    expect(now).toBeLessThan(before[i][1].work / 10);
  }
});
