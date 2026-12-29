/** What the armor of the Real look is made of: what a corner tells the pixels, what they make of it near and far, and that both kinds of graphics card can draw it. The shaders run on the processor. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { figureOf, forgeSuit, ownFigureOf, suitMesh, wornCode } from "../../src/actors/armor";
import { mailNodes } from "../../src/actors/armor/matter";
import { FACTORY, matterOf, MOST, TRUE, worked } from "../../src/actors/armor/patina";
import { PLATE, STITCH, STRAP, STUD, TRIM } from "../../src/actors/armor/smith";
import { MADE } from "../../src/actors/armor/worn";
import { actorMaterial } from "../../src/actors/draw/materials";
import { HEADER, PosePalette } from "../../src/actors/draw/palette";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { objectMaterial } from "../../src/render/styles/real/objects";
import type { N } from "../../src/render/types";
import { shaderText } from "../render/shader-text";
import { readUnset } from "../render/shader-unset";
import { Stages } from "../render/stage-run";
import { modelFor } from "./people-kit";

type V3 = readonly [number, number, number];
type Lists = Record<string, Float32Array>;
const PARTS = [["sheet", PLATE], ["edge", TRIM], ["strap", STRAP], ["rivet", STUD]] as const, ALL = MADE.flatMap((made, m) => PARTS.map(([name, sub]) => [`${made} ${name}`, m, sub] as const));
const nodes = new FrameUniforms().nodes, palette = new PosePalette();
const corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["bones", 4, true], ["pull", 4, true], ["kind", 4, false], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
/** The armor as the game builds its material, without the lights of a scene. */
const mail = (): THREE.MeshStandardNodeMaterial => { const m = actorMaterial({ objectMaterial: (o) => objectMaterial(o, nodes as never) }, mailNodes("real", palette, nodes)) as THREE.MeshStandardNodeMaterial; m.side = THREE.DoubleSide; m.lights = false; (m as { mrtNode: unknown }).mrtNode = null; return m; };
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length, spread = (a: ArrayLike<number>): number => { const m = mean(a); return Math.sqrt(mean(Array.from(a, (v) => (v - m) ** 2))); };

/** Places on a flat plate. `x` runs along its edge and `y` in from it, metres. */
const WIDE = 64, COUNT = WIDE * WIDE, grid = (gap: number, make: (x: number, y: number) => readonly number[]): Float32Array => Float32Array.from(Array.from({ length: COUNT }, (_, i) => make((i % WIDE) * gap, Math.floor(i / WIDE) * gap)).flat());
const pick = (a: Float32Array, size: number, k: number, count = COUNT): Float32Array => Float32Array.from({ length: count }, (_, i) => a[i * size + k]);

/** `worked` alone, where a point of the screen can be made as large as one likes. */
const bench = (() => {
  const { attribute, float, Fn, property, uniform, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>, size = uniform(0.001) as N, rest = varying(vec4(attribute("position", "vec3"), 0), "tRest") as N, more = varying(vec4(attribute("position", "vec3"), 1), "tMore") as N, m = new THREE.MeshBasicNodeMaterial();
  (m as unknown as Record<string, N>).colorNode = Fn(() => {
    const own = matterOf(more.y, more.z), w = worked({ at: rest.xyz, dx: vec3(size, 0, 0), dy: vec3(0, size, 0), along: rest.w, alongRun: vec2(size, 0), edge: more.x, edgeRun: vec2(0, size), gaze: vec3(0.2, 0.3, 0), color: own.color, rough: own.rough, metal: own.metal, open: more.w, made: more.y, sub: more.z, axis: float(0), seed: float(0.375) });
    property("vec4", "tA").assign(vec4(w.color.mul(FACTORY), w.rough)); property("vec4", "tB").assign(vec4(w.metal, w.open, w.sun, w.spread)); property("vec4", "tC").assign(vec4(w.slope.div(size), w.back)); return vec4(w.color, 1);
  })();
  const st = new Stages(m, corner, undefined, ["tA", "tB", "tC"]);
  /** `gap`: from one place to the next. `point`: how wide one point of the screen is on the plate. */
  return (made: number, sub: number, gap: number, point: number, open = 1) => {
    size.value = point; const given: Lists = { tRest: grid(gap, (x, y) => [0.1 + x, 1.1 + y, 0.13, x]), tMore: grid(gap, (_, y) => [sub === TRIM ? -0.006 * (y / gap / WIDE) : y, made, sub, open]) };
    const o = st.pixel.run(Object.fromEntries(st.pixel.inputs.map((s) => [s.name, given[s.name] ?? new (s.whole ? Uint32Array : Float32Array)(COUNT * s.size)])), COUNT);
    const [r, g, b, rough] = [0, 1, 2, 3].map((k) => pick(o.tA, 4, k)), [metal, opened, sun, lost] = [0, 1, 2, 3].map((k) => pick(o.tB, 4, k)), rise = [pick(o.tC, 4, 0), pick(o.tC, 4, 1)];
    return { r, g, b, rough, metal, open: opened, sun, lost, tone: r.map((v, i) => 0.3 * v + 0.55 * g[i] + 0.15 * b[i]), /** Root of the mean square of all slopes. */ steep: Math.sqrt(mean(rise[0].map((v, i) => v * v + rise[1][i] ** 2))), /** Roughness with the slopes in it that are too fine to be drawn. */ dull: mean(rough.map((v, i) => (v ** 4 + lost[i]) ** 0.25)) };
  };
})();
/** One's own arm, then a neighbour, someone at the far end of a field, and a figure that is a few points high: metres of plate for each point of the screen. */
const POINTS = [0.0002, 0.001, 0.004, 0.015, 0.06] as const;

describe("the matter of armor", () => {
  it.each(ALL)("%s can be, near and far, open and covered", (_, made, sub) => {
    for (const point of POINTS) for (const open of [1, 0.4]) {
      const o = bench(made, sub, 0.0021, point, open); for (const list of [o.r, o.g, o.b, o.rough, o.metal, o.open, o.sun, o.lost]) expect(list.every(Number.isFinite)).toBe(true);
      for (const c of [o.r, o.g, o.b]) { expect(Math.min(...c)).toBeGreaterThan(0.002); expect(Math.max(...c)).toBeLessThanOrEqual(MOST + 1e-5); }
      expect(Math.min(...o.rough)).toBeGreaterThan(0.2); expect(Math.max(...o.rough)).toBeLessThan(0.97); expect(Math.min(...o.sun)).toBeGreaterThan(0.1); expect(Math.max(...o.sun)).toBeLessThanOrEqual(1); expect(Math.min(...o.lost)).toBeGreaterThanOrEqual(0);
      // No metal is all metal, or a cave without a lamp would leave nothing of it. Hide is none at all.
      expect(Math.max(...o.metal)).toBeLessThan(0.9); if (TRUE[MADE[made]][sub][2] === 0) expect(Math.max(...o.metal)).toBe(0); else expect(Math.min(...o.metal)).toBeGreaterThan(0.1);
    }
  });
  it.each(ALL)("%s keeps its colour as one walks away, and lets go of all that is too fine to be drawn", (_, made, sub) => {
    const seen = POINTS.map((point) => bench(made, sub, 0.0041, point)), first = seen[0], last = seen[seen.length - 1];
    for (const o of seen) for (const k of ["r", "g", "b"] as const) { expect(mean(o[k]) / mean(first[k])).toBeGreaterThan(0.88); expect(mean(o[k]) / mean(first[k])).toBeLessThan(1.12); }
    for (let i = 1; i < seen.length; i++) { expect(seen[i].steep).toBeLessThan(seen[i - 1].steep * 1.03 + 1e-6); expect(seen[i].dull).toBeGreaterThan(seen[i - 1].dull - 0.02); }
    expect(spread(last.tone) / mean(last.tone)).toBeLessThan(0.05); expect(last.steep).toBeLessThan(1e-3);
  });
  it("is worn where one can see it, and duller from afar where its relief is lost", () => {
    const [leather, iron, gold, diamond] = MADE.map((_, m) => ({ near: bench(m, PLATE, 0.0041, 0.001), far: bench(m, PLATE, 0.0041, 0.06) })), uneven = (o: { tone: Float32Array }): number => spread(o.tone) / mean(o.tone);
    for (const [o, tone, steep, dull] of [[leather, 0.2, 0.08, 0.02], [iron, 0.18, 0.05, 0.03], [gold, 0.07, 0.04, 0.02], [diamond, 0.2, 0.15, 0.1]] as const) { expect(uneven(o.near)).toBeGreaterThan(tone); expect(o.near.steep).toBeGreaterThan(steep); expect(o.far.dull - o.near.dull).toBeGreaterThan(dull); }
  });
  it("tells the four apart by hue or by brightness, from afar as well", () => {
    for (const point of [0.001, 0.06]) {
      const looks = MADE.map((_, m) => { const o = bench(m, PLATE, 0.0041, point), c = [mean(o.r), mean(o.g), mean(o.b)]; return { c, tone: mean(o.tone) }; });
      const [leather, iron, gold, diamond] = looks, warm = (l: { c: number[] }): number => l.c[0] / l.c[2];
      expect(warm(iron)).toBeGreaterThan(0.95); expect(warm(iron)).toBeLessThan(1.2); expect(warm(gold)).toBeGreaterThan(3); expect(warm(diamond)).toBeLessThan(0.62); expect(warm(leather)).toBeGreaterThan(3);
      expect(gold.tone / leather.tone).toBeGreaterThan(4); expect(iron.tone / leather.tone).toBeGreaterThan(3); for (const l of [iron, gold, diamond]) expect(l.tone).toBeGreaterThan(0.35);
    }
  });
  it("punches a border into gold that follows the edge and comes out even", () => {
    const step = STITCH / 16, o = bench(MADE.indexOf("gold"), PLATE, step, 0.0002), at = (x: number, y: number): number => o.sun[Math.round(y / step) * WIDE + x], row = (y: number): number[] => Array.from({ length: WIDE }, (_, x) => at(x, y));
    expect(Math.min(...row(0.0107))).toBeLessThan(0.9); expect(Math.min(...row(0.0169))).toBeLessThan(0.9); expect(Math.min(...row(0.006))).toBeGreaterThan(0.99); expect(Math.min(...row(0.0225))).toBeGreaterThan(0.99);
    // Beads half a stitch apart, so on every ring the last one meets the first.
    const beads = row(0.0138); expect(Math.max(...beads) - Math.min(...beads)).toBeGreaterThan(0.1); for (let x = 0; x + 8 < WIDE; x++) expect(beads[x + 8]).toBeCloseTo(beads[x], 3);
    expect(Math.min(...bench(MADE.indexOf("iron"), PLATE, step, 0.0002).sun)).toBe(1);
  });
});

describe("what a corner of the armor says", () => {
  it("knows how far it is from the edge of its sheet, and every ring closes on a whole number of stitches", async () => {
    const m = await modelFor("player", 5), s = forgeSuit(5, figureOf(m), false, ownFigureOf(m)); expect(s.lay.length).toBe(s.corners * 4); expect(s.lay.every(Number.isFinite)).toBe(true);
    let border = 0, rolled = 0, seams = 0; const first = new Map<string, number>();
    for (let i = 0; i < s.corners; i++) {
      const sub = s.kind[i * 4 + 1], [along, edge, axis, seed] = s.lay.slice(i * 4, i * 4 + 4); if (sub === PLATE) { expect(edge).toBeGreaterThanOrEqual(0); if (edge === 0) border++; } else if (sub === TRIM && edge < 0) rolled++; expect(edge).toBeGreaterThan(-0.03);
      expect([0, 1, 2]).toContain(axis); expect(seed).toBeGreaterThanOrEqual(0); expect(seed).toBeLessThan(1);
      const key = [sub, seed, edge.toFixed(6), ...s.spot.slice(i * 3, i * 3 + 3), ...s.look.slice(i * 3, i * 3 + 3)].join(), was = first.get(key); if (was === undefined || sub === STUD) { first.set(key, along); continue; }
      if (Math.abs(along - was) < 1e-6) continue; const turns = Math.abs(along - was) / STITCH / 2; expect(Math.abs(turns - Math.round(turns))).toBeLessThan(1e-3); seams++;
    }
    expect(border).toBeGreaterThan(300); expect(rolled).toBeGreaterThan(300); expect(seams).toBeGreaterThan(100);
  });
  it("turns every triangle the way its corners look: what is seen from behind is drawn as the dark inside", async () => {
    for (const phone of [false, true]) {
      const m = await modelFor("player", 5, phone), s = forgeSuit(5, figureOf(m), phone, ownFigureOf(m)), at = (i: number, from: readonly number[]): V3 => [from[i * 3], from[i * 3 + 1], from[i * 3 + 2]];
      for (const [name, list] of [["near", s.near], ["far", s.far], ["mine", s.mine]] as const) {
        const wrong: Record<number, number> = {}; let all = 0;
        for (let t = 0; t < list.length; t += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => at(list[t + k], s.spot)), u = b.map((v, k) => v - a[k]), v = c.map((w, k) => w - a[k]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], size = Math.hypot(...n); if (size < 1e-9) continue;
          const look = [0, 1, 2].map((k) => [0, 1, 2].reduce((sum, j) => sum + s.look[list[t + j] * 3 + k], 0)); all++; if (n.reduce((sum, w, k) => sum + w * look[k], 0) < 0) { const sub = s.kind[list[t] * 4 + 1]; wrong[sub] = (wrong[sub] ?? 0) + 1; }
        }
        expect({ name, phone, wrong: Object.values(wrong).reduce((x, y) => x + y, 0) / Math.max(all, 1) < 0.004 ? {} : wrong, all }).toEqual({ name, phone, wrong: {}, all });
      }
    }
  });
  it("arrives at the pixels whole", async () => {
    const m = await modelFor("player", 5), s = forgeSuit(5, figureOf(m), false, ownFigureOf(m)), mesh = await suitMesh(m, false), st = new Stages(mail(), corner), n = s.corners, worn = ["iron_helmet", "gold_chestplate", "diamond_leggings", "leather_boots"];
    const made = ["helmet", "chestplate", "leggings", "boots"].map((_, k) => MADE.indexOf(worn[k].split("_")[0] as (typeof MADE)[number]));
    palette.data.fill(0); palette.data[2] = made.reduce((c, v, k) => c + (v + 1) * 5 ** k, 0); for (let b = 0; b < m.bones.length * 2; b++) for (let k = 0; k < 3; k++) palette.data[(HEADER + b * 3 + k) * 4 + k] = 1;
    palette.data[3 * 4 + 2] = m.bones.length; const whole: Record<string, number> = { normal: 127, bones: 255, pull: 255 };
    const o = st.vertex.run(Object.fromEntries(st.vertex.inputs.map(({ name, size }) => { const a = mesh.attributes[name], out = new Float32Array(n * size); if (a) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.array[i * a.itemSize + k] / (whole[name] ?? 1); return [name, out]; })), n);
    for (let i = 0; i < n; i++) {
      const piece = s.kind[i * 4], sub = s.kind[i * 4 + 1], [along, edge, axis] = s.lay.slice(i * 4, i * 4 + 3), row = made[piece], [color, rough, metal] = TRUE[MADE[row]][sub];
      expect(o.vMailMatter[i * 4 + 1]).toBeCloseTo(row * 12 + axis * 4 + sub, 3); expect(o.vMailMatter[i * 4]).toBeCloseTo(metal, 5); expect(o.vMailPaint[i * 4]).toBeCloseTo(color[0], 5); expect(o.vMailPaint[i * 4 + 3]).toBeCloseTo(rough, 5);
      expect(o.vMailMatter[i * 4 + 2]).toBeCloseTo(s.kind[i * 4 + 2], 2); expect(o.vMailMatter[i * 4 + 3]).toBeCloseTo(edge, 6); expect(o.vMailRest[i * 4 + 3]).toBeCloseTo(along, 5); expect(o.vActorNormal[i * 4 + 3]).toBeLessThan(1); expect(o.vActorNormal[i * 4 + 3]).toBeGreaterThanOrEqual(0);
    }
    expect(wornCode(worn as never)).toBe(palette.data[2]);
  });
});

/** The runner of the shaders takes no smoothstep that falls. On a card such a one is the same as one minus the rising one. */
function rising(text: string): string {
  for (const m of [...text.matchAll(/smoothstep\( (-?[\d.]+), (-?[\d.]+), /g)].reverse()) if (Number(m[1]) > Number(m[2])) {
    const from = m.index + m[0].length; let to = from; for (let open = 1; open; to++) open += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0;
    text = `${text.slice(0, m.index)}( 1.0 - smoothstep( ${m[2]}, ${m[1]}, ${text.slice(from, to)} )${text.slice(to)}`;
  }
  return text;
}
/** Runs the pixels of the whole material on a flat plate before the eye. What is not given is 0. */
const plate = (() => {
  const st = new Stages(mail(), corner, undefined, ["realRough", "realMetal", "realNormal", "realFace", "realRelief", "realThin"]); (st.pixel as { text: string }).text = rising(st.pixel.text); const side = st.pixel.inputs.find((s) => s.whole)!.name;
  return (made: number, sub: number, { world = [0, 0, 0] as V3, front = true, mine = true } = {}) => {
    const [color, rough, metal] = TRUE[MADE[made]][sub], all: Record<string, ArrayLike<number>> = { v_positionWorld: world, v_positionView: [0.05, -0.1, -0.9], vActorNormal: [0, 0, front ? 1 : -1, 0.375], vActorLight: [1, 0, 0, 0], vPersonState: [0, mine ? 0 : 1, 0, 0], vMailPaint: [...color, rough], vMailRest: grid(0.0011, (x, y) => [0.1 + x, 1.1 + y, 0.13, x]), vMailMatter: grid(0.0011, (_, y) => [metal, made * 12 + 4 + sub, 1, sub === TRIM ? -0.004 : y]) };
    const o = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size, whole }) => { const v = name === side ? [front ? 1 : 0] : (all[name] ?? [0]); const a = new (whole ? Uint32Array : Float32Array)(COUNT * size); for (let i = 0; i < a.length; i++) a[i] = v[i % v.length]; return [name, a]; })), COUNT);
    return { color: pick(o.color, 4, 1), rough: o.realRough.slice(0, COUNT), metal: o.realMetal.slice(0, COUNT), normal: o.realNormal.slice(0, COUNT * 3), face: o.realFace.slice(0, COUNT * 3), relief: o.realRelief.slice(0, COUNT), thin: o.realThin.slice(0, COUNT) };
  };
})();

describe("the whole material", () => {
  it.each(ALL)("%s is the same wherever its owner stands, and lets no light through", (_, made, sub) => {
    const a = plate(made, sub, { world: [0.3, 1.2, -0.4] }), b = plate(made, sub, { world: [17.63, 40.31, -205.77] }); expect(a).toEqual(b); for (const list of Object.values(a)) expect(list.every(Number.isFinite)).toBe(true); expect(Math.max(...a.thin)).toBe(0);
    if (sub !== STUD) expect(spread(a.color) / mean(a.color)).toBeGreaterThan(0.02);
  });
  it("is plain and dark inside, where no sun is and nobody polishes", () => {
    for (let m = 0; m < MADE.length; m++) { const out = plate(m, PLATE), back = plate(m, PLATE, { front: false }); expect(mean(back.color)).toBeLessThan(0.5 * mean(out.color)); expect(Math.max(...back.metal)).toBe(0); expect(Math.min(...back.rough)).toBeGreaterThan(0.84); expect(mean(back.normal.filter((_, i) => i % 3 === 2))).toBeGreaterThan(0.9); }
  });
});

describe.each([["WebGPU", false], ["WebGL2", true]] as const)("the shader of armor on %s", (_, webgl) => {
  const text = shaderText(mail(), webgl, corner);
  it("reads nothing that nobody has set", () => { expect(readUnset(text.fragment)).toEqual([]); expect(readUnset(text.vertex)).toEqual([]); });
  it("leaves room for light and air", () => { const all = webgl ? text.vertex.match(/^\s*(?:flat |smooth )?out /gm)! : text.vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!; expect(all.length).toBeLessThanOrEqual(12); });
});
