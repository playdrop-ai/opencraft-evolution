import { expect, it } from "vitest";
import { Texture, Vector3, type RenderTarget } from "three/webgpu";
import { profileFor } from "../../src/render/core/quality";
import { CloudMaps } from "../../src/render/styles/real/clouds";
import type { RenderContext } from "../../src/render/types";

it("never paints into a visible sky, including after a switch or a sudden change of hour", () => {
  let target: RenderTarget | null = null, tiles = 0, repaints = 0;
  const ctx = {
    caps: { backend: "webgpu" }, quality: profileFor("high", false),
    renderer: {
      domElement: { width: 1920, height: 1080 }, autoClear: true,
      getRenderTarget: () => target,
      setRenderTarget: (t: RenderTarget | null) => { target = t; },
      render: () => {
        if (!target) throw new Error("missing sky target");
        if (target.viewport.z === target.width) { repaints++; return; }
        tiles++;
        expect(visible()).not.toContain(target.texture);
      },
    },
  } as unknown as RenderContext;
  const noise = new Texture(), light = new Vector3(0, 1, 0);
  const sky = new CloudMaps(ctx, noise, light, () => { throw new Error("no shader needed"); });
  const state = sky as unknown as { seen: { value: Texture }[]; melt: { value: number }; maps: RenderTarget[] };
  const visible = () => state.seen.flatMap(({ value }, i) => (i === 1 ? state.melt.value > 0 : state.melt.value < 1) ? [value] : []);
  const advance = (count: number) => {
    let blending = 0;
    for (let i = 0; i < count; i++) {
      const start = tiles;
      sky.update(false);
      expect(tiles - start).toBeLessThanOrEqual(1);
      if (visible().length > 1) { expect(tiles).toBe(start); blending++; }
      expect(target).toBeNull();
    }
    return blending;
  };
  try {
    sky.update(false);
    expect(state.maps).toHaveLength(2);
    const start = visible()[0];
    expect(repaints).toBe(1);
    expect(advance(266)).toBeGreaterThan(30);
    expect(visible()).not.toContain(start);
    expect(advance(210)).toBeGreaterThan(0);
    sky.trim();
    expect(state.maps.filter((t) => t.width === 1)).toHaveLength(1);
    sky.update(false);
    expect(state.maps.every((t) => t.width === sky.size)).toBe(true);
    expect(advance(330)).toBeGreaterThan(30);
    light.set(0, 0, -1);
    sky.update(false); sky.update(true);
    expect(repaints).toBe(3);
    expect(visible()).toHaveLength(1);
  } finally { sky.dispose(); noise.dispose(); }
});
