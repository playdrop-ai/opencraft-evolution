/** The bodies are unpacked by plain code, because a page may forbid WebAssembly. Here three's own decoder checks every one of them. */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { describe, expect, it } from "vitest";
import { unpackFloats, unpackTriangles, unpackVertices } from "../../src/actors/people/unpack";

const folder = join(import.meta.dirname, "../../src/actors/people/bodies");
interface Packed { byteOffset?: number; byteLength: number; byteStride: number; count: number; mode: string; filter?: string }
function packed(file: string): { bin: Uint8Array; views: Packed[] } {
  const bytes = readFileSync(join(folder, file)), size = bytes.readUInt32LE(12), json = JSON.parse(bytes.toString("utf8", 20, 20 + size)) as { bufferViews: { extensions?: { EXT_meshopt_compression?: Packed } }[] };
  return { bin: new Uint8Array(bytes.subarray(28 + size)), views: json.bufferViews.flatMap((v) => v.extensions?.EXT_meshopt_compression ?? []) };
}

describe("packed bodies", () => {
  it.each(readdirSync(folder).filter((f) => f.endsWith(".glb")))("%s comes out as three's decoder has it", async (file) => {
    await MeshoptDecoder.ready;
    const { bin, views } = packed(file); expect(views.length).toBeGreaterThan(0);
    for (const v of views) {
      const from = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength), want = new Uint8Array(v.count * v.byteStride);
      MeshoptDecoder.decodeGltfBuffer(want, v.count, v.byteStride, from, v.mode, v.filter);
      const have = v.mode === "TRIANGLES" ? unpackTriangles(v.count, v.byteStride, from) : unpackVertices(v.count, v.byteStride, from);
      if (v.filter === "EXPONENTIAL") unpackFloats(have);
      expect(Buffer.compare(have, want)).toBe(0);
    }
  });
  it("says so when a file is packed in another way", () => {
    expect(() => unpackVertices(1, 4, new Uint8Array(40).fill(0xa1))).toThrow(); expect(() => unpackTriangles(3, 2, new Uint8Array(40).fill(0xe0))).toThrow();
    const { bin, views } = packed("player1.glb"), v = views.find((w) => w.mode === "ATTRIBUTES")!, from = bin.subarray(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    expect(() => unpackVertices(v.count, v.byteStride, from.subarray(0, from.length - 1))).toThrow();
  });
});
