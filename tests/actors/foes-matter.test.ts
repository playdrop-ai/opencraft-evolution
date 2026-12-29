/** What the two common dead are made of in the Real look: the pixels of their whole materials, run on the processor, and the text of their shaders on both kinds of graphics card. */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { describe, expect, it } from "vitest";
import { actorMaterial } from "../../src/actors/draw/materials";
import { PosePalette } from "../../src/actors/draw/palette";
import { PEOPLE, type BodyId } from "../../src/actors/people/cast";
import { FoeLook, type FoeKind } from "../../src/actors/people/foes";
import { blankPictures, skinNodes, type SkinPictures } from "../../src/actors/people/surface";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { meanOf } from "../../src/render/styles/real/ground/maps";
import { objectMaterial } from "../../src/render/styles/real/objects";
import type { N } from "../../src/render/types";
import { shaderText } from "../render/shader-text";
import { readUnset } from "../render/shader-unset";
import { Stages, type Numbers } from "../render/stage-run";

type V3 = readonly [number, number, number];
const nodes = new FrameUniforms().nodes, palette = new PosePalette(), real = { objectMaterial: (o: never) => objectMaterial(o, nodes as never) } as never, COUNT = 256;
const corner = new THREE.BufferGeometry();
for (const [name, size, whole] of [["position", 3, false], ["normal", 4, true], ["uv", 2, true], ["color", 4, true], ["bones", 4, true], ["pull", 4, true], ["aBase", 1, false]] as const) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));
function pictures(paint: V3, dull: number): SkinPictures {
  const one = (...v: number[]): N => { const t = new THREE.DataTexture(Uint8Array.from(v, (x) => Math.round(x * 255)), 1, 1); t.needsUpdate = true; return (TSL as unknown as Record<string, N>).texture(t); };
  return { ...blankPictures("real"), paint: one(...paint, 1), surface: one(128 / 255, 128 / 255, dull, 1) };
}
const skin = (foe: FoeLook | null, paint: V3 = [0.3, 0.36, 0.24], dull = 0.7): THREE.MeshStandardNodeMaterial => { const m = actorMaterial(real, skinNodes("real", palette, nodes, pictures(paint, dull), null, foe)) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; return m; };
/** The runner of the shaders takes no smoothstep that falls. On a card such a one is the same as one minus the rising one. */
function rising(text: string): string {
  for (const m of [...text.matchAll(/smoothstep\( (-?[\d.]+), (-?[\d.]+), /g)].reverse()) if (Number(m[1]) > Number(m[2])) { const from = m.index + m[0].length; let to = from; for (let open = 1; open; to++) open += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0; text = `${text.slice(0, m.index)}( 1.0 - smoothstep( ${m[2]}, ${m[1]}, ${text.slice(from, to)} )${text.slice(to)}`; }
  return text;
}
interface Seen { color: V3; light: number; rough: number; glow: number; /** How unevenly bright the patch is, and how unevenly green against its red: spread over mean. */ mottled: number; tinted: number }
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length;
/** The mean of a small patch of the body around a place at rest. `mark`: what the corner is. `hurt`: how fresh a blow is. */
function look(kind: FoeKind | null, paint: V3, dull: number, on = 1): (at: V3, more?: { mark?: number; hurt?: number; open?: number; size?: number }) => Seen {
  const foe = kind ? new FoeLook(kind) : null; if (foe) foe.on.value = on;
  const st = new Stages(skin(foe, paint, dull), corner, undefined, ["realRough", "realOpen"].slice(0, 1)); (st.pixel as { text: string }).text = rising(st.pixel.text);
  return (at, { mark = 0, hurt = 0, open = 1, size = 0.0004 } = {}) => {
    const given: Record<string, readonly number[] | Float32Array> = { v_positionWorld: [0, 0, 0], v_positionView: [0.05, -0.1, -0.9], vActorNormal: [0, 0, 1], vActorLight: [1, 0, 0, 0], vActorWas: [0, 0, 0], vPersonState: [hurt, 1, 0, 0], vPersonUv: [0.5, 0.5, 0, mark], vPersonTone: [1, 1, 1, Math.sqrt(open)], vPersonRest: Float32Array.from({ length: COUNT * 4 }, (_, i) => { const n = i >> 2, k = i & 3; return k === 3 ? 1 : at[k] + (k === 0 ? (n % 16) - 7.5 : k === 1 ? (n >> 4) - 7.5 : 0) * size; }) };
    const o = st.pixel.run(Object.fromEntries(st.pixel.inputs.map(({ name, size: s, whole }) => { const v = given[name], a = new (whole ? Uint32Array : Float32Array)(COUNT * s); for (let i = 0; i < a.length; i++) a[i] = v ? v[i % v.length] : whole ? 1 : 0; return [name, a as Numbers]; })), COUNT);
    const c = o.color.slice(0, COUNT * 4), of = (k: number): number => mean(c.filter((_, i) => i % 4 === k)), color: V3 = [of(0), of(1), of(2)]; expect(c.every(Number.isFinite)).toBe(true);
    const spread = (of: (r: number, g: number, b: number) => number): number => { const v = Array.from({ length: COUNT }, (_, i) => of(c[i * 4], c[i * 4 + 1], c[i * 4 + 2])), m = mean(v); return Math.sqrt(mean(v.map((x) => (x - m) ** 2))) / m; };
    return { color, light: color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722, rough: mean(o.realRough.slice(0, COUNT)), glow: 0, mottled: spread((r, g, b) => r * 0.2126 + g * 0.7152 + b * 0.0722), tinted: spread((r, g) => g / r) };
  };
}
/** What the bakery paints there: skin, darker the nearer it is to an eye (`rot` in `tools/people/cook/dress.mjs`). */
const baked = (c: V3, at: V3): V3 => { const t = Math.min(1, Math.max(0, (Math.hypot(at[0] - 0.034, (at[1] - 1.62) * 1.1, (at[2] - 0.11) * 0.7) - 0.02) / 0.055)), k = 1 - 0.66 * (1 - t * t * (3 - 2 * t)); return [c[0] * k, c[1] * k, c[2] * k]; };
const EYE: V3 = [0.034, 1.62, 0.112], CHEEK: V3 = [0.05, 1.592, 0.1], CHEST: V3 = [0.05, 1.25, 0.12], SKIN: V3 = [0.24, 0.29, 0.19], SHIRT: V3 = [0.2, 0.18, 0.13], MOSS: V3 = [0.09, 0.12, 0.04];

describe("the zombie", () => {
  const skinned = look("zombie", SKIN, 0.7), eye = look("zombie", [0.48, 0.47, 0.39], 0.22), cloth = look("zombie", SHIRT, 0.9);
  it("has pale wet eyes that stand out of dark sockets, with a pupil in the middle", () => {
    // Nothing marks the eye but how smooth the picture says it is. Skin at the same place stays skin.
    const pupil = eye(EYE, { size: 0.00006 }), white = eye([0.0265, 1.62, 0.109], { size: 0.00006 }), LID: V3 = [0.034, 1.632, 0.112], socket = look("zombie", baked(SKIN, LID), 0.7)(LID), cheek = look("zombie", baked(SKIN, CHEEK), 0.7)(CHEEK);
    // As it was, the whole face lay in the dark of the eyes.
    const flat = look(null, baked(SKIN, CHEEK), 0.7)(CHEEK); expect(cheek.light / flat.light).toBeGreaterThan(1.8);
    expect(white.light).toBeGreaterThan(0.3); expect(white.light).toBeLessThan(0.7); expect(white.light / socket.light).toBeGreaterThan(3); expect(pupil.light).toBeLessThan(0.05); expect(cheek.light / socket.light).toBeGreaterThan(1.8);
    expect(white.rough).toBeLessThan(0.35); expect(cheek.rough).toBeGreaterThan(0.5); expect(skinned(EYE).rough).toBeGreaterThan(0.5); expect(look("zombie", [0.12, 0.09, 0.06], 0.45)([0.01, 1.55, 0.1]).light, "the mouth is no eye").toBeLessThan(0.2);
    // Not red, not lit from inside: no channel is more than what a pale thing throws back.
    expect(white.color[0] / white.color[1]).toBeLessThan(1.15); expect(Math.max(...white.color)).toBeLessThan(0.75);
  });
  it("is paler in the face than its shirt, which was as bright before", () => {
    const face = skinned(CHEEK), shirt = cloth(CHEST), before = [look(null, SKIN, 0.7)(CHEEK), look(null, SHIRT, 0.9)(CHEST)]; expect(face.light / shirt.light).toBeGreaterThan(2.2); expect(before[0].light / before[1].light).toBeLessThan(2);
    expect(face.color[1]).toBeGreaterThan(face.color[0] * 0.98); expect(shirt.color[0]).toBeGreaterThan(shirt.color[2] * 1.15);
  });
  it("wears cloth only where there is cloth: moss on its skin is no weave", () => {
    expect(cloth(CHEST).rough).toBeGreaterThan(0.93); expect(look("zombie", MOSS, 0.95)(CHEEK).rough).toBeLessThan(0.85); expect(look("zombie", SKIN, 0.79)(CHEEK).rough).toBeLessThan(0.75);
    // Where moss runs out into skin the picture is as dull as cloth. Where water ran down it cloth is greenish, and still redder than any skin.
    expect(look("zombie", [0.13, 0.165, 0.09], 0.88)(CHEEK).rough).toBeLessThan(0.85); expect(look("zombie", [0.1, 0.107, 0.06], 0.9)(CHEST).rough).toBeGreaterThan(0.93);
    expect(cloth([0.05, 0.99, 0.1]).light).toBeLessThan(cloth([0.05, 1.2, 0.1]).light * 0.85); expect(cloth([0.1, 1.46, 0]).light).toBeGreaterThan(cloth([0.05, 1.2, 0.1]).light * 1.2);
  });
  it("has mottled dry skin, not pewter: uneven in brightness and in hue over the width of a hand, dull, and earthy where it is deep", () => {
    const plain = look(null, SKIN, 0.7); for (const at of [[0.6, 1.37, 0], [0.45, 1.36, 0.03], [0.05, 1.4, 0.12]] as const) {
      const s = skinned(at, { size: 0.008 }), was = plain(at, { size: 0.008 }), most = Math.max(...s.color), least = Math.min(...s.color);
      expect(s.mottled).toBeGreaterThan(0.08); expect(s.mottled).toBeLessThan(0.35); expect(s.mottled).toBeGreaterThan(was.mottled * 2); expect(s.tinted).toBeGreaterThan(0.03); expect(s.rough).toBeGreaterThan(0.64); expect(s.rough).toBeLessThan(0.75);
      // A colour of its own, where metal has none.
      expect((most - least) / most).toBeGreaterThan(0.2);
    }
    const deep = skinned([0.6, 1.37, 0], { open: 0.3, size: 0.008 }), flat = skinned([0.6, 1.37, 0], { size: 0.008 }); expect(deep.light).toBeLessThan(flat.light * 0.8); expect(deep.color[0] / deep.color[2]).toBeGreaterThan(flat.color[0] / flat.color[2] * 1.15);
  });
  it("has nails of dark horn", () => { const back = skinned([0.83, 1.37, 0]), nail = skinned([0.83, 1.37, 0], { mark: 1 }); expect(nail.light).toBeLessThan(back.light * 0.75); expect(nail.rough).toBeLessThan(back.rough - 0.1); });
});

describe("the skeleton", () => {
  const BONE: V3 = [0.55, 0.47, 0.33], bone = look("skeleton", BONE, 0.8);
  it("looks out of black sockets in dry pale bone, and is nowhere cloth", () => {
    const socket = bone([0.03, 1.617, 0.06], { open: 0.3 }), brow = bone([0.03, 1.66, 0.08]); expect(brow.light).toBeGreaterThan(0.3); expect(brow.light / socket.light).toBeGreaterThan(8); expect(socket.rough).toBeGreaterThan(0.85); expect(brow.rough).toBeGreaterThan(0.5); expect(brow.rough).toBeLessThan(0.75);
    expect(look(null, BONE, 0.8)([0.03, 1.66, 0.08]).rough).toBeGreaterThan(0.9);
  });
  it("keeps earth in its hollows and polish on its teeth", () => { expect(bone([0, 1.2, 0.05], { open: 0.2 }).light).toBeLessThan(bone([0, 1.2, 0.05]).light * 0.7); expect(look("skeleton", BONE, 0.38)([0.01, 1.55, 0.08]).rough).toBeLessThan(0.45); });
});

describe("a blow", () => {
  it.each(["zombie", "skeleton"] as const)("knocks a short warm flicker out of the %s and never paints it red", (kind) => {
    const at = look(kind, SKIN, 0.7), calm = at(CHEST), fresh = at(CHEST, { hurt: 1 }), later = at(CHEST, { hurt: 0.4 }), old = look(null, SKIN, 0.7)(CHEST, { hurt: 1 }), red = (s: Seen): number => s.color[0] / Math.max(1e-4, (s.color[1] + s.color[2]) / 2);
    expect(fresh.light / calm.light).toBeGreaterThan(1.15); expect(red(fresh)).toBeLessThan(1.6); expect(red(old)).toBeGreaterThan(2); expect(later.light / calm.light).toBeLessThan(1.12);
  });
});

/**
 * Far off a figure is a few patches of one tone each: skin, upper cloth, trousers. This holds the mean of each against the mean of the ground in the same light. What air, shadow and
 * the slope of the light add is not in it.
 */
describe("a figure far off", () => {
  const GROUNDS = ["grass", "dirt", "forest_floor", "sand", "stone", "dark_stone", "snow"] as const, PLACES: Record<"skin" | "top" | "legs", readonly [V3, number]> = { skin: [[0.6, 1.37, 0], 0.7], top: [CHEST, 0.9], legs: [[0.1, 0.6, 0.08], 0.9] };
  const linear = (hex: string): V3 => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
  /** Lightness and the two hues as an eye tells them apart (CIE Lab, D65). */
  const lab = ([r, g, b]: V3): V3 => { const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116), x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089); return [116 * y - 16, 500 * (x - y), 200 * (y - z)]; };
  const apart = (a: V3, b: V3): number => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
  const parts = (body: BodyId, foe: FoeKind | null): [string, V3][] => (["skin", "top", "legs"] as const).flatMap((part) => { const hex = PEOPLE[body][part], [at, dull] = PLACES[part]; return hex ? [[part, look(foe, linear(hex), dull)(at, { size: 0.02 }).color] as [string, V3]] : []; });
  it.each([["player", null], ["second", null], ["zombie", "zombie"]] as const)("the %s stands out from every ground by a part that is lighter or darker, and by one of another colour", (body, foe) => {
    const seen = parts(body, foe); expect(seen.length).toBe(3);
    for (const g of GROUNDS) { const ground = meanOf(g); expect(Math.max(...seen.map(([, c]) => Math.abs(lab(c)[0] - lab(ground)[0]))), `${g}, lightness`).toBeGreaterThan(12); expect(Math.max(...seen.map(([, c]) => apart(c, ground))), `${g}, colour`).toBeGreaterThan(18); }
  });
  it("the skin of the zombie is lost neither in grass nor in earth, and is not the skin of a player", () => {
    const [[, skin]] = parts("zombie", "zombie"); for (const g of ["grass", "dirt", "forest_floor"] as const) expect(lab(skin)[0] - lab(meanOf(g))[0], g).toBeGreaterThan(10);
    for (const body of ["player", "second"] as const) expect(apart(skin, parts(body, null)[0][1]), body).toBeGreaterThan(22);
  });
});

it("a body that stands in for one of them until it has arrived is drawn as before", () => {
  const before = look(null, SKIN, 0.7)(CHEEK), stand = look("zombie", SKIN, 0.7, 0)(CHEEK); before.color.forEach((v, i) => expect(stand.color[i]).toBeCloseTo(v, 4)); expect(stand.rough).toBeCloseTo(before.rough, 4);
});

describe.each([["WebGPU", false], ["WebGL2", true]] as const)("their shaders on %s", (_, webgl) => {
  it.each(["zombie", "skeleton"] as const)("of the %s read nothing that nobody has set, and leave room for light and air", (kind) => {
    const text = shaderText(skin(new FoeLook(kind)), webgl, corner), other = shaderText(skin(null), webgl, corner); expect(readUnset(text.fragment)).toEqual([]); expect(readUnset(text.vertex)).toEqual([]);
    const passed = (t: typeof text): number => (webgl ? t.vertex.match(/^\s*(?:flat |smooth )?out /gm)! : t.vertex.split("struct VaryingsStruct")[1].split("}")[0].match(/@location/g)!).length, drawn = (t: typeof text): number => (webgl ? t.fragment.match(/^uniform .*sampler/gm) : t.fragment.match(/var \w+ : texture_/g))?.length ?? 0;
    expect(passed(text)).toBeLessThanOrEqual(12); expect(passed(text)).toBe(passed(other)); expect(drawn(text)).toBe(drawn(other));
  });
});
