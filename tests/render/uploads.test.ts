/** What has not changed is not sent to the graphics card again. */
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));

describe("buffers of the picture", () => {
  it("are sent when they say that they changed, and never by three's mark for buffers that change", () => {
    // three r183 sends a buffer with that mark whole, in every pass of every frame: node_modules/three/src/renderers/common/Attributes.js.
    // "Stream" is harmless: three hands it to WebGL as a hint and nothing more.
    const src = resolve(__dirname, "../../src"), marked = files(src).filter((f) => /DynamicDrawUsage/.test(readFileSync(f, "utf8")));
    expect(marked.map((f) => f.slice(src.length + 1))).toEqual([]);
  });
});
