/** What one's own hand holds in the Real look without a haft: it lies in the hand, fingers and thumb come round it from two sides, and one sees that they do. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT, type ActionId, type ActorView } from "../../src/contract";
import { ITEMS } from "../../src/content/items";
import { HandFeel } from "../../src/actors/draw/stage";
import { itemModel } from "../../src/actors/items";
import { FOOD, scored } from "../../src/actors/items/grown";
import { buildLook } from "../../src/actors/mesh/build";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import type { Prim } from "../../src/actors/sculpt/prims";
import { carryOf, takenBy, wayOf } from "../../src/actors/people/carry";
import { Grips } from "../../src/actors/people/grip";
import { holdsOf, realHolds, type Hold } from "../../src/actors/people/hand-poses";
import { placeIn } from "../../src/actors/people/hold";
import { modelOf } from "../../src/actors/people/model";
import { handleOf } from "../../src/actors/people/motion";
import { OwnArms } from "../../src/actors/people/own";
import { armOf, EYE, firstOfSleeve, HELD, mainBone, senseOf, thingAt, thingOf, THUMB, told, type Ask, type Posed } from "./arms-kit";
import { modelFor, moves, openBody, someone } from "./people-kit";

type Side = "R" | "L";
/** One of every way to hold, and each thing that looked as if it lay on a tray. */
const LOADS = ["apple", "stone", "bread", "iron_ingot", "mushroom_stew", "oak_door", "book", "raw_beef"] as const;
/** Thinner than skin gives way, or with gaps in it. */
const SHEETS = ["paper", "glass_pane", "ladder", "snow_layer", "oak_fence", "brown_mushroom"] as const;
const BODIES = ["player", "second"] as const;
/** Skin gives way by this much and no more; nearer than `ON` it lies on the thing. Millimetres. */
const PAD = -6, ON = 3;

/** The way out of the palm, for the eye. */
const outOf = (p: Posed, side: Side): THREE.Vector3 => new THREE.Vector3(side === "R" ? 1 : -1, 0, 0).applyQuaternion(p.hands[side]!.spin);
/** Every corner of the skin of a hand and the finger that it belongs to, if any. */
function* skinOf(p: Posed, side: Side): Generator<readonly [i: number, finger: Posed["model"]["bones"][number]["finger"]]> {
  const wrist = Math.abs(p.model.bones.find((b) => b.name === `hand${side}`)!.at[0]), sleeve = firstOfSleeve(p);
  for (const i of new Set(Array.from(p.index))) if (i < sleeve && Math.abs(p.rest[i * 3]) >= wrist + 0.03) yield [i, p.model.bones[mainBone(p, i)].finger];
}
interface Touch { gap: number; /** Which way the skin of the thing looks where this part comes nearest to it. */ out: THREE.Vector3 }
interface Touches { palm: Touch; fingers: Touch[]; thumb: Touch; /** Their last links alone. */ tips: Touch[]; pad: Touch }
/** How near the palm, the four fingers and the thumb come to what is held, or to the one group of it that `only` names. */
function touches(p: Posed, key: string, side: Side = "R", only?: string): Touches {
  const hand = p.hands[side]!, sense = senseOf(hand, key, side, only), best = Array.from({ length: 11 }, () => ({ gap: 9, i: 0 }));
  for (const [i, f] of skinOf(p, side)) {
    const gap = sense(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]), n = f ? (f.thumb ? 5 : f.nth + 1) : 0;
    for (const o of f?.link === 2 ? [n, n + 5] : [n]) if (gap < best[o].gap) best[o] = { gap, i };
  }
  const e = 0.001 * hand.zoom, all = best.map(({ gap, i }): Touch => { const [x, y, z] = [p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]]; return { gap: gap * 1000, out: new THREE.Vector3(sense(x + e, y, z) - sense(x - e, y, z), sense(x, y + e, z) - sense(x, y - e, z), sense(x, y, z + e) - sense(x, y, z - e)).normalize() }; });
  return { palm: all[0], fingers: all.slice(1, 5), thumb: all[5], tips: all.slice(6, 10), pad: all[10] };
}
const text = (name: string, { palm, fingers, thumb, tips }: Touches): string => `${name}: palm ${palm.gap.toFixed(1)}, fingers ${fingers.map((f) => f.gap.toFixed(1)).join(" ")}, their ends ${tips.map((f) => f.gap.toFixed(1)).join(" ")}, thumb ${thumb.gap.toFixed(1)}`;
function expectHeld(p: Posed, key: string, name: string, side: Side = "R"): Touches {
  const t = touches(p, key, side), all = text(name, t);
  expect(Math.min(t.palm.gap, t.thumb.gap, ...t.fingers.map((f) => f.gap)), all).toBeGreaterThan(PAD);
  expect(t.palm.gap, all).toBeLessThan(1.5); expect(t.fingers.filter((f) => f.gap < ON).length, all).toBeGreaterThanOrEqual(3); expect(t.thumb.gap, all).toBeLessThan(ON);
  // On a tray a thing lies on the roots of the fingers, and their ends are in the air.
  expect(t.tips.filter((f) => f.gap < ON).length, all).toBeGreaterThanOrEqual(2);
  return t;
}
/** How far the palm comes out of the middle of a sheet that lies on it, in millimetres: below 0 it is still on its own side. */
function through(p: Posed, key: string, side: Side = "R"): number {
  const hand = p.hands[side]!, sense = senseOf(hand, key, side), way = outOf(p, side), { thin } = carryOf(itemModel(key))!, v = new THREE.Vector3(); let most = -Infinity;
  for (const [i, f] of skinOf(p, side)) {
    if (f) continue; const past = v.fromArray(p.at, i * 3).sub(hand.place).dot(way) / hand.zoom - thin; v.fromArray(p.at, i * 3).addScaledVector(way, -past * hand.zoom);
    if (sense(v.x, v.y, v.z) < -0.0003) most = Math.max(most, past);
  }
  return most * 1000;
}
/** How many points of the picture show the thing, each finger and the thumb. */
async function seen(key: string, ask: Ask, wide: number, tall: number): Promise<{ thing: number; fingers: number[]; thumb: number }> {
  const p = await armOf(key, { ...ask, aspect: wide / tall }), { s, is } = told(p, thingOf(p.hands.R!, key), [0, 0, 1, 1], { wide, tall }), count = new Array<number>(8).fill(0);
  for (let o = 0; o < s.hit.length; o++) if (is(o) >= 0) count[is(o)]++;
  return { thing: count[HELD], fingers: count.slice(1, 5), thumb: count[THUMB] };
}
const pose = (arms: OwnArms, act: ActorView, held: string | null, dt?: number): ReturnType<OwnArms["pose"]> => arms.pose(act, EYE, held, new HandFeel().now, { aspect: 16 / 9, touch: false, calm: true, dt });

describe("a load in one's own hand", () => {
  it.each(BODIES.flatMap((body) => LOADS.map((key) => [body, key] as const)))("of %s: %s rests on the palm, and thumb and fingers hold it from two sides", async (body, key) => {
    const p = await armOf(key, { body }), t = expectHeld(p, key, `${body} ${key}`), way = wayOf(key), all = text(key, t), push = t.tips.filter((f) => f.gap < ON).reduce((sum, f) => sum.add(f.out), new THREE.Vector3()).normalize();
    // Behind what is flat are the palm and the fingers, and before it is the thumb.
    if (way === "plate") { expect(t.pad.out.dot(outOf(p, "R")), all).toBeGreaterThan(0.5); return; }
    expect(t.thumb.out.dot(push), `${all}; the thumb comes from another side`).toBeLessThan(0.7);
    // The ends of the fingers stand behind it. From below they would only carry it.
    if (way === "cup" || way === "block" || way === "bar") expect(push.dot(new THREE.Vector3(0, -1, 0).applyQuaternion(p.hands.R!.spin)), all).toBeGreaterThan(0.3);
  });
  it.each(BODIES.flatMap((body) => SHEETS.map((key) => [body, key] as const)))("of %s: %s lies on the palm, which does not come out on its other side", async (body, key) => {
    const p = await armOf(key, { body }), t = touches(p, key), all = text(`${body} ${key}`, t);
    expect(through(p, key), all).toBeLessThan(0.5); expect(t.palm.gap, all).toBeLessThan(2.5); expect(t.thumb.gap, all).toBeLessThan(ON + 1); expect(t.fingers.filter((f) => f.gap < ON + 1).length, all).toBeGreaterThanOrEqual(2);
  });
  it.each(["apple", "stone", "bread", "oak_door"])("%s is held as well on the left and by the hand of a phone", async (key) => {
    expectHeld(await armOf(null, { side: "L", act: someone("idle", { offhand: key }) }), key, "left", "L"); expectHeld(await armOf(key, { small: true }), key, "small");
  });
  it.each(BODIES)("%s closes a fist round the straw of a sheaf", async (body) => {
    const t = touches(await armOf("wheat", { body }), "wheat"), all = text(body, t);
    expect(Math.min(t.palm.gap, t.thumb.gap, ...t.fingers.map((f) => f.gap)), all).toBeGreaterThan(PAD);
    expect(t.palm.gap, all).toBeLessThan(1.5); expect(t.fingers.filter((f) => f.gap < ON).length, all).toBeGreaterThanOrEqual(3); expect(t.thumb.gap, all).toBeLessThan(ON + 1);
  });
  it.each(BODIES)("%s keeps the thumb on the rim of a bowl and out of the stew", async (body) => {
    expect(touches(await armOf("mushroom_stew", { body }), "mushroom_stew", "R", "soup").thumb.gap).toBeGreaterThan(0);
  });
  it("has the size of a thing that a hand can hold", async () => {
    const p = await armOf(null), hand = { ...p.hands.R!, firstPerson: 5 }, size = (key: string, sculpt: number): number => (thingAt(hand, key).zoom / hand.zoom) * sculpt;
    // They were 15, 11, 25 and 40 cm.
    for (const [key, sculpt, least, most] of [["apple", 0.16, 0.075, 0.1], ["stone", 0.23, 0.055, 0.075], ["bread", 0.26, 0.13, 0.18], ["oak_door", 0.4, 0.15, 0.2]] as const) { expect(size(key, sculpt), key).toBeGreaterThan(least); expect(size(key, sculpt), key).toBeLessThan(most); }
  });
});

describe("what one sees of it", () => {
  const VIEWS = [["a wide window", 1600, 900, false], ["a phone held upright", 720, 1280, true]] as const;
  it.each(VIEWS.flatMap(([view, ...size]) => BODIES.flatMap((body) => LOADS.map((key) => [view, body, key, ...size] as const))))("in %s, in the hand of %s, are %s, the thumb and the fingers behind it", async (_, body, key, wide, tall, small) => {
    const s = await seen(key, { body, small }, wide, tall), all = JSON.stringify(s);
    expect(s.thing, all).toBeGreaterThan(1500); expect(s.thumb, all).toBeGreaterThan(150);
    // A bowl stands on them, and hides them as it does in anybody's hand.
    if (key !== "mushroom_stew") expect(s.fingers.filter((n) => n > 60).length, all).toBeGreaterThanOrEqual(2);
  });
  it.each(["apple", "bread", "raw_beef"])("%s stays between thumb and fingers at the mouth", async (key) => {
    const act = someone("eat", { actionTime: 0.36 }), s = await seen(key, { act }, 1600, 900), all = JSON.stringify(s); expectHeld(await armOf(key, { act }), key, "eat");
    expect(s.thumb, all).toBeGreaterThan(150); expect(s.fingers.filter((n) => n > 60).length, all).toBeGreaterThanOrEqual(2);
  });
  it("is a block between thumb and fingers while it is set down as well", async () => {
    // Out there everything is less than half as large.
    const s = await seen("stone", { act: someone("place", { actionTime: 0.13 }) }, 1600, 900), all = JSON.stringify(s); expect(s.thing, all).toBeGreaterThan(600); expect(s.thumb, all).toBeGreaterThan(50); expect(s.fingers.filter((n) => n > 25).length, all).toBeGreaterThanOrEqual(2);
  });
});

/** What Real draws of a food, and the solids of it that a hand feels and shade is worked out from. */
const FOODS = ["apple", "golden_apple", "bread", "carrot", "roast_carrot", "wheat"] as const, SKINS = [["apple", "fruit"], ["golden_apple", "fruit"], ["bread", "loaf"], ["carrot", "root"], ["roast_carrot", "root"]] as const;
const partsOf = (key: string, look: "real" | "voxel", only?: string): Prim[] => itemModel(key).sculpt.groups.filter((g) => (!g.looks || g.looks.includes(look)) && (!only || g.name === only)).flatMap((g) => g.add);
const depth = (parts: readonly Prim[], x: number, y: number, z: number): number => parts.reduce((d, p) => Math.min(d, p.d(x, y, z)), 9);
const skinned = (key: string, only?: string, detail: 0 | 1 | 2 = 0): ReturnType<typeof buildLook>["solid"] => { const { sculpt } = itemModel(key); return buildLook(only ? { ...sculpt, groups: sculpt.groups.filter((g) => g.name === only) } : sculpt, "real", detail).solid; };
type Skin = ReturnType<typeof skinned>;
/** The corners of each thing in a skin that hangs together. */
function pieces({ position, index }: Skin): number[][] {
  const root = Array.from({ length: position.length / 3 }, (_, i) => i), of = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, all = new Map<number, number[]>();
  for (let t = 0; t < index.length; t += 3) { root[of(index[t + 1])] = of(index[t]); root[of(index[t + 2])] = of(index[t]); }
  root.forEach((_, i) => { const r = of(i); all.set(r, [...(all.get(r) ?? []), i]); }); return [...all.values()];
}
/** How far a place is from the nearest triangle of a skin, or of the pieces of it with these corners, in millimetres. Below 0 it is inside. */
function away({ position: p, index }: Skin, only?: ReadonlySet<number>): (x: number, y: number, z: number) => number {
  const v = (i: number): THREE.Vector3 => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), faces: THREE.Triangle[] = [], q = new THREE.Vector3(), near = new THREE.Vector3(), out = new THREE.Vector3(); for (let t = 0; t < index.length; t += 3) if (!only || only.has(index[t])) faces.push(new THREE.Triangle(v(index[t]), v(index[t + 1]), v(index[t + 2])));
  return (x, y, z) => { let least = 9; q.set(x, y, z); for (const f of faces) { const d = f.closestPointToPoint(q, near).distanceTo(q); if (d < Math.abs(least)) least = f.getNormal(out).dot(near.sub(q)) > 0 ? -d : d; } return least * 1000; };
}

describe("food, as it is drawn on what the hand feels", () => {
  it.each([["apple", "fruit", FOOD.fruit, "hide"], ["golden_apple", "fruit", FOOD.fruit, "metal"], ["bread", "loaf", FOOD.crust, "hide"], ["carrot", "root", FOOD.root, "hide"], ["roast_carrot", "root", FOOD.root, "hide"], ["carrot", "tops", 255, "leaf"], ["wheat", "straw", 255, "straw"]] as const)("%s tells the pixels of its %s what it is, at every distance", (key, part, kind, matter) => {
    for (const detail of [0, 1, 2] as const) { const { finish } = skinned(key, part, detail), id = SUBSTANCES.findIndex((s) => s.id === matter); expect(finish.length).toBeGreaterThan(0); expect([...finish].filter((v, i) => (i % 4 === 0 && v !== id) || (i % 4 === 1 && v !== kind)).length, `level ${detail}`).toBe(0); }
  });
  it("a sheaf is fifteen straws, where the solids have ten thick ones, and the fist closes on them where it feels them", () => {
    const straw = skinned("wheat", "straw"), solid = partsOf("wheat", "real", "straw"), { position: p } = straw; expect(pieces(straw).length).toBe(15); expect(pieces(skinned("wheat", "husk")).length).toBeGreaterThan(200);
    const off = Array.from({ length: p.length / 3 }, (_, i) => i * 3).filter((i) => p[i + 1] > 0.02 && p[i + 1] < 0.14).map((i) => depth(solid, p[i], p[i + 1], p[i + 2]) * 1000), said = `${Math.min(...off).toFixed(1)} to ${Math.max(...off).toFixed(1)} mm`; expect(off.length).toBeGreaterThan(60); expect(Math.max(...off), said).toBeLessThan(3); expect(Math.min(...off), said).toBeGreaterThan(-9.5);
  });
  it("the twine lies on the straw all the way round, and has no end but the two loose ones", () => {
    const twine = skinned("wheat", "twine"), gap = away(skinned("wheat", "straw")), [wound] = pieces(twine).sort((a, b) => b.length - a.length), { position: p } = twine, near = new Array<number>(16).fill(99); expect(pieces(twine).length).toBe(4);
    for (const i of wound) { const [x, y, z] = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], side = Math.floor(((Math.atan2(x, z) / (2 * Math.PI) + 1) % 1) * 8) + (y > 0.0165 ? 8 : 0); near[side] = Math.min(near[side], gap(x, y, z)); }
    // Eight sides of each of its two turns. A cord that is pulled tight goes straight from one stalk to the next, and has a little air under it there.
    const said = near.map((v) => v.toFixed(1)).join(" "); expect(near.filter((v) => v < 0.5).length, said).toBeGreaterThanOrEqual(14); expect(Math.max(...near), said).toBeLessThan(3.5); expect(Math.min(...near), said).toBeGreaterThan(-4);
    // Both ends of what goes round are in the knot.
    const loose = new Set(wound), knot = away(twine, new Set(Array.from({ length: p.length / 3 }, (_, i) => i).filter((i) => !loose.has(i)))); for (const i of [Math.min(...wound), Math.max(...wound)]) expect(knot(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])).toBeLessThan(2);
  });
  it("the greens of a carrot grow out of its root, and every leaf of them out of a stalk", () => {
    const tops = skinned("carrot", "tops"), root = skinned("carrot", "root"), all = pieces(tops), { position: p } = tops, large = all.filter((c) => c.length > 40), small = all.filter((c) => c.length === 8); expect(large.length).toBe(5); expect(small.length).toBeGreaterThanOrEqual(70);
    const crown = Math.max(...Array.from({ length: root.position.length / 3 }, (_, i) => i * 3).filter((i) => Math.hypot(root.position[i], root.position[i + 2]) < 0.012).map((i) => root.position[i + 1])); for (const c of large) expect(Math.min(...c.map((i) => p[i * 3 + 1]))).toBeLessThan(crown - 0.002);
    const stalks = away(tops, new Set(large.flat())), foot = small.map((c) => Math.min(...c.map((i) => stalks(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])))); expect(Math.max(...foot), "each begins inside of a larger one").toBeLessThan(0);
    expect(pieces(skinned("carrot", "hairs")).length).toBe(9);
  });
  it("the leaf of an apple lies along the flat one whose shade it gets, and has a rib", () => {
    const { position: p } = skinned("apple", "leaf"), solid = partsOf("apple", "real", "leaf"), off = Array.from({ length: p.length / 3 }, (_, i) => depth(solid, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) * 1000); expect(Math.max(...off)).toBeLessThan(7); expect(skinned("apple", "rib").index.length).toBeGreaterThan(0);
  });
  it.each(FOODS)("%s fills the same room as in every other look", (key) => {
    const real = partsOf(key, "real"), others = partsOf(key, "voxel"), bound = (parts: Prim[], k: number, end: "min" | "max"): number => Math[end](...parts.map((p) => p[end][k]));
    for (const k of [0, 1, 2]) for (const end of ["min", "max"] as const) expect(bound(real, k, end)).toBe(bound(others, k, end));
    for (let i = 0; i < 400; i++) { const [x, y, z] = [0, 1, 2].map((k) => { const lo = bound(real, k, "min"), hi = bound(real, k, "max"); return lo + (hi - lo) * ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) / 2; }); expect(depth(real, x, y, z)).toBeCloseTo(depth(others, x, y, z), 9); }
  });
  it.each(SKINS)("the skin of %s lies on it, and leaves it inward only where it is cut or hollow", (key, part) => {
    // The lumps that others lay on a loaf are felt and not drawn. The hollows of an apple lie about its core, where nothing touches it.
    const parts = partsOf(key, "real", part).slice(0, key === "bread" ? 2 : 1), { position: p } = skinned(key, part), all = Array.from({ length: p.length / 3 }, (_, i) => i), off = all.map((i) => depth(parts, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) * 1000), side = off.filter((_, i) => part !== "fruit" || Math.hypot(p[i * 3], p[i * 3 + 2]) > 0.045), near = side.filter((d) => Math.abs(d) < 2.5).length / side.length, said = `${key}: ${Math.min(...off).toFixed(1)} to ${Math.max(...off).toFixed(1)} mm, ${near.toFixed(2)} of it near`;
    expect(Math.max(...off), said).toBeLessThan(4.2); expect(Math.min(...off), said).toBeGreaterThan(-13); expect(near, said).toBeGreaterThan(key === "bread" ? 0.7 : 0.85);
  });
  it.each(SKINS.flatMap(([key, part]) => ([0, 1, 2] as const).map((detail) => [key, part, detail] as const)))("the skin of %s (%s) is whole and looks outward at level %i", (key, part, detail) => {
    const { position: p, normal: n, index } = skinned(key, part, detail), name = (i: number): string => `${p[i * 3]},${p[i * 3 + 1]},${p[i * 3 + 2]}`, edges = new Map<string, number>(), v = (i: number): THREE.Vector3 => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]); let astray = 0, volume = 0;
    for (let t = 0; t < index.length; t += 3) {
      const c = [index[t], index[t + 1], index[t + 2]], [a, b, d] = c.map(v), face = b.clone().sub(a).cross(d.clone().sub(a)); volume += a.dot(b.clone().cross(d)) / 6;
      if (face.dot(new THREE.Vector3(...[0, 1, 2].map((k) => c.reduce((s, i) => s + n[i * 4 + k], 0)))) <= 0) astray++;
      c.forEach((i, k) => { const x = name(i), y = name(c[(k + 1) % 3]), way = x < y ? 1 : -1, id = way > 0 ? `${x}|${y}` : `${y}|${x}`; edges.set(id, (edges.get(id) ?? 0) + way); });
    }
    expect([...edges.values()].filter((e) => e !== 0).length, "every edge is walked once each way").toBe(0); expect(astray / (index.length / 3)).toBeLessThan(0.012); expect(volume).toBeGreaterThan(1e-4);
  });
  it.each(FOODS)("%s has as many triangles as the look allows, and none that is broken", (key) => {
    for (const detail of [0, 1, 2] as const) { const m = skinned(key, undefined, detail), count = m.position.length / 3; expect(m.position.every(Number.isFinite)).toBe(true); expect(m.index.every((i) => i < count)).toBe(true); for (let i = 0; i < count; i++) expect(Math.hypot(m.normal[i * 4], m.normal[i * 4 + 1], m.normal[i * 4 + 2]) / 32767).toBeCloseTo(1, 2); expect(m.index.length / 3, `level ${detail}`).toBeLessThan(detail ? 3000 : 6800); }
  });
  it("bread is cut into, where three lumps lay on it, and one lip of each cut stands up", () => {
    const { position: p } = skinned("bread", "loaf"), dough = partsOf("bread", "voxel", "loaf"), at = (from: number, to: number): number[] => Array.from({ length: p.length / 3 }, (_, i) => i).filter((i) => { const { q, deep } = scored(p[i * 3], p[i * 3 + 2]); return p[i * 3 + 1] > 0.07 && deep > 0.9 && q > from && q < to; }).map((i) => depth(dough, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) * 1000);
    const floor = at(-0.8, 0), lip = at(-1.5, -0.95); expect(floor.length).toBeGreaterThan(12); expect(Math.max(...floor)).toBeLessThan(-3); expect(Math.min(...floor)).toBeGreaterThan(-12); expect(Math.max(...lip)).toBeGreaterThan(1.5);
  });
  it("an apple has five lobes and a hollow, and no side of it is like another", () => {
    // Its first corner is the lower end, and then come rings of 40. The eighth is the one it stands on.
    const { position: p } = skinned("apple", "fruit"), ring = Array.from({ length: 40 }, (_, j) => (1 + 7 * 40 + j) * 3), turn = (k: number): number => Math.hypot(...[Math.cos, Math.sin].map((f) => ring.reduce((s, i, j) => s + Math.hypot(p[i], p[i + 2]) * f((k * j * Math.PI) / 20), 0) / 20)) * 1000;
    for (const k of [3, 4, 6, 7]) expect(turn(5), `${k}: ${turn(k).toFixed(2)} mm`).toBeGreaterThan(3 * turn(k)); expect(turn(5)).toBeGreaterThan(0.8); expect(turn(1)).toBeGreaterThan(0.3); let low = 9; for (let i = 0; i < p.length; i += 3) if (p[i + 1] > 0.05 && Math.hypot(p[i], p[i + 2]) < 0.004) low = Math.min(low, p[i + 1]); expect(low).toBeLessThan(0.088);
  });
  it.each(BODIES.flatMap((body) => (["apple", "bread", "wheat"] as const).map((key) => [body, key] as const)))("in the hand of %s fingers and thumb lie on the %s that is drawn", async (body, key) => {
    const p = await armOf(key, { body }), hand = p.hands.R!, sense = senseOf(hand, key), thing = thingOf(hand, key), best = new Map<string, { gap: number; i: number }>(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3(), near = new THREE.Vector3(), face = new THREE.Triangle();
    for (const [i, f] of skinOf(p, "R")) { if (f?.link !== 2) continue; const gap = sense(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]), name = f.thumb ? "thumb" : `finger ${f.nth}`; if (gap < (best.get(name)?.gap ?? 9)) best.set(name, { gap, i }); }
    const held = [...best].filter(([, { gap }]) => gap * 1000 < ON); expect(held.length).toBeGreaterThanOrEqual(3);
    for (const [name, { gap, i }] of held) {
      let least = 9; q.fromArray(p.at, i * 3); for (let t = 0; t < thing.index.length; t += 3) { face.set(a.fromArray(thing.at, thing.index[t] * 3), b.fromArray(thing.at, thing.index[t + 1] * 3), c.fromArray(thing.at, thing.index[t + 2] * 3)); least = Math.min(least, face.closestPointToPoint(q, near).distanceTo(q) / hand.zoom); }
      expect((least - Math.abs(gap)) * 1000, `${name}: ${(gap * 1000).toFixed(1)} mm from the solid, ${(least * 1000).toFixed(1)} from the skin`).toBeLessThan(2.5);
    }
  });
});

describe("a load on its way", () => {
  it.each([["place", 0.13], ["strike", STRIKE_AT], ["dig", 0.18]] as const)("reaches as far as ever in the middle of %s", (action, actionTime) => {
    const act = someone(action, { actionTime }); for (const key of ["stone", "oak_door", "bread"]) { const now = realHolds(act, key, 0, 0).R!.at, old = holdsOf(act, key).R!.at; for (const k of [0, 1, 2]) expect(now[k], key).toBeCloseTo(old[k], 2); }
  });
  it.each(["stone", "bread", "oak_door", "mushroom_stew", "wheat"])("%s goes there and back without a jump, and without a twist", (key) => {
    const v = new THREE.Vector3(), w = new THREE.Vector3();
    for (const action of ["place", "dig", "eat"] as const satisfies readonly ActionId[]) {
      const at = (t: number): Hold => (t < 0 ? realHolds(someone("idle"), key, 0, 0) : realHolds(someone(action, { actionTime: t }), key, 0, 0)).R!; let was = at(-1);
      for (let t = 0; t < 1; t += 1 / 120) {
        const now = at(t), all = `${action} ${key} at ${t.toFixed(2)}`; expect(v.set(...now.at).distanceTo(w.set(...was.at)), all).toBeLessThan(0.06);
        for (const k of ["far", "back"] as const) expect(v.set(...now[k]).angleTo(w.set(...was[k])), `${all}, ${k}`).toBeLessThan(0.2);
        was = now;
      }
    }
  });
  it("is cradled while its fit is worked out, and settles without a leap", async () => {
    const grips = Grips.of({ ...await modelFor("player", 5) }); expect(grips.ready("R")).toBeTruthy(); grips.allow(-1);
    expect(grips.cradle("R", "apple"), "nobody has asked for it yet").toBeNull(); expect(grips.on("R", "apple")).toBeNull();
    const early = grips.cradle("R", "apple")!; expect(early.carry).toBe(carryOf(itemModel("apple"))); expect(grips.cradle("R", "apple")).toBe(early); expect(grips.cradle("R", "bread")).toBeNull();
    grips.allow(Infinity); const full = grips.on("R", "apple")!; expect(full.carry).toBe(early.carry); expect(full.seat.distanceTo(early.seat)).toBeLessThan(0.03);
    // Its place in the hand tells it from the fist that one sees while there is nothing better.
    expect(grips.empty("R", true)!.seat.distanceTo(early.seat)).toBeGreaterThan(0.004);

    const model = { ...await modelFor("player", 5) }, arms = new OwnArms(model, moves(), true, 0.5), out = new Float32Array(model.bones.length * 12), bone = (find: (b: (typeof model.bones)[number]) => boolean): number => model.bones.findIndex(find);
    const mine = Grips.of(model); mine.allow(Infinity); expect(mine.ready("R")).toBeTruthy(); expect(mine.empty("R", true)).toBeTruthy();
    const hand = bone((b) => b.name === "handR"), tip = bone((b) => b.finger?.side === -1 && !b.finger.thumb && b.finger.nth === 1 && b.finger.link === 2);
    const curl = (): number => { let sum = 0, a = 0, b = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const p = out[tip * 12 + r * 4 + c], q = out[hand * 12 + r * 4 + c]; sum += p * q; a += p * p; b += q * q; } return Math.acos(Math.min(1, Math.max(-1, ((sum / Math.sqrt(a * b)) * 3 - 1) / 2))); };
    /** How far the thing is from where a hand with this fit would have it. */
    const astray = (seat: THREE.Vector3, place: THREE.Vector3): number => { const [x, y, z] = model.bones[hand].at.map((n, k) => n + seat.getComponent(k)), m = out.subarray(hand * 12); return Math.hypot(...[0, 1, 2].map((r) => m[r * 4] * x + m[r * 4 + 1] * y + m[r * 4 + 2] * z + m[r * 4 + 3] - place.getComponent(r))); };
    const step = (): THREE.Vector3 => { const { R } = pose(arms, someone("idle"), "apple", 1 / 60); arms.write(out, 0); return R!.place; };
    expect(astray(early.seat, step()), "cradled from the first picture on").toBeLessThan(1e-4);
    let was = curl(), after = 0, frames = 0, place = new THREE.Vector3();
    for (; after < 12 && frames < 20000; frames++) { mine.allow(-1); if (mine.on("R", "apple")) after++; place = step(); const now = curl(); expect(Math.abs(now - was), `picture ${frames}`).toBeLessThan(0.5); was = now; }
    expect(after).toBe(12); expect(frames, "it took more than one picture").toBeGreaterThan(12); expect(astray(full.seat, place), "and then it lies where it was felt").toBeLessThan(1e-4);
  });
});

describe("the way to hold a thing", () => {
  it("is there for everything that has no haft, with numbers that a hand can use", () => {
    for (const { key } of ITEMS) {
      const item = itemModel(key), carry = carryOf(item); expect(carry !== null, key).toBe(item.grip === "palm"); if (!carry) continue;
      expect([carry.size, carry.past, carry.rise, carry.thin, ...carry.foot].every(Number.isFinite), key).toBe(true); expect(carry.size, key).toBeGreaterThan(0.1); expect(carry.size, key).toBeLessThan(1.2);
      expect(Math.abs(carry.past), key).toBeLessThan(0.08); expect(carry.rise, key).toBeGreaterThanOrEqual(0); expect(carry.rise, key).toBeLessThan(0.06); expect(carry.thin, key).toBeGreaterThan(0); expect(carryOf(item)).toBe(carry);
    }
  });
  it("goes by what the thing is", () => {
    for (const [key, way] of [
      ["apple", "cup"], ["stone", "block"], ["oak_stairs", "block"], ["snow_layer", "block"], ["bread", "bar"], ["gold_ingot", "bar"], ["bowl", "bowl"], ["mushroom_stew", "bowl"], ["wayspark", "level"], ["wheat", "stems"], ["dandelion", "stems"],
      ["oak_door", "plate"], ["glass_pane", "plate"], ["oak_fence", "plate"], ["iron_chestplate", "plate"], ["fern", "plate"], ["brown_mushroom", "plate"], ["iron_sword", null], ["bow", null], ["shield", null], ["lantern", null],
    ] as const) expect(wayOf(key), key).toBe(way);
    for (const key of ["wheat", "dandelion"]) expect(takenBy(key), key).toBe("handle"); for (const key of ["iron_sword", "bow", "shield", "bucket", "apple", null]) expect(takenBy(key), String(key)).toBe(handleOf(key));
  });
  it("is one fit for all blocks of one shape, and another for each other shape", async () => {
    const grips = Grips.of(await modelFor("player", 5)); grips.allow(Infinity); const stone = grips.on("R", "stone"); expect(stone).toBeTruthy();
    expect(grips.on("R", "oak_planks")).toBe(stone); for (const key of ["oak_stairs", "oak_fence", "snow_layer"]) expect(grips.on("R", key), key).not.toBe(stone);
  });
  it("is nobody else's: every other look and everybody else carry things as before", () => {
    expect(handleOf("wheat")).toBe("thing");
    for (const key of ["apple", "stone", "bread", "wheat", "oak_door"]) for (const firstPerson of [undefined, 1, 3, 4]) {
      const hand = { place: new THREE.Vector3(), spin: new THREE.Quaternion(), zoom: 1, firstPerson }; expect(placeIn(hand, itemModel(key), "R").zoom, `${key} ${firstPerson}`).toBe(itemModel(key).held.zoom);
    }
  });
  it("fits the hand of a body from the host as well", async () => {
    const file = await openBody("player5.glb"), hosted = await modelOf({ ...file, extras: { ...file.extras, profile: true } }, moves());
    try { for (const key of ["apple", "stone", "oak_door"]) { const fit = Grips.of(hosted).on("R", key)!; expect(fit.carry, key).toBe(carryOf(itemModel(key))); expect(fit.turns.size, key).toBe(15); expect(fit.seat.toArray().every(Number.isFinite), key).toBe(true); } } finally { hosted.dispose(); }
  });
});
