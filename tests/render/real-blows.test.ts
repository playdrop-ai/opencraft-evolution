/** What a blow knocks out of a body in Real (`blows.ts`): from the skin one sees, back toward whoever struck, out of the matter of that body. And the three other looks, which keep their ten sparks. */
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { STYLES, type ActorView, type FrameView, type SimEvent, type StyleId, type WorldView } from "../../src/contract";
import { BLOCK } from "../../src/content/blocks";
import { CREATURES, CREATURE_KINDS } from "../../src/content/creatures";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { POOL, Particles, type Paints } from "../../src/render/core/particles";
import { FINE, MATTER, meet, spray, type Blow, type V3 } from "../../src/render/moments/blows";
import { Moments } from "../../src/render/moments/moments";
import { blockPaints, HOT } from "../../src/render/moments/paints";
import { CUT, SHAPE } from "../../src/render/moments/shapes";
import { blockDef } from "../../src/content/blocks";
import { objectMaterial } from "../../src/render/styles/real/objects";
import type { RenderContext, StyleRenderer } from "../../src/render/types";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";

type Hit = Extract<SimEvent, { type: "hit" }>;
type Piece = { kind: string; at: V3; v: V3; paints: Paints; light: number; scale: number; last: number };
const world = (water = false): WorldView => ({ get: (_x: number, y: number) => (y < 10 ? BLOCK.dirt : water ? BLOCK.water : 0), light: () => 0xf000, isLoaded: () => true, top: () => 9 }) as unknown as WorldView;
const body = (kind: ActorView["kind"], more: Partial<ActorView> = {}): ActorView => ({ id: 7, kind, x: 0, y: 10, z: -3, yaw: 0, pitch: 0, vx: 0, vy: 0, vz: 0, action: "idle", actionTime: 0, stride: 0, held: null, hurt: 0, ...more });
const me = body("maker", { id: 1, z: 0 });
/** A stage with the player at the origin who looks along -Z, his eye 1.6 above the ground. */
function stage({ look = "real" as StyleId | null, others = [] as ActorView[], limit = POOL, calm = false, water = false, over = {} as Partial<FrameView> } = {}) {
  const loose = new Particles(), sent: Piece[] = []; loose.setLimit(limit);
  const m = new Moments(loose, (x, _y, _z, out = new THREE.Vector4()) => out.set(0.5, x, 0, 0)); m.asks = false; m.calm = calm; m.setWorld(world(water));
  const frame = { time: 1, dt: 1 / 60, dayPhase: 0.25, daylight: 1, sunDir: { x: 0.4, y: 0.8, z: 0.2 }, hush: 0, region: "caves", underwater: false, target: null, held: null, drops: [], cords: [], firstPerson: true, actors: [me, ...others], camera: { x: 0, y: 11.6, z: 0, yaw: 0, pitch: 0, fov: 75 }, ...over } as unknown as FrameView;
  const next = (): void => { m.step(frame, 1 / 60, 1); if (look) loose.update(look, frame); }; next();
  const emit = vi.spyOn(loose, "emit").mockImplementation((kind, x, y, z, vx, vy, vz, paints, light, scale = 1, last = 1) => { sent.push({ kind, at: [x, y, z], v: [vx, vy, vz], paints, light: light.y, scale, last }); return 0; });
  return { m, loose, sent, next, emit, hit: (e: Partial<Hit> = {}): Piece[] => { const from = sent.length; m.handle({ type: "hit", target: 7, amount: 6, x: 0, y: 11.2, z: -2.7, striker: 1, ...e }); return sent.slice(from); } };
}
const luma = (c: readonly number[]): number => c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722, kinds = (p: readonly Piece[]): Set<string> => new Set(p.map((x) => x.kind)), mean = (a: readonly number[]): number => a.reduce((s, v) => s + v, 0) / a.length;
/** Pieces of the body, without what its feet tear up. */
const off = (p: readonly Piece[]): Piece[] => p.filter((x) => x.at[1] > 10.1);

describe("the other looks", () => {
  it.each([...STYLES.filter((s) => s !== "real"), null])("keep the ten sparks they had (%s)", (look) => {
    const { hit } = stage({ look, others: [body("cow")] }), p = hit(); expect(p).toHaveLength(10);
    p.forEach(({ kind, paints, last, scale, v }, i) => {
      expect(kind).toBe("spark"); expect(paints).toBe(HOT); expect(last).toBe(0.32); expect(scale).toBe(i % 2 ? 1.4 : 0.84);
      // One in each tenth of the circle.
      const turn = Math.atan2(v[1] - 0.7, -v[0]) / (Math.PI * 2) * 10; expect(((turn % 10) + 10) % 10).toBeGreaterThanOrEqual(i - 1e-6); expect(((turn % 10) + 10) % 10).toBeLessThanOrEqual(i + 0.3 + 1e-6);
    });
    expect(kinds(stage({ look, others: [body("cow")] }).hit({ striker: undefined }))).toEqual(new Set(["spark", "leaf", "chip"]));
  });
  it("see a lock of hair as a chip, should one still fly when the look changes", () => { expect(Math.round(CUT.hair)).toBe(SHAPE.chip); expect(Math.min(...Object.values(CUT).filter((c) => c !== CUT.hair).map((c) => Math.abs(c - CUT.hair)))).toBeGreaterThan(0.1); });
  it("are told from Real by the first picture after a step, not by one that is only warmed up", () => {
    const { loose, next } = stage({ look: "pixel" }); expect(loose.look).toBe("pixel"); loose.update("real", {} as FrameView); expect(loose.look).toBe("pixel"); next(); expect(loose.look).toBe("pixel");
    loose.step(1 / 60); loose.update("real", {} as FrameView); expect(loose.look).toBe("real");
  });
});

describe("a blow in Real", () => {
  it("knocks out of each body what it is made of, and fire only out of what burns", () => {
    const of = (kind: ActorView["kind"]): Set<string> => kinds(off(stage({ others: [body(kind)] }).hit()));
    for (const kind of CREATURE_KINDS) { const k = of(kind); expect(k.size, kind).toBeGreaterThan(1); expect(k.has("spark"), kind).toBe(kind === "emberwisp"); if (kind !== "fish") expect(k.has("dust"), kind).toBe(true); }
    for (const kind of ["cow", "pig", "sheep", "horse", "wolf", "spider"] as const) expect(of(kind).has("hair"), kind).toBe(true);
    for (const kind of ["zombie", "skeleton", "hushling", "dimming", "emberwisp"] as const) expect(of(kind).has("hair"), kind).toBe(false);
    expect(of("skeleton").has("chip")).toBe(true); expect(of("zombie").has("leaf")).toBe(true); expect(of("zombie").has("grain")).toBe(true);
    // A friend in linen, and one in iron.
    expect(of("maker").has("spark")).toBe(false); expect(kinds(stage({ others: [body("maker", { worn: [null, "iron_chestplate", null, null] })] }).hit()).has("spark")).toBe(true);
  });
  it("is no brighter and no more colourful than the matter it comes from, and never red", () => {
    for (const [kind, { throws }] of Object.entries(MATTER)) for (const t of throws) if (t.kind !== "bubble") for (const c of t.paints) {
      expect(luma(c), kind).toBeLessThan(0.75);
      if (t.kind === "spark" || t.kind === "mote") { expect(luma(c), kind).toBeLessThan(luma(HOT[0]) * 0.35); continue; }
      expect(c[0] / Math.max(c[1], 1e-3), kind).toBeLessThan(2.2); expect(luma(c), kind).toBeGreaterThan(0.008);
    }
  });
  it("answers no swing that missed, that was held off, or that struck oneself", () => {
    const s = stage({ others: [body("cow")] }); expect(s.hit({ amount: 0 })).toEqual([]); expect(s.hit({ target: 1 })).toEqual([]); s.next(); expect(off(s.sent)).toEqual([]);
  });
  it("starts at the skin one sees and not at the box around it, on the same line of sight", () => {
    for (const kind of CREATURE_KINDS) for (const yaw of [0, 0.7, Math.PI / 2]) for (const young of [false, true]) {
      const { half, height } = CREATURES[kind], k = young ? 0.5 : 1, y = 10 + height * k * 0.6, a = body(kind, { yaw, young, z: -3 - half }), eye: V3 = [0, 11.6, 0], z = a.z + half * k, d = [0, y - eye[1], z - eye[2]], l = Math.hypot(...d), way = d.map((v) => v / l) as unknown as V3, { at, out } = meet(kind, a, [0, y, z], way, l);
      const t = at.reduce((s, v, i) => s + (v - eye[i]) * way[i], 0); expect(Math.hypot(...at.map((v, i) => v - eye[i] - way[i] * t)), kind).toBeLessThan(1e-6); expect(t).toBeGreaterThan(0.4); expect(Math.hypot(...out)).toBeCloseTo(1, 6);
      // Skin, to a centimetre, or as near as the line comes to it.
      const { r, long, low, high } = MATTER[kind].hull, fx = -Math.sin(yaw), fz = -Math.cos(yaw), far = (p: readonly number[]): number => { const q = [p[0] - a.x, p[1] - a.y, p[2] - a.z], s = Math.max(-long * k, Math.min(long * k, q[0] * fx + q[2] * fz)); return Math.hypot(q[0] - fx * s, q[1] - Math.max(low * k, Math.min(high * k, q[1])), q[2] - fz * s) - r * k; };
      let least = Infinity; for (let s = 0.45; s < l + 2; s += 0.01) least = Math.min(least, far(eye.map((v, i) => v + way[i] * s))); expect(Math.abs(far(at) - Math.max(0, least)), `${kind} ${yaw}`).toBeLessThan(0.012);
    }
    // A cow is longer than its box: struck from ahead, the place on the box lies deep inside it.
    const cow = body("cow"), deep = meet("cow", { ...cow, yaw: Math.PI }, [0, 10.95, -2.55], [0, 0, -1], 2.55); expect(deep.at[2]).toBeGreaterThan(-2.2); expect(deep.out[2]).toBeGreaterThan(0.9);
    for (const { at } of off(stage({ others: [body("zombie")] }).hit())) { expect(Math.abs(at[0])).toBeLessThan(0.08); expect(Math.abs(at[2] + 2.83)).toBeLessThan(0.1); }
  });
  it("comes back off the body in a ragged fan that follows the blade to the left", () => {
    const p = off(stage({ others: [body("cow", { yaw: Math.PI / 2 })] }).hit()), v = p.map((x) => x.v); for (const x of v) expect(x[2]).toBeGreaterThan(-0.05);
    expect(mean(v.map((x) => x[0]))).toBeLessThan(-0.3); expect(mean(v.map((x) => x[1]))).toBeGreaterThan(0.1);
    // Gaps around the circle are uneven, where those of the old sparks were all alike.
    const turns = v.map((x) => Math.atan2(x[1], x[0])).sort((a, b) => a - b), gaps = turns.map((t, i) => (i ? t - turns[i - 1] : t - turns[turns.length - 1] + Math.PI * 2)), spread = (g: number[]): number => Math.sqrt(mean(g.map((x) => (x - mean(g)) ** 2))) / mean(g); expect(spread(gaps)).toBeGreaterThan(0.6);
    // A few are fast and most are slow.
    const hair = p.filter((x) => x.kind === "hair").map((x) => Math.hypot(...x.v)).sort((a, b) => a - b); expect(hair[hair.length >> 1]).toBeLessThan((hair[0] + hair[hair.length - 1]) / 2 + 0.1);
  });
  it("tears up the ground a body stands on, in the colours of that ground, away from the blow", () => {
    const ground = (kind: ActorView["kind"], more: Partial<Hit> = {}) => stage({ others: [body(kind)] }).hit(more).filter((x) => x.at[1] < 10.1), dirt = blockPaints(blockDef(BLOCK.dirt));
    const p = ground("zombie"); expect(p.length).toBeGreaterThan(3); for (const x of p) expect([dirt.bits, dirt.dust]).toContain(x.paints); expect(mean(p.map((x) => x.v[2]))).toBeLessThan(0);
    expect(ground("hushling")).toEqual([]); expect(ground("zombie", { striker: undefined })).toEqual([]);
  });
  it("lies in the light of the place it happens in", () => { const { sent, hit } = stage({ others: [body("cow", { x: 0.4 })] }); hit({ x: 0.4 }); for (const x of off(sent)) expect(x.light).toBeCloseTo(0.4, 0); });
  it("gives bubbles under water, no dust and no fire", () => { for (const kind of ["cow", "emberwisp", "fish"] as const) { const k = kinds(stage({ water: true, others: [body(kind)] }).hit()); expect(k.has("bubble"), kind).toBe(true); expect(k.has("dust")).toBe(false); expect(k.has("spark")).toBe(false); } });
});

describe("blows of friends", () => {
  // The room tells of a friend's blow with a 0 for whoever it was.
  it("come off the side that the friend stands on, not toward one's own eye", () => {
    const friend = body("maker", { id: 3, x: 2.4, z: -3, action: "strike" }), p = off(stage({ others: [body("zombie"), friend] }).hit({ striker: 0, x: 0.3, z: -3 })); expect(mean(p.map((x) => x.v[0]))).toBeGreaterThan(0.4); expect(mean(p.map((x) => x.at[0]))).toBeGreaterThan(0.1);
  });
  it("come off the side they landed on when nobody is seen to strike", () => { const p = off(stage({ others: [body("zombie")] }).hit({ striker: 0, x: -0.3, z: -3 })); expect(mean(p.map((x) => x.v[0]))).toBeLessThan(-0.4); });
  it("are shown when the body is gone already", () => { const p = stage().hit({ striker: 0 }); expect(p.length).toBeGreaterThan(3); for (const x of p) expect([...x.at, ...x.v].every(Number.isFinite)).toBe(true); });
  it("use one's own body for one's own blow from behind the shoulder", () => {
    const s = stage({ others: [body("zombie")], over: { firstPerson: false, camera: { x: 3, y: 13, z: 3, yaw: 0.6, pitch: -0.2, fov: 75 } } as Partial<FrameView> }); expect(Math.abs(mean(off(s.hit()).map((x) => x.at[0])))).toBeLessThan(0.05);
  });
});

describe("many blows, small screens, far off", () => {
  it("answers each of many in one picture, and one alone in full", () => {
    const herd = Array.from({ length: 12 }, (_, i) => body("sheep", { id: 20 + i, x: i - 6 })), { hit, next } = stage({ others: herd }), n = herd.map((a) => hit({ target: a.id, x: a.x }).length); expect(n[0]).toBeGreaterThan(18); expect(Math.min(...n)).toBeGreaterThan(5); expect(n[11]).toBeLessThan(n[0] * 0.6); expect(n.reduce((a, b) => a + b, 0)).toBeLessThan(POOL * 0.4);
    next(); expect(hit({ target: 20, x: -6 }).length).toBeGreaterThan(18);
  });
  it("never outgrows the pool of a phone, and is plain to see there", () => {
    const s = stage({ limit: 96, others: [body("wolf")] }), p = off(s.hit()); expect(p.length).toBeGreaterThan(7); expect(p.filter((x) => x.kind === "hair").length).toBeGreaterThan(4); expect(p.find((x) => x.kind === "hair")!.scale).toBeGreaterThan(off(stage({ others: [body("wolf")] }).hit()).find((x) => x.kind === "hair")!.scale);
    s.emit.mockRestore(); for (let i = 0; i < 60; i++) { s.hit(); if (i % 3 === 0) s.next(); expect(s.loose.alive).toBeLessThanOrEqual(96); } for (let i = 0; i < 240; i++) s.loose.step(1 / 60); expect(s.loose.alive).toBe(0);
  });
  it("is less for players who asked for less motion, and still there", () => { const full = stage({ others: [body("cow")] }).hit().length, calm = stage({ calm: true, others: [body("cow")] }).hit().length; expect(calm).toBeLessThan(full * 0.75); expect(calm).toBeGreaterThan(8); });
  it("keeps the cloud from afar, wider, and leaves out what is finer than a point", () => {
    let sent: Piece[] = []; const at = (far: number): Piece[] => { sent = []; const b: Blow = { at: [0, 11, -far], out: [0, 0, 1], way: [0, 0, -1], sweeps: true, amount: 6, far, wet: false }; spray("cow", b, (n) => Math.max(1, Math.round(n)), { random: () => 0.5, emit: (kind, x, y, z, vx, vy, vz, paints, scale, last) => { sent.push({ kind, at: [x, y, z], v: [vx, vy, vz], paints, light: 0, scale, last }); } }); return sent; };
    const near = at(2.5), away = at(FINE + 6); expect(kinds(near)).toEqual(new Set(["hair", "dust"])); expect(kinds(away)).toEqual(new Set(["dust"])); expect(away[0].scale).toBeGreaterThan(near.find((x) => x.kind === "dust")!.scale * 1.5);
  });
});

describe.each([["WebGPU", false], ["WebGL2", true]] as const)("the shader of loose things in Real on %s", (_, webgl) => {
  it("knows a lock of hair, reads nothing that nobody has set, and takes one draw for the pieces and one for the dust as before", () => {
    const loose = new Particles(), root = new THREE.Group(), nodes = new FrameUniforms().nodes; loose.attach({ id: "real", objectMaterial: (o: never) => { const m = objectMaterial(o, nodes as never) as THREE.MeshStandardNodeMaterial; m.lights = false; m.mrtNode = null as never; return m; } } as unknown as StyleRenderer, root, {} as RenderContext); expect(root.children).toHaveLength(2);
    const { geometry, material } = root.children[0] as THREE.Mesh, text = shaderText(material as THREE.Material, webgl, geometry); expect(readUnset(text.fragment)).toEqual([]); expect(readUnset(text.vertex)).toEqual([]); expect(text.vertex).toContain("0.45"); expect(text.fragment).toContain("0.45"); expect(text.vertex + text.fragment).not.toMatch(/undefined|NaN/);
  });
});
