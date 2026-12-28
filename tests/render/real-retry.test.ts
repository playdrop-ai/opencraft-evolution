import { expect, it, vi } from "vitest";
import { DataTexture } from "three/webgpu";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { createRealStyle } from "../../src/render/styles/real";
import { CloudMaps } from "../../src/render/styles/real/clouds";
import type { RenderContext } from "../../src/render/types";

it("releases the sky before the first terrain view exists if a graphics switch fails", async () => {
  const style = createRealStyle(), sky = vi.spyOn(CloudMaps.prototype, "dispose");
  const released: string[] = [], dispose = vi.spyOn(DataTexture.prototype, "dispose").mockImplementation(function (this: DataTexture) {
    released.push(this.name);
    this.dispatchEvent({ type: "dispose" });
  });
  const ctx = {
    live: true, caps: { mobile: true, backend: "webgl2" }, quality: profileFor("low", true),
    nodes: new FrameUniforms().nodes, renderer: { library: { getLightNodeClass: () => true } },
    breathe: async () => { throw new Error("interrupted"); },
  } as unknown as RenderContext;
  try {
    await expect(style.create(ctx)).rejects.toThrow("interrupted");
    expect(() => style.dispose()).not.toThrow();
    expect(sky).toHaveBeenCalledTimes(1);
    expect(released).toContain("real-noise"); expect(released).toContain("real-sky");
  } finally { sky.mockRestore(); dispose.mockRestore(); }
});
