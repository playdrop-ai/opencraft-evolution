import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acceptsHDR } from "../../src/render/core/device";

describe("Real HDR output", () => {
  beforeEach(() => { vi.stubGlobal("GPUTextureUsage", { RENDER_ATTACHMENT: 16, COPY_SRC: 1 }); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  function card() {
    let configuration: GPUCanvasConfiguration | null = null;
    const context = {
      configure: vi.fn((request: GPUCanvasConfiguration) => { configuration = request; }),
      getConfiguration: vi.fn(() => configuration),
      unconfigure: vi.fn(() => { configuration = null; }),
    };
    const canvas = { getContext: vi.fn(() => context) } as unknown as HTMLCanvasElement;
    const gpu = { pushErrorScope: vi.fn(), popErrorScope: vi.fn(async (): Promise<unknown> => null) };
    const probe = () => acceptsHDR(canvas, gpu as unknown as GPUDevice);
    return { probe, context, gpu };
  }

  it("needs the extended format and mode on this device, including after recovery", async () => {
    const { context, gpu, probe } = card();
    expect(await probe()).toBe(true);
    expect(context.configure).toHaveBeenCalledWith({ device: gpu, format: "rgba16float", alphaMode: "opaque", usage: 17, toneMapping: { mode: "extended" } });
    expect(context.getConfiguration()).toBeNull();
    context.getConfiguration.mockReturnValueOnce({ format: "rgba16float", device: gpu as unknown as GPUDevice });
    expect(await probe()).toBe(false);
    expect(context.unconfigure).toHaveBeenCalledTimes(2);
    expect(gpu.pushErrorScope).toHaveBeenCalledTimes(2);
    expect(gpu.popErrorScope).toHaveBeenCalledTimes(2);
  });

  it("keeps standard range on a refusal, validation error, missing mode or wrong format", async () => {
    const { context, gpu, probe } = card();
    context.configure.mockImplementationOnce(() => { throw new Error("not supported"); });
    expect(await probe()).toBe(false);
    gpu.popErrorScope.mockResolvedValueOnce(new Error("rejected"));
    expect(await probe()).toBe(false);
    context.getConfiguration.mockReturnValueOnce(null);
    expect(await probe()).toBe(false);
    context.getConfiguration.mockReturnValueOnce({ device: gpu as unknown as GPUDevice, format: "bgra8unorm", toneMapping: { mode: "extended" } });
    expect(await probe()).toBe(false);
    context.getConfiguration.mockReturnValueOnce({ device: gpu as unknown as GPUDevice, format: "rgba16float", toneMapping: { mode: "standard" } });
    expect(await probe()).toBe(false);
    expect(context.unconfigure).toHaveBeenCalledTimes(5);
    expect(gpu.popErrorScope).toHaveBeenCalledTimes(5);
  });

  it("never lets an unanswered HDR probe keep the game from starting", async () => {
    vi.useFakeTimers();
    const { gpu, probe } = card();
    gpu.popErrorScope.mockReturnValueOnce(new Promise(() => {}));
    const waiting = probe();
    await vi.advanceTimersByTimeAsync(250);
    expect(await waiting).toBe(false);
  });
});
