import { expect, it, vi } from "vitest";
import { WebGPUCoordinateSystem } from "three/webgpu";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { createVoxelStyle } from "../../src/render/styles/voxel";
import { Vegetation } from "../../src/render/styles/voxel/vegetation";
import type { RenderContext } from "../../src/render/types";

vi.mock("../../src/render/styles/voxel/bake", () => ({
  prepareVoxel: () => Promise.resolve({ maps: {}, field: new Uint8Array(256 * 256 * 4) }),
}));

it("releases the vegetation plots and the first view when building the next view fails", async () => {
  const style = createVoxelStyle(), release = vi.spyOn(Vegetation.prototype, "dispose"), dispose = vi.fn();
  const createView = vi.fn().mockReturnValueOnce({ dispose }).mockImplementation(() => { throw new Error("view unavailable"); });
  const ctx = {
    nodes: new FrameUniforms().nodes, terrain: { createView, vertex: decodeTerrain() }, quality: profileFor("high", false),
    renderer: { hasCompatibility: () => true, coordinateSystem: WebGPUCoordinateSystem },
    caps: { mobile: false, backend: "webgpu" },
  } as unknown as RenderContext;
  try {
    await expect(style.create(ctx)).rejects.toThrow("view unavailable");
    expect(() => style.dispose()).not.toThrow();
    expect(release).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  } finally { release.mockRestore(); }
});
