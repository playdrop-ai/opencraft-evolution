/** Fire, lanterns and lava of Real as text for both kinds of graphics card: nothing is read that nobody has set, and there is room for all of it. */
import * as THREE from "three/webgpu";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { rememberNodeTypes } from "../../src/render/core/node-types";
import { immutableLocals } from "../../src/render/core/wgsl-locals";
import { burning } from "../../src/render/styles/real/flame";
import { Fires } from "../../src/render/styles/real/ground/fires";
import { Made } from "../../src/render/styles/real/ground/made";
import { lava } from "../../src/render/styles/real/lava";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { Stuff } from "../../src/render/styles/real/stuff";
import { Fn, normalWorld, positionWorld, uniform, vec4 } from "../../src/render/styles/real/tsl";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

rememberNodeTypes();
const noise = buildNoiseTexture(), nodes = new FrameUniforms().nodes, languages = [["WGSL", false], ["GLSL", true]] as const;
/** Bytes that the main function keeps in variables, sixteen for each, as `core/wgsl-locals.ts` counts them. WebKit allows 8192. */
const kept = (wgsl: string): number => [...immutableLocals(wgsl).split("fn main(")[1].matchAll(/\bvar\s+\w+\s*:/g)].length * 16;

afterEach(() => { vi.unstubAllGlobals(); });

describe.each(languages)("in %s", (_, webgl) => {
  it.each(["opaque", "cutout"] as const)("the %s things made by hand, lanterns, torches and hearths among them", (bucket) => {
    // The photos themselves are never asked for here, only where they would come from.
    vi.stubGlobal("document", { baseURI: "https://example.com/play/" });
    const vertex = decodeTerrain(), made = new Made({ vertex, nodes, noise, sky: skyOn(noise), stuff: new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }), reach: uniform(12), dig: () => undefined, lamps: () => undefined }, 9), t = shaderText(made.terrain(bucket, vertex.position), webgl);
    expect(readUnset(t.fragment)).toEqual([]); expect(readUnset(t.vertex)).toEqual([]); expect(t.reads(burning)).toBe(true);
    // The light of the scene comes on top of this and is not in here, so a good part of the 8192 has to stay free.
    if (!webgl) expect(kept(t.fragment)).toBeLessThan(5120);
    // The hearths and the lantern are functions of their own, so nothing that is no fire pays for them. Each has the same room, and nobody rewrites their variables.
    const own = t.fragment.split(/\bfn (?=\w+\s*\()/).slice(1).filter((f) => !f.startsWith("main")), size = (f: string): number => [...f.matchAll(/\bvar\s+\w+\s*:\s*(\w+)/g)].reduce((n, [, type]) => n + (type.startsWith("mat") ? 64 : 16), 0);
    if (!webgl && bucket === "cutout") { for (const name of ["hearthWood", "hearthForged", "lanternLamp"]) expect(own.some((f) => f.startsWith(name)), name).toBe(true); for (const f of own) expect(size(f), f.slice(0, 24)).toBeLessThan(4096); }
    if (bucket === "opaque") expect(t.fragment).not.toContain("hearthWood");
  });
  it("the gas over all of them, on one card for each", () => {
    const fires = new Fires({ time: nodes.time }), t = shaderText(fires.mesh.material as THREE.Material, webgl, fires.mesh.geometry); expect(readUnset(t.fragment)).toEqual([]); if (!webgl) expect(kept(t.fragment)).toBeLessThan(3072); fires.dispose();
  });
  it("lava, from above and on its sides", () => {
    const m = new THREE.NodeMaterial(); m.fragmentNode = Fn(() => vec4(lava(noise, positionWorld, normalWorld.y.greaterThan(0.5), nodes.time), 1))(); const t = shaderText(m, webgl, false);
    expect(readUnset(t.fragment)).toEqual([]); expect(t.reads(burning)).toBe(true); if (!webgl) expect(kept(t.fragment)).toBeLessThan(2048);
  });
});
