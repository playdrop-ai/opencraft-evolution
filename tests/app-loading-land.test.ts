import { describe, expect, it, vi } from "vitest";
import { Land, LandLoader } from "../src/app/land";
import { BLOCK } from "../src/content/blocks";
import type { RenderCore } from "../src/render/core";
import { EditStore, encodeEdits, GENERATOR_VERSION, toBase64 } from "../src/world";
import { keyOf } from "../src/world/chunks";

const thread = () => ({ onerror: null, terminate: vi.fn(), postMessage: vi.fn() }) as unknown as Worker;
const graphics = () => ({
  setWorld: vi.fn(), setRegion: vi.fn(), removeRegion: vi.fn(), terrain: { clear: vi.fn() },
}) as unknown as RenderCore;
const send = (worker: Worker, data: unknown) => worker.onmessage?.({ data } as MessageEvent);

describe("starting the first world during shader compilation", () => {
  it("hands the latest surviving meshes to the renderer once and continues on the same worker", () => {
    const first = thread(), second = thread(), make = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const loader = new LandLoader(make), core = graphics();
    loader.prepare(7, 48, { x: 12, z: -8 });
    expect(first.postMessage).toHaveBeenCalledWith(expect.objectContaining({ t: "focus", x: 12, z: -8, radius: 48 }));
    send(first, { t: "region", mesh: { rx: 3, rz: 4 } });
    send(first, { t: "region", mesh: { rx: 5, rz: 6 } });
    send(first, { t: "region", mesh: { rx: 3, rz: 4, version: 2 } });
    send(first, { t: "gone", rx: 5, rz: 6 });
    const land = new Land(core, 7, null, loader);
    expect(make).toHaveBeenCalledTimes(1);
    expect(core.setWorld).toHaveBeenCalledWith(land.world);
    land.take(Infinity); land.take(Infinity);
    expect(core.setRegion).toHaveBeenCalledExactlyOnceWith({ rx: 3, rz: 4, version: 2 });
    send(first, { t: "region", mesh: { rx: 3, rz: 4, version: 3 } });
    expect(core.setRegion).toHaveBeenLastCalledWith({ rx: 3, rz: 4, version: 3 });
    send(first, { t: "gone", rx: 3, rz: 4 });
    expect(core.removeRegion).toHaveBeenCalledExactlyOnceWith(3, 4);
    land.dispose();
    const again = new Land(core, 7, null, loader);
    loader.dispose();
    expect(first.terminate).toHaveBeenCalledOnce();
    expect(second.terminate).not.toHaveBeenCalled();
    again.dispose();
    expect(second.terminate).toHaveBeenCalledOnce();
  });

  it.each([7, 9])("never substitutes the preview for a save or party on seed %i", (seed) => {
    const first = thread(), second = thread(), loader = new LandLoader(vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second));
    loader.prepare(7, 48);
    send(first, { t: "region", mesh: { rx: 3, rz: 4 } });
    const core = graphics(), edits = new EditStore();
    edits.addUnseen(keyOf(0, 0), 70 << 8, BLOCK.stone_bricks);
    const stored = encodeEdits(edits, seed, GENERATOR_VERSION);
    const land = new Land(core, seed, seed === 7 ? toBase64(stored) : null, loader);
    expect(first.terminate).toHaveBeenCalledOnce();
    expect(second.postMessage).toHaveBeenCalledWith({ t: "start", seed, edits: seed === 7 ? stored : null });
    land.take(Infinity);
    expect(core.setRegion).not.toHaveBeenCalled();
    land.dispose(); loader.dispose();
  });

  it("stops any speculative work when opening is cancelled", () => {
    const first = thread(), loader = new LandLoader(() => first);
    loader.prepare(-13, 48);
    loader.dispose(); loader.dispose();
    expect(first.terminate).toHaveBeenCalledOnce();
  });
});
