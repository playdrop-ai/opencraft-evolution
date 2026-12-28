/** The skies side by side: a style with a great bank of cloud asks the shared rule where it stands, so a switch keeps it behind the same landmark. Pixel has none, its clouds are one flat sheet. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import type { FrameView } from "../../src/contract";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { skyAt } from "../../src/render/core/sky-clock";
import { bankPlace, banksAt } from "../../src/render/core/sky-rule";
import { normalize, positionGeometry, vec3, vec4 } from "../../src/render/core/tsl";
import type { N } from "../../src/render/types";
import { pixelSky } from "../../src/render/styles/pixel/sky";
import { ToonLight } from "../../src/render/styles/toon/light";
import { BULGES, PUFFS, backdropOf, skyMesh } from "../../src/render/styles/toon/sky";
import { HEAPS, voxelClouds } from "../../src/render/styles/voxel/clouds";
import { voxelSky } from "../../src/render/styles/voxel/sky";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";

const nodes = () => new FrameUniforms().nodes, reads = (material: THREE.Material, geometry?: THREE.BufferGeometry): boolean => shaderText(material, false, geometry ?? false).reads(bankPlace[0]), noise = () => new THREE.DataArrayTexture(new Uint8Array(4 * 40), 1, 1, 40);

describe("one great bank for three styles", () => {
  it("is read from the shared rule by each sky that has banks", () => {
    const n = nodes(), toon = skyMesh(n, backdropOf(n, new ToonLight(n, 0), noise()));
    const voxels = voxelClouds(nodes(), true).meshes[0];
    expect(reads(voxels.material as THREE.Material, voxels.geometry), "Voxel").toBe(true);
    expect(reads(toon.material as THREE.Material), "Toon").toBe(true);
    expect(reads(skyOn(new THREE.DataTexture(new Uint8Array(4), 1, 1)).maps.material), "Real").toBe(true);
  }, 60000);

  it("hangs in Toon where the rule has it, and its small clouds clear of the landmark and of every bank", () => {
    const banks = banksAt(0, 7, 0), apart = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    // The landmark stands 30 degrees beside the great bank, on either side. Nothing hangs over it.
    for (const p of PUFFS) {
      for (const side of [-0.52, 0.52]) expect(apart(p.turn, side) - p.half, `puff at ${p.turn}`).toBeGreaterThan(0.1);
      for (const b of banks) expect(apart(p.turn, b.az) > p.half + b.half || p.floor - b.crown > 0.04, `puff at ${p.turn} and the bank at ${b.az}`).toBe(true);
    }
    // A cloud is one heap: every bulge touches another one, none reaches below the floor by more than its floor cuts off, and the crown is where the rule has it.
    BULGES.forEach(([x, y, r], i) => expect(BULGES.some(([u, v, q], k) => k !== i && Math.hypot((x - u) * 1.2, y - v) < r + q), `bulge ${i}`).toBe(true));
    const crown = Math.max(...BULGES.map(([, y, r]) => y + r)); expect(crown).toBeGreaterThan(0.9); expect(crown).toBeLessThan(1.05);
    expect(Math.max(...BULGES.map(([x, , r]) => Math.abs(x) + r / 1.4))).toBeLessThan(1.05);
  });

  it("is the first heap of Voxel's ring, which turns with the rule", () => { expect(HEAPS[0].yaw).toBe(0); expect(Math.max(...HEAPS.map((h) => h.wide))).toBe(HEAPS[0].wide); });
});

describe("sun and moon", () => {
  it("change places in the same frame as the light does, at dusk, at dawn and after many days", () => {
    const uniforms = new FrameUniforms(), camera = { x: 0, y: 0, z: 0 }, wrong: number[] = [];
    for (const day of [0, 3, 400]) for (const at of [0.5, 1]) for (let tick = -400; tick <= 400; tick++) {
      const phase = day + at + tick / 57600;
      uniforms.update({ time: 0, dayPhase: phase, ...skyAt(phase), hush: 0, underwater: false, camera } as unknown as FrameView, 128);
      const { sunDir, sunSide } = uniforms.nodes, east = Math.cos(phase * Math.PI * 2);
      if (Math.sign(sunDir.value.x * sunSide.value) !== Math.sign(east)) wrong.push(phase);
    }
    expect(wrong).toEqual([]);
  });

  it("are told apart by that one number in both block looks, not by the hour", () => {
    const pixel = nodes();
    expect(shaderText(pixelSky(pixel, new THREE.Texture()).mesh.material as THREE.Material, false, false).reads(pixel.sunSide), "Pixel").toBe(true);
    const voxel = nodes();
    expect(shaderText(voxelSky(voxel).mesh.material as THREE.Material, false, false).reads(voxel.sunSide), "Voxel").toBe(true);
  }, 60000);
});
