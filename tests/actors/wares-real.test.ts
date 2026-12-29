/** A trout, raw and cooked, a bowl, a stew in it and a book, as the Real look draws them: on the solids that a hand feels, turned to the eye that looks at them, and in no other look. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { itemModel } from "../../src/actors/items";
import { FOOD, scored } from "../../src/actors/items/grown";
import { buildLook } from "../../src/actors/mesh/build";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import type { Prim } from "../../src/actors/sculpt/prims";
import { armOf, mainBone, senseOf, shoot, thingAt, thingOf } from "./arms-kit";

const KEYS = ["raw_trout", "cooked_trout", "bowl", "mushroom_stew", "book"] as const, HELD = ["raw_trout", "cooked_trout", "mushroom_stew", "book"] as const;
type Key = (typeof KEYS)[number];
type Look = "real" | "voxel" | "toon";
const groupsOf = (key: Key, look: Look) => itemModel(key).sculpt.groups.filter((g) => !g.looks || g.looks.includes(look));
const solids = (key: Key, look: Look, only?: string): Prim[] => groupsOf(key, look).filter((g) => !only || g.name === only).flatMap((g) => g.add);
const depth = (parts: readonly Prim[], x: number, y: number, z: number): number => parts.reduce((d, p) => Math.min(d, p.d(x, y, z)), 9);
type Skin = ReturnType<typeof buildLook>["solid"];
const drawn = (key: Key, only?: string, detail: 0 | 1 | 2 = 0): Skin => { const { sculpt } = itemModel(key); return buildLook(only ? { ...sculpt, groups: sculpt.groups.filter((g) => g.name === only && g.looks?.includes("real")) } : sculpt, "real", detail).solid; };
const at = ({ position: p }: Skin, i: number): THREE.Vector3 => new THREE.Vector3(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]), all = ({ position }: Skin): number[] => Array.from({ length: position.length / 3 }, (_, i) => i);
/** The triangles of every part of a skin that hangs together, in the order in which they were drawn. */
function pieces(skin: Skin): number[][] {
  const root = all(skin), of = (i: number): number => { while (root[i] !== i) i = root[i] = root[root[i]]; return i; }, found = new Map<number, number[]>(), { index } = skin;
  for (let t = 0; t < index.length; t += 3) { root[of(index[t + 1])] = of(index[t]); root[of(index[t + 2])] = of(index[t]); }
  for (let t = 0; t < index.length; t += 3) { const r = of(index[t]); found.set(r, [...(found.get(r) ?? []), t]); } return [...found.values()];
}
/** The way out of a triangle, as long as it is large. */
const faceOf = (skin: Skin, t: number): THREE.Vector3 => { const [a, b, c] = [0, 1, 2].map((k) => at(skin, skin.index[t + k])); return b.sub(a).cross(c.sub(a)); };
const trisOf = ({ index }: Skin): number[] => Array.from({ length: index.length / 3 }, (_, t) => t * 3);
/** The corners of triangles and the middles of their sides. */
const onto = (skin: Skin, tris: readonly number[]): THREE.Vector3[] => tris.flatMap((t) => { const c = [0, 1, 2].map((k) => at(skin, skin.index[t + k])); return [...c, ...c.map((p, k) => p.clone().lerp(c[(k + 1) % 3], 0.5))]; });
/** How far a place is from the nearest of these triangles, in millimetres. Below 0 it is behind it. */
function off(skin: Skin, tris: readonly number[]): (p: THREE.Vector3) => number {
  const faces = tris.map((t) => new THREE.Triangle(...[0, 1, 2].map((k) => at(skin, skin.index[t + k])) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])), near = new THREE.Vector3(), out = new THREE.Vector3();
  return (p) => { let least = 9; for (const f of faces) { const d = f.closestPointToPoint(p, near).distanceTo(p); if (d < Math.abs(least)) least = f.getNormal(out).dot(near.sub(p)) > 0 ? -d : d; } return least * 1000; };
}
/** What is wrong with a skin that should have no hole: edges that only one triangle has, triangles that look against their own light, and the room inside it. */
function wholeness(skin: Skin, tris: readonly number[]): { open: number; astray: number; volume: number } {
  const edges = new Map<string, number>(), name = (i: number): string => at(skin, i).toArray().join(); let astray = 0, volume = 0;
  for (const t of tris) {
    const c = [0, 1, 2].map((k) => skin.index[t + k]), light = new THREE.Vector3(...[0, 1, 2].map((k) => c.reduce((s, i) => s + skin.normal[i * 4 + k], 0))); volume += at(skin, c[0]).dot(at(skin, c[1]).cross(at(skin, c[2]))) / 6; if (faceOf(skin, t).dot(light) <= 0) astray++;
    c.forEach((i, k) => { const x = name(i), y = name(c[(k + 1) % 3]), id = x < y ? `${x}|${y}` : `${y}|${x}`; edges.set(id, (edges.get(id) ?? 0) + (x < y ? 1 : -1)); });
  }
  return { open: [...edges.values()].filter((e) => e).length, astray: astray / tris.length, volume };
}

describe("a trout, a bowl, a stew and a book in the other looks", () => {
  it.each([
    ["raw_trout", ["scales hide", "belly hide", "stripe hide", "fins hide", "eyes crystal"]], ["cooked_trout", ["scales hide", "belly hide", "stripe hide", "fins hide", "eyes crystal"]],
    ["bowl", ["bowl wood"]], ["mushroom_stew", ["bowl wood", "soup crystal", "caps hide", "bits hide"]], ["book", ["cover leather", "pages paper", "clasp metal"]],
  ] as const)("%s is made of what it was made of", (key, parts) => {
    for (const look of ["voxel", "toon"] as const) { const groups = groupsOf(key, look); expect(groups.map((g) => `${g.name} ${g.sub}`)).toEqual(parts); expect(groups.some((g) => g.whole || g.looks?.includes("real"))).toBe(false); }
    for (const g of groupsOf(key, "real")) expect(g.looks, g.name).toEqual(["real"]);
  });
  it.each(KEYS)("%s is drawn by its solids there, and by none of its new skin", (key) => {
    for (const look of ["voxel", "toon"] as const) {
      const { sculpt } = itemModel(key), all = buildLook(sculpt, look, 0).solid, old = buildLook({ ...sculpt, groups: sculpt.groups.filter((g) => !g.looks?.includes("real")) }, look, 0).solid; expect(all.index.length).toBeGreaterThan(0); expect(all.position).toEqual(old.position); expect(all.paint).toEqual(old.paint); expect(all.index).toEqual(old.index);
    }
  });
});

describe("a trout, a bowl, a stew and a book in the Real look", () => {
  it.each(KEYS)("%s is felt by a hand as in every other look", (key) => {
    const real = solids(key, "real"), others = solids(key, "voxel"), bound = (parts: Prim[], k: number, end: "min" | "max"): number => Math[end](...parts.map((p) => p[end][k])); expect(new Set(real).size).toBe(others.length);
    for (const k of [0, 1, 2]) for (const end of ["min", "max"] as const) expect(bound(real, k, end)).toBe(bound(others, k, end));
    for (let i = 0; i < 400; i++) { const [x, y, z] = [0, 1, 2].map((k) => { const lo = bound(real, k, "min"), hi = bound(real, k, "max"); return lo + (hi - lo) * ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) / 2; }); expect(depth(real, x, y, z)).toBeCloseTo(depth(others, x, y, z), 9); }
  });
  // The first number is for the hand, and the look allows 7000 there.
  it.each([["raw_trout", 6120, 560], ["cooked_trout", 4260, 520], ["bowl", 2016, 320], ["mushroom_stew", 4877, 684], ["book", 5876, 792]] as const)("%s has no more than %i triangles in the hand and %i some steps away, and none that is broken", (key, near, far) => {
    for (const detail of [0, 1, 2] as const) {
      const m = drawn(key, undefined, detail), count = m.position.length / 3; expect(m.index.length / 3, `level ${detail}`).toBeLessThanOrEqual(detail ? far : near); expect(m.index.length / 3).toBeGreaterThan(100);
      expect(m.position.every(Number.isFinite)).toBe(true); expect(m.index.every((i) => i < count)).toBe(true); for (let i = 0; i < count; i++) expect(Math.hypot(m.normal[i * 4], m.normal[i * 4 + 1], m.normal[i * 4 + 2]) / 32767).toBeCloseTo(1, 2);
    }
  });
  it.each([["raw_trout", "scales", 1], ["cooked_trout", "scales", 1], ["bowl", "bowl", 1], ["mushroom_stew", "bowl", 1], ["book", "cover", 3], ["book", "pages", 1]] as const)("%s: its %s have no hole and look outward at every distance", (key, part, closed) => {
    for (const detail of [0, 1, 2] as const) {
      const skin = drawn(key, part, detail), large = pieces(skin).slice(0, closed); expect(large.length).toBe(closed);
      for (const [n, tris] of large.entries()) { const { open, astray, volume } = wholeness(skin, tris), said = `level ${detail}, piece ${n}`; expect(open, said).toBe(0); expect(astray, said).toBeLessThan(0.012); expect(volume, said).toBeGreaterThan(5e-5); }
    }
  });
  it.each(HELD.flatMap((key) => (["player", "second"] as const).map((body) => [key, body] as const)))("the %s that is drawn is where fingers and thumb of %s feel it", async (key, body) => {
    const p = await armOf(key, { body }), hand = p.hands.R!, sense = senseOf(hand, key), thing = thingOf(hand, key), best = new Map<string, { gap: number; i: number }>(), [a, b, c, q, near] = Array.from({ length: 5 }, () => new THREE.Vector3()), face = new THREE.Triangle();
    for (const i of new Set(Array.from(p.index))) { const f = p.model.bones[mainBone(p, i)].finger; if (f?.link !== 2) continue; const gap = sense(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]), name = f.thumb ? "thumb" : `finger ${f.nth}`; if (gap < (best.get(name)?.gap ?? 9)) best.set(name, { gap, i }); }
    const held = [...best].filter(([, { gap }]) => gap * 1000 < 3); expect(held.length).toBeGreaterThanOrEqual(3); expect(held.some(([name]) => name === "thumb")).toBe(true);
    for (const [name, { gap, i }] of held) {
      let least = 9; q.fromArray(p.at, i * 3); for (let t = 0; t < thing.index.length; t += 3) { face.set(a.fromArray(thing.at, thing.index[t] * 3), b.fromArray(thing.at, thing.index[t + 1] * 3), c.fromArray(thing.at, thing.index[t + 2] * 3)); least = Math.min(least, face.closestPointToPoint(q, near).distanceTo(q) / hand.zoom); }
      expect((least - Math.abs(gap)) * 1000, `${name}: ${(gap * 1000).toFixed(1)} mm from the solid, ${(least * 1000).toFixed(1)} from the skin`).toBeLessThan(2.5);
    }
  });
  it.each([
    ["raw_trout", { scales: 5000, marks: 250, fins: 400, eyes: 40 }], ["cooked_trout", { scales: 4000, flesh: 300, fins: 300, eyes: 30 }],
    ["mushroom_stew", { bowl: 2500, soup: 1200, caps: 250, bits: 800 }], ["book", { cover: 8000, pages: 200, thread: 100, clasp: 150 }],
  ] as const)("one sees every part of %s in one's own hand, and from outside", async (key, parts) => {
    // The picture of the kit shows both sides of a triangle, and the game only the one that looks at the eye. The eye is at 0.
    const facing = (part: ReturnType<typeof thingOf>): number[] => { const v = (i: number): THREE.Vector3 => new THREE.Vector3().fromArray(part.at, i * 3), kept: number[] = []; for (let t = 0; t < part.index.length; t += 3) { const [i, j, k] = [part.index[t], part.index[t + 1], part.index[t + 2]], a = v(i); if (v(j).sub(a).cross(v(k).sub(a)).dot(a) < 0) kept.push(i, j, k); } return kept; };
    const p = await armOf(key), names = Object.keys(parts), tones = (n: number, count: number): Uint8Array => new Uint8Array(count).fill(n * 25), s = shoot([{ ...p, tone: tones(0, p.at.length / 3 * 4) }, ...names.map((name, n) => { const part = thingOf(p.hands.R!, key, "R", name); return { ...part, index: facing(part), tone: tones(n + 1, part.at.length / 3 * 4) }; })], { box: [0, 0, 1, 1] }), count = names.map(() => 0);
    for (let o = 0; o < s.hit.length; o++) if (s.hit[o]) { const n = Math.round((s.tone[o * 4] * 255) / 25); if (n) count[n - 1]++; }
    for (const [n, [name, least]] of Object.entries(parts).entries()) expect(count[n], `${name}, of ${names.map((v, k) => `${v} ${count[k]}`).join(", ")}`).toBeGreaterThan(least);
  });
});

describe("a trout", () => {
  it("lies on its side in the hand, so that the eye and the flank with the band look up at whoever holds it", async () => {
    const { place, spin } = thingAt((await armOf("raw_trout")).hands.R!, "raw_trout"), to = place.clone().negate().normalize().applyQuaternion(spin.clone().invert()), eyes = drawn("raw_trout", "eyes"), balls = pieces(eyes).map((tris) => tris.reduce((sum, t) => sum.add(faceOf(eyes, t)), new THREE.Vector3()).normalize().dot(to)); expect(balls.length).toBe(2); expect(Math.max(...balls)).toBeGreaterThan(0.55); expect(Math.min(...balls)).toBeLessThan(0);
    // Rose is redder than it is green, and olive is not.
    const skin = drawn("raw_trout", "scales"), rose = all(skin).filter((i) => { const { x } = at(skin, i), n = new THREE.Vector3(skin.normal[i * 4], skin.normal[i * 4 + 1], skin.normal[i * 4 + 2]).normalize(); return x > -0.04 && x < 0.08 && n.dot(to) > 0.6 && skin.paint[i * 4] > skin.paint[i * 4 + 1] * 1.25; }); expect(rose.length).toBeGreaterThan(40);
  });
  it.each(["raw_trout", "cooked_trout"] as const)("%s has its skin on the solids wherever a hand can lie", (key) => {
    const skin = drawn(key, "scales"), felt = solids(key, "real"), off = all(skin).map((i) => at(skin, i)).filter(({ x }) => x > -0.055 && x < 0.095).filter(({ x, y, z }) => key === "raw_trout" || y < 0.06 || scored(x, z).deep < 0.05).map(({ x, y, z }) => depth(felt, x, y, z) * 1000), said = `${Math.min(...off).toFixed(1)} to ${Math.max(...off).toFixed(1)} mm`;
    expect(off.length).toBeGreaterThan(250); expect(Math.max(...off), said).toBeLessThan(3); expect(off.filter((d) => d > -4).length / off.length, said).toBeGreaterThan(0.85);
  });
  it("has gill covers that stand off its flank, with a dark slit behind each", () => {
    const skin = drawn("raw_trout", "scales"), felt = solids("raw_trout", "real"), points = all(skin).map((i) => at(skin, i)), slit = all(skin).filter((i) => { const { x } = points[i]; return x > 0.07 && x < 0.1 && skin.paint[i * 4 + 1] < 60 && skin.paint[i * 4] > skin.paint[i * 4 + 1] * 1.3; }); expect(slit.length).toBeGreaterThan(6);
    // From the floor of the slit up to the highest place on the cover close before it.
    const step = slit.map((i) => { const p = points[i], high = (q: THREE.Vector3): number => depth(felt, q.x, q.y, q.z); return Math.max(...points.filter((q) => q.x > p.x && q.distanceTo(p) < 0.009).map(high)) - high(p); }); expect(step.reduce((a, b) => a + b, 0) / step.length).toBeGreaterThan(0.0015);
  });
  it("is cut to the meat three times when it is cooked, and the pixels know what they see there", () => {
    const skin = drawn("cooked_trout", "flesh"), old = solids("cooked_trout", "voxel"), sunk = all(skin).map((i) => at(skin, i)), hide = SUBSTANCES.findIndex((s) => s.id === "hide"); expect(pieces(skin).length).toBe(3);
    for (const i of all(skin)) { expect(skin.finish[i * 4]).toBe(hide); expect(skin.finish[i * 4 + 1]).toBe(FOOD.crust); }
    // They paint a cut above 0.064 only. The ends of the meat go down further, and are under skin that is whole there.
    for (const p of sunk) { if (p.y < 0.064) expect(depth(old, p.x, p.y, p.z)).toBeLessThan(-0.0012); else expect(Math.abs(scored(p.x, p.z).q)).toBeLessThan(1.2); } expect(sunk.filter((p) => depth(old, p.x, p.y, p.z) < -0.001).length / sunk.length).toBeGreaterThan(0.8);
    for (let t = 0; t < skin.index.length; t += 3) expect(faceOf(skin, t).y, `triangle ${t / 3}`).toBeGreaterThan(0);
  });
  it("carries the slit of its mouth and all of its spots on its skin, and none of them under it", () => {
    const skin = drawn("raw_trout", "scales"), marks = drawn("raw_trout", "marks"), gap = off(skin, trisOf(skin)), parts = pieces(marks), slits = parts.filter((tris) => tris.length === 12), dots = parts.filter((tris) => tris.length === 15 || tris.length === 18); expect(slits.length).toBe(2); expect(dots.length).toBeGreaterThan(50);
    for (const p of slits.flatMap((tris) => onto(marks, tris))) { const d = gap(p); expect(d).toBeGreaterThan(0); expect(d).toBeLessThan(2); }
    for (const tris of dots) expect(Math.max(...tris.flatMap((t) => [0, 1, 2].map((k) => gap(at(marks, marks.index[t + k])))))).toBeGreaterThan(0.1);
  });
  it("has scales that are tiles and not ridges: no two that lean the same way are joined by an edge", () => {
    // Every corner where the light is turned to the tail has only corners around it where it is turned to the head.
    const skin = drawn("raw_trout", "scales"), points = all(skin).map((i) => at(skin, i)), flank = (i: number): boolean => points[i].x > -0.05 && points[i].x < 0.055 && points[i].z < -0.01 && points[i].y > 0.045, around = new Map<number, Set<number>>();
    for (const t of trisOf(skin)) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const [i, j] = [skin.index[t + a], skin.index[t + b]]; around.set(i, (around.get(i) ?? new Set()).add(j)); around.set(j, (around.get(j) ?? new Set()).add(i)); }
    const some = [...around].filter(([i]) => flank(i)), tiles = some.filter(([, near]) => near.size === 4), rest = some.filter(([, near]) => near.size === 8); expect(some.length).toBeGreaterThan(80); expect(tiles.length + rest.length).toBe(some.length); expect(Math.abs(tiles.length - rest.length)).toBeLessThan(some.length * 0.2);
    const lean = (list: typeof some): number => list.reduce((sum, [i]) => sum + skin.normal[i * 4] / 32767, 0) / list.length; expect(Math.abs(lean(tiles) - lean(rest))).toBeGreaterThan(0.15);
  });
});

describe("a stew", () => {
  it("stands below the rim of its bowl and touches the wood all round, and the mushrooms stick out of it", () => {
    const bowl = drawn("mushroom_stew", "bowl"), soup = drawn("mushroom_stew", "soup"), [pool] = pieces(soup), lip = Math.max(...all(bowl).map((i) => at(bowl, i).y)), wet = [...new Set(pool.flatMap((t) => [0, 1, 2].map((k) => soup.index[t + k])))].sort((a, b) => a - b).map((i) => at(soup, i));
    // Its outermost ring is drawn first.
    expect(Math.max(...wet.map((p) => p.y))).toBeLessThan(lip - 0.008); const shore = wet.slice(0, 36); expect(Math.min(...shore.map((p) => Math.hypot(p.x, p.z)))).toBeGreaterThan(0.0893);
    // The wood is solid under the edge of the broth, so nobody looks down between them.
    const wood = pieces(bowl)[0].map((t) => new THREE.Triangle(...[0, 1, 2].map((k) => at(bowl, bowl.index[t + k])) as [THREE.Vector3, THREE.Vector3, THREE.Vector3])), near = new THREE.Vector3(), n = new THREE.Vector3();
    for (const p of shore) { let least = 9, inside = false; for (const f of wood) { const d = f.closestPointToPoint(p, near).distanceTo(p); if (d < least) { least = d; inside = f.getNormal(n).dot(near.sub(p)) > 0; } } expect(inside || least < 0.0004, `${(least * 1000).toFixed(2)} mm of air`).toBe(true); }
    const bits = drawn("mushroom_stew", "bits"), high = all(bits).filter((i) => at(bits, i).y > 0.074).length; expect(high / all(bits).length).toBeGreaterThan(0.4); expect(Math.min(...all(bits).map((i) => at(bits, i).y))).toBeLessThan(0.0712);
  });
  it("lies within the wood with everything that is in it, and leaves the lip where the thumb lies alone", () => {
    // What is chopped lies flat on the broth there as well, far below a thumb.
    for (const part of ["caps", "bits"]) { const skin = drawn("mushroom_stew", part), points = all(skin).map((i) => at(skin, i)); for (const p of points) { expect(Math.hypot(p.x, p.z), part).toBeLessThan(0.0895); expect(p.y > 0.0742 && p.x < -0.068 && Math.abs(p.z) < 0.03, part).toBe(false); } }
  });
  it("has slices without a hole: cut faces, gills, ends and peel meet all round", () => {
    // Six edges at both ends of a peel have a corner in their middle, and eight are where a stem begins within the meat.
    const bits = drawn("mushroom_stew", "bits"), caps = drawn("mushroom_stew", "caps"), edges = new Map<string, number>(), walk = (skin: Skin, tris: readonly number[]): void => { for (const t of tris) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const [x, y] = [a, b].map((k) => at(skin, skin.index[t + k]).toArray().join()), id = x < y ? `${x}|${y}` : `${y}|${x}`; edges.set(id, (edges.get(id) ?? 0) + (x < y ? 1 : -1)); } };
    walk(bits, trisOf(bits)); walk(caps, pieces(caps).slice(0, 7).flat()); expect([...edges.values()].filter((e) => e).length).toBe(7 * (6 + 8));
  });
  it("lies in the shade of every mushroom, the small whole ones too", () => {
    const soup = drawn("mushroom_stew", "soup"), [pool] = pieces(soup), wet = [...new Set(pool.flatMap((t) => [0, 1, 2].map((k) => soup.index[t + k])))], open = (x: number, z: number, far: number): number => Math.min(...wet.filter((i) => { const p = at(soup, i); return Math.hypot(p.x - x, p.z - z) < far; }).map((i) => soup.finish[i * 4 + 2] / 255));
    for (const [x, z] of [[0.028, 0.014], [-0.014, -0.032], [0.051, -0.024], [-0.034, 0.035], [0.006, -0.064], [0.021, 0.057], [-0.006, 0.004], [-0.05, -0.011], [0.067, 0.015]]) expect(open(x, z, 0.014), `${x} ${z}`).toBeLessThan(0.88);
    expect(Math.max(...wet.map((i) => soup.finish[i * 4 + 2] / 255)), "and in the light between them").toBeGreaterThan(0.93);
  });
  it("shows chopped green and every eye of fat from above", () => {
    const caps = drawn("mushroom_stew", "caps"), soup = drawn("mushroom_stew", "soup"), herbs = pieces(caps).filter((tris) => tris.length === 4); expect(herbs.length).toBe(18); for (const t of herbs.flat()) expect(faceOf(caps, t).y).toBeGreaterThan(0);
    const fat = pieces(soup).slice(1); expect(fat.length).toBe(13); for (const t of fat.flat()) expect(faceOf(soup, t).y).toBeGreaterThan(0);
  });
  it("has a bowl under it that no lathe has turned, on the solid that a hand feels", () => {
    const bowl = drawn("bowl", "bowl"), [wood] = solids("bowl", "real"), points = all(bowl).map((i) => at(bowl, i));
    // Within the ring of its foot it is hollowed out by three millimetres, and its lip goes up and down, but not where the thumb lies.
    for (const p of points) expect(Math.abs(wood.d(p.x, p.y, p.z)) * 1000).toBeLessThan(p.y < 0.004 && Math.hypot(p.x, p.z) < 0.035 ? 3.6 : p.y > 0.08 && !(p.x < -0.08 && Math.abs(p.z) < 0.04) ? 4 : 2.6);
    // The lip is where one ring stands highest: it is not level, and it is not round.
    const lip = Array.from({ length: 24 }, (_, k) => points.filter((p) => Math.floor(((Math.atan2(p.x, p.z) / (2 * Math.PI) + 1.001) % 1) * 24) === k).reduce((a, b) => (b.y > a.y ? b : a))), spread = (of: (p: THREE.Vector3) => number): number => Math.max(...lip.map(of)) - Math.min(...lip.map(of)); expect(spread((p) => p.y)).toBeGreaterThan(0.0015); expect(spread((p) => p.y)).toBeLessThan(0.005); expect(spread((p) => Math.hypot(p.x, p.z))).toBeGreaterThan(0.001);
  });
});

describe("a book", () => {
  const above = (skin: Skin): THREE.Vector3[] => all(skin).map((i) => at(skin, i)).filter((p) => p.y > 0.05), cover = drawn("book", "cover"), front = above(cover), near = (x: number, wide: number, z = 0.088): number[] => front.filter((p) => Math.abs(p.x - x) < wide && Math.abs(p.z) < z).map((p) => p.y);
  it("has a front board with lines pressed into it, a joint that opens and a panel that stands up", () => {
    const panel = near(0.047, 0.001), groove = near(0.067, 0.0003), joint = near(-0.0705, 0.0003); expect(Math.min(...panel)).toBeGreaterThan(0.056); expect(Math.max(...groove)).toBeLessThan(Math.min(...panel) - 0.0008); expect(Math.max(...joint)).toBeLessThan(0.0542);
    // A thumb lies on it, and feels the solid under it.
    const felt = solids("book", "real"), off = front.filter((p) => p.x < 0.02).map((p) => depth(felt, p.x, p.y, p.z) * 1000); expect(Math.max(...off)).toBeLessThan(3.6); expect(Math.min(...off)).toBeGreaterThan(-6.5);
  });
  it("is sewn over four cords that show on its back", () => {
    const back = all(cover).map((i) => at(cover, i)).filter((p) => p.x < -0.0865 && p.y > 0.02 && p.y < 0.036), out = (z: number): number => Math.min(...back.filter((p) => Math.abs(p.z - z) < 0.0005).map((p) => p.x)); for (const z of [-0.078, -0.028, 0.028, 0.078]) expect(out(z)).toBeLessThan(out(0) - 0.001);
    const thread = drawn("book", "thread"), stitches = pieces(thread).filter((tris) => tris.length === 12); expect(stitches.length).toBe(21); for (const t of stitches.flat()) expect(faceOf(thread, t).y).toBeGreaterThan(0);
  });
  it("has folds in its leather, a panel laid on and a strap, none of which looks inward", () => {
    const small = pieces(cover).slice(3); expect(small.length).toBe(8); // Up, out at the front edge, or aside along the two sides of the strap, which run together at its tip.
    for (const tris of small) for (const t of tris) { const { x, y, z } = faceOf(cover, t).normalize(), side = Math.sign(at(cover, cover.index[t]).z); expect(y > 0.2 || x > 0.5 || (tris.length === 84 && z * side > 0.6), `${x.toFixed(2)} ${y.toFixed(2)} ${z.toFixed(2)}`).toBe(true); }
  });
  it("has folds that lie on the leather all along, down into the lines that they cross", () => {
    const parts = pieces(cover), gap = off(cover, parts[0]), folds = parts.filter((tris) => tris.length === 64 || tris.length === 72); expect(folds.length).toBe(6);
    for (const p of folds.flatMap((tris) => onto(cover, tris))) { const d = gap(p); expect(d, `${p.x.toFixed(4)} ${p.z.toFixed(4)}`).toBeGreaterThan(0); expect(d).toBeLessThan(1); }
  });
  it("shows the edges of its sheets, which lie unevenly one over the other", () => {
    const pages = drawn("book", "pages"), edge = all(pages).map((i) => at(pages, i)).filter((p) => p.x > 0.06 && Math.abs(p.z) < 0.02), rows = Array.from({ length: 17 }, (_, i) => edge.filter((p) => Math.abs(p.y - 0.0115 - (i * 0.033) / 16) < 0.0009).map((p) => p.x)); for (const row of rows) expect(row.length).toBeGreaterThan(0);
    const x = rows.map((row) => Math.max(...row)); let turns = 0; for (let i = 1; i < 16; i++) if ((x[i] - x[i - 1]) * (x[i + 1] - x[i]) < 0) turns++; expect(turns).toBeGreaterThan(8); expect(Math.min(...x), "hollow in the middle").toBeLessThan(Math.max(...x) - 0.003); expect(Math.max(...x), "and behind the boards").toBeLessThan(0.0845);
  });
  it("has brass on all four corners that can be seen, outside of the leather", () => {
    const clasp = drawn("book", "clasp"); for (const y of [1, -1]) for (const z of [1, -1]) {
      const plate = Array.from({ length: clasp.index.length / 3 }, (_, t) => t * 3).filter((t) => [0, 1, 2].every((k) => { const p = at(clasp, clasp.index[t + k]); return Math.sign(p.z) === z && Math.abs(p.z) > 0.08 && (y > 0 ? p.y > 0.0569 : p.y < -0.0009); })); expect(plate.length, `${y} ${z}`).toBeGreaterThanOrEqual(30); for (const t of plate) expect(faceOf(clasp, t).y * y).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});
