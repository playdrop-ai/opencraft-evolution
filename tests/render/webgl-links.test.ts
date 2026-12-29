import { describe, expect, it, vi } from "vitest";
import { paceLinks } from "../../src/render/core/webgl-links";

function driver(parallel = false) {
  const order: string[] = [];
  const backend = {
    parallel,
    createRenderPipeline(object: string, _promises: Promise<void>[] | null) {
      order.push("start " + object);
      this._completeCompile(object, object + "-pipeline");
    },
    _completeCompile(object: string, pipeline: string) {
      expect(this).toBe(backend);
      expect(pipeline).toBe(object + "-pipeline");
      order.push("finish " + object);
      if (object === "bad") throw new Error("shader error");
    },
  };
  const breathe = vi.fn(async () => { order.push("yield"); });
  return { backend, order, breathe };
}

describe("WebGL program links without parallel shader compilation", () => {
  it("leaves hardware scheduling and unfamiliar backends untouched", () => {
    const { backend, breathe } = driver(true);
    for (const b of [backend, { createRenderPipeline: backend.createRenderPipeline }]) {
      const before = b.createRenderPipeline;
      paceLinks(b, breathe, () => false);
      expect(b.createRenderPipeline).toBe(before);
    }
  });

  it("starts independent programs before asking for status and leaves a draw synchronous", async () => {
    const { backend, order, breathe } = driver(), a: Promise<void>[] = [], b: Promise<void>[] = [];
    paceLinks(backend, breathe, () => false);
    backend.createRenderPipeline("a", a);
    backend.createRenderPipeline("b", b);
    backend.createRenderPipeline("now", null);
    expect(order).toEqual(["start a", "start b", "start now", "finish now"]);
    expect(a).toHaveLength(1); expect(b).toHaveLength(1);
    await Promise.all(b);
    expect(order.slice(4)).toEqual(["yield", "finish a", "yield", "finish b"]);
  });

  it("reports errors to their original batch and drains the others", async () => {
    const { backend, order, breathe } = driver(), broken: Promise<void>[] = [], good: Promise<void>[] = [];
    paceLinks(backend, breathe, () => false);
    backend.createRenderPipeline("bad", broken);
    backend.createRenderPipeline("good", good);
    await expect(Promise.all(broken)).rejects.toThrow("shader error");
    await Promise.all(good);
    expect(order.at(-1)).toBe("finish good");
  });

  it("never installs bindings on a context lost during a yield", async () => {
    const { backend, order } = driver(), work: Promise<void>[] = [];
    let lost = false;
    paceLinks(backend, async () => { lost = true; }, () => lost);
    backend.createRenderPipeline("a", work);
    await expect(Promise.all(work)).rejects.toThrow("device changed");
    expect(order).toEqual(["start a"]);
  });
});
