/** The meadow of Real, asked of its own shader over pieces of the real land: where its blades stand, that they stay there, and what they cost. */
import * as THREE from "three/webgpu";
import { describe, expect, it, vi } from "vitest";
import { FrameUniforms } from "../../src/render/core/frame-nodes";
import { profileFor } from "../../src/render/core/quality";
import { FLOWERS, SWEEP, blondAt, driftAt, farMeadow, meadowFar } from "../../src/render/styles/real/ground/drifts";
import { windAt } from "../../src/render/styles/real/ground/foliage";
import { MatterTable } from "../../src/render/styles/real/ground/maps";
import { PATCH, SWARD, TUFTS, planOf } from "../../src/render/styles/real/ground/meadow";
import { shadeGround } from "../../src/render/styles/real/ground/shade";
import { groundUniforms, sheetVertex } from "../../src/render/styles/real/ground/sheets";
import { meadowAt } from "../../src/render/styles/real/ground/tone";
import { Stuff, TILES } from "../../src/render/styles/real/stuff";
import { attribute, float, min, uniform, vec2, vec3, vec4 } from "../../src/render/styles/real/tsl";
import { World } from "../../src/world";
import { MATTERS } from "../../src/world/matter";
import { GROUND_WORDS } from "../../src/world/skin";
import { ask } from "./fire-rig";
import { FOREST, PLAIN, alive, apart, light, noise, painted, sky, solid, stand, type Grown, type Look, type Place, type Stand } from "./foliage-rig";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

/** Words of an instance: which side of which block it stands on, and its number there. */
const wordsOf = (o: { g: THREE.InstancedBufferGeometry }, i: number): readonly [side: number, patch: number] => { const a = o.g.getAttribute("skinA").array; return [a[i * 4], a[i * 4 + 1] & 1023]; };
/** Corners of a blade, numbered within its instance: the pairs at its foot and the tips. */
const corners = (o: Grown, up: 0 | 1): number[] => { const p = o.g.getAttribute("position"); return Array.from({ length: o.each }, (_, k) => k).filter((k) => p.getY(k) === up && (up === 1 || p.getX(k) < 0)); };
/** How wide each blade is at its foot, by what stands where. */
function widths(o: Grown, v: Record<string, Float32Array>, into: Map<string, Map<string, number>>): void {
  const p = o.g.getAttribute("position"), feet = corners(o, 0); for (let i = 0; i < o.count; i++) { const [side, patch] = wordsOf(o, i), at = `${side}`; let m = into.get(at); if (!m) into.set(at, (m = new Map())); for (const k of feet) m.set(`${patch} ${p.getZ(k)}`, apart(o.where(v, i * o.each + k), o.where(v, i * o.each + k + 1))); }
}

/** A square of the world, `side` metres wide, a metre to the point. At each: how thick flowers stand (0 to 1), which, how blond the turf is and how thick it stands. */
const survey = (side: number, x0: number, z0: number): Float32Array => ask(side * side, [Float32Array.from({ length: side * side * 4 }, (_, i) => [x0 + ((i >> 2) % side) + 0.5, z0 + Math.floor((i >> 2) / side) + 0.5, 0, 0][i & 3])], (p) => { const m = meadowAt(noise, p.xy).toVar(), d = driftAt(noise, p.xy, m.w); return vec4(d.x, d.y, blondAt(m, p.z.greaterThan(0.5)), m.y); });
interface Drift { kind: number; size: number; long: number; wide: number; kinds: number; x: number; z: number }
/** Places that hang together where `is` says so, each with its size in square metres, its length, and its mean width. */
function patches(side: number, is: (i: number) => boolean, kind: (i: number) => number = () => 0): Drift[] {
  const seen = new Uint8Array(side * side), out: Drift[] = [];
  for (let s = 0; s < seen.length; s++) if (!seen[s] && is(s)) {
    const all = [s]; seen[s] = 1; let rim = false; for (let n = 0; n < all.length; n++) { const x = all[n] % side, z = Math.floor(all[n] / side); if (!x || !z || x === side - 1 || z === side - 1) rim = true; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const u = x + a, v = z + b, i = v * side + u; if (u >= 0 && v >= 0 && u < side && v < side && !seen[i] && is(i)) { seen[i] = 1; all.push(i); } } }
    if (rim) continue;
    // From any point to the one farthest from it, and from there to the farthest again: that is its length.
    let end = s, long = 0; for (let k = 0; k < 3; k++) { const from = end; long = 0; for (const a of all) { const d = Math.hypot((a % side) - (from % side), Math.floor(a / side) - Math.floor(from / side)) + 1; if (d > long) { long = d; end = a; } } }
    out.push({ kind: kind(s), size: all.length, long, wide: all.length / Math.max(1, long), kinds: new Set(all.map(kind)).size, x: s % side, z: Math.floor(s / side) });
  }
  return out;
}

describe("flowers in a meadow", () => {
  it("stand in long drifts of one kind that never touch, on a sixth of it, and leave room for dry blond places", () => {
    const side = 400, got = survey(side, 136, -103), n = side * side, share = (is: (i: number) => boolean): number => { let c = 0; for (let i = 0; i < n; i++) if (is(i)) c++; return c / n; }, there = (i: number): boolean => got[i * 4] > 0.4, kind = (i: number): number => got[i * 4 + 1];
    const all = share(there), each = [0, 1, 2, 3].map((k) => share((i) => there(i) && kind(i) === k)); expect(all).toBeGreaterThan(0.12); expect(all).toBeLessThan(0.18); for (const v of each) { expect(v, each.join(" ")).toBeGreaterThan(0.02); expect(v, each.join(" ")).toBeLessThan(0.08); }
    // By area: how long and how wide is the drift that a flower stands in?
    const list = patches(side, there, kind), middle = (f: (d: Drift) => number): number => { const a = list.flatMap((d) => Array<number>(d.size).fill(f(d))).sort((p, q) => p - q); return a[a.length >> 1]; };
    expect(list.length).toBeGreaterThan(200); expect(list.every((d) => d.kinds === 1)).toBe(true); expect(middle((d) => d.long)).toBeGreaterThan(10); expect(middle((d) => d.long)).toBeLessThan(32); expect(middle((d) => d.long / d.wide)).toBeGreaterThan(3); expect(middle((d) => d.wide)).toBeGreaterThan(2); expect(list.filter((d) => d.size <= 5).reduce((s, d) => s + d.size, 0) / n / all, "specks").toBeLessThan(0.02);
    let mixed = 0; for (let z = 2; z < side - 2; z++) for (let x = 2; x < side - 2; x++) { const i = z * side + x; if (got[i * 4] > 0.02) for (const j of [i + 1, i + 2, i + side, i + side * 2, i + side + 1, i + side - 1]) if (got[j * 4] > 0.02 && kind(j) !== kind(i)) mixed++; } expect(mixed, "two kinds side by side").toBe(0);
    const blond = share((i) => got[i * 4 + 2] > 0.4); expect(blond).toBeGreaterThan(0.05); expect(blond).toBeLessThan(0.18);
  });

  /** Made when it is first asked for. */
  const once = <T>(make: () => T): (() => T) => { let made: { v: T } | null = null; return () => (made ??= { v: make() }).v; };
  /** Tops of grass with nothing but grass around them, by their place: height, then the words that the pixel stage gets. */
  const turf = once(() => {
    const world = new World(7), out = new Map<string, number[]>(), GRASS = MATTERS.indexOf("grass"), own = (GRASS * 0x02108421) >>> 0;
    for (let rx = 9; rx < 12; rx++) for (let rz = 1; rz < 5; rz++) { const g = world.meshRegion(rx, rz).skin.ground as Uint32Array; for (let i = 0; i < g.length; i += GROUND_WORDS) if (((g[i] >>> 18) & 7) === 2 && ((g[i + 1] >>> 18) & 31) === GRASS && (g[i + 6] & 0x3fffffff) === own && (g[i + 7] & 1023) === GRASS * 33 && !((g[i + 1] >>> 28) & 1)) out.set(`${rx * 32 + (g[i] & 31)},${rz * 32 + ((g[i] >>> 5) & 31)}`, [((g[i] >>> 10) & 255) + 1, g[i + 1], g[i + 6], g[i + 7], g[i] & 0x7fffff]); }
    return out;
  });
  /** Height at which one stands there, 0 where there is no open turf. */
  const top = (x: number, z: number): number => turf().get(`${Math.floor(x)},${Math.floor(z)}`)?.[0] ?? 0;
  const X0 = 290, Z0 = 66, SIDE = 92, around = once(() => survey(SIDE, X0, Z0));
  /** The place nearest to the plain where the ground is level and `is` holds for a metre and a half around. */
  const find = (is: (thick: number, kind: number, blond: number) => boolean): [number, number] => {
    const near = around(); let best: [number, number] | null = null, away = 1e9;
    for (let z = 3; z < SIDE - 3; z++) for (let x = 3; x < SIDE - 3; x++) { const wx = X0 + x + 0.5, wz = Z0 + z + 0.5, d = Math.hypot(wx - PLAIN[0], wz - PLAIN[2]); if (d >= away) continue; const y = top(wx, wz); let good = y > 0; for (let b = -1; b <= 1 && good; b++) for (let a = -1; a <= 1; a++) { const i = ((z + b) * SIDE + x + a) * 4; good &&= is(near[i], near[i + 1], near[i + 2]) && near[i + 3] > 0.7 && top(wx + a, wz + b) === y; } if (good) { away = d; best = [wx, wz]; } }
    if (!best) throw new Error("There is no such place near the plain"); return best;
  };
  /** Nine squares of turf, seen from `back` metres south of them. */
  const facing = ([x, z]: [number, number], back: number): Stand => { const y = top(x, z), high = 1.62 + back * 0.2; return stand([x, y + high, z + back], { ground: [x, y - 0.5, z], to: 1.6, yaw: 0, pitch: (-Math.atan(high / back) * 180) / Math.PI }); };
  /** All blades with any width there: how many are flowers of which kind, how wide those of drifts are at the most, the mean colour of all tips and of the petals of each kind, and one corner of a flower. */
  const blades = ([x, z]: [number, number], back: number): { count: number; heads: number[]; wide: number; tips: number[]; petals: number[][]; one: { o: Grown; n: number } | null } => {
    const s = facing([x, z], back), out = { count: 0, heads: FLOWERS.map(() => 0), wide: 0, tips: [0, 0, 0], petals: FLOWERS.map(() => [0, 0, 0]), one: null as { o: Grown; n: number } | null };
    for (const o of alive(s, "meadow")) for (let i = 0; i < o.count; i++) for (const k of corners(o, 1)) { const n = i * o.each + k, wide = apart(o.at(n - 1), o.at(n - 2)), head = Math.round(o.v.vMeadowHead[n * 3 + 2]); if (wide < 1e-4) continue; out.count++; for (let c = 0; c < 3; c++) out.tips[c] += o.v.vMeadowColor[n * 3 + c]; if (head) { out.heads[head - 1]++; for (let c = 0; c < 3; c++) out.petals[head - 1][c] += o.v.vMeadowColor[n * 3 + c]; if (head < FLOWERS.length) { out.wide = Math.max(out.wide, wide); out.one = { o, n }; } } }
    expect(out.count, `blades at ${x} ${z} from ${back} m`).toBeGreaterThan(200); out.tips = out.tips.map((v) => v / out.count); out.petals = out.petals.map((p, i) => p.map((v) => v / Math.max(1, out.heads[i]))); return out;
  };
  const bare = once(() => find((thick, _, blond) => thick === 0 && blond === 0));

  it.each([0, 1, 2, 3])("are of one kind and one size within a drift, and rare between them: kind %i", (k) => {
    const { count, heads, wide, petals, one } = blades(find((thick, kind) => thick > 0.5 && kind === k), 2.4), what = `${FLOWERS[k].name}: ${heads.join(" ")} of ${count}, ${wide.toFixed(3)} m`;
    expect(heads[k] / count, what).toBeGreaterThan(0.06); expect(heads[k] / count, what).toBeLessThan(0.36); expect(heads.filter((_, i) => i !== k && i !== FLOWERS.length - 1), what).toEqual([0, 0, 0]); expect(wide, what).toBeGreaterThan(FLOWERS[k].wide * 1.6); expect(wide, what).toBeLessThan(FLOWERS[k].wide * 2.9);
    if (!k) { const few = blades(bare(), 2.4); expect(few.heads.reduce((a, b) => a + b, 0) / few.count).toBeLessThan(0.02); }
    // Its petals have the colour of the kind, and the pixel stage puts an eye in the middle and a green stem below.
    for (let c = 0; c < 3; c++) expect(petals[k][c] / FLOWERS[k].petals[c], what).toBeCloseTo(0.98, 1); const { o, n } = one!, spot = (x: number, y: number): number[] => { const v = { ...o.v, vMeadowHead: Float32Array.from({ length: o.total * 3 }, (_, i) => [x, y, k + 1][i % 3]) }; return [...painted({ ...o, v }).color.slice(n * 4, n * 4 + 3)]; };
    const eye = spot(0, 0), stem = spot(0, -12), petal = spot(0.9, 0); for (let c = 0; c < 3; c++) { expect(eye[c]).toBeCloseTo(FLOWERS[k].eye[c], 2); expect(petal[c]).toBeGreaterThan(FLOWERS[k].petals[c] * 0.55); expect(petal[c]).toBeLessThan(FLOWERS[k].petals[c] * 1.15); } expect(stem[1]).toBeGreaterThan(stem[0]); expect(light(stem, 0)).toBeLessThan(0.1);
  });

  it("cover as much with a hexagon, a pentagon and a triangle, so none swells or shrinks where the blades lose a bend", () => {
    // In squares of its size, which depends on the distance alone.
    const place = find((thick, kind) => thick > 0.8 && kind === 0), seen = new Set<string>();
    for (const back of [2.4, 9, 17.5]) for (const o of alive(facing(place, back), "meadow")) {
      const head = o.v.vMeadowHead, index = o.g.index!.array, p = o.g.getAttribute("position"), area = new Map<string, number>();
      for (let i = 0; i < o.count; i++) for (let k = 0; k < index.length; k += 3) { const [a, b, c] = [0, 1, 2].map((j) => (i * o.each + index[k + j]) * 3); if ([a, b, c].some((n) => !head[n + 2] || head[n + 1] < -1.05)) continue; const blade = `${i} ${p.getZ(index[k])}`; area.set(blade, (area.get(blade) ?? 0) + Math.abs((head[b] - head[a]) * (head[c + 1] - head[a + 1]) - (head[c] - head[a]) * (head[b + 1] - head[a + 1])) / 2); }
      for (const v of area.values()) { expect(v, `${o.mesh.name} from ${back} m`).toBeGreaterThan(2.7); expect(v, `${o.mesh.name} from ${back} m`).toBeLessThan(2.8); } if (area.size > 3) seen.add(o.mesh.name);
    }
    expect([...seen].sort()).toEqual(["real-meadow-0", "real-meadow-1", "real-meadow-2"]);
  });

  it("shrink to nothing before they become blades again, and leave their colour to all of these", () => {
    const daisies = find((thick, kind) => thick > 0.8 && kind === 0), last = blades(daisies, 29), after = blades(daisies, 34), other = blades(bare(), 34);
    // A pixel is five centimetres there: the widest side of what is left of a flower is less than half of one.
    expect(last.heads[0]).toBeGreaterThan(0); expect(last.wide).toBeLessThan(0.025); expect(after.heads).toEqual(FLOWERS.map(() => 0));
    expect(light(after.tips, 0) / light(other.tips, 0)).toBeGreaterThan(1.35); expect(after.tips[2] / after.tips[1]).toBeGreaterThan((other.tips[2] / other.tips[1]) * 1.25);
  });

  describe("on the turf far off", () => {
    vi.stubGlobal("document", { baseURI: "http://localhost/" });
    const nodes = new FrameUniforms().nodes, camera = new THREE.PerspectiveCamera(), sheet = new THREE.BufferGeometry(); for (const [name, size] of [["position", 3], ["even", 2], ["slide", 4]] as const) sheet.setAttribute(name, new THREE.BufferAttribute(new Float32Array(size), size)); for (const name of ["skinA", "skinB", "skinC"]) sheet.setAttribute(name, new THREE.BufferAttribute(new Uint32Array(4), 4));
    /** The ground of the game as it is drawn beyond the near nets, before any photo has arrived: every matter in its mean colour. */
    const material = (): THREE.NodeMaterial => {
      const stuff = new Stuff({} as THREE.WebGPURenderer, { size: 512, blocks: "bc7" }), layers = Math.max(...Object.values(TILES).map((t) => t.layer)) + 1, even = (): THREE.DataArrayTexture => { const t = new THREE.DataArrayTexture(new Float32Array(layers * 4).fill(0.5), 1, 1, layers); t.type = THREE.FloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
      stuff.colour.value = even(); stuff.surface.value = even(); const u = groundUniforms(), v = sheetVertex("far", u), m = new THREE.NodeMaterial(); u.form.value = 0; m.fog = false; m.positionNode = v.local; m.vertexNode = v.clip;
      m.colorNode = shadeGround({ maps: stuff, table: new MatterTable(stuff).texture, noise, sky, nodes, ground: u, reach: uniform(22), blades: uniform(new THREE.Vector2(14, 47)) }, v.pixel, false, 0); return m;
    };
    /** The middles of all that turf, as pixels of the ground. */
    const squares = once(() => {
      const list = [...turf()].map(([key, [y, ...words]]) => { const [x, z] = key.split(",").map(Number); return { x, y, z, words }; }), four = (of: (l: (typeof list)[number]) => number[]): Float32Array => Float32Array.from(list.flatMap(of)), at = four(({ x, z }) => [x + 0.5, z + 0.5, 0, 0]);
      const given: Record<string, Numbers> = { Place: four(({ x, y, z }) => [x + 0.5, y, z + 0.5, 0]), Out: four(() => [0, 1, 0, 1]), Flat: four(({ x, y, z }) => [x + 0.5, y, z + 0.5, 0.5]), Cell: four(({ x, y, z }) => [x, y - 1, z, 0.5]), Light: four(() => [1, 0, 0, 0]), Words: Uint32Array.from(list.flatMap((l) => l.words)) };
      return { given, at, count: list.length, field: ask(list.length, [at], (p) => { const m = meadowAt(noise, p.xy).toVar(), d = driftAt(noise, p.xy, m.w); return vec4(d.x, d.y, blondAt(m, p.z.greaterThan(0.5)), m.y); }) };
    });
    const drawn = once(() => new Stages(material(), sheet, camera)), ON = [12, 30, 95, 137] as const, OFF = [0, 0, 0, 0] as const;
    const wind = (time: number): Float32Array => ask(squares().count, [squares().at], (p) => vec4(windAt(noise, p.xy, float(time)), 0, 0)), some = (is: (i: number) => boolean): number[] => Array.from({ length: squares().count }, (_, i) => i).filter(is);
    /** Its colours from a height above the plain. */
    const seen = (high: number, time: number, on: readonly [number, number, number, number]): Float32Array => {
      const { given, count } = squares(), { pixel } = drawn(); camera.position.set(336, 51 + high, 96); camera.updateMatrixWorld(true); nodes.time.value = time; const was = farMeadow.value.clone(); farMeadow.value.set(...on);
      try { return pixel.run(Object.fromEntries(pixel.inputs.map(({ name, size, whole }) => [name, given[name.replace("v_groundfar", "")] ?? new (whole ? Uint32Array : Float32Array)(count * size)])), count).color.slice(0, count * 4); } finally { farMeadow.value.copy(was); }
    };

    it("go on where no blade stands, in their own colour, and end before the blocks do", () => {
      const { count, field } = squares(); expect(count).toBeGreaterThan(400); const plain = seen(60, 12, OFF), now = seen(60, 12, ON), k = (i: number, c: number): number => now[i * 4 + c] / plain[i * 4 + c], mean = (of: number[], c: number): number => of.reduce((s, i) => s + k(i, c), 0) / of.length;
      const gold = some((i) => field[i * 4] > 0.8 && field[i * 4 + 1] === 1 && field[i * 4 + 3] > 0.75), none = some((i) => field[i * 4] === 0 && field[i * 4 + 2] === 0), dry = some((i) => field[i * 4] === 0 && field[i * 4 + 2] > 0.6);
      expect(gold.length).toBeGreaterThan(8); expect(mean(gold, 0)).toBeGreaterThan(1.7); expect(mean(gold, 1)).toBeGreaterThan(1.3); expect(mean(gold, 2)).toBeLessThan(mean(gold, 1) * 0.85);
      expect(none.length).toBeGreaterThan(100); for (const i of none) { expect(k(i, 0)).toBeCloseTo(k(i, 1), 3); expect(k(i, 0)).toBeGreaterThan(0.92); expect(k(i, 0)).toBeLessThan(1.12); }
      expect(dry.length).toBeGreaterThan(5); expect(mean(dry, 0) / mean(dry, 1)).toBeGreaterThan(1.05); expect(mean(dry, 0)).toBeLessThan(1.7);
      // Right over it single flowers show all this, and from where the round net begins there is nothing left of it: to the last bit what phones and WebGL 2 have.
      expect(seen(137.5, 12, ON)).toEqual(seen(137.5, 12, OFF)); expect(seen(60, 40, OFF)).toEqual(plain);
    });

    it("lie under the same wind as the blades, which moves their light by a seventh and not its mean", () => {
      // Bare earth between the grass knows no wind.
      const { field } = squares(), plain = seen(60, 12, OFF), open = some((i) => field[i * 4] === 0 && field[i * 4 + 2] === 0 && field[i * 4 + 3] > 0.75); let low = 9, high = 0, sum = 0, n = 0;
      for (const time of [3, 12, 40, 71]) { const now = seen(60, time, ON), w = wind(time); for (const i of open) { const k = now[i * 4 + 1] / plain[i * 4 + 1]; expect(k).toBeCloseTo((Math.min(w[i * 4], 1.25) - 0.5) * SWEEP + 1, 2); low = Math.min(low, k); high = Math.max(high, k); sum += k; n++; } }
      expect(high - low).toBeGreaterThan(0.1); expect(high - low).toBeLessThan(0.2); expect(Math.abs(sum / n - 1)).toBeLessThan(0.03);
      const next = seen(60, 12 + 1 / 60, ON), now = seen(60, 12, ON); for (const i of open) expect(Math.abs(next[i * 4 + 1] / now[i * 4 + 1] - 1)).toBeLessThan(0.02);
    });

    it("pale where one pixel holds more turf than they are wide, or they would crawl", () => {
      const { count, at } = squares(), far = (foot: number): Float32Array => ask(count, [at], (p) => vec4(meadowFar(noise, p.xy, vec3(0.08, 0.1, 0.04), meadowAt(noise, p.xy).toVar(), { time: float(12), dist: float(60), foot: float(foot), sky: float(1), straw: p.z.greaterThan(0.5) }), 1)), spread = (c: Float32Array): number => { let low = 9, high = 0; for (let i = 0; i < count; i++) { low = Math.min(low, c[i * 4]); high = Math.max(high, c[i * 4]); } return high - low; };
      const steps = [0, 6, 9, 14].map((f) => spread(far(f))); expect(steps[0]).toBeGreaterThan(0.05); expect(steps[1]).toBeLessThan(steps[0]); expect(steps[2]).toBeLessThan(steps[1]); expect(steps[3]).toBeLessThan(1e-6);
    });

    it("break up into no dots where a pixel holds more than the finest of the turf, and stay as bright", () => {
      // The middles of drifts, away from rims and dry places: from there to half a metre on, how much does the light change?
      const side = 300, n = side * side, at = Float32Array.from({ length: n * 4 }, (_, i) => [136 + ((i >> 2) % side) * 1.013, -103 + Math.floor((i >> 2) / side) * 1.027, 0, 0][i & 3]);
      const look = (foot: number): { worst: number; mean: number } => {
        const c = ask(n, [at], (p) => { const straw = p.z.greaterThan(0.5), next = p.xy.add(vec2(0, 0.5)), lit = (xz: typeof p) => meadowFar(noise, xz, vec3(0.08, 0.1, 0.04), meadowAt(noise, xz).toVar(), { time: float(12), dist: float(60), foot: float(foot), sky: float(1), straw }).dot(vec3(0.2126, 0.7152, 0.0722)), thick = (xz: typeof p) => driftAt(noise, xz, float(0.5), float(foot)).x; return vec4(lit(p.xy), lit(next), min(thick(p.xy), thick(next)), blondAt(meadowAt(noise, p.xy).toVar(), straw)); });
        const jumps: number[] = []; let sum = 0; for (let i = 0; i < n * 4; i += 4) if (c[i + 2] > 0.97 && c[i + 3] === 0) { jumps.push(Math.abs(Math.log(c[i] / c[i + 1]))); sum += c[i]; } expect(jumps.length).toBeGreaterThan(1000);
        return { worst: jumps.sort((a, b) => a - b)[Math.floor(jumps.length * 0.99)], mean: sum / jumps.length };
      }, close = look(0.01), off = [1, 3].map(look);
      expect(close.worst, "thin places are seen from near").toBeGreaterThan(0.3); for (const o of off) { expect(o.worst).toBeLessThan(0.12); expect(Math.abs(o.mean / close.mean - 1)).toBeLessThan(0.02); }
    });

    it.each<[number, (r: number, g: number, b: number) => boolean]>([[0, (r, g, b) => r > 1.5 && g > 1.3 && b > r], [2, (r, g, b) => b > g * 2 && r > g * 1.1], [3, (r, g, b) => r > g * 1.25 && b > g * 1.5 && g < 1.25]])("have a colour of their own from afar: kind %i", (kind, right) => {
      const { field } = squares(), plain = seen(60, 12, OFF).slice(), now = seen(60, 12, ON), of = some((i) => field[i * 4] > 0.8 && field[i * 4 + 1] === kind && field[i * 4 + 3] > 0.75), k = [0, 1, 2].map((c) => of.reduce((s, i) => s + now[i * 4 + c] / plain[i * 4 + c], 0) / of.length);
      expect(of.length).toBeGreaterThan(8); expect(right(k[0], k[1], k[2]), `${FLOWERS[kind].name}: ${k.map((v) => v.toFixed(2)).join(" ")}`).toBe(true);
    });

    it("begin where single flowers end and are over before the blocks are, on every tier, and nowhere on a phone", () => {
      for (const tier of ["high", "medium", "low"] as const) {
        const q = profileFor(tier, false); stand(PLAIN, { to: 1, tier }); const [x, y, z, w] = farMeadow.value.toArray() as number[];
        expect(x).toBeGreaterThan(0); expect(y).toBeGreaterThan(x); expect(y, `${tier}: blades take the colour over`).toBeLessThan(planOf(q).end); expect(z).toBeGreaterThan(y); expect(w).toBeGreaterThan(z); expect(w).toBeLessThanOrEqual(q.viewDistance * 0.95 + 1e-6);
        stand(PLAIN, { to: 1, tier: tier === "high" ? "medium" : tier, mobile: true }); expect(farMeadow.value.toArray()).toEqual([0, 0, 0, 0]);
      }
    });

    it("are unknown to WebGL 2 and to phones, which keep every read they had, and cost a desktop one more for a blade and three for turf", () => {
      const reads = (text: string): number => [...text.matchAll(/\b(texture(Sample\w*|Lod|Grad|Load)?|texelFetch)\s*\(/g)].length, ground = material(), turfOn = (mobile: boolean, webgl: boolean): ReturnType<typeof shaderText> => { stand(PLAIN, { to: 1, mobile, tier: mobile ? "medium" : "high" }); return shaderText(ground, webgl, sheet); }, gpu = turfOn(false, false), gl = turfOn(false, true), pocket = turfOn(true, false); for (const t of [gpu, gl, pocket]) expect(readUnset(t.fragment)).toEqual([]);
      expect(gpu.reads(farMeadow)).toBe(true); for (const t of [gl, pocket]) { expect(t.reads(farMeadow)).toBe(false); expect(reads(gpu.fragment) - reads(t.fragment)).toBe(3); }
      // How much turf a pixel holds comes from the slopes of the place, which are 0 in all that is run here. So the text has to say that the drifts are given it.
      const foot = /log2\(\s*\(?\s*max\(\s*(\w+)\s*,/.exec(gpu.fragment)?.[1], sizes = new RegExp(`\\b${foot} = max\\( length\\( (\\w+) \\), length\\( (\\w+) \\) \\)`).exec(gpu.fragment); expect(foot).toBeDefined(); expect(sizes, `${foot} is the size of a pixel`).not.toBeNull(); for (const [i, slope] of ["dpdx", "dpdy"].entries()) expect(gpu.fragment).toMatch(new RegExp(`\\b${sizes![i + 1]} = -?\\(?\\s*-?\\s*${slope}\\(`));
      const text = (mobile: boolean, webgl: boolean): ReturnType<typeof shaderText> => { const { material: m, geometry } = stand(PLAIN, { to: 1, mobile, tier: mobile ? "medium" : "high" }).meadow.meshes[0]; return shaderText(m as THREE.Material, webgl, geometry); }, desk = text(false, false), phone = text(true, false), old = text(false, true);
      expect(readUnset(desk.vertex)).toEqual([]); expect(readUnset(desk.fragment)).toEqual([]); expect(desk.vertex).toContain("vMeadowHead"); for (const t of [phone, old]) { expect(t.vertex + t.fragment).not.toContain("vMeadowHead"); expect(t.reads(farMeadow)).toBe(false); } expect(reads(desk.vertex) - reads(phone.vertex)).toBe(1); expect(reads(desk.fragment)).toBe(reads(phone.fragment));
    });
  });
});

describe("a meadow", () => {
  it("is closed turf, with bare earth in few places", () => {
    const m = new THREE.MeshBasicNodeMaterial(), g = new THREE.PlaneGeometry(); g.setAttribute("spot", new THREE.Float32BufferAttribute(new Float32Array(8), 2)); m.colorNode = meadowAt(noise, attribute("spot", "vec2")); const st = new Stages(m, g), n = 200, spots = new Float32Array(n * n * 2);
    for (let i = 0; i < n * n; i++) { spots[i * 2] = (i % n) * 2.37 - 300; spots[i * 2 + 1] = Math.floor(i / n) * 2.41 + 100; }
    const given: Record<string, Numbers> = {}; for (const slot of st.pixel.inputs) given[slot.name] = slot.size === 2 ? spots : new Float32Array(n * n * slot.size); const { color } = st.pixel.run(given, n * n); let bare = 0; for (let i = 0; i < n * n; i++) if (color[i * 4 + 1] < 0.35) bare++;
    expect(bare).toBeGreaterThan(0); expect(bare / (n * n)).toBeLessThan(0.015);
  });

  it("moves no blade when one walks, whatever the number of its bends", () => {
    // Feet only: where there are few bends a stalk is drawn from its head on.
    const roots = (eye: Place): Map<string, number[]> => { const s = stand(eye, { ground: [PLAIN[0], PLAIN[1] - 1.6, PLAIN[2]], to: 2.8, yaw: 160, pitch: -45 }), out = new Map<string, number[]>(); for (const o of alive(s, "meadow")) { const z = o.g.getAttribute("position"), feet = corners(o, 0); for (let i = 0; i < o.count; i++) for (const k of feet) { const at = i * o.each + k; if (o.v.vMeadowShade[at * 4 + 3] !== 0) continue; const l = o.at(at), r = o.at(at + 1); out.set(`${wordsOf(o, i).join()} ${z.getZ(k)}`, l.map((x, c) => (x + r[c]) / 2)); } } return out; };
    const here = roots(PLAIN), there = roots([PLAIN[0] + 1.4, PLAIN[1] + 5, PLAIN[2] + 3.1]); let seen = 0, most = 0; for (const [key, a] of here) { const b = there.get(key); if (b) { seen++; most = Math.max(most, apart(a, b)); } }
    expect(seen).toBeGreaterThan(500); expect(most).toBeLessThan(0.001);
  });

  it.each<[string, Look, tufts: number, sward: number]>([["among the tufts", { from: 3.4, to: 5.8 }, 100, 0], ["where the sward ends", { from: 6, to: 8.5 }, 0, 100], ["on the low tier", { from: 2, to: 5.8, tier: "low" }, 100, 100], ["on a phone", { from: 2, to: 5.8, tier: "medium", mobile: true }, 100, 0]])("lets no blade appear or vanish at once %s: whoever joins the list or leaves it has no width at that moment", (_, ring, tufts, sward) => {
    // The list is made anew after half a metre. Until then the old one is drawn from the new place.
    const look: Look = { ground: PLAIN, yaw: 160, pitch: -22, ...ring }, step = 0.49, yaw = (160 * Math.PI) / 180, on: Place = [PLAIN[0] - Math.sin(yaw) * step, PLAIN[1], PLAIN[2] - Math.cos(yaw) * step];
    const list = (s: Stand, eye: Place): Map<string, Map<string, number>> => { const out = new Map<string, Map<string, number>>(); s.eye.set(eye[0], eye[1], eye[2]); for (const o of alive(s, "meadow")) widths(o, o.v, out); return out; };
    const back = stand(PLAIN, look), ahead = stand(on, look), old = list(back, on), fresh = list(ahead, on), changed = [0, 0]; let most = 0;
    for (const [a, b] of [[old, fresh], [fresh, old]] as const) for (const [side, blades] of a) { const others = b.get(side); if (others) for (const [blade, wide] of blades) if (!others.has(blade)) { changed[parseInt(blade, 10) < TUFTS ? 0 : 1]++; most = Math.max(most, wide); } }
    expect(changed[0]).toBeGreaterThanOrEqual(tufts); expect(changed[1]).toBeGreaterThanOrEqual(sward); expect(most).toBeLessThan(0.0005);
  });

  it("grows into no wall and no trunk, and walks with the wind without a jerk", () => {
    for (const [name, place, yaw] of [["forest", FOREST, 40], ["plain", PLAIN, 160]] as const) {
      const s = stand(place, { to: 9, yaw, pitch: -25, walled: true }), steps: number[] = [], waves: number[] = []; let inside = 0, level = 0, buried = 0;
      for (const o of alive(s, "meadow")) {
        const tips = corners(o, 1), feet = corners(o, 0), later = (seconds: number): Record<string, Float32Array> => { s.clock.value = 12 + seconds; const v = o.run(); s.clock.value = 12; return v; }, next = later(1 / 60), then = later(1.5);
        for (let i = 0; i < o.count; i++) for (const [blade, k] of tips.entries()) {
          // The rim of a block is worn round, so its turf is measured by the foot of the blade.
          const n = i * o.each + k, at = o.at(n), [side] = wordsOf(o, i); if (at[1] > ((side >>> 10) & 255) + 1 && solid(...at)) inside++; if (((side >>> 18) & 7) === 2) { level++; if (at[1] < o.at(i * o.each + feet[blade])[1] - 0.02 && solid(...at)) buried++; }
          steps.push(apart(at, o.where(next, n))); waves.push(apart(at, o.where(then, n)));
        }
      }
      const all = steps.length, most = (list: number[], share: number): number => list.sort((a, b) => a - b)[Math.min(all - 1, Math.floor(all * share))];
      expect(all, name).toBeGreaterThan(1000); expect(inside, name).toBe(0); expect(buried / level, name).toBeLessThan(0.008);
      expect(most(steps, 0.99), name).toBeLessThan(0.009); expect(most(steps, 1), name).toBeLessThan(0.02); expect(most(waves, 0.95), `${name}: there is a wind`).toBeGreaterThan(0.01);
    }
  });

  it("stands on a worn edge the same way from near and far, while the light there forgets the edge", () => {
    // Over which metres the light forgets it is one number for all. So one and the same blade is asked twice, before and behind them.
    const s = stand(PLAIN, { to: 9, yaw: 160, pitch: -25 }), lumps = (s.meadow as unknown as { d: { ground: { lumps: { value: THREE.Vector2 } } } }).d.ground.lumps.value; let most = 0, lit = 0, points = 0;
    for (const o of alive(s, "meadow")) { lumps.set(1e5, 2e5); const near = o.run(); lumps.set(-2, -1); const far = o.run(); for (let i = 0; i < o.total; i++) { points++; most = Math.max(most, apart(o.where(near, i), o.where(far, i))); if (Math.hypot(...[0, 1, 2].map((k) => near.vMeadowNormal[i * 4 + k] - far.vMeadowNormal[i * 4 + k])) > 0.03) lit++; } }
    expect(points).toBeGreaterThan(10_000); expect(lit).toBeGreaterThan(200); expect(most).toBeLessThan(1e-4);
  });

  it("has few heads of seeds, none far off, and nothing pale but its flowers", () => {
    // `stalks`: all that would bear a head, however thin they have become.
    const heads = (from: number, to: number): { stalks: number; share: number; pale: number } => { const s = stand(PLAIN, { from, to, yaw: 160, pitch: -12 }); let blades = 0, stalks = 0, seeds = 0, pale = 0; for (const o of alive(s, "meadow")) { const tips = corners(o, 1); for (let i = 0; i < o.count; i++) for (const k of tips) { const n = i * o.each + k; blades++; if (o.v.vMeadowThin[n * 2 + 1] > 0.5) { stalks++; if (apart(o.at(n - 1), o.at(n - 2)) > 1e-5) seeds++; } if (light(o.v.vMeadowColor, n * 3) > 0.26) pale++; } } expect(blades).toBeGreaterThan(1000); return { stalks, share: seeds / blades, pale: pale / blades }; };
    const near = heads(0, 3.2), far = heads(17, 18); expect(near.share).toBeGreaterThan(0); expect(near.share).toBeLessThan(0.02); expect(near.pale).toBeLessThan(0.02); expect(far.stalks).toBeGreaterThan(0); expect(far.share).toBe(0); expect(far.pale).toBeLessThan(0.02);
  });

  it("costs a phone not one blade more than before, side by side with every block", () => {
    // Before: twelve patches of forty blades at the most, by this share. No sward. In the wood there are banks; on the plain one lies on the turf, with its squares right before the eye.
    const before = { medium: { half: 3.4, most: 0.34 }, low: { half: 2.6, most: 0.18 } }; let seen = 0, sides = 0; for (const tier of ["medium", "low"] as const) for (const [place, yaw, pitch] of [[FOREST, 40, -20], [PLAIN, 160, -5], [[PLAIN[0], PLAIN[1] - 1.25, PLAIN[2]], 160, -20]] as const) {
      const s = stand(place, { mobile: true, tier, to: 16, yaw, pitch }), p = before[tier], listed = new Map<number, number>(), origin = s.meadow.meshes[0].position;
      for (const m of s.meadow.meshes) { const g = m.geometry as THREE.InstancedBufferGeometry; for (let i = 0; i < g.instanceCount; i++) { const [side, patch] = wordsOf({ g }, i); expect(patch).toBeLessThan(TUFTS); listed.set(side, (listed.get(side) ?? 0) + 1); } }
      for (const [w, n] of listed) {
        const face = (w >>> 18) & 7, away = Math.hypot(origin.x + (w & 31) + 0.5 + (((w >>> 23) & 15) - 8) * 32 - place[0], ((w >>> 10) & 255) + (face === 2 ? 1.15 : 0.7) - place[1], origin.z + ((w >>> 5) & 31) + 0.5 + ((w >>> 27) - 8) * 32 - place[2]);
        const share = (p.most / (1 + (Math.max(0, away - 0.9) / p.half) ** 2)) * (face === 2 ? 1 : 0.75); seen++; if (face !== 2) sides++; expect(n, `${tier} at ${away.toFixed(2)} m`).toBeLessThanOrEqual(Math.max(1, Math.min(12, Math.ceil(share * 12 - 1e-9))));
      }
      expect((s.meadow.meshes[0].geometry as THREE.InstancedBufferGeometry).index!.count / 3).toBe(40 * 5);
    }
    expect(seen).toBeGreaterThan(300); expect(sides).toBeGreaterThan(20);
  });

  it("stays within what each tier may spend, and its blades within the numbers a side has", () => {
    const count = (look: Look): number => stand(PLAIN, { to: 60, yaw: 160, pitch: -5, ...look }).meadow.triangles, all = { high: count({}), medium: count({ tier: "medium" }), low: count({ tier: "low" }), phone: count({ mobile: true, tier: "medium" }), phoneLow: count({ mobile: true, tier: "low" }) };
    expect(all.high).toBeLessThan(600000); expect(all.medium).toBeLessThan(305000); expect(all.low).toBeLessThan(97000); expect(all.phone).toBeLessThan(58000); expect(all.phoneLow).toBeLessThan(23000);
    // And every tier has a meadow, the better one the richer.
    const [high, medium, low, phone, phoneLow] = Object.values(all); expect(high).toBeGreaterThan(medium); expect(medium).toBeGreaterThan(low); expect(low).toBeGreaterThan(phone); expect(phone).toBeGreaterThan(phoneLow); expect(phoneLow).toBeGreaterThan(10000);
    expect(PATCH * (TUFTS + SWARD)).toBeLessThanOrEqual(1024);
  });
});
