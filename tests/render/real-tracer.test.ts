/**
 * The walk of a light ray through the blocks, as a graphics card gets it. `select()` asks one question for a whole vector
 * (three writes `all( … )` around it). The step from one cell to the next was written that way once: it was never taken,
 * a ray stayed in the four blocks it began in, and every room of Real was lit as if it had no roof.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { BounceVolume } from "../../src/render/styles/real/bounce";
import { buildLooks } from "../../src/render/styles/real/looks";
import type { RenderContext } from "../../src/render/types";
import { skyOn } from "./real-sky";

const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null };
/* eslint-disable @typescript-eslint/no-explicit-any */
function computeText(node: THREE.ComputeNode): string {
  const renderer = new THREE.WebGPURenderer({ canvas } as any) as any; renderer.hasFeature = () => true;
  const b = renderer.backend.createNodeBuilder(node, renderer); b.build(); return b.computeShader as string;
}
/** The body of each walk: from the loop's head to the brace that closes it. */
function walks(text: string): string[] {
  return [...text.matchAll(/for \( var m : i32/g)].map(({ index }) => { let depth = 0, i = text.indexOf("{", index); const from = i; do { if (text[i] === "{") depth++; else if (text[i] === "}") depth--; i++; } while (depth); return text.slice(from, i); });
}

describe("the light tracer of Real", () => {
  const volume = new BounceVolume({ world: null, renderer: {} } as unknown as RenderContext, skyOn(new THREE.DataTexture(new Uint8Array(4), 1, 1)), buildLooks().mean, true), text = (["faces", "rooms"] as const).map((k) => computeText((volume as any).relight[k]));
  it("walks once for all kinds of rays, on faces and in open cells", () => { for (const t of text) expect(walks(t)).toHaveLength(1); });
  it("chooses the next cell for each direction on its own", () => { for (const body of text.flatMap(walks)) expect(body).not.toMatch(/\ball\(/); });
  it("gets along with the eight buffers that every graphics card has", () => { for (const t of text) expect([...t.matchAll(/var<storage/g)].length).toBeLessThanOrEqual(8); });
});
