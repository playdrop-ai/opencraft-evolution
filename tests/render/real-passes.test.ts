/** The full-screen passes of Real in the language of WebGL 2, which is stricter about whole numbers than WebGPU's: no `min` of them, no mixing with others. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { uniform } from "three/tsl";
import { profileFor } from "../../src/render/core/quality";
import { Air } from "../../src/render/styles/real/air";
import { Post } from "../../src/render/styles/real/post";
import { View } from "../../src/render/styles/real/view";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";

describe("the passes of Real on WebGL 2", () => {
  const nodes = new Proxy({} as Record<string, unknown>, { get: (all, k: string) => (all[k] ??= uniform(0)) }), sky = skyOn(new THREE.DataTexture(new Uint8Array(4), 1, 1));
  const ctx = { quality: profileFor("high", false), caps: { backend: "webgl2", hdr: false }, nodes, renderer: { hasFeature: () => true } };
  const post = new Post(ctx as never, new View(), sky, new Air(sky, nodes as never), {} as never, null) as unknown as { q: Record<string, THREE.QuadMesh | null> };
  it("waits for all passes before releasing the final target on a compilation error", async () => {
    let release!: () => void, settled = false, calls = 0;
    const slow = new Promise<void>((resolve) => { release = resolve; });
    const error = new Error("shader compile failed");
    const compile = () => ++calls === 1 ? Promise.reject(error) : slow;
    const pipeline = new Post({ ...ctx, compile } as never, new View(), sky, new Air(sky, nodes as never), {} as never, null);
    const target = new THREE.RenderTarget();
    try {
      const warm = pipeline.warm(target, () => {}).finally(() => { settled = true; });
      const checked = expect(warm).rejects.toBe(error);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls).toBeGreaterThan(1);
      expect(settled).toBe(false);
      release();
      await checked;
    } finally { release(); target.dispose(); pipeline.dispose(); }
  });
  it("shade corners with counted bits, and never ask for the smaller of two whole numbers", () => {
    const text = shaderText(post.q.ao!.material as THREE.Material, true, false).fragment;
    expect(text).toMatch(/0x55555555|1431655765/); expect(text).not.toMatch(/(min|max)\( ?(uint|int|\d+u)\b/);
    // A shift takes whole numbers without a sign on both sides.
    for (const [, by] of text.matchAll(/(?:>>|<<) ([^;)]{1,12})/g)) expect(by).toMatch(/^(\d+u|uint|nodeVar)/);
  });
});
