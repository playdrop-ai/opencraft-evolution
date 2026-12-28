import { afterEach, describe, expect, it, vi } from "vitest";
import { paintSheets } from "../../src/render/styles/toon/paint";
import { paintLayer, type PaintLayer } from "../../src/render/styles/toon/paint-layer";
import { MARK_LAYERS } from "../../src/render/styles/toon/marks";
import { PICTURES } from "../../src/render/styles/toon/palette";

afterEach(() => vi.unstubAllGlobals());

describe("painting Toon in parallel", () => {
  it("keeps the same texture objects through a worker failure and finishes every layer", async () => {
    let submitted = 0, closed = 0;
    vi.stubGlobal("navigator", { hardwareConcurrency: 2 });
    vi.stubGlobal("Worker", class {
      onmessage!: (e: { data: Uint8Array }) => void;
      postMessage(job: PaintLayer): void {
        submitted++;
        // A bad layer must be repainted in its original slot. Let one
        // illustration finish first, so both kinds cross the worker boundary.
        const bad = submitted === MARK_LAYERS + 2;
        queueMicrotask(() => this.onmessage({ data: bad ? new Uint8Array() : paintLayer(job) }));
      }
      terminate(): void { closed++; }
    });
    const { marks, pictures, load } = paintSheets(true);
    const markData = marks.image.data, pictureData = pictures.image.data;
    expect(marks.version).toBe(0); expect(pictures.version).toBe(0);
    await load(async () => undefined);
    expect(closed).toBe(1); expect(submitted).toBe(MARK_LAYERS + 2);
    expect(marks.image.data).toBe(markData); expect(pictures.image.data).toBe(pictureData);
    expect(marks.version).toBe(1); expect(pictures.version).toBe(1);
    expect(marks.image.depth).toBe(MARK_LAYERS); expect(pictures.image.depth).toBe(PICTURES.length);
    vi.stubGlobal("Worker", undefined);
    const local = paintSheets(true);
    await local.load(async () => undefined);
    for (const [a, b] of [[marks, local.marks], [pictures, local.pictures]]) {
      expect(Buffer.compare(a.image.data as Uint8Array, b.image.data as Uint8Array)).toBe(0);
      expect((a.image.data as Uint8Array).some(Boolean)).toBe(true);
      a.dispose(); b.dispose();
    }
  });
  it("gives the compiler the final resolution before the first pixel is ready", () => {
    const { marks, pictures } = paintSheets(false);
    expect(marks.image.width).toBe(256); expect(pictures.image.width).toBe(128);
    expect(marks.image.data!.byteLength).toBe(256 * 256 * 4 * MARK_LAYERS);
    expect(pictures.image.data!.byteLength).toBe(128 * 128 * 4 * PICTURES.length);
    marks.dispose(); pictures.dispose();
  });
});
