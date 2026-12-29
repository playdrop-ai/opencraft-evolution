/**
 * Animals of the Real look from close by. The packed bodies are told what is eye, horn and nose without a point being moved, the tile of close detail has hair with a direction, and the pixels of
 * the whole material, run on the processor, look at somebody, stay where the skin is and have hair that lies one way and throws no sparks.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import * as TSL from "three/tsl";
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { anatomy, EYE, HOOF, HORN, IRIS, SKIN, WIDE } from "../../src/actors/beasts/anatomy";
import { combed } from "../../src/actors/beasts/coat";
import skeletons from "../../src/actors/beasts/data/herd.json";
import { tileOf } from "../../src/actors/beasts/load";
import { beastNodes, CoatPictures, SHELL_SHARE, shellLevel } from "../../src/actors/beasts/nodes";
import { HAIRS, MEAN, peltTile, TILE } from "../../src/actors/beasts/pelt";
import { partOf, unpack } from "../../src/actors/beasts/unpack";
import { toGeometry } from "../../src/actors/draw/crowd";
import { actorMaterial } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import type { MeshData } from "../../src/actors/mesh/sink";
import { ACTORS } from "../../src/actors/models";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { objectMaterial } from "../../src/render/styles/real/objects";
import type { N } from "../../src/render/types";
import { Stages, type Numbers } from "../render/stage-run";
import { bodyMesh, bodyOf, HERD, play, view } from "./herd";

const file = new Uint8Array(gunzipSync(readFileSync(new URL("herd-real.bin", HERD)))), fresh = (kind: string): MeshData[] => unpack(partOf(file, kind), tileOf(kind)), SEEING = ["cow", "horse", "wolf", "pig", "sheep", "shorn", "chicken", "fish"] as const;
const bones = skeletons as unknown as Record<string, { bones: Record<string, [string | null, [number, number, number]]> }>, count = (m: MeshData): number => m.position.length / 3;
const corners = (m: MeshData, id: number): number[] => Array.from({ length: count(m) }, (_, i) => i).filter((i) => m.finish[i * 4] === id);

describe("what the parts of an animal are", () => {
  it.each(SEEING)("a %s keeps its shape, and both its eyes are found at every distance", (kind) => {
    const before = fresh(kind), after = anatomy(kind, fresh(kind)), names = Object.keys(bones[kind].bones);
    after.forEach((m, part) => {
      const raw = before[part], coarse = part > 0 && part % 2 === 0;
      expect(m.position.subarray(0, raw.position.length)).toEqual(raw.position);
      expect(m.bind.subarray(0, raw.bind.length)).toEqual(raw.bind);
      expect(m.share!.subarray(0, raw.share!.length)).toEqual(raw.share);
      if (!part) expect(m.index).toEqual(raw.index);
      if (part % 2) expect(m.index.length).toBeLessThanOrEqual(raw.index.length);
      // Every body triangle is retained. The only replacements allowed are the two small eyes.
      const original: number[] = [];
      for (let i = 0; i < raw.index.length; i += 3) {
        if (coarse && m.finish[raw.index[i] * 4] === EYE) continue;
        original.push(raw.index[i], raw.index[i + 1], raw.index[i + 2]);
      }
      if (coarse) {
        expect([...m.index.subarray(0, original.length)]).toEqual(original);
        expect(m.index.length - original.length).toBe(2 * 24 * 3);
        expect((m.index.length + after[part + 1].index.length) / 3).toBeLessThanOrEqual(part === 2 ? 6700 : 2700);
      }
      const kinds = (of: MeshData, t: number): number => new Set([0, 1, 2].map((c) => of.finish[m.index[t + c] * 4])).size;
      let mixed = 0;
      for (let t = 0; t < m.index.length; t += 3) if (kinds(m, t) > kinds(raw, t)) mixed++;
      expect(mixed, `${part}`).toBe(0);
      if (part % 2) return;
      const eyes = [...new Set(m.index)].filter((i) => m.finish[4 * i] === EYE);
      for (const side of [0, 1]) expect(eyes.some((i) => names[m.bind[i * 4]] === `ball${side}`), `${part} ball${side}`).toBe(true);
      for (const i of eyes) {
        const at = bones[kind].bones[names[m.bind[i * 4]]][1], d = [0, 1, 2].map((k) => m.position[i * 3 + k] - at[k]), l = Math.hypot(...d); for (let k = 0; k < 3; k++) expect(m.normal[i * 4 + k] / 32767).toBeCloseTo(d[k] / l, 2);
        expect(Math.hypot(m.uv![i * 4 + 2], m.uv![i * 4 + 3])).toBeLessThanOrEqual(Math.PI + 1e-3);
      }
      // Both look out to their own side: the middle of an iris is on the far side of the ball from the other eye.
      const middle = eyes.reduce((a, b) => (Math.hypot(m.uv![a * 4 + 2], m.uv![a * 4 + 3]) < Math.hypot(m.uv![b * 4 + 2], m.uv![b * 4 + 3]) ? a : b)); expect(Math.sign(m.normal[middle * 4])).toBe(Math.sign(bones[kind].bones[names[m.bind[middle * 4]]][1][0]));
    });
  });
  it("horn, hooves, combs and wet noses are told apart", () => {
    const [cow] = anatomy("cow", fresh("cow")), [hen] = anatomy("chicken", fresh("chicken")), [wolf] = anatomy("wolf", fresh("wolf")), [horse] = anatomy("horse", fresh("horse")), raw = fresh("cow")[0];
    for (const [m, id] of [[cow, HORN], [cow, HOOF], [horse, HOOF], [hen, HORN], [hen, SKIN], [wolf, SKIN], [wolf, HORN]] as const) expect(corners(m, id).length).toBeGreaterThan(8);
    // A horn runs from its root to its tip.
    const far = corners(cow, HORN).map((i) => cow.finish[i * 4 + 1]); expect(Math.min(...far)).toBeLessThan(40); expect(Math.max(...far)).toBeGreaterThan(215);
    // The nose of the cow is wet and its udder, which is as bare, is not.
    const names = Object.keys(bones.cow.bones), wetter = Array.from({ length: count(cow) }, (_, i) => i).filter((i) => ![15, 71, 204].includes(raw.finish[i * 4 + 3]) && cow.finish[i * 4 + 3] < 120 && cow.finish[i * 4 + 3] < raw.finish[i * 4 + 3]);
    expect(wetter.length).toBeGreaterThan(20); for (const i of wetter) { expect(names[cow.bind[i * 4]]).toMatch(/^(head|jaw)/); expect(cow.finish[i * 4 + 1]).toBeLessThan(40); }
  });
  it("a spider keeps its black glass eyes, which are hard parts like its claws", () => {
    const [m] = anatomy("spider", fresh("spider")), [raw] = fresh("spider"), hard = Array.from({ length: count(m) }, (_, i) => i).filter((i) => raw.finish[i * 4 + 3] === 71 && raw.uv![i * 4] < 0), of = (a: Uint8Array): number[] => hard.flatMap((i) => [...a.subarray(i * 4, i * 4 + 4)]);
    expect(hard.length).toBeGreaterThan(8); expect(of(m.finish)).toEqual(of(raw.finish)); expect(of(m.paint)).toEqual(of(raw.paint));
  });
  it.each(SEEING)("the close detail of a %s goes round its limbs so often that it closes at a quarter of its size as well", (kind) => {
    const [m] = anatomy(kind, fresh(kind)), uv = m.uv!, places = new Map<string, number[]>(); let seams = 0, open = 0;
    for (let i = 0; i < count(m); i++) if (uv[i * 4] >= 0) { const key = m.position.slice(i * 3, i * 3 + 3).join(); places.set(key, [...(places.get(key) ?? []), i]); }
    for (const all of places.values()) for (const a of all) for (const b of all) {
      const jump = uv[a * 4 + 2] - uv[b * 4 + 2]; if (jump < 0.9 || Math.abs(uv[a * 4 + 3] - uv[b * 4 + 3]) > 0.005) continue;
      seams++; if (Math.abs(jump / 4 - Math.round(jump / 4)) > 0.01) open++;
    }
    expect(seams).toBeGreaterThan(10); expect(open / seams).toBeLessThan(0.05);
  });
  it("leaves alone what is no animal", () => { const all = fresh("cow"), same = fresh("cow"); expect(anatomy("emberwisp", all)).toBe(all); all.forEach((m, i) => { expect(m.finish).toEqual(same[i].finish); expect(m.uv).toEqual(same[i].uv); }); });
});

describe("the tile of close detail", () => {
  const { data } = peltTile().image as unknown as { data: Uint8Array }, at = (x: number, y: number, c: number): number => data[(((y + TILE) % TILE) * TILE + ((x + TILE) % TILE)) * 4 + c] / 255;
  const step = (dx: number, dy: number): number => { let s = 0; for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) s += Math.abs(at(x + dx, y + dy, 0) - at(x, y, 0)); return s / (TILE * TILE); };
  it("has hair that lies along one way, about as high as the coats reckon with", () => {
    expect(step(1, 0)).toBeGreaterThan(2 * step(0, 1));
    let mean = 0; for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) mean += at(x, y, 0) / (TILE * TILE); expect(Math.abs(mean - MEAN)).toBeLessThan(0.01);
  });
  it("closes at its edges", () => {
    const seam = (dx: number, dy: number): number => { let s = 0; for (let i = 0; i < TILE; i++) s += Math.abs(dx ? at(0, i, 0) - at(-1, i, 0) : at(i, 0, 0) - at(i, -1, 0)); return s / TILE; };
    expect(seam(1, 0)).toBeLessThan(1.5 * step(1, 0)); expect(seam(0, 1)).toBeLessThan(2 * step(0, 1));
  });
});

it("draws the outermost shell first and the same shells as ever", () => { for (const n of [2, 4, 9]) { const all = Array.from({ length: n }, (_, k) => shellLevel(k, n)); expect(all[0]).toBe(1); expect(all[n - 1]).toBe(0.04); for (let k = 1; k < n; k++) expect(all[k]).toBeLessThan(all[k - 1]); } });

const COUNT = 1024, corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["paint", 4, true], ["bind", 4, true], ["finish", 4, true], ["share", 4, true], ["uv4", 4, false], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
/** What comes from the points to the pixels. One set of numbers serves all pixels, or each has its own. */
type Given = Record<string, readonly number[] | Float32Array>;
function pixels(layer: "body" | "fur") {
  const nodes = new FrameUniforms().nodes, m = actorMaterial({ objectMaterial: (o: never) => objectMaterial(o, nodes as never) } as never, beastNodes(layer, new PosePalette(), nodes, new CoatPictures())) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never;
  const st = new Stages(m, corner, undefined, ["realRough", "realMetal", "realNormal", "realFace", "realOpen", "realRelief", "realSpark"]);
  return (given: Given, world: readonly number[] = [0, 0, 0]) => {
    const all: Given = { v_positionWorld: world, v_positionView: [0, 0, -0.9], vBeastLight: [1, 0, 0, 0], vBeastUv: [-1, -1, 0, 0], vBeastPaint: [0.5, 0.5, 0.5, 0], vBeastNormal: [0, 0, 1, 0], vBeastWas: [0, 0, 0, 0], vBeastWay: [0, 1, 0, 0.5], ...given };
    const o = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size, whole }) => { const v = all[name], a = new (whole ? Uint32Array : Float32Array)(COUNT * size); for (let i = 0; i < a.length; i++) a[i] = v ? v[i % v.length] : whole ? 1 : 0; return [name, a as Numbers]; })), COUNT);
    const take = (name: string, size: number): Float32Array => o[name].slice(0, COUNT * size);
    return { color: take("color", 4).filter((_, i) => i % 4 < 3), rough: take("realRough", 1), metal: take("realMetal", 1), normal: take("realNormal", 3), open: take("realOpen", 1), relief: take("realRelief", 1), spark: take("realSpark", 1), kept: take("kept", 1) };
  };
}

describe("an eye", () => {
  const run = pixels("body"), iris = [0.027, 0.01, 0.005];
  /** Seen from right ahead, 32 by 32 points over the front of the ball. */
  const q = (i: number): [number, number] => [((i % 32) / 31 - 0.5) * 2, ((i >> 5) / 31 - 0.5) * 2], over = (put: (x: number, y: number, t: number) => number[]): Float32Array => Float32Array.from(Array.from({ length: COUNT }, (_, i) => { const [x, y] = q(i); return put(x, y, Math.hypot(x, y)); }).flat());
  const eye = { vBeastMatter: [EYE, 0.68 / WIDE, 1, 0.86 / IRIS], vBeastPaint: [...iris, 0], vBeastUv: over((x, y) => [-1, -1, x, y]), vBeastNormal: over((x, y, t) => { const k = t > 1e-6 ? Math.sin(t) / t : 1; return [x * k, y * k, Math.cos(t), 0]; }) }, seen = run(eye), bright = (i: number): number => seen.color[i * 3];
  const find = (x: number, y: number): number => Array.from({ length: COUNT }, (_, i) => i).reduce((a, b) => (Math.hypot(q(a)[0] - x, q(a)[1] - y) < Math.hypot(q(b)[0] - x, q(b)[1] - y) ? a : b));
  it("has a level pupil in a brown iris", () => {
    const middle = find(0, 0), beside = find(0.25, 0), under = find(0, -0.36); expect(bright(middle)).toBeLessThan(0.02); expect(bright(beside)).toBeLessThan(0.02); expect(bright(under)).toBeGreaterThan(2.5 * bright(middle));
    expect(seen.color[under * 3]).toBeGreaterThan(1.5 * seen.color[under * 3 + 2]);
  });
  it("mirrors the sky in its upper part only, and not under the lid", () => { expect(seen.open[find(0, 0.2)]).toBeGreaterThan(1.8 * seen.open[find(0, -0.2)]); expect(seen.open[find(0, 0.44)]).toBeLessThan(seen.open[find(0, 0.2)]); });
  it("is wet, no metal, and the same wherever its owner stands", () => {
    expect(Math.max(...seen.rough)).toBeLessThan(0.2); expect(Math.max(...seen.metal)).toBe(0); for (const v of [seen.color, seen.normal, seen.open, seen.relief]) expect(v.every(Number.isFinite)).toBe(true);
    const there = run(eye, [217.3, 40.1, -88.7]); there.color.forEach((v, i) => expect(Math.abs(v - seen.color[i])).toBeLessThan(0.05 * Math.max(v, 0.01)));
  });
});

describe("combed hair", () => {
  // The runner knows no slopes over the screen, so the whole material shows no single hair there. Here the way the tile lies on the skin is handed in: ten tiles to the metre, x along u and y along v.
  const { attribute, Fn, texture, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>, g = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["spot", 2], ["lie", 3]] as const) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  const m = new THREE.MeshStandardNodeMaterial(); m.lights = false;
  (m as unknown as Record<string, N>).colorNode = Fn(() => { const c = combed(texture(peltTile()), { at: varying(attribute("spot", "vec2"), "vSpot"), dx: vec2(0), dy: vec2(0), u: vec3(10, 0, 0), v: vec3(0, 10, 0) }, varying(attribute("lie", "vec3"), "vLie")); return vec4(c.high, c.tilt.x.add(0.5), c.tilt.y.add(0.5), 1); })();
  const st = new Stages(m, g), step = 0.45 / HAIRS;
  /** Height and tilt along 32 lines of 32 steps each, all of them the way `go`. */
  const lines = (lie: readonly number[], go: readonly number[]): { high: number[]; tilt: number[] } => {
    const spot = Float32Array.from({ length: COUNT * 2 }, (_, i) => { const n = i >> 1, line = n >> 5; return line * (i & 1 ? 0.291 : 0.137) + go[i & 1] * step * (n & 31); }), given: Record<string, Numbers> = { vSpot: spot, vLie: Float32Array.from({ length: COUNT * 3 }, (_, i) => lie[i % 3]) };
    const { color } = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size, whole }) => [name, given[name] ?? (whole ? new Uint32Array(COUNT * size).fill(1) : new Float32Array(COUNT * size))])), COUNT), of = (c: number): number[] => Array.from({ length: COUNT }, (_, i) => color[i * 4 + c]); return { high: of(0), tilt: of(1).map((x) => x - 0.5) };
  };
  const rough = (h: number[]): number => h.reduce((s, x, i) => ((i & 31) === 31 ? s : s + Math.abs(h[i + 1] - x)), 0) / COUNT;
  it.each([["straight", 0], ["aslant", 0.25], ["further aslant", -0.5]] as const)("runs the way it lies where that is %s on the tile", (_, x) => {
    const l = Math.hypot(x, 1), way = [x / l, 1 / l, 0], aside = [way[1], -way[0], 0]; expect(rough(lines(way, aside).high)).toBeGreaterThan(1.4 * rough(lines(way, way).high));
  });
  it("leans away from where it gets higher, and never far", () => {
    const { high, tilt } = lines([0, 1, 0], [1, 0, 0]); let together = 0, least = 0; high.forEach((h, i) => { if ((i & 31) !== 31) { together += tilt[i] * (high[i + 1] - h); least -= Math.abs(tilt[i] * (high[i + 1] - h)); } });
    expect(together).toBeLessThan(0.5 * least); expect(Math.max(...tilt.map(Math.abs))).toBeLessThan(0.35); expect(Math.max(...tilt.map(Math.abs))).toBeGreaterThan(0.1);
  });
});

describe("a blow on a coat", () => {
  const run = pixels("body"), at = (paint: number, hurt: number): number[] => { const { color } = run({ vBeastMatter: [0, 0.2, 0, 0.84], vBeastPaint: [paint, paint, paint, 0], vBeastUv: Float32Array.from({ length: COUNT * 4 }, (_, i) => [-1, -1, ((i >> 2) % 32) * 0.041, (i >> 7) * 0.041][i & 3]), vBeastWas: [0, 0, 0, hurt] }); return [0, 1, 2].map((k) => color.reduce((s, v, i) => (i % 3 === k ? s + v : s), 0) / COUNT); };
  const luma = (c: readonly number[]): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, apart = (a: readonly number[], b: readonly number[]): number => Math.hypot(...a.map((v, i) => v - b[i]));
  it("shows on a black hide and on a white one, warm and never red all over", () => {
    const black = [at(0.03, 0), at(0.03, 1)], white = [at(0.75, 0), at(0.75, 1)]; expect(luma(black[1])).toBeGreaterThan(luma(black[0]) * 4); expect(white[1][0] / white[1][2]).toBeGreaterThan(white[0][0] / white[0][2] * 1.2); expect(apart(white[0], white[1])).toBeGreaterThan(0.07);
    // The old flash made both the red of a toy: more than four times as red as green on black, and twice on white.
    expect(black[1][0] / black[1][1]).toBeLessThan(1.8); expect(white[1][0] / white[1][1]).toBeLessThan(1.4); for (const c of [...black[1], ...white[1]]) expect(c).toBeLessThan(0.75);
  });
  it("is whole at once, half gone after a tenth of a second and wears off without a step", () => {
    const calm = at(0.03, 0), full = apart(at(0.03, 1), calm), left = (t: number): number => apart(at(0.03, Math.max(0, 1 - 3 * t)), calm) / full; expect(left(1 / 60)).toBeGreaterThan(0.85); expect(left(0.1)).toBeGreaterThan(0.45); expect(left(0.1)).toBeLessThan(0.7); expect(left(0.2)).toBeLessThan(0.3); expect(left(1 / 3)).toBeLessThan(1e-6);
    for (let t = 0; t < 0.34; t += 1 / 60) expect(left(t + 1 / 60)).toBeLessThanOrEqual(left(t) + 1e-6);
  });
  it("leaves the eyes as they were", () => { const eye = { vBeastMatter: [EYE, 0.68 / WIDE, 1, 0.86 / IRIS], vBeastPaint: [0.027, 0.01, 0.005, 0] }, calm = run({ ...eye, vBeastWas: [0, 0, 0, 0] }).color, hit = run({ ...eye, vBeastWas: [0, 0, 0, 1] }).color; expect(hit).toEqual(calm); });
  it.each(["cow", "wolf", "sheep"] as const)("makes the hair of a %s stand up, and moves neither its skin nor its bones", (kind) => {
    const { solid, veil } = bodyMesh(kind, "real", 0), stand = (layer: "body" | "fur", hurt: number, level: number): Float32Array => {
      const d = layer === "fur" ? veil ?? solid : solid, g = toGeometry(d, new Float32Array([level * SHELL_SHARE])), palette = new PosePalette(4), body = bodyOf(kind); play(body, view(kind), 0.1); g.instanceCount = 1;
      for (const [name, a] of Object.entries(g.attributes) as [string, THREE.BufferAttribute][]) if (a.normalized) { const most = a.array instanceof Uint8Array ? 255 : 32767; g.setAttribute(name, new THREE.BufferAttribute(Float32Array.from(a.array as ArrayLike<number>, (x) => x / most), a.itemSize)); }
      palette.begin(); palette.take(ACTORS[kind].bones.length); palette.header(0, { tint: 0.5, hurt, cell: 0.03, flutter: 0, light: new THREE.Vector4(1, 0, 0, 0), dye: [1, 1, 1], glow: 1, stand: 1, phase: 0, lamp: new THREE.Vector4(0, 0, 0, 0) }); palette.pose(0, body.pose, [0, 0, 0], [0, 0, 0, 1], { m: new Float32Array(body.pose.n * 12), ready: false }); palette.end();
      const n = beastNodes(layer, palette, new FrameUniforms().nodes, new CoatPictures()), m = new THREE.MeshBasicNodeMaterial(); m.positionNode = n.position; m.colorNode = (TSL as unknown as Record<string, N>).vec4(n.was, 1); const st = new Stages(m, g), out = st.vertex.geometry(g, 1).vBeastWas.slice(0, g.getAttribute("position").count * 4).filter((_, i) => i % 4 < 3); palette.dispose(); return out;
    };
    const long = (a: Float32Array, b: Float32Array): number[] => Array.from({ length: a.length / 3 }, (_, i) => Math.hypot(a[i * 3] - b[i * 3], a[i * 3 + 1] - b[i * 3 + 1], a[i * 3 + 2] - b[i * 3 + 2])), mean = (a: number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
    const skin = stand("fur", 0, 0), calm = stand("fur", 0, 1), hit = stand("fur", 1, 1), moved = long(hit, calm); expect(hit.every(Number.isFinite)).toBe(true); expect(mean(moved)).toBeGreaterThan(mean(long(calm, skin)) * 0.12); expect(Math.max(...moved)).toBeLessThan(0.05);
    expect(Math.max(...long(stand("fur", 1, 0), skin))).toBeLessThan(1e-6); expect(Math.max(...long(stand("body", 1, 0), stand("body", 0, 0)))).toBeLessThan(1e-6);
  });
});

describe("a coat", () => {
  const hide: Given = { vBeastMatter: [0, 0.2, 0, 0.84], vBeastPaint: [0.03, 0.03, 0.03, 0], vBeastUv: Float32Array.from({ length: COUNT * 4 }, (_, i) => [-1, -1, ((i >> 2) % 32) * 0.041, (i >> 7) * 0.041][i & 3]) };
  it("throws no light at the eye that could be taken for a spark, on skin and shells alike", () => {
    for (const layer of ["body", "fur"] as const) { const o = pixels(layer)({ ...hide, vBeastNormal: [0, 0, 1, 0.3] }); expect(Math.max(...o.spark)).toBeLessThan(0.1); expect(Math.min(...o.spark)).toBeGreaterThanOrEqual(0); expect(Math.max(...o.metal)).toBe(0); expect(Math.min(...o.rough)).toBeGreaterThan(0.5); }
  });
  it("thins out from the skin to the tips", () => {
    const run = pixels("fur"), left = [0.04, 0.35, 0.7, 1].map((s) => run({ ...hide, vBeastMatter: [1, 0.76, 0, 0.95], vBeastNormal: [0, 0, 1, s] }).kept.reduce((a, b) => a + b, 0) / COUNT); expect(left[0]).toBeGreaterThan(0.9); for (let i = 1; i < 4; i++) expect(left[i]).toBeLessThanOrEqual(left[i - 1]); expect(left[3]).toBeLessThan(0.6);
  });
});
