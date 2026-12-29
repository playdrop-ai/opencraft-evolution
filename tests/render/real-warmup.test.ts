import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { createRealStyle } from "../../src/render/styles/real";

/** Every layer uses the same renderer, so a late task must finish before another style can claim its targets. */
function rehearsal() {
  const style = createRealStyle(), progress: number[] = [], waiting: ((error?: Error) => void)[] = [];
  let disposed = false;
  const job = (report?: (p: number) => void) => new Promise<void>((resolve, reject) => {
    waiting.push((error) => {
      if (error) { reject(error); return; }
      report?.(0.5); report?.(1); resolve();
    });
  });
  const terrain = { warmObjects: () => [new THREE.Mesh(), new THREE.Mesh()] };
  Object.assign(style, {
    ctx: {
      camera: new THREE.PerspectiveCamera(),
      compile: (objects: THREE.Object3D[], _s: unknown, _t: unknown, _c: unknown, _m: unknown, report?: (p: number) => void) =>
        objects.length ? job(report) : Promise.resolve(report?.(1)),
    },
    ground: { load: job, warmShadow: () => [new THREE.Mesh()] }, terrain, fluidTerrain: terrain,
    sky: { maps: { warm: () => job() } }, bounce: { warm: () => job() },
    shadows: { warmParts: () => ({ objects: [] }), hands: { warm: () => job() } }, fires: { mesh: new THREE.Mesh() },
    post: {
      passes: 2,
      warm: (target: THREE.RenderTarget, tick: () => void) => {
        target.addEventListener("dispose", () => { disposed = true; });
        return job(tick);
      },
    },
  });
  const result = style.warm((p) => progress.push(p));
  return { waiting, result, progress, disposed: () => disposed };
}

describe("preparing Real", () => {
  it("accepts pipeline batches finishing out of order without moving the progress bar back", async () => {
    const { result, progress, waiting, disposed } = rehearsal();
    expect(waiting.length).toBeGreaterThanOrEqual(7);
    for (const release of waiting.reverse()) { release(); await Promise.resolve(); }
    await result;
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(1);
    expect(disposed()).toBe(true);
  });

  it("keeps a shared target alive when another batch fails", async () => {
    const { result, waiting, disposed } = rehearsal();
    const release = waiting.pop()!, error = new Error("no shader");
    waiting.pop()!(error);
    for (const finish of waiting) finish();
    await new Promise<void>((done) => setTimeout(done, 0));
    expect(disposed()).toBe(false);
    release();
    await expect(result).rejects.toBe(error);
    expect(disposed()).toBe(true);
  });
});
