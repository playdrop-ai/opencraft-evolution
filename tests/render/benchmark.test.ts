/** Measuring the GPU must not let normal display ticks submit more work
 * in between measured pictures. Real browsers dispatch both on one event loop. */
import { describe, expect, it, vi } from "vitest";
import type { FrameView } from "../../src/contract";
import { RenderCore } from "../../src/render/core/core";

function rig() {
  const frame = { dt: 1 / 60 } as FrameView;
  const present = vi.fn(), reset = vi.fn(), lookAround = vi.fn();
  const done = vi.fn(async () => { core.render(frame); });
  const core = Object.assign(Object.create(RenderCore.prototype), {
    running: true, styles: { frame: () => frame, render: present }, placeCamera: vi.fn(), lookAround,
    caps: { backend: "webgpu" }, uniforms: { update: vi.fn() }, around: { reach: 64 },
    device: { renderer: { backend: { device: { queue: { onSubmittedWorkDone: done } } }, info: { reset } } },
  }) as RenderCore;
  return { core, frame, present, reset, lookAround, done };
}

describe("timing the renderer", () => {
  it("submits one picture per sample and five to warm up even when the display ticks", async () => {
    const { core, present, reset, lookAround, done, frame } = rig();
    const result = await core.benchmark(12);
    expect(present).toHaveBeenCalledTimes(17); expect(reset).toHaveBeenCalledTimes(17);
    expect(done).toHaveBeenCalledTimes(17); expect(lookAround).not.toHaveBeenCalled();
    expect(result.worst).toBeGreaterThanOrEqual(result.ms);
    expect(frame.dt).toBe(1 / 60);
    for (const [view] of present.mock.calls) expect(view.dt).toBe(0);
  });
  it("unlocks on error and rejects overlapping requests", async () => {
    const { core, done } = rig();
    done.mockRejectedValueOnce(new Error("lost device"));
    const pending = core.benchmark(1);
    await Promise.all([
      expect(core.benchmark(1)).rejects.toThrow("already running"),
      expect(pending).rejects.toThrow("lost device"),
    ]);
    expect((await core.benchmark(1)).ms).toBeGreaterThanOrEqual(0);
    for (const count of [0, -1, 0.5, Infinity]) await expect(core.benchmark(count)).rejects.toThrow(RangeError);
  });
});
