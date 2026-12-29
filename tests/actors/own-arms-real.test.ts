/** One's own arm in the Real look: what of its form, its folds and its grip a player can see. */
import { describe, expect, it } from "vitest";
import { suitMesh } from "../../src/actors/armor";
import { HandFeel } from "../../src/actors/draw/stage";
import { NAIL } from "../../src/actors/people/arms";
import { OwnArms } from "../../src/actors/people/own";
import { armOf, EYE, firstOfSleeve, lit, mainBone, senseOf, shoot, thingOf, told, type Part, type Posed, type Shot } from "./arms-kit";
import { modelOf } from "../../src/actors/people/model";
import { modelFor, moves, openBody, someone } from "./people-kit";

const FINGERS = ["index", "middle", "ring", "little", "thumb"] as const, TOOLS = ["iron_sword", "iron_pickaxe", "iron_axe", "torch", "stick"] as const;
const boneX = (p: Posed, name: string): number => Math.abs(p.model.bones.find((b) => b.name === name)!.at[0]);

/** How near each finger and the palm come to what is held, in millimetres; below 0 they are in it. `deep`: how far the deepest finger is. */
function touch(p: Posed, key: string, side: "R" | "L" = "R"): { deep: number; palm: number; thumb: number; fingers: number[] } {
  const sense = senseOf(p.hands[side]!, key, side), wrist = boneX(p, `hand${side}`), near = [9, 9, 9, 9, 9], sleeve = firstOfSleeve(p); let palm = 9;
  for (const i of new Set(p.index as unknown as Iterable<number>)) {
    if (i >= sleeve || Math.abs(p.rest[i * 3]) < wrist + 0.03) continue;
    const d = sense(p.at[i * 3], p.at[i * 3 + 1], p.at[i * 3 + 2]), f = p.model.bones[mainBone(p, i)].finger; if (f) { const n = f.thumb ? 4 : f.nth; near[n] = Math.min(near[n], d); } else palm = Math.min(palm, d);
  }
  return { deep: Math.min(...near) * 1000, palm: palm * 1000, thumb: near[4] * 1000, fingers: near.map((d) => d * 1000) };
}
/** The flesh of a palm is two to three centimetres thick and makes a bed for a haft that is held fast; a finger has not half of that. Millimetres. */
const BED = -10, PAD = -6;
/** How many points of the picture each finger, the hand and the cloth fill, and how much skin shows where only cloth should. */
function seen(p: Posed, thing: Part | null): { fingers: number[]; hand: number; cloth: number; through: number } {
  const sleeve = firstOfSleeve(p), wrist = boneX(p, "handR"), parts: Part[] = [0, 1, 2, 3, 4, 5, 6].map((n) => ({ ...p, tone: new Uint8Array(p.tone.length).fill((n + 1) * 25), index: [] as number[] }));
  for (let t = 0; t < p.index.length; t += 3) { const i = p.index[t], f = p.model.bones[mainBone(p, i)].finger; (parts[i >= sleeve ? 6 : f ? (f.thumb ? 4 : f.nth) : 5].index as number[]).push(i, p.index[t + 1], p.index[t + 2]); }
  const s = shoot(thing ? [...parts, { ...thing, tone: new Uint8Array(thing.tone.length) }] : parts, { box: [0.4, 0.3, 1, 1] }), count = new Array<number>(8).fill(0); let through = 0;
  for (let o = 0; o < s.hit.length; o++) if (s.hit[o]) { const n = Math.round((s.tone[o * 4] * 255) / 25); count[n]++; if (n > 0 && n < 7 && s.along[o] < wrist + 0.004) through++; }
  return { fingers: count.slice(1, 6), hand: count[6], cloth: count[7], through };
}
/** How much light and dark a cloth shows between points `size` apart: the mean swing about the local mean, as a share of it. */
function swing(s: Shot, size: number, sun: readonly number[]): number {
  let sum = 0, all = 0;
  for (let y = size; y < s.tall - size; y += 3) for (let x = size; x < s.wide - size; x += 3) { const o = y * s.wide + x; if (!s.hit[o]) continue; const v: number[] = []; for (let j = -size; j <= size; j += 3) for (let i = -size; i <= size; i += 3) { const q = o + j * s.wide + i; if (s.hit[q]) v.push(lit(s, q, sun)); } if (v.length < 20) continue; const m = v.reduce((a, b) => a + b, 0) / v.length; sum += Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) / (m + 0.03); all++; }
  return sum / all;
}

describe("the hand of the Real look", () => {
  it.each(["player", "second"] as const)("of %s lies on a haft with its whole length: nothing runs through it and the thumb is on it", async (body) => {
    // Closed by one number, three fingers and the palm were 15 to 20 mm inside a pickaxe and the thumb hung 10 mm off it.
    for (const key of TOOLS) { const t = touch(await armOf(key, { body }), key); expect(t.deep, key).toBeGreaterThan(PAD); expect(t.palm, `${key} palm`).toBeGreaterThan(BED); expect(t.palm, `${key} palm`).toBeLessThan(0); expect(t.thumb, `${key} thumb`).toBeLessThan(2.5); for (const [n, d] of t.fingers.entries()) expect(d, `${key} ${FINGERS[n]}`).toBeLessThan(3); }
  });
  it.each(["player", "second"] as const)("of %s holds as well on the left, and on a phone", async (body) => {
    const left = await armOf(null, { body, side: "L", act: someone("idle", { offhand: "torch" }) }), all: [string, ReturnType<typeof touch>][] = [["left torch", touch(left, "torch", "L")]]; for (const key of ["iron_sword", "iron_pickaxe", "torch"]) all.push([`small ${key}`, touch(await armOf(key, { body, small: true }), key)]);
    // The hand of a phone has far fewer corners, and one of them goes 11 mm deep.
    for (const [name, t] of all) { expect(t.deep, name).toBeGreaterThan(PAD); expect(t.palm, `${name} palm`).toBeGreaterThan(name.startsWith("small") ? BED - 2 : BED); expect(t.palm, `${name} palm`).toBeLessThan(0); expect(t.thumb, `${name} thumb`).toBeLessThan(2.5); for (const [n, d] of t.fingers.entries()) expect(d, `${name} ${FINGERS[n]}`).toBeLessThan(3); }
  });
  it("carries what lies on the palm without a finger in it", async () => { for (const key of ["apple", "oak_planks"]) { const t = touch(await armOf(key), key); expect(Math.min(t.deep, t.palm), key).toBeGreaterThan(PAD); } });
  it("holds a block in the hand, with fingers behind it and the thumb beside it in the picture", async () => {
    // It used to lie on an open palm, and that was what one saw. Now the block covers most of the palm.
    const p = await armOf("birch_log"), s = seen(p, thingOf(p.hands.R!, "birch_log"));
    expect(s.fingers.slice(0, 4).filter((n) => n > 100).length).toBeGreaterThanOrEqual(2);
    expect(s.fingers[4]).toBeGreaterThan(150);
    expect(touch(p, "birch_log").palm).toBeLessThan(1);
  });
  it("grips the shield and bail with the wrist clear of the handle", async () => {
    for (const key of ["shield", "water_bucket", "lantern"]) {
      const p = await armOf(key), t = touch(p, key);
      expect(t.deep, key).toBeGreaterThan(PAD);
      expect(t.palm, key).toBeGreaterThan(BED);
      expect(t.fingers.filter((f) => f < 2).length, key).toBeGreaterThanOrEqual(3);
    }
  });
  it.each(["L", "R"] as const)("wraps the %s hand around a raised shield, with the thumb opposing the fingers", async (side) => {
    const left = side === "L", act = someone("block", { actionTime: 0.16, offhand: left ? "shield" : null });
    const p = await armOf(left ? "iron_sword" : "shield", { side, act });
    const t = touch(p, "shield", side);
    expect(t.palm).toBeGreaterThan(BED);
    expect(t.deep).toBeGreaterThan(PAD);
    expect(Math.max(...t.fingers)).toBeLessThan(2);
    const { s, is } = told(p, thingOf(p.hands[side]!, "shield", side), left ? [0, 0.5, 0.56, 1] : [0.44, 0.5, 1, 1]);
    const visible = [0, 0, 0, 0, 0];
    for (let i = 0; i < s.hit.length; i++) {
      const id = is(i);
      if (id >= 1 && id <= 5) visible[id - 1]++;
    }
    expect(Math.min(...visible)).toBeGreaterThan(130);
  });
  it("holds a tool just as tight in the middle of a blow", async () => {
    for (const [key, act] of [["iron_sword", someone("strike", { actionTime: 0.09 })], ["iron_pickaxe", someone("dig", { actionTime: 0.2 })]] as const) { const t = touch(await armOf(key, { act }), key); expect(t.deep, key).toBeGreaterThan(PAD); expect(t.palm, key).toBeGreaterThan(BED); expect(t.thumb, key).toBeLessThan(2.5); }
  });
  it("shows all five fingers when it is empty, where it was a mitten from behind", async () => {
    const now = seen(await armOf(null), null), before = seen(await armOf(null, { felt: false }), null), sum = (l: number[]): number => l.reduce((a, b) => a + b, 0);
    for (const [n, count] of now.fingers.entries()) expect(count, FINGERS[n]).toBeGreaterThan(250); expect(sum(now.fingers)).toBeGreaterThan(sum(before.fingers) * 1.5);
  });
  it("closes to a fist before a blow lands and opens slowly after it", async () => {
    const model = await modelFor("player", 5), arms = new OwnArms(model, moves()), tip = model.bones.findIndex((b) => b.finger?.side === -1 && !b.finger.thumb && b.finger.nth === 1 && b.finger.link === 2), hand = model.bones.findIndex((b) => b.name === "handR"), out = new Float32Array(model.bones.length * 12);
    /** How far the last link of the middle finger is turned against the hand, in radians. */
    const curl = (action: "idle" | "strike", actionTime: number): number => { arms.pose(someone(action, { actionTime }), EYE, null, new HandFeel().now, { aspect: 16 / 9, touch: false, calm: true }); arms.write(out, 0); let sum = 0, a = 0, b = 0; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const p = out[tip * 12 + r * 4 + c], q = out[hand * 12 + r * 4 + c]; sum += p * q; a += p * p; b += q * q; } return Math.acos(Math.min(1, Math.max(-1, ((sum / Math.sqrt(a * b)) * 3 - 1) / 2))); };
    const rest = curl("idle", 1); for (let t = 0; t <= 0.08; t += 1 / 60) curl("strike", t); const shut = curl("strike", 0.09); expect(shut).toBeGreaterThan(rest + 0.8);
    const after = curl("idle", 1 / 60); for (let t = 2 / 60; t < 1.2; t += 1 / 60) curl("idle", t); expect(after).toBeGreaterThan(rest + 0.6); expect(curl("idle", 1.2)).toBeLessThan(rest + 0.05);
  });
  it("tells the shader where its ten nails are, in a number that is a bone for nobody", async () => {
    const p = await armOf(null), { bones, pull } = p.model.mesh.own!.attributes, found = new Map<string, number>(); expect(NAIL).toBeLessThan(p.model.bones.length);
    for (let i = 0; i < bones.count; i++) { if (pull.array[i * 4 + 3] || bones.array[i * 4 + 3] < NAIL * 0.6) continue; const f = p.model.bones[mainBone(p, i)].finger!; expect(f.link).toBe(2); const k = `${f.side}${f.thumb ? "t" : f.nth}`; found.set(k, (found.get(k) ?? 0) + 1); }
    expect(found.size).toBe(10); for (const [k, n] of found) expect(n, k).toBeGreaterThan(12);
  });
  it("tells where the haft in it runs, for the shadow that it casts on the fingers", async () => {
    const model = await modelFor("player", 5), arms = new OwnArms(model, moves()), at = (held: string | null) => { const hands = arms.pose(someone("idle"), EYE, held, new HandFeel().now, { aspect: 16 / 9, touch: false, calm: true }); return { hands, haft: arms.haft() }; };
    const { hands, haft } = at("iron_pickaxe"), long = haft!.b.clone().sub(haft!.a), off = hands.R!.place.clone().sub(haft!.a), way = long.clone().normalize();
    expect(off.addScaledVector(way, -off.dot(way)).length()).toBeLessThan(0.001); expect(long.length() / hands.R!.zoom).toBeGreaterThan(0.6); // Half of the thin side of the oval that lies in the fist, with its leather.
    expect(haft!.thick / hands.R!.zoom).toBeGreaterThan(0.01); expect(haft!.thick / hands.R!.zoom).toBeLessThan(0.016);
    expect(at(null).haft).toBeNull(); expect(at("apple").haft).toBeNull();
  });
});

describe("the sleeve of the Real look", () => {
  it.each(["player", "second"] as const)("connects both wrists to the elbows on %s", async (body) => {
    for (const small of [false, true]) for (const side of ["L", "R"] as const) {
      const p = await armOf("bow", { body, small, side, act: someone("idle", { draw: 1 }) });
      const elbow = boneX(p, "forearm" + side), wrist = boneX(p, "hand" + side);
      const sleeve = firstOfSleeve(p), sign = side === "L" ? 1 : -1;
      // Look for drawn cloth all the way to the cuff. A thumb weight on the
      // second body's left sleeve used to delete the entire forearm.
      const covered = new Set<number>();
      for (let k = 0; k < p.index.length; k++) {
        const i = p.index[k]; if (i < sleeve) continue;
        const x = sign * p.rest[i * 3];
        covered.add(Math.floor((x - elbow) / (wrist - elbow) * 8));
      }
      for (let i = 0; i <= 8; i++) expect(covered.has(i), `${side} small=${small} section ${i}`).toBe(true);
    }
  });
  it("lies in folds that show under a sun from any side", async () => {
    const p = await armOf("iron_pickaxe"), sleeve = firstOfSleeve(p), index: number[] = []; for (let t = 0; t < p.index.length; t += 3) if (p.index[t] >= sleeve) index.push(p.index[t], p.index[t + 1], p.index[t + 2]);
    // The sleeve before this one came to 0.09, 0.12, 0.13 and 0.12.
    const s = shoot([{ ...p, index }], { box: [0.76, 0.76, 0.98, 1] }); for (const [name, sun, least] of [["left", [-0.45, 0.75, 0.5], 0.13], ["right", [0.6, 0.6, 0.3], 0.19], ["ahead", [0.1, 0.5, -0.8], 0.3], ["behind", [-0.2, 0.6, 0.8], 0.16]] as const) expect(swing(s, 9, sun), name).toBeGreaterThan(least);
  });
  it.each([null, "iron_pickaxe", "iron_sword"])("lets no skin through behind the cuff, with %s in the hand", async (held) => {
    for (const act of [someone("idle"), someone("strike", { actionTime: 0.09 }), someone("dig", { actionTime: 0.2 })]) { const p = await armOf(held, { act }); expect(seen(p, held ? thingOf(p.hands.R!, held) : null).through, act.action).toBeLessThan(12); }
  });
  it.each(["player", "second"] as const)("of %s fits under a bracer", async (body) => {
    const p = await armOf(null, { body }), own = p.model.mesh.own!.attributes.position, suit = await suitMesh(p.model, false), plate = suit.attributes.position.array, [xA, xE, xW] = ["armR", "forearmR", "handR"].map((n) => boneX(p, n)), at = (n: string): readonly number[] => p.model.bones.find((b) => b.name === n)!.at;
    const polar = (all: ArrayLike<number>, i: number): { key: string; r: number } => { const x = -all[i * 3], [a, b, k] = x < xE ? [at("armR"), at("forearmR"), (x - xA) / (xE - xA)] : [at("forearmR"), at("handR"), (x - xE) / (xW - xE)], u = all[i * 3 + 1] - a[1] - (b[1] - a[1]) * k, v = all[i * 3 + 2] - a[2] - (b[2] - a[2]) * k; return { key: `${Math.floor(x / 0.006)},${Math.floor(((Math.atan2(v, u) + Math.PI) / (2 * Math.PI)) * 40) % 40}`, r: Math.hypot(u, v) }; };
    const cloth = new Map<string, number>(); for (let i = firstOfSleeve(p); i < own.count; i++) if (own.array[i * 3] < 0) { const { key, r } = polar(own.array, i); cloth.set(key, Math.max(cloth.get(key) ?? 0, r)); }
    let all = 0, inside = 0; for (const i of new Set(suit.arm.array)) { if (plate[i * 3] > -0.2) continue; const { key, r } = polar(plate, i), c = cloth.get(key); if (c === undefined) continue; all++; if (r < c) inside++; }
    // It was 28 of 592 corners on the first body before.
    expect(all).toBeGreaterThan(500); expect(inside / all).toBeLessThan(0.045);
  });
});

it("costs no more than the arms before it, and a phone gets its own", async () => {
  for (const [small, most] of [[false, 91536], [true, 17324]] as const) { const own = (await modelFor("player", 5, small)).mesh.own!; expect(own.index.count / 3).toBeLessThanOrEqual(most); expect(own.attributes.position.count).toBeLessThan(65536); }
});
it("changes nothing for the hands of the other looks", async () => {
  for (const level of [1, 3, 4]) {
    const model = await modelFor("player", level), write = (felt: boolean, held: string | null): number[] => { const arms = new OwnArms(model, moves(), felt), out = new Float32Array(model.bones.length * 12); arms.pose(someone("idle"), EYE, held, new HandFeel().now, { aspect: 16 / 9, touch: false, calm: false }); arms.write(out, 0); expect(arms.haft()).toBeNull(); return Array.from(out); };
    for (const held of [null, "iron_sword"]) expect(write(true, held), `level ${level}`).toEqual(write(false, held)); expect(model.mesh.own).toBeUndefined();
  }
});
it("is made in small steps, because somebody may be playing meanwhile", async () => {
  // In one go it held up the picture for 130 to 230 ms.
  const file = await openBody("player5.glb"), kit = moves(), turns = async (profile: boolean): Promise<number> => { let n = 0; const beat = setInterval(() => n++, 0); try { await modelOf(profile ? { ...file, extras: { ...file.extras, profile } } : file, kit); } finally { clearInterval(beat); } return n; };
  const without = await turns(true); expect(await turns(false)).toBeGreaterThan(without + 5);
});
it("poses a hosted hand around the tool without replacing its authored glove or sleeve", async () => {
  const file = await openBody("player5.glb"), kit = moves();
  const hosted = await modelOf({ ...file, extras: { ...file.extras, profile: true } }, kit);
  try {
    const arm = hosted.mesh.arm, attributes = hosted.mesh.attributes;
    const radius = (): number => {
      const arms = new OwnArms(hosted, kit, true);
      const hands = arms.pose(someone("idle"), EYE, "iron_pickaxe", new HandFeel().now, { aspect: 16 / 9, touch: false, calm: false });
      return arms.haft()!.thick / hands.R!.zoom;
    };
    expect(arm.count).toBeGreaterThan(0);
    const thickness = radius();
    expect(thickness).toBeGreaterThan(0.01);
    expect(thickness).toBeLessThan(0.016);
    expect(hosted.mesh.own).toBeUndefined();
    expect(hosted.mesh.attributes).toBe(attributes);
    expect(hosted.mesh.arm).toBe(arm);
  } finally { hosted.dispose(); }
});
