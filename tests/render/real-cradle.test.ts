/** One's own hand with a block or a lantern in the Real look: one sees at a glance what it is, and that the hand really holds it. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { carryOf, wayOf } from "../../src/actors/people/carry";
import { realHolds, type Hold } from "../../src/actors/people/hand-poses";
import { itemModel } from "../../src/actors/items";
import { shownOn } from "../../src/art/shown";
import { formOf } from "../../src/art/icons/forms";
import { BLOCK, BLOCKS } from "../../src/content/blocks";
import { armOf, firstOfSleeve, HELD, mainBone, senseOf, thingAt, thingOf, THUMB, told, type Ask, type Posed } from "../actors/arms-kit";
import { someone } from "../actors/people-kit";
import { carriedFacing } from "../../src/render/styles/real/ground/made";
import { float, int, vec4 } from "../../src/render/styles/real/tsl";
import { ask } from "./fire-rig";

type Side = "R" | "L";
const BODIES = ["player", "second"] as const;
/** From an upright phone to a very wide screen. */
const WINDOWS = [[720, 1280, true], [720, 1280, false], [900, 900, false], [1024, 768, false], [1600, 900, false], [2100, 900, false]] as const;
/** Shapes that stand on the palm, and those that only lie flat on it: there is next to nothing of them for a thumb to press on. */
const SHAPES = ["furnace", "chest", "birch_log", "oak_stairs", "oak_slab", "cobblestone_wall", "campfire", "bed", "cactus"] as const, FLAT = ["snow_layer", "oak_trapdoor"] as const;
/** Skin gives way by this much and no more; nearer than `ON` it lies on the thing. Millimetres. */
const PAD = -6, ON = 3;

const poseOf = (key: string, ask: Ask): Promise<Posed> => (ask.side === "L" ? armOf(null, { ...ask, act: someone("idle", { offhand: key }) }) : armOf(key, ask));
interface Sight { /** Shares of what one sees of the thing. */ front: number; top: number; flank: number; back: number; /** Points of the picture. */ thing: number; fingers: number[]; thumb: number }
/** Which sides of a held thing one sees, by where they look in its own axes: its front is +Z. */
async function sight(key: string, ask: Ask, wide: number, tall: number): Promise<Sight> {
  const side = ask.side ?? "R", p = await poseOf(key, { ...ask, aspect: wide / tall }), hand = p.hands[side]!, { s, is } = told(p, thingOf(hand, key, side), [0, 0, 1, 1], { wide, tall }), back = thingAt(hand, key, side).spin.clone().invert(), v = new THREE.Vector3(), seen = { front: 0, top: 0, flank: 0, back: 0 }, count = new Array<number>(8).fill(0);
  for (let o = 0; o < s.hit.length; o++) {
    const n = is(o); if (n < 0) continue; count[n]++; if (n !== HELD) continue;
    const { x, y, z } = v.fromArray(s.normal, o * 3).applyQuaternion(back), most = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
    seen[most === Math.abs(x) ? "flank" : most === Math.abs(y) ? "top" : z > 0 ? "front" : "back"] += 1;
  }
  const thing = count[HELD]; return { front: seen.front / thing, top: seen.top / thing, flank: seen.flank / thing, back: seen.back / thing, thing, fingers: count.slice(1, 5), thumb: count[THUMB] };
}
/** How near the palm, the four fingers and the thumb come to the thing, and the last links of the fingers alone, in millimetres. Below 0 they press into it. */
function touch(p: Posed, key: string, side: Side = "R", only?: string): { palm: number; fingers: number[]; thumb: number; tips: number[]; all: string } {
  const sense = senseOf(p.hands[side]!, key, side, only), wrist = Math.abs(p.model.bones.find((b) => b.name === `hand${side}`)!.at[0]), sleeve = firstOfSleeve(p), least = new Array<number>(6).fill(Infinity), tips = new Array<number>(4).fill(Infinity);
  for (const i of new Set(Array.from(p.index))) {
    if (i >= sleeve || Math.abs(p.rest[i * 3]) < wrist + 0.03) continue;
    const f = p.model.bones[mainBone(p, i)].finger, n = f ? (f.thumb ? 5 : f.nth + 1) : 0, gap = sense(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]) * 1000; least[n] = Math.min(least[n], gap); if (f && !f.thumb && f.link === 2) tips[f.nth] = Math.min(tips[f.nth], gap);
  }
  return { palm: least[0], fingers: least.slice(1, 5), thumb: least[5], tips, all: `palm, fingers, thumb: ${least.map((n) => n.toFixed(1)).join(" ")}; tips ${tips.map((n) => n.toFixed(1)).join(" ")}` };
}

describe("a block in one's own hand", () => {
  // The fragment shader supplies its own variant. Even with a correct hand
  // pose a default +X facing puts the clasp on the far side of a chest.
  it("paints the same face as the held mesh and leaves upright logs alone", () => {
    const keys = ["chest", "furnace", "jack_o_lantern", "pumpkin", "birch_log", "oak_planks", "stone"];
    const ids = Float32Array.from(keys.flatMap((key) => [BLOCK[key], 0, 0, 0]));
    const rgba = ask(keys.length, [ids], (v) => vec4(float(carriedFacing(int(v.x))), 0, 0, 1));
    for (const [i, key] of keys.entries()) {
      const form = formOf(BLOCKS[BLOCK[key]]);
      expect("boxes" in form && form.boxes[0].variant, key).toBe(rgba[i * 4]);
    }
  });
  it("turns the side to us that is drawn as its front", () => {
    for (const [key, tile] of [["furnace", "furnace_lit"], ["chest", "chest_front"], ["jack_o_lantern", "jack_face"]] as const) {
      const block = BLOCKS[BLOCK[key]], form = formOf(block); expect("boxes" in form && shownOn(block, form.boxes[0].variant, 4).tile, key).toBe(tile); expect(wayOf(key), key).toBe("block");
      // Toward the elbow, on its foot, for both hands.
      for (const side of ["R", "L"] as const) { const turn = carryOf(itemModel(key))!.turn[side]; expect(new THREE.Vector3(0, 0, 1).applyQuaternion(turn).y, `${key} ${side}`).toBeCloseTo(1, 6); expect(new THREE.Vector3(0, 1, 0).applyQuaternion(turn).x, `${key} ${side}`).toBeCloseTo(side === "R" ? 1 : -1, 6); }
    }
  });
  it.each(WINDOWS.flatMap(([wide, tall, small]) => BODIES.map((body) => [wide, tall, small, body] as const)))("in %i by %i (small body: %s, %s) shows front, top and a flank, with thumb and fingers about it", async (wide, tall, small, body) => {
    for (const key of ["furnace", "chest", "birch_log"]) {
      const s = await sight(key, { body, small }, wide, tall), all = `${key} ${JSON.stringify(s)}`;
      // Of a furnace one saw its lid, 0.65 of all, and its mouth not at all.
      expect(s.front, all).toBeGreaterThan(0.29); expect(s.top, all).toBeLessThan(0.6); expect(s.top, all).toBeGreaterThan(0.3); expect(s.flank, all).toBeGreaterThan(0.1); expect(s.back, all).toBeLessThan(0.01);
      expect(s.thing, all).toBeGreaterThan(8000); expect(s.thumb, all).toBeGreaterThan(500); expect(s.fingers.filter((n) => n > 60).length, all).toBeGreaterThanOrEqual(2);
    }
  });
  it.each([[1600, 900, false], [720, 1280, true]] as const)("does so in the left hand as well, in %i by %i", async (wide, tall, small) => {
    const s = await sight("furnace", { side: "L", small }, wide, tall), all = JSON.stringify(s); expect(s.front, all).toBeGreaterThan(0.29); expect(s.top, all).toBeLessThan(0.6); expect(s.thumb, all).toBeGreaterThan(500); expect(s.fingers.filter((n) => n > 60).length, all).toBeGreaterThanOrEqual(2);
  });
  it.each(BODIES.flatMap((body) => [false, true].map((small) => [body, small] as const)))("rests on the palm of %s (small: %s) between thumb and fingers, whatever its shape", async (body, small) => {
    for (const key of SHAPES) for (const side of ["R", "L"] as const) {
      const t = touch(await poseOf(key, { body, small, side }), key, side), all = `${key} ${side}: ${t.all}`;
      expect(Math.min(t.palm, t.thumb, ...t.fingers), all).toBeGreaterThan(PAD); expect(t.palm, all).toBeLessThan(1.5); expect(t.thumb, all).toBeLessThan(ON);
      expect(t.fingers.filter((d) => d < ON).length, all).toBeGreaterThanOrEqual(3); expect(t.tips.filter((d) => d < ON).length, all).toBeGreaterThanOrEqual(2);
    }
    for (const key of FLAT) for (const side of ["R", "L"] as const) {
      const t = touch(await poseOf(key, { body, small, side }), key, side), all = `${key} ${side}: ${t.all}`; expect(wayOf(key), key).toBe("block");
      // A sheet of 7 mm bears on the fingers. In the hollow of the palm there may be this much air under it.
      expect(Math.min(t.palm, t.thumb, ...t.fingers), all).toBeGreaterThan(PAD); expect(t.palm, all).toBeLessThan(ON + 0.5); expect(t.thumb, all).toBeLessThan(ON + 1); expect(t.fingers.filter((d) => d < ON).length, all).toBeGreaterThanOrEqual(3);
    }
  });
  it.each((["place", "strike", "dig"] as const).flatMap((action) => [0, 1].map((tight) => [action, tight] as const)))("goes through %s no faster than bread does, and without a twist (narrow: %i)", (action, tight) => {
    const v = new THREE.Vector3(), w = new THREE.Vector3(), at = (key: string, t: number): Hold => realHolds(someone(action, { actionTime: t }), key, tight, 0).R!, step = (key: string, t: number): number => v.set(...at(key, t).at).distanceTo(w.set(...at(key, t - 1 / 120).at));
    for (let t = 1 / 120; t < 0.6; t += 1 / 120) {
      const all = `${action} at ${t.toFixed(3)}`, now = at("furnace", t), was = at("furnace", t - 1 / 120); expect(step("furnace", t), all).toBeLessThan(step("bread", t) + 0.015);
      for (const k of ["far", "back"] as const) expect(v.set(...now[k]).angleTo(w.set(...was[k])), `${all}, ${k}`).toBeLessThan(0.2);
    }
  });
  it.each([["place", 0.06], ["place", 0.13], ["place", 0.25], ["strike", 0.06], ["strike", 0.125], ["dig", 0.18]] as const)("keeps its front to us in the middle of %s, at %f", async (action, actionTime) => {
    const s = await sight("furnace", { act: someone(action, { actionTime }) }, 1600, 900), all = JSON.stringify(s); expect(s.front, all).toBeGreaterThan(0.25); expect(s.back, all).toBeLessThan(0.01); expect(s.thumb, all).toBeGreaterThan(400);
  });
});

describe("a lantern in one's own hand", () => {
  it.each(BODIES.flatMap((body) => ([[1600, 900, false], [720, 1280, true]] as const).map(([wide, tall, small]) => [body, wide, tall, small] as const)))("hangs from three fingers of %s in %i by %i (small: %s), the index finger among them", async (body, wide, tall, small) => {
    const p = await armOf("lantern", { body, small, aspect: wide / tall }), t = touch(p, "lantern", "R", "ring");
    // The index finger, which is the one that we see, hung beside the ring, up to a centimetre off.
    expect(Math.min(t.palm, t.thumb, ...t.fingers), t.all).toBeGreaterThan(PAD); expect(Math.max(...t.fingers.slice(0, 3)), t.all).toBeLessThan(ON + 1); expect(t.palm, t.all).toBeLessThan(1.5); expect(t.thumb, t.all).toBeLessThan(ON);
    const { s, is } = told(p, thingOf(p.hands.R!, "lantern", "R", "ring"), [0, 0, 1, 1], { wide, tall }); let ring = 0; for (let o = 0; o < s.hit.length; o++) if (is(o) === HELD) ring++; expect(ring, "points of the ring in sight").toBeGreaterThan(420);
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(thingAt(p.hands.R!, "lantern").spin).y, "straight down").toBeCloseTo(1, 6);
  });
  it.each(BODIES)("hangs from the same three fingers of the left hand of %s", async (body) => {
    for (const small of [false, true]) { const p = await poseOf("lantern", { body, small, side: "L" }), t = touch(p, "lantern", "L", "ring"); expect(Math.min(t.palm, t.thumb, ...t.fingers), t.all).toBeGreaterThan(PAD); expect(Math.max(...t.fingers.slice(0, 3)), t.all).toBeLessThan(ON + 1); expect(t.palm, t.all).toBeLessThan(1.5); expect(t.thumb, t.all).toBeLessThan(ON); }
  });
  it("leaves a pail in the whole fist", async () => {
    for (const body of BODIES) for (const small of [false, true]) { const t = touch(await armOf("bucket", { body, small }), "bucket"); expect(Math.min(t.palm, t.thumb, ...t.fingers), t.all).toBeGreaterThan(PAD); expect(t.palm, t.all).toBeLessThan(1.5); expect(t.fingers.filter((d) => d < ON).length, t.all).toBeGreaterThanOrEqual(3); expect(t.thumb, t.all).toBeLessThan(ON); }
  });
});
