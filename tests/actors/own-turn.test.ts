/** A haft in one's own fist in the Real look between rest and blow: the turn that shows the fist to the eye, and the work on a grip that nobody waits for. */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS, type ActorView } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import { Grips, type Closed } from "../../src/actors/people/grip";
import { OwnArms } from "../../src/actors/people/own";
import type { Hand } from "../../src/actors/people/skin";
import { armOf, EYE, thingOf } from "./arms-kit";
import { modelFor, moves, someone } from "./people-kit";

const view = { aspect: 16 / 9, touch: false, calm: true }, pose = (arms: OwnArms, act: ActorView, held: string | null): { R: Hand | null; L: Hand | null } => arms.pose(act, EYE, held, new HandFeel().now, view);
const haftOf = (h: Hand): THREE.Vector3 => new THREE.Vector3(0, 0, 1).applyQuaternion(h.spin);

describe("the turn of a haft to the eye", () => {
  it("is there at rest, gone when a blow lands, and comes back without a jump", async () => {
    const model = await modelFor("player", 5), arms = new OwnArms(model, moves()), plain = new OwnArms(model, moves(), false), off = (act: ActorView): number => pose(arms, act, "iron_sword").R!.spin.angleTo(pose(plain, act, "iron_sword").R!.spin); let last = off(someone("idle", { actionTime: 1 }));
    expect(last).toBeGreaterThan(0.7);
    for (let t = 0; t < STRIKE_SECONDS; t += 1 / 60) { const now = off(someone("strike", { actionTime: t })); if (t >= STRIKE_AT - 1e-6 && t < STRIKE_AT + 0.12) expect(now, `at ${t.toFixed(3)}`).toBeLessThan(0.03); if (t > STRIKE_AT) expect(now - last, `at ${t.toFixed(3)}`).toBeLessThan(0.15); last = now; }
    for (let t = 0; t < 0.8; t += 1 / 60) { const now = off(someone("idle", { actionTime: t })); expect(Math.abs(now - last)).toBeLessThan(0.15); last = now; } expect(last).toBeGreaterThan(0.7);
    // To dig is a blow after the other.
    for (let t = 0; t < 1.2; t += 1 / 60) last = off(someone("dig", { actionTime: t })); expect(last).toBeLessThan(0.01);
  });
  it("leaves the haft where it points, and what is no haft alone", async () => {
    const model = await modelFor("player", 5), arms = (felt: boolean): OwnArms => new OwnArms(model, moves(), felt);
    for (const key of ["iron_sword", "iron_pickaxe", "torch"]) { const a = pose(arms(true), someone("idle"), key).R!, b = pose(arms(false), someone("idle"), key).R!; expect(haftOf(a).angleTo(haftOf(b)), key).toBeLessThan(0.12); expect(a.place.distanceTo(b.place) / a.zoom, key).toBeLessThan(0.055); }
    for (const key of ["apple", "oak_planks", "lantern"]) { const a = pose(arms(true), someone("idle"), key).R!, b = pose(arms(false), someone("idle"), key).R!; expect(a.spin.angleTo(b.spin), key).toBeLessThan(1e-6); expect(a.place.distanceTo(b.place), key).toBeLessThan(1e-9); }
  });
  it("goes the other way round in the left hand", async () => {
    const model = await modelFor("player", 5), act = someone("idle", { offhand: "torch" }), turned = (side: "R" | "L"): THREE.Vector3 => { const [a, b] = [true, false].map((felt) => pose(new OwnArms(model, moves(), felt), act, "torch")[side]!), q = b.spin.clone().invert().multiply(a.spin); return new THREE.Vector3(q.x, q.y, q.z).multiplyScalar(Math.sign(q.w)); };
    expect(turned("R").z).toBeGreaterThan(0.3); expect(turned("L").z).toBeLessThan(-0.3);
  });
  it("keeps every tool clear of the plus in the middle of the picture", async () => {
    for (const key of ["iron_sword", "iron_pickaxe", "iron_axe", "iron_shovel", "iron_hoe", "torch"]) {
      const { at } = thingOf((await armOf(key)).hands.R!, key), f = 450 / Math.tan((35 * Math.PI) / 180); let near = Infinity; for (let i = 0; i < at.length; i += 3) near = Math.min(near, Math.hypot((at[i] / -at[i + 2]) * f, (at[i + 1] / -at[i + 2]) * f)); expect(near, key).toBeGreaterThan(90);
    }
  });
});

describe("the work on a new grip", () => {
  it("goes on in small steps, and comes to the same as in one go", async () => {
    // In one piece the first sword held up the picture for a third of a second.
    const model = await modelFor("player", 5), whole = Grips.of({ ...model }).on("R", "iron_sword")!, slow = Grips.of({ ...model }); let part: Closed | null = null, turns = 0; expect(whole.wide!.both).toBeGreaterThan(0.1);
    for (; !part && turns < 20000; turns++) { slow.allow(0.01); part = slow.on("R", "iron_sword"); } expect(turns).toBeGreaterThan(20);
    expect(part!.seat.distanceTo(whole.seat)).toBeLessThan(1e-9); for (const [bone, turn] of whole.turns) expect(part!.turns.get(bone)!.angleTo(turn)).toBeLessThan(1e-6);
  });
  it("reuses the completed palm pose for a block with the same dimensions", async () => {
    const hands = Grips.of({ ...await modelFor("player", 5) });
    const log = hands.on("R", "birch_log");
    expect(log).toBeTruthy();
    hands.allow(0);
    expect(hands.on("R", "stone")).toBe(log);
    expect(hands.on("R", "oak_planks")).toBe(log);
    expect(hands.on("L", "stone")).toBeNull();
    expect(hands.on("R", "apple")).toBeNull();
  });
  it("uses the new handle dimensions during a fast switch and fits the last item even after an interrupted search", async () => {
    const model = await modelFor("player", 5), live = Grips.of({ ...model }), reference = Grips.of({ ...model });
    const spare = live.ready("R");
    expect(spare).toBeTruthy();
    live.allow(0);
    for (const key of ["iron_sword", "iron_pickaxe", "torch", "iron_axe", "wood_pickaxe", "iron_sword"]) {
      expect(live.on("R", key)).toBeNull();
      const early = live.first("R", key)!, later = reference.on("R", key)!;
      expect(early.turns).toBe(spare!.turns);
      expect(early.bar).toEqual(later.bar);
      expect(early.wide).toEqual(later.wide);
    }
    live.allow(Infinity);
    const full = live.on("R", "iron_sword")!;
    expect(full.turns).not.toBe(spare!.turns);
    expect(full.seat.distanceTo(reference.on("R", "iron_sword")!.seat)).toBeLessThan(1e-9);
    expect(live.first("R", "iron_sword")).toBeNull();
  });

  it("is done once for each body and thing, and until then the hand closes like everybody's", async () => {
    const model = { ...(await modelFor("player", 5)) }, plain = new Float32Array(model.bones.length * 12), out = new Float32Array(plain.length), act = someone("idle"), none = new OwnArms(model, moves(), true, 0), before = new OwnArms(model, moves(), false);
    pose(none, act, "iron_sword"); none.write(out, 0); expect(none.haft()).toBeNull(); pose(before, act, "iron_sword"); before.write(plain, 0); expect(Array.from(out)).toEqual(Array.from(plain));
    Grips.of(model).allow(Infinity); const first = Grips.of(model).on("R", "iron_sword"); expect(first).not.toBeNull(); expect(Grips.of(model).on("R", "iron_sword")).toBe(first); pose(none, act, "iron_sword"); expect(none.haft()).not.toBeNull();
  });
});
