/** Chest, bench, furnace and bookshelf of the Real look as shader text for both kinds of graphics card, and as they are in a hand or in the pack. */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BLOCK } from "../../src/content/blocks";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { Made } from "../../src/render/styles/real/ground/made";
import { KeyLamps } from "../../src/render/styles/real/key-lamp";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Stuff } from "../../src/render/styles/real/stuff";
import { float, int, select, uniform, vec3, vec4, type N } from "../../src/render/styles/real/tsl";
import { ask } from "./fire-rig";
import { THINGS, type Thing } from "./crafted-rig";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

rememberNodeTypes();
const noise = buildNoiseTexture(), nodes = new FrameUniforms().nodes, vertex = decodeTerrain(), rest = { vertex, nodes, noise, reach: uniform(12), dig: () => undefined, lamps: () => undefined };
afterEach(() => { vi.unstubAllGlobals(); });

describe.each([["WGSL", false], ["GLSL", true]] as const)("in %s", (_, webgl) => {
  it("each of the four is a function of its own that has room for its variables and reads none that nobody has set", () => {
    vi.stubGlobal("document", { baseURI: "https://example.com/play/" });
    const sky = skyOn(noise), made = new Made({ ...rest, sky, key: new KeyLamps(sky, webgl ? 1 : undefined), stuff: new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }) }, 9), t = shaderText(made.terrain("opaque", vertex.position), webgl), text = t.fragment; expect(readUnset(text)).toEqual([]);
    for (const name of ["craftChest", "craftBench", "craftOven", "craftShelf", "chestBoxParts", "benchBoxMeet", "ovenBoxShade"]) expect(text, name).toContain(name);
    // A hole would need its pixel thrown away, and with one such place in it the whole wall of solid blocks could no longer be sorted by depth before it is painted.
    expect(text).not.toMatch(/\bdiscard\b/); if (webgl) {
      // A layout input becomes a GLSL parameter name. Direction qualifiers
      // such as "out" there make all of the built blocks fail to compile.
      expect(text).not.toMatch(/\b(?:[biu]?vec[234]|float|int)\s+(?:in|out|inout|attribute|varying|uniform)\b/);
      return;
    }
    const own = text.split(/\bfn (?=\w+\s*\()/).slice(1), size = (f: string): number => [...f.matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)].reduce((n, [, type]) => n + (type.startsWith("mat") ? 64 : 16), 0); for (const f of own) if (!f.startsWith("main")) expect(size(f), f.slice(0, 24)).toBeLessThan(4096);
    // Beside the four functions the material of all things made by hand has not grown.
    expect([...immutableLocals(text).split("fn main(")[1].matchAll(/\bvar\s+\w+\s*:/g)].length * 16).toBeLessThan(5120);
  });
});

describe("in a hand", () => {
  /** Photos of one plain grey, so that all one sees is what the blocks themselves do. */
  const grey = { tile: () => ({ albedo: vec3(0.2), rough: float(0.6), ao: float(1), normal: vec3(0, 0, 1), height: float(0.5) }), height: () => float(0.5), texels: 1024, cutout: () => ({ alpha: float(0), albedo: vec3(0), normal: vec3(0) }), when: () => Promise.resolve(false) } as unknown as Stuff, made = new Made({ ...rest, sky: skyOn(noise), stuff: grey }, 9), M = 36;
  /** Every side as a square of places: colour and light, then roughness, metal, how open it is and how far it leans. */
  const shown = (key: Thing, face: number): { u: number; v: number; color: number[]; glow: number; rough: number; metal: number; open: number; tilt: number }[] => {
    const n = M * M, at = new Float32Array(n * 8); for (let i = 0; i < n * 2; i++) at.set([((i % n) % M + 0.5) / M, (Math.floor((i % n) / M) + 0.5) / M, i < n ? 0 : 1, 0], i * 4);
    const out = ask(n * 2, [at], (p: N) => { const b = made.carried({ block: int(BLOCK[key]), face: int(face), uv: p.xy, dx: vec4(0.004, 0, 0, 0).xy, dy: vec4(0, 0.004, 0, 0).xy }); return select(p.z.lessThan(0.5), vec4(b.color, b.glow), vec4(b.rough, b.metal, b.open, b.tilt.length())); });
    return Array.from({ length: n }, (_, i) => ({ u: at[i * 4], v: at[i * 4 + 1], color: [...out.subarray(i * 4, i * 4 + 3)], glow: out[i * 4 + 3], rough: out[(n + i) * 4], metal: out[(n + i) * 4 + 1], open: out[(n + i) * 4 + 2], tilt: out[(n + i) * 4 + 3] }));
  };
  it.each(THINGS)("the %s is as much of a piece as where it stands", (key) => {
    for (let face = 0; face < 6; face++) {
      const all = shown(key, face); for (const q of all) { expect([...q.color, q.glow, q.rough, q.metal, q.open, q.tilt].every(Number.isFinite)).toBe(true); expect(q.rough).toBeLessThanOrEqual(1.001); expect(q.metal).toBeLessThanOrEqual(1.001); expect(q.open).toBeLessThanOrEqual(1.001); }
      // No side of them is one flat picture, but for the floor of the furnace and the boards on top and below the books.
      if (!(key === "furnace" && face === 3) && !(key === "bookshelf" && (face === 2 || face === 3))) expect(all.filter((q) => q.tilt > 0.2).length / all.length, `side ${face}`).toBeGreaterThan(0.04);
    }
  });
  it("the chest has its lock on the front and the furnace its fire, and only there", () => {
    // The held model presents +Z (face 4) to the player. World placement
    // has its own facing. Both the lock and the fire should face the camera.
    const front = 4;
    const gold = (face: number): number => shown("chest", face).filter((q) => q.metal > 0.8 && q.color[0] > q.color[2] * 2 && Math.abs(q.u - 0.5) < 1.1 / 16 && q.v > 6.9 / 16 && q.v < 11.1 / 16).length;
    const fire = (face: number): number => shown("furnace", face).filter((q) => q.glow > 0.3).length;
    expect(gold(front)).toBeGreaterThan(20);
    expect(fire(front)).toBeGreaterThan(20);
    for (const face of [0, 1, 3, 5]) {
      expect(gold(face)).toBe(0);
      expect(fire(face)).toBe(0);
    }
  });
});
