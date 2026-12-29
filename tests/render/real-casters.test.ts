/**
 * What the sun and lamp maps of the Real look draw held things, people and animals with. three takes the alpha of a caster from the colour of the thing. Whoever has no
 * holes but those of `clear` leaves the paint out there: the same corners and the same holes as ever, in a much shorter shader. Animals and dangers cut within their paint and keep it.
 */
import * as THREE from "three/webgpu";
import * as TSL from "three/tsl";
import { afterAll, describe, expect, it, vi } from "vitest";
import { beastNodes, CoatPictures } from "../../src/actors/beasts/nodes";
import { dangerNodes } from "../../src/actors/dangers/nodes";
import { ActorLayer } from "../../src/actors/draw/layer";
import { actorMaterial } from "../../src/actors/draw/materials";
import { actorNodes, TONGUE, wearing, type ActorNodes } from "../../src/actors/draw/nodes";
import { PosePalette } from "../../src/actors/draw/palette";
import { FoeLook } from "../../src/actors/people/foes";
import { blankPictures, skinNodes } from "../../src/actors/people/surface";
import { decodeTerrain } from "../../src/render/core/decode";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { TerrainStore } from "../../src/render/core/terrain";
import { burning, turn } from "../../src/render/styles/real/flame";
import { Made } from "../../src/render/styles/real/ground/made";
import { buildNoiseTexture } from "../../src/render/styles/real/noise-texture";
import { objectMaterial } from "../../src/render/styles/real/objects";
import { SunShadows } from "../../src/render/styles/real/shadows";
import { Stuff } from "../../src/render/styles/real/stuff";
import { uniform, vec4 } from "../../src/render/styles/real/tsl";
import { SHADOW_LAYER, type N, type RenderContext } from "../../src/render/types";
import { serve } from "../actors/people-kit";
import { skyOn } from "./real-sky";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";
import { rising } from "./steel-rig";

/* eslint-disable @typescript-eslint/no-explicit-any */
serve(); vi.stubGlobal("document", { baseURI: "http://localhost/" }); afterAll(() => { vi.unstubAllGlobals(); });
const canvas = { width: 1, height: 1, style: {}, addEventListener: () => undefined, removeEventListener: () => undefined, getContext: () => null }, CARDS = [["WebGPU", false], ["WebGL2", true]] as const;
const nodes = new FrameUniforms().nodes, palette = new PosePalette(4), noise = buildNoiseTexture(), sky = skyOn(noise), context = { renderer: { coordinateSystem: THREE.WebGPUCoordinateSystem, info: { render: { drawCalls: 0, triangles: 0 } }, hasCompatibility: () => true }, caps: { backend: "webgpu", mobile: false }, quality: profileFor("high", false), nodes, terrain: new TerrainStore(), world: null, camera: new THREE.PerspectiveCamera() } as unknown as RenderContext;
const shadows = new SunShadows(context, { coverage: () => vec4(1).x }, true), movers = shadows.warmParts().movers as THREE.NodeMaterial & { readonly isShadowPassMaterial: boolean };
/** The pictures of placed blocks, as held ones wear them. */
const made = new Made({ vertex: decodeTerrain(), nodes, noise, sky, stuff: new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7", streamDetail: true }), buffered: false, reach: uniform(12), key: undefined, dig: () => undefined, lamps: () => undefined }, 9);
const factory = { objectMaterial: (look: never) => objectMaterial(look, nodes as never), hands: shadows.hands } as never, handless = { objectMaterial: (look: never) => objectMaterial(look, nodes as never) } as never;

/** Three corners with everything that a held thing, a person or an animal brings. */
const corner = new THREE.BufferGeometry(), CORNER = [["position", 3, false], ["normal", 4, true], ["uv", 2, true], ["color", 4, true], ["bones", 4, true], ["pull", 4, true], ["bind", 4, true], ["paint", 4, true], ["finish", 4, true], ["share", 4, true], ["uv4", 4, false], ["aBase", 1, false]] as const;
for (const [name, size, whole] of CORNER) corner.setAttribute(name, new THREE.BufferAttribute(whole ? new Uint8Array(3 * size) : new Float32Array(3 * size), size, whole));

/** three dresses the one material of its shadow maps in the nodes of what it draws, for as long as that draw lasts. This is what is built from it then. */
function cast<T>(m: THREE.Material, build: (dressed: THREE.Material) => T, webgl = false): T {
  const r = new THREE.WebGPURenderer({ canvas, forceWebGL: webgl } as any) as any, scene = new THREE.Scene(), out: T[] = []; scene.overrideMaterial = movers;
  r._handleObjectFunction = (_: unknown, dressed: typeof movers) => { expect(dressed).toBe(movers); expect(dressed.isShadowPassMaterial).toBe(true); out.push(build(dressed)); };
  r.renderObject(new THREE.Mesh(corner, m), scene, new THREE.OrthographicCamera(), corner, m, null, null); expect(out.length).toBe(1); return out[0];
}
/** The casters of the very same nodes, with the paint left out and with all of it, which is all that there was before. */
const both = <T>(n: ActorNodes, build: (dressed: THREE.Material) => T, webgl = false, from = factory): { lean: T; full: T } => { const [lean, full] = [true, false].map((on) => cast(actorMaterial(from, n, "caster", on), build, webgl)); return { lean, full }; };
/** The material as the picture itself draws it, without the lights of a scene. */
const seen = (m: THREE.Material): THREE.Material => Object.assign(m, { lights: false, mrtNode: null });
const count = (text: string, what: RegExp): number => (text.match(what) ?? []).length, cuts = (text: string): number => count(text, /\bdiscard\s*;/g);
/** Names of what a vertex shader takes from the geometry. */
const taken = (vertex: string): string[] => CORNER.map(([name]) => name).filter((name) => new RegExp(`@location\\(\\s*\\d+\\s*\\)\\s*${name}\\s*:|^\\s*(?:layout\\([^)]*\\)\\s*)?in \\w+ ${name}\\s*;`, "m").test(vertex));

const PEOPLE = { "a player": null, "a zombie": "zombie", "a skeleton": "skeleton" } as const;
const things = (): ActorNodes => actorNodes("real", "solid", palette, nodes, (at) => made.carried(at)), people = (of: keyof typeof PEOPLE, pictures = blankPictures("real"), hands = shadows.hands): ActorNodes => skinNodes("real", palette, nodes, pictures, hands,PEOPLE[of] && new FoeLook(PEOPLE[of]!));
const LEAN: Record<string, () => ActorNodes> = { "what one holds": things, ...Object.fromEntries((Object.keys(PEOPLE) as (keyof typeof PEOPLE)[]).map((of) => [of, () => people(of)])) };

describe.each(CARDS)("the shader of a caster on %s", (_, webgl) => {
  it.each(Object.keys(LEAN))("keeps the one cut there is and none of the paint: %s", (name) => {
    const { lean, full } = both(LEAN[name](), (m) => shaderText(m, webgl, corner), webgl), said = `${name}: ${full.fragment.length} to ${lean.fragment.length} letters`;    // One cut in all of the paint, so there is no other that could be lost. Should one ever come, this body must be left out.
    expect(cuts(full.fragment), said).toBe(1); expect(cuts(lean.fragment), said).toBe(1); expect(readUnset(lean.fragment)).toEqual([]); expect(readUnset(lean.vertex)).toEqual([]);
    expect(full.fragment).toMatch(/\brealRough\b/); expect(lean.fragment).not.toMatch(/\breal(?:Sky|Lamp|Open|Thin|Relief|Normal|Face|Rough|Metal|Spark|Glow|Stopped)\b/); expect(lean.fragment.length, said).toBeLessThan(full.fragment.length * 0.5);
    // Corners are posed by the same nodes, and nothing new is asked of them.
    expect(lean.vertex.length).toBeLessThanOrEqual(full.vertex.length); for (const name of taken(lean.vertex)) expect(taken(full.vertex)).toContain(name);
  }, 60_000);

  it("leaves the picture itself every letter it had", () => {
    for (const [name, make] of Object.entries(LEAN)) { const n = make(), [a, b] = [true, false].map((on) => shaderText(seen(actorMaterial(factory, n, name, on)), webgl, corner)); expect(a.fragment === b.fragment, name).toBe(true); expect(a.vertex === b.vertex, name).toBe(true); }
  }, 60_000);

  it("takes from a held thing all that its picture takes: three frees no more of a shape than its first draw has used, and that is often the shadow", () => {
    const m = actorMaterial(factory, things(), "held", true), lean = cast(m, (d) => shaderText(d, webgl, corner).vertex, webgl), all = taken(shaderText(seen(m), webgl, corner).vertex);
    expect(all).toEqual(expect.arrayContaining(["position", "normal", "bind", "paint", "finish", "aBase"])); expect(taken(lean)).toEqual(all);
  }, 60_000);

  it("keeps the paint of all that cut within it, and of every other look", () => {
    const text = (d: THREE.Material): string => shaderText(d, webgl, corner).fragment;
    // This is why they are left out: each has a cut of its own in its paint, which the short way would lose.
    for (const [name, n] of [["a coat", beastNodes("body", palette, nodes, new CoatPictures())], ["a danger", dangerNodes("body", palette, nodes as never)]] as const) { const kept = cast(actorMaterial(factory, n, name), text, webgl); expect(kept, name).toMatch(/\brealRough\b/); expect(cuts(kept), name).toBe(2); }
    // Neither another look nor a veil takes the short way, whatever its maker says.
    const plain = { objectMaterial: (look: any) => Object.assign(new THREE.MeshBasicNodeMaterial(), { positionNode: look.positionNode, colorNode: look.colorNode }) } as never;
    for (const [look, pass] of [["pixel", "solid"], ["voxel", "solid"], ["toon", "solid"], ["real", "veil"]] as const) { const { lean, full } = both(actorNodes(look, pass, palette, nodes), text, webgl, look === "real" ? factory : plain); expect(lean === full, look).toBe(true); }
  }, 60_000);
});

describe("in the game", () => {
  it("held things and people alone leave their paint out", () => {
    const layer = new ActorLayer({ localId: 5, worker: false }), root = new THREE.Group(), found = new Map<THREE.Material, string>();
    layer.attach({ id: "real", objectMaterial: (look) => objectMaterial(look, nodes as never), blockPaint: (at) => made.carried(at), hands: shadows.hands }, root, { nodes: nodes as never, lightAt: (_x, _y, _z, out) => out ?? new THREE.Vector4(1, 0, 0, 0), quality: { tier: "high", mobile: false, viewDistance: 96, shadowDistance: 36 } });
    const eye = new THREE.Layers(); eye.set(SHADOW_LAYER); root.traverse((o) => { const m = (o as THREE.Mesh).material as THREE.Material | undefined; if (m && o.layers.test(eye) && !found.has(m)) found.set(m, o.name); });
    const lean = [...found].filter(([m]) => !/\brealRough\b/.test(cast(m, (d) => shaderText(d, false, corner).fragment))).map(([m, name]) => { expect(m.transparent, name).toBe(false); return name; });
    // Both dead and every body of a player that is there from the start. The other two are the coats of animals and the dangers.
    expect(lean.filter((name) => name === "actors-real").length).toBe(1); expect(lean.filter((name) => /^people-real-.*-shade$/.test(name)).length).toBe(lean.length - 1); expect(lean.join()).toMatch(/zombie.*skeleton|skeleton.*zombie/); expect(found.size).toBe(lean.length + 2);
    layer.dispose();
  }, 120_000);
});

describe("the holes and the corners, one by one", () => {
  const COUNT = 4096, random = (seed: number) => (): number => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const sun = new THREE.OrthographicCamera(-20, 20, 20, -20, 0, 100), lamp = new THREE.PerspectiveCamera(115, 1, 0.16, 14), staged = (m: THREE.Material, camera: THREE.Camera): Stages => { const s = new Stages(m, corner, camera as never); for (const x of [s.vertex, s.pixel]) (x as { text: string }).text = rising(x.text); return s; };
  for (const c of [sun, lamp]) { c.coordinateSystem = THREE.WebGPUCoordinateSystem; c.position.set(2, 3, 4); c.lookAt(0, 0, 0); c.updateProjectionMatrix(); c.updateMatrixWorld(); }
  type Fill = (name: string, some: () => number) => readonly number[] | undefined;
  /** The same numbers for both, by the names of what goes from corner to pixel. */
  const given = (slots: Stages["pixel"]["inputs"], of: Fill): Record<string, Numbers> => Object.fromEntries(slots.map(({ name, size, whole }) => {
    const a = new (whole ? Uint32Array : Float32Array)(COUNT * size), some = random([...name].reduce((h, c) => Math.imul(h, 31) + c.charCodeAt(0), 7));
    for (let i = 0; i < COUNT; i++) { const v = of(name, some); for (let k = 0; k < size; k++) a[i * size + k] = v ? v[k] ?? 0 : whole ? 1 : some(); } return [name, a];
  }));
  /** Pixels that are drawn. Both must agree on each. */
  const masks = ({ lean, full }: { lean: Stages; full: Stages }, of: Fill): Float32Array => {
    const [a, b] = [lean, full].map((s) => s.pixel.run(given(s.pixel.inputs, of), COUNT).kept.slice(0, COUNT)); expect(a.findIndex((v, i) => v !== b[i])).toBe(-1); return a;
  };
  const share = (kept: Float32Array): number => kept.reduce((s, v) => s + v, 0) / COUNT, spot = (some: () => number): number[] => [Math.floor(some() * 2048) + 0.5, Math.floor(some() * 2048) + 0.5, 0.5, 1], near = (some: () => number): number[] => [(some() - 0.5) * 0.2, (some() - 0.5) * 0.2, -0.1 - some() * 0.5];
  const place = (name: string, some: () => number): readonly number[] | undefined => (name === "fragCoord" ? spot(some) : name === "v_positionView" ? near(some) : name === "v_positionWorld" ? [some() * 9, some() * 9, some() * 9] : undefined);
  // The runner reads no depth pictures, and the whole paint asks for the map of the hands. That only darkens it, so here there is none.
  const pair = (n: ActorNodes, camera: THREE.Camera): { lean: Stages; full: Stages } => both(n, (m) => staged(m, camera), false, handless), hold = actorNodes("real", "solid", palette, nodes);

  it.each([["the sun", sun], ["a lamp", lamp]] as const)("a held thing before %s thins out before the eye grain by grain, and one's own stays whole", (_, camera) => {
    const two = pair(hold, camera), worn = (w: number): Fill => (name, some) => place(name, some) ?? (name === "vActorFinish" ? [0.2, 1, 1, w] : name === "vActorRest" ? [some() * 0.1, some() * 0.3, some() * 0.1, 0] : name === "vActorNormal" ? [0, 0, 1, 0] : undefined);
    for (const w of [1, wearing(3, false)]) { const part = share(masks(two, worn(w))); expect(part).toBeGreaterThan(0.2); expect(part).toBeLessThan(0.8); } for (const w of [0, wearing(3, true)]) expect(share(masks(two, worn(w)))).toBe(1);
  }, 60_000);

  it("a pixel of gas is there or not as it was, in one still picture and in many", () => {
    const two = pair(hold, lamp), was = [burning.value, turn.value];
    try {
      for (const [light, picture] of [[1, -1], [1, 5], [9, 6]]) {
        burning.value = light; turn.value = picture;
        const part = share(masks(two, (name, some) => { const a = some() * Math.PI * 2; return name === "vActorRest" ? [Math.cos(a) * 0.05, some() * 0.25 - 0.01, Math.sin(a) * 0.05, -1 - some()] : name === "vActorNormal" ? [0.1, 0.12, 0.6, 0] : name === "vActorFinish" ? [0.2, 1, 1, 0] : place(name, some); }));
        expect(part, `${light} ${picture}`).toBeGreaterThan(0.02); expect(part, `${light} ${picture}`).toBeLessThan(0.98);
      }
    } finally { [burning.value, turn.value] = was; }
  }, 60_000);

  it.each(Object.keys(PEOPLE) as (keyof typeof PEOPLE)[])("the holes in the picture, the hat and the way past the eye are those of before: %s", (of) => {
    const side = 32, some = random(3), data = Uint8Array.from({ length: side * side * 4 }, (_, i) => (i % 4 === 3 ? (some() < 0.3 ? 0 : 255) : some() * 255)), holes = new THREE.DataTexture(data, side, side); holes.needsUpdate = true;
    const pictures = { ...blankPictures("real"), paint: (TSL as unknown as Record<string, N>).texture(holes) as N }, n = people(of, pictures, null);
    for (const camera of [sun, lamp]) {
      const two = pair(n, camera), fill = (others: number, far: boolean, high: number): Fill => (name, some) => (name === "vPersonUv" ? [(Math.floor(some() * side) + 0.5) / side, (Math.floor(some() * side) + 0.5) / side, some() * high, 0] : name === "vPersonState" ? [0, others, 0, 0] : name === "v_positionView" && far ? [0, 0, -3] : name === "vActorNormal" ? [0, 0, 1, 0] : name === "vActorLamp" ? [0, 0, -2, 0] : place(name, some));
      const whole = share(masks(two, fill(1, true, 0))), hat = share(masks(two, fill(1, true, 3))), close = share(masks(two, fill(1, false, 0))), own = share(masks(two, fill(0, false, 0)));
      expect(whole).toBeGreaterThan(0.6); expect(whole).toBeLessThan(0.8); expect(own).toBeCloseTo(whole, 1); expect(hat).toBeLessThan(whole * 0.7); expect(hat).toBeGreaterThan(0.2); expect(close).toBeLessThan(whole * 0.8); expect(close).toBeGreaterThan(0.05);
    }
  }, 120_000);

  it.each(["what one holds", "a player"])("every corner lands where it did: %s", (name) => {
    const some = random(11), { data } = palette; for (let i = 0; i < data.length; i++) data[i] = some() * 2 - 1; palette.texture.needsUpdate = true;
    const n = name === "a player" ? people(name, undefined, null) : hold, flame = TONGUE.map((v) => v / 255);
    for (const camera of [sun, lamp]) {
      const { lean, full } = pair(n, camera), of: Fill = (slot, some) => (slot === "aBase" ? [Math.floor(some() * 200)] : slot === "position" ? [some() - 0.5, some() * 0.4, some() - 0.5] : slot === "paint" && some() < 0.4 ? [...flame, 1] : /^(?:bones|bind)$/.test(slot) ? [some() * 0.1, some() * 0.1, some() * 0.1, some() * 0.1] : undefined);
      const [a, b] = [lean, full].map((s) => s.vertex.run(given(s.vertex.inputs, of), COUNT)); expect(a.clip.slice(0, COUNT * 4).findIndex((v, i) => !Object.is(v, b.clip[i]))).toBe(-1); expect(new Set(a.clip.slice(0, COUNT * 4).filter(Number.isFinite)).size).toBeGreaterThan(COUNT);
      // Whatever goes on to the pixels has the same numbers too.
      for (const { name, size } of lean.vertex.outputs) expect(a[name].slice(0, COUNT * size).every((v, i) => Object.is(v, b[name]?.[i])), name).toBe(true);
    }
  }, 60_000);
});
