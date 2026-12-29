/**
 * Trees and plants of Real, asked of their own shaders over pieces of the real land. Do leaves keep by their block and out of what is solid,
 * is a tree bright where the sun stands, does everything come out as a number, and do both kinds of shaders hold together.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import type { FrameView } from "../../src/contract";
import { sunAtOf } from "../../src/render/core/evening";
import { profileFor } from "../../src/render/core/quality";
import { BODY, OUT } from "../../src/render/styles/real/ground/crowns";
import { GROWN, flora } from "../../src/render/styles/real/ground/flora";
import { lightOver } from "../../src/render/styles/real/ground/foliage";
import { CUT, KINDS, PARTS, ROWS, TEXELS, cookbook, tipOf, type Part, type RowName } from "../../src/render/styles/real/ground/recipes";
import { uniform, vec4 } from "../../src/render/styles/real/tsl";
import { BIRCHES, FOREST, PEAKS, PLAIN, SHRUB, alive, apart, light, painted, sky, solid, stand, type Grown, type Place } from "./foliage-rig";
import { shaderText } from "./shader-text";
import { readUnset } from "./shader-unset";
import { Stages, type Numbers } from "./stage-run";

const wrong = (all: Record<string, Float32Array>, count: number): string[] => Object.entries(all).filter(([, a]) => { for (let i = 0, n = Math.min(a.length, count * 4); i < n; i++) if (!Number.isFinite(a[i])) return true; return false; }).map(([name]) => name);
/** Every card of leaves: its instance, the numbers of its corners, `rows` along the twig by `columns` across. Those that have no size are left out: they have no width, while the wind still takes their tip some centimetres farther than their foot. */
function cards(o: Grown): { i: number; corner: (row: number, column: number) => number; rows: number; columns: number }[] {
  const out = [], columns = o.each / 4 === 9 ? 3 : 2, rows = o.each / 4 / columns, p = o.v.vCrownPlace;
  for (let i = 0; i < o.count; i++) for (let c = 0; c < 4; c++) { const corner = (row: number, column: number): number => i * o.each + (c * rows + row) * columns + column, a = corner(rows - 1, 0) * 3, b = corner(rows - 1, columns - 1) * 3; if (Math.hypot(p[a] - p[b], p[a + 1] - p[b + 1], p[a + 2] - p[b + 2]) > 0.005) out.push({ i, corner, rows, columns }); }
  return out;
}

describe("the light on what grows", () => {
  it("comes from where the sky has it, at every hour", () => {
    const m = new THREE.MeshBasicNodeMaterial(), sun = uniform(new THREE.Vector3()); m.colorNode = vec4(lightOver({ sunDir: sun } as never), 1); const st = new Stages(m, new THREE.PlaneGeometry());
    for (const phase of [0.02, 0.12, 0.25, 0.4, 0.48, 0.6, 0.75, 0.9]) {
      const s = sunAtOf(phase); (sun.value as THREE.Vector3).set(s.x, s.y, s.z); sky.update({ time: 1, dt: 1, dayPhase: phase, sunDir: s, hush: 0, camera: { x: 0, y: 60, z: 0 }, actors: [] } as unknown as FrameView);
      const given: Record<string, Numbers> = {}; for (const slot of st.pixel.inputs) given[slot.name] = new Float32Array(slot.size); const { color } = st.pixel.run(given, 1), L = sky.lightDir.value as THREE.Vector3;
      expect(Math.hypot(color[0] - L.x, color[1] - L.y, color[2] - L.z), `phase ${phase}`).toBeLessThan(1e-3);
    }
  });
});

describe("a crown", () => {
  it.each([["oak", 1, FOREST, 40, 20], ["birch", 2, BIRCHES, 20, 20], ["spruce", 3, PEAKS, 20, 0]] as const)("of %s keeps its leaves by their own block", (name, kind, place, yaw, pitch) => {
    const s = stand(place, { to: 26, yaw, pitch }), base = s.crowns.meshes[0].position; let points = 0, over = 0, most = 0, wood = 0;
    for (const o of alive(s, "crowns")) {
      const leaf = o.g.getAttribute("leaf").array, at = o.v.vCrownPlace;
      for (const { i, corner, rows, columns } of cards(o)) {
        const w = leaf[i * 4], around = leaf[i * 4 + 2], tag = leaf[i * 4 + 3]; if (((w >>> 18) & 3) !== kind) continue;
        const cell = [base.x + (w & 31) + (((tag >>> 16) & 15) - 8) * 32, (w >>> 10) & 255, base.z + ((w >>> 5) & 31) + (((tag >>> 20) & 15) - 8) * 32], room = [14, 12, 16, 10, 22, 4].map((b, k) => ((w >>> (20 + k)) & 1 ? OUT : (around >>> b) & 1 ? 0.5 : 0));
        for (const [du, dt] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const u = (0.5 + du * BODY.across) * (columns - 1), t = (BODY.at + dt * BODY.along) * (rows - 1), u0 = Math.min(columns - 2, Math.floor(u)), t0 = Math.min(rows - 2, Math.floor(t)), a = u - u0, b = t - t0, p = [0, 1, 2].map((k) => (at[corner(t0, u0) * 3 + k] * (1 - a) + at[corner(t0, u0 + 1) * 3 + k] * a) * (1 - b) + (at[corner(t0 + 1, u0) * 3 + k] * (1 - a) + at[corner(t0 + 1, u0 + 1) * 3 + k] * a) * b);
          const past = Math.max(...p.map((x, k) => Math.max(x - cell[k] - 1 - room[k * 2], cell[k] - room[k * 2 + 1] - x))); points++; if (past > 0.12) over++; most = Math.max(most, past); if (solid(p[0], p[1], p[2])) wood++;
        }
      }
    }
    // A few reach a trunk that stands across the corner of their block.
    expect(points, `there is ${name}`).toBeGreaterThan(2000); expect(over / points).toBeLessThan(0.005); expect(most).toBeLessThan(0.35); expect(wood / points).toBeLessThan(0.008);
  });

  it("is bright toward the sun and dark away from it, light at its rim and dim in its middle, and changes slowly as the sun moves", () => {
    const s = stand(FOREST, { to: 26, yaw: 40, pitch: 20, phase: 0.12 }), L = sky.lightDir.value as THREE.Vector3, was = L.clone(), sums = { sunny: [0, 0], shady: [0, 0], rim: [0, 0], middle: [0, 0] }, add = (k: keyof typeof sums, x: number): void => { sums[k][0] += x; sums[k][1]++; }; let most = 0, all = 0;
    for (const o of alive(s, "crowns")) {
      const deep = o.v.vCrownDeep, ball = o.v.vCrownWay, out = o.v.vCrownOut; L.applyAxisAngle(new THREE.Vector3(0, 0, 1), 0.005).normalize(); const later = o.run().vCrownDeep; L.copy(was);
      for (let i = 0; i < o.total; i++) { const x = deep[i * 2], to = ball[i * 4] * L.x + ball[i * 4 + 1] * L.y + ball[i * 4 + 2] * L.z; if (to > 0.5) add("sunny", x); else if (to < -0.5) add("shady", x); if (out[i * 4 + 3] > 0.95) add("rim", x); else if (out[i * 4 + 3] < 0.5) add("middle", x); most = Math.max(most, Math.abs(later[i * 2] - x)); all++; }
    }
    const mean = (k: keyof typeof sums): number => { expect(sums[k][1], k).toBeGreaterThan(300); return sums[k][0] / sums[k][1]; };
    expect(mean("sunny")).toBeGreaterThan(mean("shady") * 2); expect(mean("rim")).toBeGreaterThan(mean("middle") * 1.4);
    // A second of the day. With hard borders between the cells a corner loses four tenths of its light at once.
    expect(all).toBeGreaterThan(5000); expect(most).toBeGreaterThan(0); expect(most).toBeLessThan(0.03);
  });

  it("owns as many different sprays as it draws, and their relief runs along the twig on either side of every card", () => {
    // Those that have only begun to grow sway farther than they are long.
    const flat = stand(FOREST, { to: 7, yaw: 40, pitch: 20 }), tilt = [0, 1].map((relief) => alive(stand(FOREST, { to: 7, yaw: 40, pitch: 20, relief }), "crowns")); let seen = 0, against = 0;
    for (const [n, o] of alive(flat, "crowns").entries()) {
      const at = o.v.vCrownPlace, list = cards(o), places = new Set(list.map(({ corner, rows, columns }) => [corner(0, 0), corner(rows - 1, columns - 1)].flatMap((k) => [0, 1, 2].map((c) => at[k * 3 + c].toFixed(4))).join())); expect(places.size).toBe(list.length);
      for (const front of [1, 0]) { const both = tilt.map((t) => painted(t[n], front)), [low, high] = both.map((p) => p.realNormal); for (const { corner, rows } of list) { const a = corner(0, 0) * 3, b = corner(rows - 1, 0) * 3; if (!both.every((p) => p.kept[a / 3]) || Math.hypot(at[b] - at[a], at[b + 1] - at[a + 1], at[b + 2] - at[a + 2]) < 0.2) continue; const along = [0, 1, 2].reduce((sum, c) => sum + (high[a + c] - low[a + c]) * (at[b + c] - at[a + c]), 0); seen++; if (along <= 0) against++; } }
    }
    expect(seen).toBeGreaterThan(200); expect(against).toBe(0);
  });

  it.each(["high", "medium", "low"] as const)("drops no spray of the %s tier that can still be seen, when one walks", (tier) => {
    const yaw = (40 * Math.PI) / 180, look = { yaw: 40, pitch: 0, tier };
    const middle = (g: THREE.InstancedBufferGeometry, base: THREE.Vector3, i: number): Place => { const leaf = g.getAttribute("leaf").array, w = leaf[i * 4], tag = leaf[i * 4 + 3]; return [base.x + (w & 31) + (((tag >>> 16) & 15) - 8) * 32 + 0.5, ((w >>> 10) & 255) + 0.5, base.z + ((w >>> 5) & 31) + (((tag >>> 20) & 15) - 8) * 32 + 0.5]; };
    /** Which patches of every block are listed at `eye`, and which of them have a size when they are drawn from `on`. */
    const list = (eye: Place, on: Place): Map<string, { listed: Set<number>; seen: Set<number> }> => {
      const s = stand(eye, { ...look, to: 10 }), out = new Map<string, { listed: Set<number>; seen: Set<number> }>(); s.eye.set(on[0], on[1], on[2]);
      for (const o of alive(s, "crowns")) {
        const tags = o.g.getAttribute("leaf").array, own = (i: number) => { const key = middle(o.g, o.mesh.position, i).join(); let m = out.get(key); if (!m) out.set(key, (m = { listed: new Set(), seen: new Set() })); return m; };
        for (let i = 0; i < o.count; i++) own(i).listed.add(tags[i * 4 + 3] >>> 24); for (const { i } of cards(o)) own(i).seen.add(tags[i * 4 + 3] >>> 24);
      }
      return out;
    };
    // One walks up to the nearest crown. The list is made anew after seven tenths of a metre along the axes; until then the old one is drawn from the new place.
    const wood = stand(FOREST, { ...look, pitch: 20, to: 26 }).crowns.meshes[0], leaf = middle(wood.geometry as THREE.InstancedBufferGeometry, wood.position, 0), before = (back: number): Place => [leaf[0] + Math.sin(yaw) * back, leaf[1], leaf[2] + Math.cos(yaw) * back]; let dropped = 0; const seen: string[] = [];
    for (const back of [2.6, 3.4, 5, 7.4, 7.9]) {
      const on = before(back - 0.49), old = list(before(back), on), fresh = list(on, on);
      for (const [a, b] of [[old, fresh], [fresh, old]] as const) for (const [block, mine] of a) { const others = b.get(block); if (others) for (const patch of mine.listed) if (!others.listed.has(patch)) { dropped++; if (mine.seen.has(patch)) seen.push(`${patch} at ${apart(block.split(",").map(Number), on).toFixed(2)} m`); } }
    }
    expect(dropped).toBeGreaterThan(20); expect(seen).toEqual([]);
  });

  it("spends the bulge of its cards only where there are triangles for it", () => {
    const near = (tier: "high" | "medium" | "low", mobile = false): number => (stand(FOREST, { to: 4, tier, mobile }).crowns.meshes[0].geometry as THREE.InstancedBufferGeometry).drawRange.count / 3;
    expect([near("high"), near("medium"), near("low"), near("medium", true), near("low", true)]).toEqual([32, 32, 16, 16, 16]);
    const s = stand(FOREST, { to: 4 }), g = s.crowns.meshes[0].geometry as THREE.InstancedBufferGeometry; s.crowns.tune(profileFor("low", false)); expect(g.drawRange).toMatchObject({ start: 0, count: 48 }); s.crowns.tune(profileFor("high", false)); expect(g.drawRange).toMatchObject({ start: 48, count: 96 }); expect(g.index!.count).toBe(144);
  });
});

describe("what grows in Real", () => {
  it.each([["the forest by day", FOREST, 40, 0.25, 5, ["meadow", "crowns"]], ["the plain in the evening", PLAIN, 160, 0.47, 3.4, ["meadow", "plants"]], ["the peaks at night", PEAKS, 20, 0.75, 26, ["crowns"]], ["the birches at sunrise", BIRCHES, 20, 0.01, 8, ["crowns", "plants"]]] as const)("comes out in numbers in %s, with colours of things that grow", (name, place, yaw, phase, to, there) => {
    const s = stand(place, { to, yaw, pitch: -12, phase }); for (const what of there) expect(alive(s, what).length, `${what} in ${name}`).toBeGreaterThan(0);
    for (const what of ["meadow", "crowns", "plants"] as const) for (const o of alive(s, what)) {
      expect(wrong(o.v, o.total), `${what} in ${name}`).toEqual([]); const p = painted(o); expect(wrong(p, o.total), `${what} in ${name}`).toEqual([]); let top = 0, thin = 1; const mean = [0, 0, 0]; for (let i = 0; i < o.total; i++) { top = Math.max(top, light(p.color, i * 4)); for (let c = 0; c < 3; c++) mean[c] += p.color[i * 4 + c] / o.total; if (what === "meadow") thin = Math.min(thin, p.realThin[i]); }
      // Snow lies on the peaks, and flowers have what colour they like.
      if (what !== "plants" && place !== PEAKS) { expect(mean[0], `${what} in ${name}: more red than blue`).toBeGreaterThan(mean[2] * 1.3); expect(mean[1], `${what} in ${name}: more green than blue`).toBeGreaterThan(mean[2] * 1.5); expect(light(mean, 0), `${what} in ${name}`).toBeGreaterThan(0.02); }
      expect(top, `${what} in ${name}`).toBeGreaterThan(0.03); expect(top, `${what} in ${name}`).toBeLessThan(0.8); if (what === "meadow") expect(thin, "the shadow maps would take the blades for solid").toBeGreaterThanOrEqual(0.3);
    }
  });

  it.each([["WebGPU", false], ["WebGL 2", true]] as const)("writes shaders for %s that set what they read and mix no kinds of numbers", (_, webgl) => {
    const s = stand(FOREST, { to: 5 });
    for (const mesh of [s.meadow.meshes[0], s.crowns.meshes[0], s.crowns.cast, s.plants.meshes[0], s.plants.cast]) {
      const t = shaderText(mesh.material as THREE.Material, webgl, mesh.geometry); for (const [stage, text] of Object.entries({ vertex: t.vertex, fragment: t.fragment })) { expect(text.length, `${mesh.name} ${stage}`).toBeGreaterThan(300); expect(readUnset(text), `${mesh.name} ${stage}`).toEqual([]); if (webgl) expect(mixed(text), `${mesh.name} ${stage}`).toEqual([]); }
    }
  });
  it("knows a sum of two kinds of numbers when it sees one", () => {
    expect(mixed("float help( float a ) {\n\tint b = 1;\n\treturn a;\n}\nvoid main() {\n\tfloat a; int c; uint d;\n\ta = 1.0; c = 2;\n\ta = a + 1.0; d = d & 1u;\n}")).toEqual([]);
    expect(mixed("void main() {\n\tfloat a; int c; uint d;\n\ta = a * c; d = d & 1;\n}")).toEqual(["a * c", "d & 1"]);
  });

  it("takes the shadows of plants away with the tier that has them, and brings them back", () => {
    const { plants } = stand(PLAIN, { to: 12 }), [x, , z] = PLAIN; expect(plants.listCast(x, z)).toBe(true); expect(plants.casts).toBe(true);
    plants.tune(profileFor("low", false)); expect(plants.listCast(x, z)).toBe(false); expect(plants.casts).toBe(false);
    plants.tune(profileFor("high", false)); expect(plants.listCast(x, z)).toBe(true); expect(plants.casts).toBe(true);
  });

  it("leaves out the twigs of a dead shrub that are too fine to be drawn, and keeps its boughs", () => {
    const lengths = (from: number): { twigs: number; boughs: number } => {
      const row = ROWS.indexOf("dead_bush"), s = stand([SHRUB[0], SHRUB[1] + 1.62, SHRUB[2] + from], { ground: SHRUB, to: 1.5, yaw: 0, pitch: -8 }), book = flora(cookbook()), sums = { twigs: [0, 0], boughs: [0, 0] };
      for (const o of alive(s, "plants")) { const a = o.g.getAttribute("plant").array, p = o.g.getAttribute("position"), foot = Array.from({ length: o.each }, (_, k) => k).filter((k) => p.getY(k) === 0), tip = Array.from({ length: o.each }, (_, k) => k).filter((k) => p.getY(k) === 1), middle = (i: number, two: number[]): number[] => { const l = o.at(i * o.each + two[0]), r = o.at(i * o.each + two[1]); return l.map((x, c) => (x + r[c]) / 2); };
        for (let i = 0; i < o.count; i++) if (((a[i * 2] >>> 18) & 31) === row) { const part = (a[i * 2 + 1] >>> 16) & 63, into = part < 6 ? sums.boughs : part > 26 ? sums.twigs : null, long = book.data[(row * KINDS * book.width + part * TEXELS) * 4 + 3]; if (into && long) { into[0] += apart(middle(i, foot), middle(i, tip)); into[1]++; } } }
      expect(sums.boughs[1], `${from} m`).toBeGreaterThan(0); expect(sums.twigs[1], `${from} m`).toBeGreaterThan(0); return { twigs: sums.twigs[0] / sums.twigs[1], boughs: sums.boughs[0] / sums.boughs[1] };
    };
    const near = lengths(4), far = lengths(15); expect(far.twigs / near.twigs).toBeLessThan(0.8); expect(far.boughs / near.boughs).toBeGreaterThan(0.85);
  });
});
/** Sums and comparisons in GLSL whose two sides are not of one kind. WGSL has its own reader in `wgsl-run.ts`; a phone's driver refuses the whole material for one of these. */
function mixed(whole: string): string[] {
  // Functions besides the main one have names of their own, and use some of these again.
  const text = whole.replace(/^\s*\w+ \w+\s*\([^)]*\)\s*\{[\s\S]*?^\s?\}/gm, (m) => (/\bmain\b/.test(m.slice(0, 40)) ? m : "")), kind = new Map<string, string>(), of = (type: string): string => (/^u/.test(type) ? "uint" : /^i/.test(type) ? "int" : /^b/.test(type) ? "bool" : "float");
  for (const m of text.matchAll(/\b(float|int|uint|bool|[iub]?vec[234])\s+(\w+)\s*[;=,)]/g)) kind.set(m[2], of(m[1]));
  const side = (word: string): string | undefined => (/^\d+u$/.test(word) ? "uint" : /^\d+$/.test(word) ? "int" : /^\d*\.\d*(e-?\d+)?$/.test(word) ? "float" : kind.get(word.split(".")[0]));
  return [...text.matchAll(/([\w.]+)\s(\+|-|\*|\/|%|&|\||==|!=|<|>|<=|>=)\s([\w.]+)(?!\s*\()/g)].filter((m) => { const a = side(m[1]), b = side(m[3]); return a && b && a !== b; }).map((m) => m[0]);
}

describe("plants grown anew", () => {
  const old = cookbook(), book = flora(cookbook()), spare = flora(cookbook(), true);
  const partsOf = (name: RowName, v: number, from = book): Part[] => { const row = ROWS.indexOf(name) * KINDS + v, d = from.data, start = row * from.width * 4; return Array.from({ length: from.count[row] }, (_, i) => { const a = d.subarray(start + i * TEXELS * 4, start + (i + 1) * TEXELS * 4); return { at: [a[0], a[1], a[2]], length: a[3], yaw: a[4], from: a[5], to: a[6], wide: a[7], color: [a[8], a[9], a[10]], cut: a[11], tip: [a[12], a[13], a[14]], thin: a[15] } as Part; }); };
  it("take the place of their rows and of nothing else, and cost a phone no part more", () => {
    ROWS.forEach((name, r) => { for (let v = 0; v < KINDS; v++) { const row = r * KINDS + v; expect(book.count[row]).toBeLessThanOrEqual(PARTS); if (GROWN.includes(name)) { expect(spare.count[row], name).toBeLessThanOrEqual(old.count[row]); continue; } expect(book.count[row], name).toBe(old.count[row]); expect(book.data.subarray(row * book.width * 4, (row + 1) * book.width * 4)).toEqual(old.data.subarray(row * old.width * 4, (row + 1) * old.width * 4)); } });
  });
  it("stay by their own square, and nothing of them hangs in the air", () => {
    for (const name of GROWN) for (let v = 0; v < KINDS; v++) { const parts = partsOf(name, v); parts.forEach((p, i) => {
      const tip = tipOf(p); expect([...p.at, ...tip, p.length, p.wide].every(Number.isFinite)).toBe(true); expect(Math.hypot(tip[0], tip[2]), name).toBeLessThan(0.85); expect(p.wide, name).toBeLessThan(0.05);
      const held = p.at[1] < 0 || parts.slice(0, i).some((q) => Array.from({ length: 81 }, (_, k) => apart(tipOf(q, k / 80), p.at)).some((d) => d < 0.02)); expect(held, `part ${i} of ${name}`).toBe(true);
    }); }
  });
  it("carry a reed's canes on from one storey to the next, and keep leaves on it far off and on phones", () => {
    for (let v = 0; v < KINDS; v++) {
      const top = partsOf("reed", v).filter((p) => p.cut === CUT.stem), low = partsOf("reed_on", v).filter((p) => p.cut === CUT.stem); expect(top.length).toBe(8); expect(low.map((p) => [p.at[0], p.at[2]])).toEqual(top.map((p) => [p.at[0], p.at[2]])); for (const p of low) expect(tipOf(p)[1]).toBeGreaterThanOrEqual(1 + top[0].at[1]);
      // Sixteen parts are the least that `plants.ts` draws of a reed.
      const far = partsOf("reed", v).slice(0, 16); expect(far.filter((p) => p.cut === CUT.stem).length).toBe(8); expect(far.filter((p) => p.cut === CUT.blade).length).toBeGreaterThanOrEqual(4); expect(far.filter((p) => p.cut === CUT.ear).length).toBeGreaterThanOrEqual(4);
      const leaves = partsOf("reed_on", v, spare).filter((p) => p.cut === CUT.blade).map((p) => p.at[1]).sort((a, b) => a - b); expect(leaves[0]).toBeLessThan(0.25); expect(leaves[leaves.length - 1]).toBeGreaterThan(0.7); leaves.slice(1).forEach((y, i) => expect(y - leaves[i]).toBeLessThan(0.35));
    }
  });
});
