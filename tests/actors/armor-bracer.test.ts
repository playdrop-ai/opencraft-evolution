/** The bracer that somebody sees on the own arm in the Real look: that no sleeve comes through it, that its straps, rivets and buckles lie before the eye, and what it costs. */
import { describe, expect, it } from "vitest";
import { figureOf, forgeSuit, ownFigureOf, suitMesh } from "../../src/actors/armor";
import { STRAP, STUD, type Suit } from "../../src/actors/armor/smith";
import { armOf, boneAt, firstOfSleeve, shoot, type Ask, type Part, type Posed } from "./arms-kit";
import { modelFor, someone } from "./people-kit";

type Side = "L" | "R";
/** `close`: poses that hold the forearm up before the eye, where strap and buckle have to show. */
const POSES: readonly [name: string, held: string | null, ask: Ask, close: boolean][] = [
  ["empty", null, {}, false], ["pick", "iron_pickaxe", {}, true], ["sword", "iron_sword", {}, true], ["dig", "iron_pickaxe", { act: someone("dig", { actionTime: 0.2 }) }, false], ["blow", "iron_sword", { act: someone("strike", { actionTime: 0.09 }) }, false], ["block", "oak_planks", {}, true],
  ["lantern", "iron_sword", { side: "L", act: someone("idle", { offhand: "lantern" }) }, false], ["torch", null, { side: "L", act: someone("idle", { offhand: "torch" }) }, true], ["shield at rest", "iron_sword", { side: "L", act: someone("idle", { offhand: "shield" }) }, false], ["shield", "iron_sword", { side: "L", act: someone("block", { actionTime: 0.16, offhand: "shield" }) }, true],
];

/** Some triangles of a suit on the arm as it is posed. The tone says what they are made of. */
function on(p: Posed, s: Suit, list: readonly number[]): Part {
  const n = s.corners, at = new Float32Array(n * 3), out = new Float32Array(n * 3), tone = new Uint8Array(n * 4);
  for (const i of new Set(list)) {
    const m = new Float64Array(12); for (let k = 0; k < 4; k++) { const w = s.pull[i * 4 + k], o = s.bones[i * 4 + k] * 12; if (w) for (let r = 0; r < 12; r++) m[r] += p.bones[o + r] * w; }
    for (let r = 0; r < 3; r++) { at[i * 3 + r] = m[r * 4] * s.spot[i * 3] + m[r * 4 + 1] * s.spot[i * 3 + 1] + m[r * 4 + 2] * s.spot[i * 3 + 2] + m[r * 4 + 3]; out[i * 3 + r] = m[r * 4] * s.look[i * 3] + m[r * 4 + 1] * s.look[i * 3 + 1] + m[r * 4 + 2] * s.look[i * 3 + 2]; }
    tone.fill((s.kind[i * 4 + 1] + 1) * 50, i * 4, i * 4 + 4);
  }
  return { at, out, tone, rest: s.spot, index: list };
}
const ofSide = (s: Suit, list: readonly number[], side: Side): number[] => { const mine: number[] = []; for (let t = 0; t < list.length; t += 3) if ((s.spot[list[t] * 3] > 0) === (side === "L")) mine.push(list[t], list[t + 1], list[t + 2]); return mine; };
/** Points of the picture on the outside of the plate, how many of them show the arm that should be under it, and how many show each matter. */
function seen(p: Posed, s: Suit, list: readonly number[], side: Side): { plate: number; through: number; strap: number; stud: number } {
  const box = side === "R" ? [0.4, 0.3, 1, 1] : [0, 0.3, 0.6, 1], sleeve = firstOfSleeve(p), cloth: number[] = []; for (let t = 0; t < p.index.length; t += 3) if (p.index[t] >= sleeve) cloth.push(p.index[t], p.index[t + 1], p.index[t + 2]);
  const plate = shoot([on(p, s, ofSide(s, list, side))], { box }), arm = shoot([{ ...p, index: cloth }], { box }), o = { plate: 0, through: 0, strap: 0, stud: 0 }, f = plate.tall / 0.7 / 2 / Math.tan((35 * Math.PI) / 180), from = boneAt(p, `forearm${side}`), way = boneAt(p, `hand${side}`).sub(from).normalize(), at = from.clone();
  for (let i = 0; i < plate.hit.length; i++) {
    if (!plate.hit[i]) continue; const x = ((i % plate.wide) + box[0] * 1600 - 800) / f, y = (450 - Math.floor(i / plate.wide) - 270) / f; if (plate.normal[i * 3] * x + plate.normal[i * 3 + 1] * y - plate.normal[i * 3 + 2] > 0) continue;
    // Past the cloth in an open end of the bracer the eye sees the lining and the rim of its far half. Nothing comes through there.
    at.set(x, y, -1).multiplyScalar(plate.depth[i]).sub(from); at.addScaledVector(way, -at.dot(way)); if (at.x * x + at.y * y - at.z > 0) continue;
    o.plate++; if (arm.hit[i] && arm.depth[i] < plate.depth[i]) { o.through++; continue; }
    const matter = Math.round((plate.tone[i * 4] * 255) / 50) - 1; if (matter === STRAP) o.strap++; else if (matter === STUD) o.stud++;
  }
  return o;
}
const old = (s: Suit): number[] => s.instead.flatMap(([a, b]) => s.near.slice(a, b));

describe("the bracer on one's own arm", () => {
  it.each(["player", "second"] as const)("of %s lets no sleeve through, whatever the arm does, and shows its straps and buckles", async (body) => {
    const m = await modelFor(body, 5), s = forgeSuit(5, figureOf(m), false, ownFigureOf(m)); let was = 0;
    for (const [name, held, ask, close] of POSES) {
      const p = await armOf(held, { ...ask, body }), side = ask.side ?? "R", now = seen(p, s, s.mine, side); was += seen(p, s, old(s), side).through;
      expect(now.through, name).toBe(0); expect(now.plate, name).toBeGreaterThan(1000); if (close) { expect(now.strap, name).toBeGreaterThan(600); expect(now.stud, name).toBeGreaterThan(600); }
    }
    // This test can see a sleeve that comes through: the bracer that others see is bent around a slimmer one.
    expect(was).toBeGreaterThan(20000);
  });
  it("costs little, and only its owner pays", async () => {
    const m = await modelFor("player", 5), s = forgeSuit(5, figureOf(m), false, ownFigureOf(m)), without = forgeSuit(5, figureOf(m)), mesh = await suitMesh(m, false), small = await modelFor("player", 5, true), phone = forgeSuit(5, figureOf(small), true, ownFigureOf(small));
    expect(s.near).toEqual(without.near); expect(s.far).toEqual(without.far); expect(without.mine).toEqual([]);
    expect(s.near.length / 3).toBeLessThan(13500); expect(s.mine.length / 3).toBeLessThan(12000); expect(mesh.arm.count / 3).toBeLessThan(13500); expect(phone.near.length / 3).toBeLessThan(5600); expect(phone.mine.length / 3).toBeLessThan(1700);
    // Corners are named with sixteen bits.
    expect(s.corners).toBeLessThan(65536);
    // The bracer of the body is not drawn below that of the owner.
    const drawn = new Set<string>(); for (let t = 0; t < mesh.arm.count; t += 3) drawn.add([0, 1, 2].map((k) => mesh.arm.getX(t + k)).join()); const hidden = old(s); expect(hidden.length).toBeGreaterThan(300); for (let t = 0; t < hidden.length; t += 3) expect(drawn.has(hidden.slice(t, t + 3).join())).toBe(false);
  });
});
