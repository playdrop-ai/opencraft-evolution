/** What the things in one's own hand and the hand itself are made of, in the Real look. The shaders run here as three writes them, over small sheets of matter laid out as the screen would show them. */
import { describe, expect, it } from "vitest";
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { grain } from "../../src/actors/draw/grain";
import { brushed, wear } from "../../src/actors/draw/wear";
import { itemModel } from "../../src/actors/items";
import { makeMesh } from "../../src/actors/mesh/make";
import { MEAN, THIN, flesh, skinlike } from "../../src/actors/people/flesh";
import { SUBSTANCES } from "../../src/actors/sculpt/model";
import type { N } from "../../src/render/types";
import { Stages, type Numbers } from "../render/stage-run";

const { attribute, float, Fn, mix, uniform, varying, vec2, vec3, vec4 } = TSL as unknown as Record<string, N>;
type V3 = readonly [number, number, number];
const linear = (hex: string): V3 => [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }) as unknown as V3;
const mean = (a: ArrayLike<number>): number => Array.from(a).reduce((s, v) => s + v, 0) / a.length, spread = (a: ArrayLike<number>): number => { const m = mean(a); return Math.sqrt(mean(Array.from(a, (v) => (v - m) ** 2))); };

/** A shader over points that are handed to it by name. */
function sheet(inputs: Record<string, number>, make: (of: Record<string, N>) => N) {
  const g = new THREE.BufferGeometry(), all = { position: 3, ...inputs }; for (const [name, size] of Object.entries(all)) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true }), type = ["", "float", "vec2", "vec3", "vec4"]; m.colorNode = make(Object.fromEntries(Object.entries(inputs).map(([name, size]) => [name, varying(attribute(name, type[size]), `t_${name}`)]))) as never;
  const st = new Stages(m, g);
  return (given: Record<string, Numbers>, n: number): Float32Array => st.pixel.run(Object.fromEntries(st.pixel.inputs.map((s) => [s.name, given[s.name.replace(/^t_/, "")] ?? new (s.whole ? Uint32Array : Float32Array)(n * s.size)])), n).color.slice(0, n * 4);
}
const either = (what: N, a: N, b: N): N => Fn(() => { const one = a.toVar(), two = b.toVar(); return mix(one, two, what); })() as N;
/** A square of `side` points of the screen, each `pitch` metres of the thing wide: `u` goes to the right and `v` down. */
function square(from: V3, u: V3, v: V3, pitch: number, side = 64): { n: number; side: number; at: Float32Array; dx: Float32Array; dy: Float32Array } {
  const n = side * side, at = new Float32Array(n * 3), dx = new Float32Array(n * 3), dy = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) { at[i * 3 + k] = from[k] + (u[k] * (i % side) + v[k] * Math.floor(i / side)) * pitch; dx[i * 3 + k] = u[k] * pitch; dy[i * 3 + k] = v[k] * pitch; }
  return { n, side, at, dx, dy };
}
const all = (n: number, ...v: number[]): Float32Array => Float32Array.from({ length: n * v.length }, (_, i) => v[i % v.length]), channel = (a: Float32Array, k: number): Float32Array => a.filter((_, i) => i % 4 === k);
/** How alike points are that lie so many steps apart: 1 the same, 0 nothing to do with each other. */
const alike = (a: Float32Array, side: number, x: number, y: number): number => { const m = mean(a), s = spread(a) ** 2; let sum = 0, n = 0; for (let j = 0; j < side - y; j++) for (let i = 0; i < side - x; i++) { sum += (a[j * side + i] - m) * (a[(j + y) * side + i + x] - m); n++; } return sum / n / s; };
/** A point of the picture at 1080 lines on what the fist holds, in metres of the thing. */
const NEAR = 0.00065, FAR = 0.009;

describe("the noise that knows its slope", () => {
  const ask = sheet({ at: 3 }, ({ at }) => grain(at)), n = 4096, at = Float32Array.from({ length: n * 3 }, (_, i) => Math.sin(i * 12.9898) * 43758.5453 % 40), base = ask({ at }, n);
  it("is even about 0 and stays within its bounds, on both sides of 0", () => {
    const v = channel(base, 0); expect(Math.abs(mean(v))).toBeLessThan(0.02); expect(spread(v)).toBeGreaterThan(0.24); expect(spread(v)).toBeLessThan(0.4); expect(Math.max(...v.map(Math.abs))).toBeLessThan(1.3);
    for (const side of [1, -1]) expect(spread(v.filter((_, i) => at[i * 3] * side > 0))).toBeGreaterThan(0.24);
  });
  it("rises as it says", () => {
    const E = 0.004; for (let k = 0; k < 3; k++) { const up = channel(ask({ at: at.map((v, i) => (i % 3 === k ? v + E : v)) }, n), 0), down = channel(ask({ at: at.map((v, i) => (i % 3 === k ? v - E : v)) }, n), 0), off = up.map((v, i) => (v - down[i]) / (2 * E) - base[i * 4 + 1 + k]); expect(spread(off)).toBeLessThan(0.01); }
  });
  it("tells the skin how dark its net is on the whole", () => { expect(Math.abs(mean(channel(base, 0).map((v) => 1 / (1 + THIN * v * v))) - MEAN)).toBeLessThan(0.02); });
});

const ask = (() => {
  const what = uniform(0), run = sheet({ at: 3, dx: 3, dy: 3, bow: 1, kind: 3, paint: 3, matter: 3 }, (h) => {
    const w = wear({ at: h.at, dx: h.dx, dy: h.dy, bow: h.bow, iron: h.kind.x, timber: h.kind.y, leather: h.kind.z, color: h.paint, rough: h.matter.x, metal: h.matter.y, open: h.matter.z });
    // Both are worked out before one is chosen: what is first asked for inside a choice is there for that choice only.
    return either(what, vec4(w.color, w.rough), vec4(w.slope, w.metal, 1));
  });
  return (s: ReturnType<typeof square>, kind: "iron" | "wood" | "leather" | "fur", paint: V3, open = 1, bow = 0) => {
    const { n } = s, given = { at: s.at, dx: s.dx, dy: s.dy, bow: all(n, bow), kind: all(n, +(kind === "iron"), +(kind === "wood"), +(kind === "leather")), paint: all(n, ...paint), matter: all(n, kind === "iron" ? 0.38 : kind === "wood" ? 0.76 : 0.66, kind === "iron" ? 0.85 : 0, open) };
    what.value = 0; const a = run(given, n); what.value = 1; const b = run(given, n);
    const [r, g, bl] = [0, 1, 2].map((k) => channel(a, k)); return { r, g, b: bl, light: r.map((v, i) => 0.3 * v + 0.55 * g[i] + 0.15 * bl[i]), rough: channel(a, 3), right: channel(b, 0).map((v) => v / s.dx[Math.abs(s.dx[2]) > 0 ? 2 : 0]), under: channel(b, 1), metal: channel(b, 2) };
  };
})();
const IRON = linear("#b9bcc2"), HONED = linear("#ececec"), GOLD = linear("#f0c332"), ASH = linear("#9a6a37"), HIDE = linear("#6a3f2b");
/** Places on tools, as they are laid out in `items/tools.ts`: the flat of a blade, the arm of a pick, a haft, and the leather on it. */
const BLADE = (p = NEAR) => square([0.0068, 0.25, -0.02], [0, 0, 1], [0, 1, 0], p), ARM = (p = NEAR) => square([0.018, 0.48, 0.1], [0, -0.342, 0.94], [0, -0.94, -0.342], p), HAFT = (p = NEAR) => square([-0.0125, 0.16, 0.0152], [1, 0, 0], [0, 1, 0], p, 40), WRAP = (p = NEAR) => square([-0.0125, 0.0, 0.0145], [1, 0, 0], [0, 1, 0], p, 40);

describe("steel", () => {
  it("is brushed along the blade, and outward along the arm of a pick", () => {
    const blade = ask(BLADE(), "iron", HONED), arm = ask(ARM(), "iron", linear("#dcdee1"));
    expect(alike(blade.light, 64, 0, 12)).toBeGreaterThan(alike(blade.light, 64, 6, 0) + 0.25); expect(alike(arm.light, 64, 12, 0)).toBeGreaterThan(alike(arm.light, 64, 0, 6) + 0.25);
    // And so it leans across the brush, which draws lights out, and hardly along it.
    expect(spread(blade.right)).toBeGreaterThan(0.02); expect(spread(blade.right)).toBeLessThan(0.12); expect(spread(blade.under) / NEAR).toBeLessThan(0.4 * spread(blade.right));
  });
  /** The darkest and the lightest twentieth of a sheet, and the longest step from one patch of four points by four to the next, as a share of the mean. A border shows in that, a scratch does not. */
  const tones = (s: ReturnType<typeof ask>, side = 64): { dark: number; light: number; step: number } => {
    const m = mean(s.light), order = [...s.light].sort((x, y) => x - y), at = (t: number): number => order[Math.floor(t * (order.length - 1))] / m, wide = side >> 2, patch = new Float32Array(wide * wide); let step = 0;
    for (let i = 0; i < side * side; i++) { const x = (i % side) >> 2, y = Math.floor(i / side) >> 2; if (x < wide && y < wide) patch[y * wide + x] += s.light[i] / 16 / m; }
    for (let i = 0; i < patch.length; i++) { if ((i + 1) % wide) step = Math.max(step, Math.abs(patch[i + 1] - patch[i])); if (i + wide < patch.length) step = Math.max(step, Math.abs(patch[i + wide] - patch[i])); }
    return { dark: at(0.05), light: at(0.95), step };
  };
  it("wears from the skin of the forge to bare iron without a border, all of it metal: black islands on white were the look of a cow", () => {
    for (const from of [ARM(), square([0.026, 0.46, -0.02], [0, 0, 1], [0, 1, 0], NEAR)]) {
      const s = ask(from, "iron", IRON), t = tones(s); expect(Math.min(...s.metal)).toBeGreaterThan(0.85); expect(t.light / t.dark).toBeGreaterThan(1.15); expect(t.light / t.dark).toBeLessThan(2.6); expect(t.step).toBeLessThan(0.3);
      // Oxide of iron throws back about a fifth of the light. Nothing that is darker belongs on an open side.
      expect(Math.min(...s.light) * 0.72).toBeGreaterThan(0.12);
    }
  });
  it("is darkest round the eye of a pick, where no stone gets at it, and lighter all the way out", () => {
    const at = (z: number): number => mean(ask(square([0.018, 0.5 - 1.52 * z * z, z], [0, -0.342, 0.94], [0, -0.94, -0.342], NEAR, 40), "iron", IRON).light), out = [0.02, 0.07, 0.12, 0.17].map(at);
    for (let i = 1; i < out.length; i++) expect(out[i], `${i}`).toBeGreaterThan(out[i - 1]); expect(out[3]).toBeGreaterThan(1.35 * out[0]);
  });
  it("is brighter along the knocked edges of a pick than on the flats between them, all the way out, as both are painted", () => {
    const at = (part: string, z: number): number => { const g = itemModel("iron_pickaxe").sculpt.groups.find((x) => x.name === part && x.looks?.includes("real"))!, y = 0.4845 - 1.52 * z * z, paint = typeof g.color === "string" ? g.color : g.color(0.018, y, z); return mean(ask(square([0.018, y, z], [0, -0.342, 0.94], [0, -0.94, -0.342], NEAR, 40), "iron", linear(paint)).light); };
    for (const z of [0.06, 0.1, 0.14, 0.18]) { expect(at("worn", z) / at("head", z), `${z}`).toBeGreaterThan(1.2); expect(at("worn", z) / at("head", z), `${z}`).toBeLessThan(2.8); }
  });
  it("is no black hole where its paint is dark, and keeps the hue of the brightest gold", () => {
    for (const paint of ["#4a4d54", "#8b8f97"]) { const s = ask(square([0.018, 0.2, 0.1], [0, 0, 1], [0, 1, 0], NEAR), "iron", linear(paint)); expect(Math.min(...s.light) * 0.72, paint).toBeGreaterThan(0.09); }
    const edge = linear("#fbe25c"), gold = ask(ARM(), "iron", edge); expect(mean(gold.r) / mean(gold.g)).toBeGreaterThan(0.95 * (edge[0] / edge[1])); expect(Math.max(...gold.r) * 0.72).toBeLessThan(0.81);
  });
  it("is brushed one way all round what is no arm and no guard", () => {
    // Walls of a bucket, posts of a lantern, the rim of a shield: the hair runs up all of them, so it is alike upward and not sideways.
    for (const [name, x, y, z] of [["bucket", 0.05, 0.05, 0.03], ["post", 0.0555, 0.1, 0.049], ["rim", 0.234, 0.09, 0.03]] as const) { const s = ask(square([x, y, z], [0, 0, 1], [0, 1, 0], NEAR, 32), "iron", HONED); expect(alike(s.light, 32, 0, 8), name).toBeGreaterThan(alike(s.light, 32, 4, 0) + 0.2); }
  });
  it("shows no islands of dirt or of scale in the hollow of a sword, as it is painted and as deep as it lies", () => {
    const m = makeMesh("item:iron_sword", "real", 0).solid, metal = SUBSTANCES.findIndex((x) => x.id === "metal"); let seen = 0, shut = 0;
    for (let i = 0; i < m.position.length / 3; i++) {
      const [x, y, z] = [0, 1, 2].map((k) => m.position[i * 3 + k]); if (m.finish[i * 4] !== metal || y < 0.16 || Math.abs(z) > 0.0153 || Math.abs(x) > 0.0072) continue;
      const open = m.finish[i * 4 + 2] / 255, paint = linear(`#${[0, 1, 2].map((k) => m.paint[i * 4 + k].toString(16).padStart(2, "0")).join("")}`); seen++; shut = Math.max(shut, 1 - open); if (seen % 9) continue;
      const s = ask(square([x, y, z - 0.004], [0, 0, 1], [0, 1, 0], NEAR, 14), "iron", paint, open), t = tones(s, 14); expect(t.light / t.dark, `${y}`).toBeLessThan(1.3); expect(mean(s.light) * 0.72, `${y}`).toBeGreaterThan(0.36); expect(Math.min(...s.metal), `${y}`).toBeGreaterThan(0.9);
    }
    // The hollow does lie deeper than the rest, which is where the dirt used to begin.
    expect(seen).toBeGreaterThan(150); expect(shut).toBeGreaterThan(0.12);
  });
  it("has a form in the noon sun: white in a band, and grey on both sides of it", () => {
    // Exposed light as `styles/real/film.ts` counts it, about 1 for a white card: the noon sun of 149 at the exposure of that hour, 0.0319, seen through GGX on one flat side, whose
    // brush draws the light out as it does in the game. At a dullness of 0.42 the blade was above 1 out to 26 degrees.
    const lean = sheet({ n: 3, way: 3, light: 3 }, ({ n, way, light }) => { const b = brushed(n.normalize(), vec2(1, 0), { across: way, down: vec3(0), det: float(1) }, float(1), light.normalize(), float(1)); return vec4(b.normal, b.lit); });
    for (const [name, from, paint] of [["blade", BLADE(), HONED], ["pick", ARM(), IRON]] as const) {
      const s = ask(from, "iron", paint), f0 = mean(s.light) * 0.72, a2 = mean(s.rough) ** 4;
      const sun = (off: number): number => { const to = (2 * off * Math.PI) / 180, [x, y, z, lit] = lean({ n: Float32Array.of(0, 0, 1), way: Float32Array.of(1, 0, 0), light: Float32Array.of(0, Math.sin(to), Math.cos(to)), v_positionView: Float32Array.of(0, 0, -1) }, 1), h = off * Math.PI / 180, c = (y * Math.sin(h) + z * Math.cos(h)) / Math.hypot(x, y, z); return 149 * 0.0319 * f0 * lit * a2 / (Math.PI * (c * c * (a2 - 1) + 1) ** 2) / (4 * z); }, all = [0, 20, 30, 40].map((off) => Number(sun(off).toFixed(3))), said = `${name} ${all}`;
      expect(all[0], said).toBeGreaterThan(0.4); expect(all[0], said).toBeLessThan(1.8); expect(all[1], said).toBeLessThan(1); expect(all[2], said).toBeLessThan(0.7); expect(all[3], said).toBeLessThan(0.36); expect(all[3], said).toBeGreaterThan(0.08);
      // It rolls: the light has a middle, and falls by more than two stops to where the side has turned away.
      expect(all[0] / all[3], said).toBeGreaterThan(3.5);
    }
  });
  it("has no scale where a stone has been, and none on gold", () => {
    const blade = ask(BLADE(), "iron", HONED); expect(Math.min(...blade.metal)).toBeGreaterThan(0.97); expect(Math.min(...blade.light)).toBeGreaterThan(0.88 * mean(blade.light)); const gold = ask(ARM(), "iron", GOLD); expect(Math.min(...gold.metal)).toBeGreaterThan(0.9);
    expect(mean(gold.r) / mean(gold.b)).toBeGreaterThan(0.8 * (GOLD[0] / GOLD[2])); expect(mean(gold.g) / mean(gold.r)).toBeCloseTo(GOLD[1] / GOLD[0], 1);
  });
  it("throws back what steel does and no more, and is never so sharp a mirror that the sun is a white spot in it", () => {
    for (const [at, paint] of [[BLADE(), HONED], [ARM(), IRON], [BLADE(), linear("#ffffff")]] as const) { const s = ask(at, "iron", paint); expect(Math.max(...s.light) * 0.72).toBeLessThanOrEqual(0.81); expect(Math.min(...s.rough)).toBeGreaterThan(0.45); expect(mean(s.rough)).toBeGreaterThan(0.53); }
    const f0 = mean(ask(BLADE(), "iron", HONED).light) * 0.72; expect(f0).toBeGreaterThan(0.48); expect(f0).toBeLessThan(0.64);
  });
  it("keeps dirt where parts meet", () => { const open = ask(BLADE(), "iron", HONED), corner = ask(BLADE(), "iron", HONED, 0.3); expect(mean(corner.light)).toBeLessThan(0.8 * mean(open.light)); expect(mean(corner.rough)).toBeGreaterThan(mean(open.rough) + 0.05); });
});

describe("ash and hide", () => {
  it("wood runs along the haft, has dark pores and no orange", () => {
    const s = ask(HAFT(), "wood", ASH); expect(alike(s.light, 40, 0, 8)).toBeGreaterThan(alike(s.light, 40, 4, 0) + 0.2); expect(spread(s.light) / mean(s.light)).toBeGreaterThan(0.1);
    expect(mean(s.b) / mean(s.r)).toBeGreaterThan(1.6 * (ASH[2] / ASH[0])); expect(mean(s.r)).toBeGreaterThan(mean(s.g)); expect(mean(s.g)).toBeGreaterThan(mean(s.b));
  });
  it("other woods keep their hue", () => { const dark = linear("#492418"), s = ask(HAFT(), "wood", dark); expect(mean(s.b) / mean(s.r)).toBeCloseTo(dark[2] / dark[0], 1); });
  it("the foot of a haft is dirty, and its rim worn to raw wood", () => {
    const foot = square([-0.01, -0.186, 0.019], [1, 0, 0], [0, 1, 0], NEAR, 24), flat = ask(foot, "wood", ASH, 1, 50), rim = ask(foot, "wood", ASH, 1, 400); expect(mean(rim.light)).toBeGreaterThan(1.2 * mean(flat.light));
  });
  it("leather has creases that are darker and duller than the skin between them, and keeps its brown", () => {
    const s = ask(WRAP(), "leather", HIDE), order = [...s.light.keys()].sort((a, b) => s.light[a] - s.light[b]), low = order.slice(0, 160), high = order.slice(-160), of = (list: number[]): number => mean(list.map((i) => s.rough[i]));
    expect(of(low)).toBeGreaterThan(of(high) + 0.04); expect(mean(s.light) / (0.3 * HIDE[0] + 0.55 * HIDE[1] + 0.15 * HIDE[2])).toBeGreaterThan(0.85); expect(mean(s.light) / (0.3 * HIDE[0] + 0.55 * HIDE[1] + 0.15 * HIDE[2])).toBeLessThan(1.3); expect(mean(s.r) / mean(s.b)).toBeGreaterThan(3);
  });
});

describe("all of it", () => {
  it("lets go of what is finer than the picture, so that nothing glitters in somebody else's hand", () => {
    for (const [at, kind, paint] of [[BLADE, "iron", HONED], [HAFT, "wood", ASH], [WRAP, "leather", HIDE]] as const) {
      const near = ask(at(), kind, paint), far = ask(at(FAR), kind, paint), rough = (a: Float32Array): number => spread(a.map((v, i) => (i % 2 ? v - a[i - 1] : 0))) / mean(a);
      expect(rough(far.light), kind).toBeLessThan(0.6 * rough(near.light)); expect(spread(far.under) / FAR, kind).toBeLessThan(0.02);
    }
  });
  it("steel does not glitter on the way there, and is as bright and as dull far off as near", () => {
    for (const [at, paint] of [[BLADE, HONED], [ARM, IRON]] as const) {
      const near = ask(at(), "iron", paint); for (const pitch of [0.0011, 0.0015, 0.0025, 0.004, FAR]) {
        const s = ask(at(pitch), "iron", paint), jump = spread(s.light.map((v, i) => (i % 2 ? v - s.light[i - 1] : 0))) / mean(s.light), said = `${paint === IRON ? "pick" : "blade"} ${pitch} ${jump.toFixed(3)}`;
        expect(jump, said).toBeLessThan(0.15); expect(spread(s.right), said).toBeLessThan(0.12); expect(Math.abs(mean(s.rough) - mean(near.rough)), said).toBeLessThan(0.05);
        if (paint === HONED) expect(mean(s.light) / mean(near.light), said).toBeCloseTo(1, 1);
      }
    }
  });
  it("costs what is neither iron, wood nor leather nothing and leaves it as it was", () => {
    const s = ask(ARM(), "fur", [0.3, 0.2, 0.1]); for (const [a, v] of [[s.r, 0.3], [s.g, 0.2], [s.b, 0.1], [s.rough, 0.66], [s.under, 0]] as const) for (const x of a) expect(x).toBeCloseTo(v, 6);
  });
  it("draws light out across the brush, toward where it would be mirrored, and never turns the steel far round", () => {
    const lean = sheet({ n: 3, way: 3, light: 3, view: 3 }, ({ n, way, light }) => { const b = brushed(n.normalize(), vec2(1, 0), { across: way, down: vec3(0), det: float(1) }, float(1), light.normalize(), float(1)); return vec4(b.normal, b.lit); });
    // Seen from straight above, brushed along X. The light comes from the side of Z, then from along the brush.
    const seen = (light: V3): number[] => [...lean({ n: Float32Array.of(0, 0, 1), way: Float32Array.of(1, 0, 0), light: Float32Array.from(light), v_positionView: Float32Array.of(0, 0, -1) }, 1)], side = seen([0, 0.6, 0.8]), along = seen([0.6, 0, 0.8]), low = seen([0, 1, 0.05]);
    expect(side[1]).toBeGreaterThan(0.08); expect(side[0]).toBeCloseTo(0, 5); expect(along[1]).toBeCloseTo(0, 5); expect(along[0]).toBeCloseTo(0, 5); expect(low[2]).toBeGreaterThan(Math.cos(0.3)); expect(side[3]).toBeLessThan(0.7); expect(side[3]).toBeGreaterThan(0.5);
  });
});

describe("skin", () => {
  const ALL = { dark: [0.18, 0.07, 0.04], brown: [0.32, 0.16, 0.1], fair: [0.62, 0.4, 0.3] } as const;
  const what = uniform(0), run = sheet({ at: 3, dx: 3, dy: 3, paint: 3, more: 3 }, (h) => Fn(() => { const f = flesh({ at: h.at, ax: h.dx, ay: h.dy, color: h.paint, open: h.more.x, nail: h.more.y, dull: float(0.55), blood: h.more.z, fuzz: float(0) }); return mix(vec4(f.color, f.rough), vec4(f.slope, 0, 1), what); })() as N);
  const hand = (paint: V3, { open = 1, nail = 0, pitch = NEAR, blood = 1 } = {}) => { const s = square([0.7, 1.37, -0.03], [0.94, 0, 0.342], [0.342, 0, -0.94], pitch), given = { at: s.at, dx: s.dx, dy: s.dy, paint: all(s.n, ...paint), more: all(s.n, open, nail, blood) }; what.value = 0; const a = run(given, s.n); what.value = 1; const b = run(given, s.n); const c = [0, 1, 2].map((k) => channel(a, k)); return { c, rough: channel(a, 3), right: channel(b, 0).map((v) => v / pitch), under: channel(b, 1).map((v) => v / pitch) }; };
  it("keeps the tone that each body brings along", () => { for (const [name, paint] of Object.entries(ALL)) { const { c } = hand(paint); c.forEach((v, k) => { expect(mean(v) / paint[k], `${name} ${k}`).toBeGreaterThan(0.94); expect(mean(v) / paint[k], `${name} ${k}`).toBeLessThan(1.06); }); } });
  it("has a net of lines, each darker, redder and duller than the skin beside it, that breaks up the light", () => {
    const { c, rough, right, under } = hand(ALL.brown), order = [...c[1].keys()].sort((a, b) => c[1][a] - c[1][b]), low = order.slice(0, 400), high = order.slice(-400), of = (a: Float32Array, list: number[]): number => mean(list.map((i) => a[i]));
    expect(of(c[1], low)).toBeLessThan(0.86 * of(c[1], high)); expect(of(c[0], low) / of(c[2], low)).toBeGreaterThan(of(c[0], high) / of(c[2], high)); expect(of(rough, low)).toBeGreaterThan(of(rough, high) + 0.05);
    for (const s of [right, under]) { expect(spread(s)).toBeGreaterThan(0.025); expect(spread(s)).toBeLessThan(0.14); }
  });
  it("lets the net go where it is finer than the picture, and gets duller for it", () => { const near = hand(ALL.brown), far = hand(ALL.brown, { pitch: 0.004 }); expect(spread(far.right)).toBeLessThan(0.004); expect(mean(far.rough)).toBeGreaterThan(mean(near.rough)); });
  it("is redder, not greyer, where light has been between two fingers", () => { const open = hand(ALL.fair), shut = hand(ALL.fair, { open: 0.3 }); expect(mean(shut.c[0]) / mean(shut.c[2])).toBeGreaterThan(1.12 * (mean(open.c[0]) / mean(open.c[2]))); });
  it("carries nails that are smoother and a little paler than a finger, of whatever tone", () => { for (const [name, paint] of Object.entries(ALL)) { const nail = hand(paint, { nail: 1 }), skin = hand(paint); expect(mean(nail.rough), name).toBeLessThan(mean(skin.rough) - 0.05); expect(mean(nail.rough), name).toBeGreaterThan(0.34); for (let k = 0; k < 3; k++) { const by = mean(nail.c[k]) / mean(skin.c[k]); expect(by, name).toBeGreaterThan(1); expect(by, name).toBeLessThan(1.3); } } });
  it("is told from gloves, stone and other people by its colour", () => {
    const like = sheet({ paint: 3 }, ({ paint }) => vec4(vec3(skinlike(paint)), 1)), of = (c: V3): number => like({ paint: Float32Array.from(c) }, 1)[0];
    for (const c of Object.values(ALL)) expect(of(c)).toBeGreaterThan(0.95);
    for (const [name, c] of Object.entries({ violet: [0.2, 0.08, 0.35], grey: [0.05, 0.05, 0.055], red: [0.5, 0.03, 0.03], orange: [0.8, 0.3, 0.03], green: [0.1, 0.4, 0.1], blue: [0.1, 0.2, 0.6], white: [0.9, 0.9, 0.88] } as const)) expect(of(c), name).toBeLessThan(0.05);
  });
});
