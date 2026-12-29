/** The pillow of a bed in Real leans down toward all four of its edges. The motif of the game runs here on a processor where, as on many a graphics card, a power of a negative number is no number. */
import { describe, expect, it } from "vitest";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { dress } from "../../src/render/styles/real/ground/motifs";
import type { Stuff } from "../../src/render/styles/real/stuff";
import { float, int, pow, vec2, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { ask } from "./fire-rig";

/** The photos themselves are not asked for here. */
const photos = { cutout: () => ({ alpha: float(0), albedo: vec3(0), normal: vec3(0) }) } as unknown as Stuff, HEAD = 4;
/** Places on the pillow in sixteenths, along the bed and across it, from edge to edge and through the middle, where a lean is 0. */
const PLACES = [8, 9, 10.25, 11.5, 12.75, 14, 15].flatMap((x) => [1, 3, 5.5, 8, 10.5, 13, 15].map((z) => [x, z] as const));
/** How the four ways to put a bed down turn it, in the block and back into the world. */
const TURNS: readonly { put: (x: number, z: number) => [number, number]; out: (x: number, z: number) => [number, number] }[] = [
  { put: (x, z) => [x, z], out: (x, z) => [x, z] }, { put: (x, z) => [16 - x, 16 - z], out: (x, z) => [-x, -z] }, { put: (x, z) => [16 - z, x], out: (x, z) => [-z, x] }, { put: (x, z) => [z, 16 - x], out: (x, z) => [z, -x] },
];

/** Lean and openness of the top of the pillow, four numbers for each place. `held`: the bed in a hand, which has no photos. */
function pillow(facing: number, held: boolean): Float32Array {
  const at = Float32Array.from(PLACES.flatMap(([x, z]) => { const [a, b] = TURNS[facing].put(x, z); return [a / 16, 10 / 16, b / 16, 0]; }));
  return ask(PLACES.length, [at], (p) => {
    const d = dress({ block: int(BLOCK.bed), variant: int(HEAD + facing), part: p.xyz, face: vec3(0, 1, 0), uv: p.xz, dx: vec2(0.001, 0), dy: vec2(0, 0.001), look: vec3(0, -1, 0), time: float(1), awake: float(1), own: vec3(7, 3, -5), tangent: vec3(1, 0, 0), bitangent: vec3(0, 0, 1) }, BLOCKS[BLOCK.bed].bucket === "cutout", held ? null : photos);
    return vec4(d.lean, d.open);
  });
}

describe("the pillow of a bed", () => {
  it("is asked on a processor that is as strict as a graphics card may be", () => {
    const [a, b] = [...ask(1, [Float32Array.of(-0.5, 0.5, 0, 0)], (p) => vec4(pow(p.x, 3), pow(p.y, 3), 0, 0))]; expect(a).toBeNaN(); expect(b).toBeCloseTo(0.125, 6);
  });
  it.each([0, 1, 2, 3].flatMap((facing) => [[facing, false], [facing, true]] as const))("leans the same way on both sides of its middle, put down as %i, in a hand: %s", (facing, held) => {
    const told = pillow(facing, held); expect(told.every(Number.isFinite), `${told}`).toBe(true);
    PLACES.forEach(([x, z], i) => {
      const [a, b] = TURNS[facing].out(((x - 11.5) / 3.5) ** 3 * 0.8, ((z - 8) / 7) ** 3 * 0.8), what = `${x}, ${z}`;
      expect(told[i * 4], what).toBeCloseTo(a, 5); expect(told[i * 4 + 1], what).toBeCloseTo(0, 6); expect(told[i * 4 + 2], what).toBeCloseTo(b, 5);
    });
  });
});
