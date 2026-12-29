/** The whole materials of one's own tool and arm in the Real look, as the game builds them: what they are made of goes where they go, is there on both kinds of graphics card, and is nobody else's. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import type { StyleId } from "../../src/contract";
import { actorMaterial } from "../../src/actors/draw/materials";
import { actorNodes } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { FOOD, scored } from "../../src/actors/items/grown";
import { blankPictures, skinNodes, type SkinPictures } from "../../src/actors/people/surface";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { objectMaterial } from "../../src/render/styles/real/objects";
import type { N } from "../../src/render/types";
import { shaderText } from "../render/shader-text";
import { readUnset } from "../render/shader-unset";
import { Stages, type Numbers } from "../render/stage-run";

type V3 = readonly [number, number, number];
const nodes = new FrameUniforms().nodes, palette = new PosePalette(), real = { objectMaterial: (o: never) => objectMaterial(o, nodes as never) } as never;
/** One triangle with everything that a corner of a tool or a body has. */
const corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["uv", 2, true], ["color", 4, true], ["bones", 4, true], ["pull", 4, true], ["bind", 4, true], ["paint", 4, true], ["finish", 4, true], ["aBase", 1, false]] as const)
  corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));

/** The pictures of a body that is all one matter. `dull` tells skin from cloth. `made`: whether the arm is one of ours. */
function plain(paint: V3, dull: number, made: number): SkinPictures {
  const one = (...v: number[]): N => { const t = new THREE.DataTexture(Uint8Array.from(v, (x) => Math.round(x * 255)), 1, 1); t.needsUpdate = true; return (TSL as unknown as Record<string, N>).texture(t); };
  const p = { ...blankPictures("real"), paint: one(...paint, 1), surface: one(128 / 255, 128 / 255, dull, 1) }; p.made.value = made; return p;
}
const bare = (n: ReturnType<typeof actorNodes>): THREE.MeshStandardNodeMaterial => { const m = actorMaterial(real, n) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; return m; };
const tool = (): THREE.MeshStandardNodeMaterial => bare(actorNodes("real", "solid", palette, nodes as never)), skin = (p: SkinPictures): THREE.MeshStandardNodeMaterial => bare(skinNodes("real", palette, nodes, p));

/** The runner of the shaders takes no smoothstep that falls. On a card such a one is the same as one minus the rising one. */
function rising(text: string): string {
  for (const m of [...text.matchAll(/smoothstep\( (-?[\d.]+), (-?[\d.]+), /g)].reverse()) if (Number(m[1]) > Number(m[2])) {
    const from = m.index + m[0].length; let to = from; for (let open = 1; open; to++) open += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0;
    text = `${text.slice(0, m.index)}( 1.0 - smoothstep( ${m[2]}, ${m[1]}, ${text.slice(from, to)} )${text.slice(to)}`;
  }
  return text;
}
const COUNT = 1024;
/** Runs the pixels of a material at places of the rest pose, before the eye and somewhere in the world. What is not given is 0. */
function pixels(m: THREE.MeshStandardNodeMaterial) {
  const st = new Stages(m, corner, undefined, ["realRough", "realMetal", "realNormal", "realFace"]); (st.pixel as { text: string }).text = rising(st.pixel.text);
  return (given: Record<string, readonly number[] | Float32Array>, world: V3 = [0, 0, 0]) => {
    const all: Record<string, readonly number[] | Float32Array> = { v_positionWorld: world, v_positionView: [0.05, -0.1, -0.9], vActorNormal: [0, 0, 1, 0], vActorLight: [1, 0, 0, 0], vActorWas: [0, 0, 0, 1], ...given };
    const o = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size, whole }) => { const v = all[name], a = new (whole ? Uint32Array : Float32Array)(COUNT * size); if (v && v.length % size) throw new Error(`${name} takes ${size} numbers for each pixel`); for (let i = 0; i < a.length; i++) a[i] = v ? v[i % v.length] : whole ? 1 : 0; return [name, a as Numbers]; })), COUNT);
    expect(st.pixel.inputs.map((s) => s.name)).toContain("v_positionWorld"); expect(o.kept.slice(0, COUNT).every((k) => k === 1)).toBe(true);
    return { color: o.color.slice(0, COUNT * 4).filter((_, i) => i % 4 < 3), rough: o.realRough.slice(0, COUNT), metal: o.realMetal.slice(0, COUNT), normal: o.realNormal.slice(0, COUNT * 3), face: o.realFace.slice(0, COUNT * 3) };
  };
}
/** Places 0.65 mm apart, `extra` in the last slot. */
const places = (from: V3, u: V3, v: V3, extra: number): Float32Array => Float32Array.from({ length: COUNT * 4 }, (_, i) => { const at = i >> 2, k = i & 3; return k === 3 ? extra : from[k] + (u[k] * (at % 32) + v[k] * (at >> 5)) * 0.00065; });
const most = (a: Float32Array, b: Float32Array): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0), mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length, spread = (a: ArrayLike<number>): number => { const m = mean(a); return Math.sqrt(mean(Array.from(a, (v) => (v - m) ** 2))); };
const hue = (c: Float32Array, k: number): Float32Array => Float32Array.from({ length: COUNT }, (_, i) => c[i * 3 + k]), HERE: V3 = [0.3, 1.2, -0.4], THERE: V3 = [17.63, 40.31, -205.77];

const STEEL = { id: "metal", at: places([0.018, 0.48, 0.1], [0, -0.342, 0.94], [0, -0.94, -0.342], 0), paint: [0.48, 0.5, 0.54, 0], matter: [0.38, 0.85, 0, 0.12] }, HAFT = { id: "wood", at: places([-0.0125, 0.16, 0.0152], [1, 0, 0], [0, 1, 0], 0), paint: [0.32, 0.145, 0.038, 0], matter: [0.76, 0, 0, 0.4] }, WRAP = { id: "leather", at: places([-0.0125, 0, 0.0145], [1, 0, 0], [0, 1, 0], 0), paint: [0.145, 0.05, 0.024, 0], matter: [0.66, 0, 0, 0.3] };
/** `worn`: 0 in one's own hand, 1 in another's. */
const held = (s: typeof STEEL, worn = 0): Record<string, readonly number[] | Float32Array> => ({ vActorRest: s.at, vActorPaint: s.paint, vActorMatter: s.matter, vActorFinish: [SUBSTANCES.findIndex((x) => x.id === s.id) / 255, 1, 1, worn] });

describe("a tool in one's own hand", () => {
  const run = pixels(tool());
  it.each([["steel", STEEL], ["the haft", HAFT], ["leather", WRAP]] as const)("%s looks the same wherever one walks, to the last digit", (_, s) => {
    const a = run(held(s), HERE), b = run(held(s), THERE); expect(most(a.color, b.color)).toBe(0); expect(most(a.rough, b.rough)).toBe(0); expect(most(a.metal, b.metal)).toBe(0);
    // It has something on it that could have moved, and that goes along with the thing.
    expect(spread(hue(a.color, 1)) / mean(hue(a.color, 1))).toBeGreaterThan(0.08); expect(spread(a.rough)).toBeGreaterThan(0.02);
    // The unevenness that all other bodies have stands in the world, and this test would see it.
    expect(most(run(held(s, 1), HERE).color, run(held(s, 1), THERE).color)).toBeGreaterThan(0.0005);
  });
  it("is matter that can be: steel throws back what steel does, and neither wood nor leather is metal", () => {
    const steel = run(held(STEEL)), wood = run(held(HAFT)), hide = run(held(WRAP)); expect(Math.max(...steel.color)).toBeLessThan(0.86); expect(Math.min(...steel.rough)).toBeGreaterThan(0.29);
    for (const s of [wood, hide]) { expect(Math.max(...s.metal)).toBe(0); expect(Math.min(...s.rough)).toBeGreaterThan(0.39); }
    for (const s of [steel, wood, hide]) for (const v of [s.color, s.rough, s.metal, s.normal, s.face]) expect(v.every(Number.isFinite)).toBe(true);
  });
});

/** Places on foods and the paint that their corners bring along there. The loaf is seen from above, over the border of its middle cut. */
const linear = (hex: string): number[] => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const FOODS = {
  apple: { food: FOOD.fruit, at: places([-0.01, 0.05, 0.079], [1, 0, 0], [0, 1, 0], 0), paint: [...linear("#953931"), 0] },
  "half ripe apple": { food: FOOD.fruit, at: places([-0.01, 0.05, 0.079], [1, 0, 0], [0, 1, 0], 0), paint: [...linear("#a87046"), 0] },
  bread: { food: FOOD.crust, at: places([0.003, 0.093, -0.01], [1, 0, 0], [0, 0, 1], 0), paint: [...linear("#94582a"), 0] },
  carrot: { food: FOOD.root, at: places([-0.01, 0.12, 0.031], [1, 0, 0], [0, 1, 0], 0), paint: [...linear("#c3662d"), 0] },
} as const;
const eaten = ({ food, at, paint }: (typeof FOODS)[keyof typeof FOODS], tagged = true): Record<string, readonly number[] | Float32Array> => ({ vActorRest: at, vActorPaint: paint, vActorMatter: [0.72, 0, 0.15, 0.16], vActorFinish: [SUBSTANCES.findIndex((x) => x.id === "hide") / 255, tagged ? food / 255 : 1, 1, 0] });
const share = (c: Float32Array, few: (i: number) => boolean): number[] => Array.from({ length: COUNT }, (_, i) => i).filter(few).map((i) => 0.3 * c[i * 3] + 0.55 * c[i * 3 + 1] + 0.15 * c[i * 3 + 2]);

describe("food in one's own hand", () => {
  const run = pixels(tool());
  it.each(Object.entries(FOODS))("%s looks the same wherever one walks, and has a skin that is not one tone", (_, f) => {
    const a = run(eaten(f), HERE), b = run(eaten(f), THERE); expect(most(a.color, b.color)).toBe(0); expect(most(a.rough, b.rough)).toBe(0);
    expect(spread(hue(a.color, 1)) / mean(hue(a.color, 1))).toBeGreaterThan(0.09); expect(spread(a.rough)).toBeGreaterThan(0.012); for (const v of [a.color, a.rough, a.metal, a.normal, a.face]) expect(v.every(Number.isFinite)).toBe(true);
  });
  it.each(Object.entries(FOODS))("%s is no mirror and no lamp: that made a white rim and a red ball of an apple", (_, f) => {
    const { color, rough, metal } = run(eaten(f)); expect(Math.min(...rough)).toBeGreaterThan(0.33); expect(Math.max(...metal)).toBe(0); expect(Math.max(...color)).toBeLessThan(0.56);
    // Red that has no green and no blue in it goes to one flat tone in the sun, whatever its form is.
    const [r, g, b] = [0, 1, 2].map((k) => mean(hue(color, k))); expect(g / r).toBeGreaterThan(0.11); expect(b / r).toBeGreaterThan(0.045); expect(r).toBeLessThan(0.42);
  });
  it("an apple is red where it is ripe and yellow green where it is not, with pale pores, and dull below", () => {
    const ripe = run(eaten(FOODS.apple)), green = run(eaten({ ...FOODS.apple, paint: [...linear("#bca85c"), 0] } as never)), lean = (c: Float32Array): number => mean(hue(c, 1)) / mean(hue(c, 0)); expect(lean(ripe.color)).toBeLessThan(0.3); expect(lean(green.color)).toBeGreaterThan(0.55);
    const light = share(ripe.color, () => true).sort((a, b) => a - b); expect(light[Math.floor(COUNT * 0.995)]).toBeGreaterThan(1.5 * light[COUNT >> 1]); expect(mean(ripe.rough)).toBeLessThan(0.52);
    expect(mean(run(eaten({ ...FOODS.apple, at: places([0.04, 0.002, 0], [1, 0, 0], [0, 0, 1], 0) } as never)).rough)).toBeGreaterThan(mean(ripe.rough) + 0.12);
  });
  it("bread is pale and soft in its cuts, brown beside them, and scorched on the lip", () => {
    // Three windows two centimetres wide: on the middle cut, on the crust between it and the next one, and on the border of it that stands up.
    const from = (x: number, few: (q: number) => boolean): { light: number; dull: number } => {
      const at = places([x, 0.093, -0.01], [1, 0, 0], [0, 0, 1], 0), { color, rough } = run(eaten({ ...FOODS.bread, at } as never)), those = (i: number): boolean => few(scored(at[i * 4], at[i * 4 + 2]).q), light = share(color, those);
      expect(light.length, `${x}`).toBeGreaterThan(60); return { light: mean(light), dull: mean([...rough].filter((_, i) => those(i))) };
    };
    const crumb = from(-0.012, (q) => q > -0.6 && q < 0.3), shell = from(0.02, (q) => Math.abs(q) > 1.5), lip = from(-0.027, (q) => q > -1.25 && q < -1.08), said = JSON.stringify({ crumb, shell, lip });
    expect(crumb.light, said).toBeGreaterThan(1.7 * shell.light); expect(crumb.dull, said).toBeGreaterThan(shell.dull + 0.12); expect(lip.light, said).toBeLessThan(0.75 * shell.light);
  });
  it("a carrot keeps soil in rings that run across it", () => {
    // They go only part of the way round, so it is looked at from four sides and at three heights: `r` is how thick it is there.
    const dark: number[] = [], across: number[] = [];
    for (const [y, r] of [[0.075, 0.023], [0.12, 0.031], [0.155, 0.039]]) for (const [u, z] of [[[1, 0, 0], [0, 0, r]], [[1, 0, 0], [0, 0, -r]], [[0, 0, 1], [r, 0, 0]], [[0, 0, 1], [-r, 0, 0]]] as [V3, V3][]) {
      const light = share(run(eaten({ ...FOODS.carrot, at: places([z[0] - u[0] * 0.01, y, z[2] - u[2] * 0.01], u, [0, 1, 0], 0) } as never)).color, () => true), m = mean(light), s = spread(light) ** 2, median = [...light].sort((a, b) => a - b)[COUNT >> 1];
      const alike = (dx: number, dy: number): number => { let sum = 0, n = 0; for (let j = 0; j < 32 - dy; j++) for (let i = 0; i < 32 - dx; i++) { sum += (light[j * 32 + i] - m) * (light[(j + dy) * 32 + i + dx] - m); n++; } return sum / n / s; };
      dark.push(light.filter((v) => v < 0.7 * median).length / COUNT); across.push(alike(3, 0) - alike(0, 3));
    }
    const said = `${dark.map((v) => v.toFixed(3))} | ${across.map((v) => v.toFixed(2))}`; expect(mean(dark), said).toBeGreaterThan(0.03); expect(mean(dark), said).toBeLessThan(0.22); expect(mean(across), said).toBeGreaterThan(0.25);
  });
  it("a golden apple is steel, but has no guard of a sword across its shoulder", () => {
    // Over the border of where a guard would be, at x = 0.03. Beyond it nothing changes, and before it the brush goes the same way as beyond.
    const at = places([0.0197, 0.085, 0.06], [1, 0, 0], [0, 1, 0], 0), gold = (kind: number): Record<string, readonly number[] | Float32Array> => ({ ...held({ ...STEEL, at, paint: [...linear("#f0c332"), 0] }), vActorFinish: [SUBSTANCES.findIndex((x) => x.id === "metal") / 255, kind / 255, 1, 0] });
    const apple = run(gold(FOOD.fruit)), sword = run(gold(255)), differ = (inside: boolean): number => Math.max(...Array.from({ length: COUNT }, (_, i) => i).filter((i) => at[i * 4] < 0.03 === inside).map((i) => Math.abs(apple.rough[i] - sword.rough[i]))); expect(differ(false)).toBe(0); expect(differ(true)).toBeGreaterThan(0.005); expect(Math.min(...apple.metal)).toBeGreaterThan(0.5);
  });
  it("other hides are none of it", () => { for (const f of Object.values(FOODS)) { const { color, rough } = run(eaten(f, false)); expect(mean(rough)).toBeCloseTo(0.72, 1); for (const k of [0, 1, 2]) expect(mean(hue(color, k)) / (0.72 * f.paint[k])).toBeCloseTo(1, 1); } });
});

const PALM = places([0.7, 1.37, -0.03], [0.94, 0, 0.342], [0.342, 0, -0.94], 0), BROWN: V3 = [0.32, 0.16, 0.1], VIOLET: V3 = [0.2, 0.08, 0.35];
/** `mark`: 0 on everybody else, 1 on one's own arm, 2 on a nail. */
const arm = (mark: number): Record<string, readonly number[] | Float32Array> => ({ vActorNormal: [0, 0, 1], vActorWas: [0, 0, 0], vPersonRest: PALM,vPersonState: [0, mark ? 0 : 1, 0, 0], vPersonUv: [0.5, 0.5, 0, mark], vPersonTone: [1, 1, 1, 1] });
/** How far one colour strays from another over the skin: 0 where it is only lighter and darker. */
const flushed = (c: Float32Array): number => { const r = hue(c, 0), b = hue(c, 2), by = r.map((v, i) => b[i] / v); return spread(by) / mean(by); };

describe("one's own arm", () => {
  const ours = pixels(skin(plain(BROWN, 0.55, 1)));
  it("has the same lines and the same flush wherever one walks, to the last digit", () => {
    for (const mark of [1, 2]) { const a = ours(arm(mark), HERE), b = ours(arm(mark), THERE); expect(most(a.color, b.color)).toBe(0); expect(most(a.rough, b.rough)).toBe(0); }
    const a = ours(arm(1)); expect(spread(hue(a.color, 1)) / mean(hue(a.color, 1))).toBeGreaterThan(0.05); expect(most(ours(arm(0), HERE).color, ours(arm(0), THERE).color)).toBeGreaterThan(0.0005);
  });
  it("stays as dark as the body it belongs to, is dry, and shines on its nails", () => {
    const a = ours(arm(1)), nail = ours(arm(2)); BROWN.forEach((v, k) => { expect(mean(hue(a.color, k)) / (0.72 * v), `${k}`).toBeGreaterThan(0.9); expect(mean(hue(a.color, k)) / (0.72 * v), `${k}`).toBeLessThan(1.1); });
    // The sharper daylight highlight below 0.6 made the entire hand look wet.
    expect(mean(a.rough)).toBeGreaterThan(0.63);
    expect(mean(a.rough)).toBeLessThan(0.71);
    expect(mean(nail.rough)).toBeLessThan(mean(a.rough) - 0.12);
  });
  it("gives nobody else any blood or grease", () => { const theirs = ours(arm(0)); expect(flushed(theirs.color)).toBeLessThan(0.025); expect(flushed(ours(arm(1)).color)).toBeGreaterThan(0.04); expect(spread(theirs.rough)).toBeLessThan(0.6 * spread(ours(arm(1)).rough)); });
  it("leaves the gloves of a body from the host gloves, and gives its bare palm lines without blood", () => {
    const lines = (paint: V3): { tone: number; rough: number } => { const o = pixels(skin(plain(paint, 0.55, 0)))(arm(1)), g = hue(o.color, 0); return { tone: spread(g) / mean(g), rough: spread(o.rough) }; }, glove = lines(VIOLET), palm = lines(BROWN);
    expect(palm.tone).toBeGreaterThan(1.3 * glove.tone); expect(palm.rough).toBeGreaterThan(1.3 * glove.rough);
  });
  it("has no skin in its sleeve", () => { const o = pixels(skin(plain(BROWN, 0.9, 1)))(arm(1)); expect(Math.min(...o.rough)).toBeGreaterThan(0.95); });
});

describe.each([["WebGPU", false], ["WebGL2", true]] as const)("the shader of what one holds on %s", (_, webgl) => {
  const text = shaderText(tool(), webgl, corner);
  it("reads nothing that nobody has set", () => { expect(readUnset(text.fragment)).toEqual([]); expect(readUnset(text.vertex)).toEqual([]); });
  it("leaves room for light and air", () => { const all = webgl ? text.vertex.match(/^\s*(?:flat |smooth )?out /gm)! : text.vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!; expect(all.length).toBeLessThanOrEqual(12); });
});

it("tells the other looks nothing of all this", () => {
  // How often the two nets of a hand and the brush of steel repeat. Nothing else here counts like that.
  const text = (look: StyleId, n: ReturnType<typeof actorNodes>): string => shaderText(look === "real" ? bare(n) : Object.assign(new THREE.MeshBasicNodeMaterial(), { positionNode: n.position, colorNode: n.color.add(n.normal).mul(n.open).mul(n.rough).mul(n.metal.add(1)) }), false, corner).fragment;
  const of = (look: StyleId): [ReturnType<typeof actorNodes>, ReturnType<typeof actorNodes>] => [actorNodes(look, "solid", palette, nodes as never), skinNodes(look, palette, nodes, blankPictures(look))];
  const [item, body] = of("real"); expect(text("real", item)).toContain("860.0"); expect(text("real", body)).toContain("345.0");
  for (const look of ["pixel", "voxel", "toon"] as const) for (const n of of(look)) { const t = text(look, n); expect(n.face, look).toBeUndefined(); expect(n.thin, look).toBeUndefined(); for (const mark of ["410.0", "860.0", "345.0", "430.0"]) expect(t, `${look} ${mark}`).not.toContain(mark); }
});
