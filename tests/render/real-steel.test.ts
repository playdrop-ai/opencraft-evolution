/** Steel in one's own hand by day, in the Real look: a narrow sun on its flats, a quiet matt around it and the land in between, and nothing new where no sun gets to. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { actorMaterial } from "../../src/actors/draw/materials";
import { actorNodes } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { GLINT, SUN, brushed, sunned } from "../../src/actors/draw/wear";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { cell } from "../../src/render/styles/real/cell";
import { objectMaterial } from "../../src/render/styles/real/objects";
import type { N } from "../../src/render/types";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";
import { LOW, NOON, held, look, matt, meadow, onScreen, rising, sheet, shown, under, unit, type Seen, type V3 } from "./steel-rig";

const { float, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length, share = (a: ArrayLike<number>, over: number): number => mean(Array.from(a, (v) => +(v > over)));
/** A way to the sun: `round` degrees to the right of where one looks, `high` degrees up. */
const sunAt = (round: number, high: number): V3 => { const a = (round * Math.PI) / 180, h = (high * Math.PI) / 180; return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)]; };

/** One flat piece, brushed along X, that looks along Z. The light and the eye are given for each point. */
const piece = sheet({ light: 3, much: 1, dull: 1, brush: 1, turn: 3, paint: 3, day: 1 }, (h) => {
  const n = vec3(0, 0, 1), to = h.light.normalize().toVar() as N, b = brushed(n, vec2(h.brush, 0), { across: vec3(1, 0, 0), down: vec3(0), det: float(1) }, float(1), to, h.much), s = sunned({ normal: n, turnX: h.turn, turnY: vec3(0), side: b.side, sound: b.sound, toLight: to, color: h.paint, paint: h.paint, rough: h.dull, metal: float(1), day: h.day, much: h.much });
  return [vec4(s.glint, s.keep, s.rough, b.lit), vec4(b.normal, 1)];
});
interface Asked { eye?: V3; dull?: number; brush?: number; paint?: V3; turn?: V3; much?: number; day?: number }
/** What each way of the light sends to the eye: from the flats, and from the matt with its lean. `white`: how much the matter mirrors, 0 to 1. */
function answer(lights: readonly V3[], { eye = [0, 0, 1], dull = 0.56, brush = 1, paint = [0.8, 0.8, 0.8], turn = [0, 0, 0], much = 1, day = 1 }: Asked = {}): { glint: number[]; matt: number[]; keep: number[]; rough: number[] } {
  const n = lights.length, all = (v: V3 | readonly [number]): Float32Array => Float32Array.from({ length: n * v.length }, (_, i) => v[i % v.length]), e = unit(eye), f0 = Math.min(1, (paint[0] * 0.2126 + paint[1] * 0.7152 + paint[2] * 0.0722) * 0.72);
  const [a, b] = piece({ light: Float32Array.from(lights.flat()), much: all([much]), dull: all([dull]), brush: all([brush]), turn: all(turn), paint: all(paint), day: all([day]), v_positionView: all([-e[0], -e[1], -e[2]]) }, n);
  return { glint: lights.map((_, i) => a[i * 4]), keep: lights.map((_, i) => a[i * 4 + 1]), rough: lights.map((_, i) => a[i * 4 + 2]), matt: lights.map((l, i) => a[i * 4 + 1] * a[i * 4 + 3] * matt(b, i * 4, e, unit(l), a[i * 4 + 2], f0)) };
}
/** Lights whose middle way with an eye on the normal is so many degrees off, across the brush or along it. */
const off = (degrees: number, along: boolean): V3 => { const t = (2 * degrees * Math.PI) / 180; return along ? [Math.sin(t), 0, Math.cos(t)] : [0, Math.sin(t), Math.cos(t)]; };

describe("the sun on a flat of steel", () => {
  it("is shared out and never grows: what comes back from all sides is less than what fell on it, even of a perfect mirror", () => {
    // Even steps of the height and of the way round, so each light stands for as much of the sky.
    const UP = 90, ROUND = 120, sky: V3[] = Array.from({ length: UP * ROUND }, (_, i) => { const z = (Math.floor(i / ROUND) + 0.5) / UP, a = ((i % ROUND) + 0.5) * ((2 * Math.PI) / ROUND), r = Math.sqrt(1 - z * z); return [r * Math.cos(a), r * Math.sin(a), z]; }), each = (2 * Math.PI) / sky.length;
    expect(SUN.haze + Math.max(SUN.ground, SUN.oxide)).toBeLessThan(1);
    for (const tip of [0, 40, 65]) for (const dull of [0.5, 0.56, 0.63, 0.8]) for (const [brush, way, turn] of [[0, 0, 0], [0, 0, 0.3], [1, 0, 0], [1, 90, 0], [1, 90, 0.3]]) {
      const t = (tip * Math.PI) / 180, w = (way * Math.PI) / 180, eye: V3 = [Math.sin(t) * Math.cos(w), Math.sin(t) * Math.sin(w), Math.cos(t)], a = answer(sky, { eye, dull, brush, turn: [turn, 0, 0], paint: [1.38, 1.38, 1.38] }), flats = a.glint.reduce((s, v) => s + v, 0) * each, all = flats + a.matt.reduce((s, v) => s + v, 0) * each, said = `eye ${tip}/${way} dull ${dull} brush ${brush} turn ${turn}: flats ${flats.toFixed(3)} all ${all.toFixed(3)}`;
      expect(Math.min(...a.glint), said).toBeGreaterThanOrEqual(0); expect(Math.max(...a.glint), said).toBeLessThanOrEqual(GLINT + 1e-6); expect(flats, said).toBeLessThan(SUN.ground * 1.05); expect(flats, said).toBeGreaterThan(0.03); expect(all, said).toBeLessThan(0.75);
    }
  });
  it("is a band: bright in its middle, gone some degrees along the brush, and wider across it", () => {
    const at = [0, 2, 4, 8, 14, 20, 30], along = answer(at.map((d) => off(d, true))).glint, across = answer(at.map((d) => off(d, false))).glint, said = `${along.map((v) => v.toFixed(3))} | ${across.map((v) => v.toFixed(3))}`;
    // White paper sends 0.32. The sun itself would be tens of thousands.
    expect(along[0], said).toBeGreaterThan(0.8); for (const v of [along, across]) for (let i = 1; i < at.length; i++) expect(v[i], said).toBeLessThan(v[i - 1] + 1e-9);
    expect(along[3], said).toBeLessThan(0.05 * along[0]); expect(across[3], said).toBeGreaterThan(3 * along[3]); expect(across[5], said).toBeLessThan(0.05 * across[0]);
    // With both parts of it, steel is darker than paper as soon as it has turned away a little. As one matt it was brighter out to eighteen degrees and more.
    const both = answer([10, 15, 25].map((d) => off(d, false))); both.glint.forEach((g, i) => expect(g + both.matt[i], `${i}`).toBeLessThan(0.3));
  });
  it("is round where nothing has been brushed, broader and weaker under oxide, and wider where the skin turns within a point", () => {
    const round = [answer([off(5, true)], { brush: 0 }).glint[0], answer([off(5, false)], { brush: 0 }).glint[0]]; expect(round[0]).toBeCloseTo(round[1], 5);
    const ground = answer([off(0, true), off(8, true)]).glint, oxide = answer([off(0, true), off(8, true)], { dull: 0.7 }).glint, turning = answer([off(0, true), off(8, true)], { turn: [0.25, 0, 0] }).glint;
    for (const v of [oxide, turning]) { expect(v[0]).toBeLessThan(0.5 * ground[0]); expect(v[1] / v[0]).toBeGreaterThan(3 * (ground[1] / ground[0])); }
  });
  it("changes nothing where no sun gets to, and nothing on gold", () => {
    const lights = [off(0, true), off(10, false), off(30, true)], cave = answer(lights, { much: 0 }), gold = answer(lights, { paint: [0.88, 0.55, 0.034] }); for (const v of [cave, gold]) { expect(v.glint).toEqual([0, 0, 0]); expect(v.keep).toEqual([1, 1, 1]); }
    // At night the moon has its band as well, but steel is as dull for a torch as it is anywhere else.
    const night = answer(lights, { day: 0 }), day = answer(lights); expect(night.glint).toEqual(day.glint); for (const v of night.rough) expect(v).toBeCloseTo(0.56, 5); for (const v of day.rough) expect(v).toBeLessThan(0.5);
  });
});

/** Numbers of the screen for a thing in a meadow under a sun, as it is and as it was with one matt for all of the sun. */
function tones(s: Seen, sun: V3, power: number) {
  const v = shown(s, under(s, sun), power), land = v.f0.map((f, i) => f * 0.94 * meadow(v.mirror[i * 3 + 1])), of = (a: Float32Array): number[] => Array.from(a, (x, i) => onScreen(x + land[i])); return { now: of(v.sun), was: of(v.before), land: of(new Float32Array(s.count)), glint: v.glint };
}
const at = (a: readonly number[], t: number): number => [...a].sort((x, y) => x - y)[Math.floor(t * (a.length - 1))];

describe("what one sees of it", () => {
  it.each([["iron_sword", "noon", 52, NOON, 0.25, 0.45], ["iron_sword", "a low sun", 17, LOW, 0.45, 0.5], ["iron_pickaxe", "noon", 52, NOON, 0.12, 0.5], ["iron_pickaxe", "a low sun", 17, LOW, 0.28, 0.5]] as const)("%s is no white plaster at %s, still has its lights, and is never darker than the land in it", async (key, hour, high, power, most, less) => {
    const s = look(await held(key), 6); let was = 0, now = 0, bright = 0, wide = 0; expect(s.count).toBeGreaterThan(700);
    for (let round = 0; round < 360; round += 30) {
      const t = tones(s, sunAt(round, high), power), said = `${key} ${round}/${high}`; was = Math.max(was, share(t.was, 200)); now = Math.max(now, share(t.now, 200)); bright = Math.max(bright, share(t.glint, 1));
      expect(Math.min(...t.now.map((v, i) => v - t.land[i])), said).toBeGreaterThanOrEqual(0); wide = Math.max(wide, at(t.now, 0.95) - at(t.now, 0.05));
    }
    const said = `${key} at ${hour}: light on ${(now * 100).toFixed(1)}% and was on ${(was * 100).toFixed(1)}%, flats above paper on ${(bright * 100).toFixed(1)}%, range ${wide.toFixed(0)}`;
    expect(now, said).toBeLessThan(most); expect(now, said).toBeLessThan(less * was); expect(bright, said).toBeGreaterThan(0.005); expect(bright, said).toBeLessThan(0.16); expect(wide, said).toBeGreaterThan(110);
  });
  it("the light runs along the blade as the wrist turns, without a jump and without sparks", async () => {
    // A quarter of a degree a step, which is a slow turn of the hand at sixty frames a second.
    const sun = sunAt(225, 45), sums: number[] = [], places: number[] = [];
    for (let k = 0; k < 14; k++) {
      const s = look(await held("iron_sword", {}, [0, k * 0.0044]), 5, (_x, y) => y > 0.14), v = shown(s, under(s, sun)); let sum = 0, place = 0; for (let i = 0; i < s.count; i++) { sum += v.glint[i]; place += v.glint[i] * s.of.rest[i * 3 + 1]; } sums.push(sum / s.count); places.push(place / sum);
    }
    const steps = sums.slice(1).map((v, i) => Math.abs(v - sums[i]) / Math.max(v, sums[i])), run = places.slice(1).map((v, i) => v - places[i]), said = `${sums.map((v) => v.toFixed(3))} | ${places.map((v) => v.toFixed(3))}`;
    expect(Math.max(...steps), said).toBeLessThan(0.12); expect(Math.abs(places[13] - places[0]), said).toBeGreaterThan(0.02); expect(Math.max(...run.map(Math.abs)), said).toBeLessThan(0.03);
  });
  it("throws as much light in a small picture as in a large one", async () => {
    const thing = await held("iron_sword"), sun = sunAt(225, 45), all = [3, 6, 12].map((every) => { const s = look(thing, every); return mean(shown(s, under(s, sun)).glint); }), said = `${all.map((v) => v.toFixed(3))}`; for (const v of all) { expect(v / all[0], said).toBeGreaterThan(0.7); expect(v / all[0], said).toBeLessThan(1.4); }
  });
  it("is the steel it was in a cave, to the last digit", async () => {
    const s = look(await held("iron_pickaxe"), 8), l = under(s, sunAt(225, 45), 0); expect(l.glint.every((v) => v === 0)).toBe(true); expect(l.leaned.every(Number.isFinite)).toBe(true); expect(l.color.every(Number.isFinite)).toBe(true); expect(l.keep.every((v) => v === 1)).toBe(true); expect(l.rough.every((v, i) => v === l.was[i])).toBe(true); expect(NOON).toBeCloseTo(4.75, 1);
  });
});

const nodes = new FrameUniforms().nodes, corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["bind", 4, true], ["paint", 4, true], ["finish", 4, true], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
/** `hands`: what stands in for the map of the shadows that hands throw. */
const material = (hands?: { lay(own: N): void }): THREE.MeshStandardNodeMaterial => { const m = actorMaterial({ objectMaterial: (o: never) => objectMaterial(o, nodes as never), hands } as never, actorNodes("real", "solid", new PosePalette(), nodes as never)) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; return m; };

describe("the material of what one holds", () => {
  it("hands the light to the style in one's own hand under the sky, and nothing in a cave, on wood, or in another's hand", () => {
    const staged = (m: THREE.MeshStandardNodeMaterial): Stages => { expect(m.userData.sparkle).toBe(true); const st = new Stages(m, corner, undefined, ["realRough", "realRelief", "realSpark"]); (st.pixel as { text: string }).text = rising(st.pixel.text); return st; }, bare = staged(material());
    const ask = (id: string, sky: number, worn: number, st = bare): Record<"realRough" | "realRelief" | "realSpark", number> => {
      // The sky leans the sun a little on its way over the land, and so does `lightOver`. The eye, the skin and that light stand in one line here.
      const d = (nodes as unknown as { sunDir: { value: THREE.Vector3 } }).sunDir.value.set(0.3, 0.8, 0.5).normalize(), to = new THREE.Vector3(d.x + d.y * 0.32, d.y, d.z + d.y * 0.36).normalize(), given: Record<string, readonly number[]> = { v_positionWorld: [0.05, -0.1, -0.9], v_positionView: [-to.x, -to.y, -to.z], vActorNormal: [to.x, to.y, to.z, 0], vActorLight: [sky, 0, 0, 0], vActorWas: [0, 0, 0, 1], vActorRest: [0.0068, 0.3, 0.02, 0], vActorPaint: [0.83, 0.83, 0.83, 0], vActorMatter: [0.38, 0.85, 0, 0.12], vActorFinish: [SUBSTANCES.findIndex((x) => x.id === id) / 255, 1, 1, worn] };
      const o = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size, whole }) => [name, new (whole ? Uint32Array : Float32Array)(size).map((_, i) => given[name]?.[i] ?? (whole ? 1 : 0)) as Numbers])), 1); return { realRough: o.realRough[0], realRelief: o.realRelief[0], realSpark: o.realSpark[0] };
    };
    const day = ask("metal", 1, 0), cave = ask("metal", 0, 0), theirs = ask("metal", 1, 1), wood = ask("wood", 1, 0), said = JSON.stringify({ day, cave, theirs, wood });
    expect(day.realSpark, said).toBeGreaterThan(0.3); expect(day.realSpark, said).toBeLessThanOrEqual(GLINT + 1e-6); expect(day.realRelief, said).toBeLessThan(0.3); expect(day.realRough, said).toBeLessThan(cave.realRough - 0.03);
    for (const v of [cave, theirs, wood]) expect(v.realSpark, said).toBe(0); for (const v of [cave, theirs]) expect(v.realRelief, said).toBe(1); expect(theirs.realRough, said).toBe(cave.realRough); expect(wood.realRelief, said).toBeGreaterThan(0.6);
    // The shadow of a finger takes as much from the flats as from the matt.
    const shaded = ask("metal", 1, 0, staged(material({ lay: () => { cell.relief.mulAssign(0.25); } }))); expect(shaded.realRelief / day.realRelief).toBeCloseTo(0.25, 5); expect(shaded.realSpark / day.realSpark).toBeCloseTo(0.25, 5);
  });
  it("tells the light how the skin turns from one point of the screen to the next, on both kinds of graphics card", () => {
    // The runner knows no slopes, so this is read from the text: the same skin is asked to the right and down, and both answers are measured against the one way across the brush.
    for (const webgl of [false, true]) {
      const { fragment } = shaderText(material(), webgl, corner), [right, down] = webgl ? ["dFdx", "dFdy"] : ["dpdx", "dpdy"], copies = (name: string): string[] => [name, ...[...fragment.matchAll(new RegExp(`(\\w+) = ${name};`, "g"))].map((m) => m[1])];
      const pairs = [...fragment.matchAll(new RegExp(`(\\w+) = ${right}\\( (\\w+) \\);`, "g"))].flatMap(([, x, of]) => [...fragment.matchAll(new RegExp(`(\\w+) = (?:- ?)?\\(? ?-? ?${down}\\( ${of} \\) ?\\)?;`, "g"))].map((m) => [x, m[1]]));
      const across = (name: string): string[] => copies(name).flatMap((n) => [...fragment.matchAll(new RegExp(`dot\\( ${n}, (\\w+) \\)`, "g"))].map((m) => m[1]).filter((s) => !copies(name).includes(s))), shared = pairs.filter(([x, y]) => across(x).some((s) => across(y).includes(s) && new RegExp(`${s} = \\( \\w+ / `).test(fragment)));
      expect(shared.length, `${right}: ${JSON.stringify(pairs)}`).toBeGreaterThan(0);
    }
  });
  it.each([["WebGPU", false], ["WebGL2", true]] as const)("says so on %s, and reads nothing that nobody has set", (_, webgl) => { const { fragment } = shaderText(material(), webgl, corner); expect(fragment).toMatch(/realSpark = /); expect(readUnset(fragment)).toEqual([]); });
});
