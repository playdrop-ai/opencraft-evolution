/** Run the same shader that copies Real to a larger canvas, including its transfer curve. */
import * as THREE from "three/webgpu";
import { expect, it } from "vitest";
import { Compositor } from "../../src/render/core/compositor";
import { Stages } from "./stage-run";

const output = (v: number): number => v < 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;

it("reconstructs a reduced Real picture without adding halos, losing HDR or disturbing a wipe", () => {
  const edge = 8, data = new Float32Array(4 * edge * edge);
  // A red step from shade to a bright light. A flat green wall. Blue increases evenly down the picture.
  for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++)
    data.set([x < 4 ? 0.02 : 3.2, 0.18, y / 8, 1], 4 * (y * edge + x));
  const image = new THREE.DataTexture(data, edge, edge, THREE.RGBAFormat, THREE.FloatType);
  image.minFilter = image.magFilter = THREE.LinearFilter;
  const present = new Compositor(), material = new THREE.NodeMaterial(), plane = new THREE.PlaneGeometry();
  material.lights = material.fog = false;
  material.colorNode = ((present.warmObject().object as THREE.QuadMesh).material as THREE.NodeMaterial).fragmentNode as typeof material.colorNode;
  // Compile from the stand-ins, before a real frame is available, just as at startup.
  const { pixel } = new Stages(material, plane);
  const renderer = { setRenderTarget() {}, render() {} } as unknown as THREE.WebGPURenderer;
  const size = (width: number) => {
    Object.assign(pixel["cpu"].clock.renderer, { getRenderTarget: () => null, getPixelRatio: () => 1,
      getDrawingBufferSize: (v: THREE.Vector2) => v.set(width, width) });
    present.present(renderer, width, width);
    const points = new Float32Array(4 * width * width);
    for (let i = 0; i < width * width; i++) points.set([i % width + 0.5, Math.floor(i / width) + 0.5, 0.5, 1], i * 4);
    const given = Object.fromEntries(pixel.inputs.map(({ name, size }) =>
      [name, name === "fragCoord" ? points : new Float32Array(width * width * size)]));
    return pixel.run(given, width * width).color;
  };
  try {
    present.set(image, null, 1, "real");
    const shown = size(16);
    expect(present["sourceSize"].value.toArray()).toEqual([8, 8]);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const i = 4 * (y * 16 + x);
      // Catmull-Rom at one quarter of the step; a plain enlargement would give 0.25.
      const t = x < 7 ? 0 : x === 7 ? 0.203125 : x === 8 ? 0.796875 : 1;
      expect(shown[i]).toBeCloseTo(output(0.02 + 3.18 * t), 4);
      expect(shown[i + 1]).toBeCloseTo(output(0.18), 4);
      if (y >= 3 && y <= 12) expect(shown[i + 2]).toBeCloseTo(output((y / 2 - 0.25) / 8), 4);
    }
    const native = size(8);
    expect(present["sourceSize"].value.x).toBe(0);
    for (let i = 0; i < data.length; i += 4) expect(native[i]).toBeCloseTo(output(data[i]), 4);
    present.set(image, null, 0.5, "real"); present.present(renderer, 16, 16);
    expect(present["sourceSize"].value.x).toBe(0);
    present.set(image, null, 1, "pixel"); present.present(renderer, 16, 16);
    expect(present["sourceSize"].value.x).toBe(0);
  } finally { present.dispose(); material.dispose(); image.dispose(); plane.dispose(); }
});
