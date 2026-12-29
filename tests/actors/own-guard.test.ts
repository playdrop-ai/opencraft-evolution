/**
 * One's own shield in the Real look, frame by frame at 60 Hz as the rules clock it: it comes down as it went up, a blow that it stops does not
 * drop it, and a hit in the middle of a swing does not throw the tool home. Before, each of these was one jump of up to a third of a metre.
 */
import * as THREE from "three/webgpu";
import { describe, expect, it } from "vitest";
import { STRIKE_AT, STRIKE_SECONDS, type ActorView } from "../../src/contract";
import { HandFeel } from "../../src/actors/draw/stage";
import type { PersonModel } from "../../src/actors/people/model";
import { OwnArms } from "../../src/actors/people/own";
import { boneAt, EYE, firstOfSleeve, type Posed } from "./arms-kit";
import { modelFor, moves, someone } from "./people-kit";

type Side = "R" | "L";
type Act = ActorView["action"];
const kit = moves(), DT = 1 / 60, HIT = Math.round(STRIKE_AT / DT), SIDES = ["R", "L"] as const;
const VIEWS = { wide: { aspect: 16 / 9, touch: false, fov: 72 }, tall: { aspect: 412 / 876, touch: true, fov: 72 + (1 - 412 / 876) * 26 } } as const;
type View = (typeof VIEWS)[keyof typeof VIEWS];
/** On its way up a shield always moved by up to 6.3 cm in one frame. Nothing here may be faster. */
const FAST = 0.064;
/** How far a raised shield is from its rest: the hands stand closer together in an upright picture. All of it used to be one frame. */
const WAY = { wide: 0.25, tall: 0.12 } as const;

interface One { at: THREE.Vector3; turn: THREE.Quaternion }
interface Frame { R: One | null; L: One | null; bones: Float32Array }
interface Wears { held?: string | null; offhand?: string | null; more?: Partial<ActorView> }
/** A pair of eyes that goes on from frame to frame. Metres of the body, so that nothing depends on how small it is drawn. */
class Player {
  readonly arms: OwnArms;
  constructor(readonly model: PersonModel, readonly view: View = VIEWS.wide, readonly wears: Wears = { held: "iron_sword", offhand: "shield" }, readonly calm = true) { this.arms = new OwnArms(model, kit); }
  frame(action: Act, actionTime: number, wears = this.wears): Frame {
    const { held = null, offhand = null, more } = wears, bones = new Float32Array(this.model.bones.length * 12);
    const hands = this.arms.pose(someone(action, { actionTime, held, offhand, ...more }), { ...EYE, fov: this.view.fov }, held, new HandFeel().now, { dt: DT, aspect: this.view.aspect, touch: this.view.touch, calm: this.calm }); this.arms.write(bones, 0);
    const one = (side: Side): One | null => { const h = hands[side]; return h && { at: h.place.clone().divideScalar(h.zoom), turn: h.spin.clone() }; }; return { R: one("R"), L: one("L"), bones };
  }
  /** Frames of one action from its first on. */
  play(action: Act, frames: number, wears = this.wears, from = 0): Frame[] { return Array.from({ length: frames }, (_, n) => this.frame(action, from + n * DT, wears)); }
}
const real = (body: "player" | "second" = "player"): Promise<PersonModel> => modelFor(body, 5);
const off = (a: One | null, b: One | null): number => a!.at.distanceTo(b!.at), turned = (a: One | null, b: One | null): number => a!.turn.angleTo(b!.turn);
/** The longest way and the widest turn of a hand from one frame to the next. */
const jump = (list: readonly Frame[], side: Side) => list.slice(1).reduce((m, f, n) => ({ way: Math.max(m.way, off(f[side], list[n][side])), turn: Math.max(m.turn, turned(f[side], list[n][side])) }), { way: 0, turn: 0 });
const same = (a: One | null, b: One | null, what: string, near = 1e-6): void => { expect(off(a, b), what).toBeLessThan(near); expect(turned(a, b), what).toBeLessThan(Math.max(near, 1e-5)); };

describe("a raised shield", () => {
  it.each([["wide", "player"], ["tall", "player"], ["wide", "second"]] as const)("comes down without a jump, whatever one does next, in a %s picture of %s", async (name, body) => {
    const model = await real(body);
    for (const next of ["idle", "run", "jump", "hurt", "strike", "dig"] as const) {
      const p = new Player(model, VIEWS[name]), rest = p.play("idle", 3).at(-1)!, up = p.play("block", 20).at(-1)!, down = [up, ...p.play(next, 14)];
      expect(off(up.L, rest.L), "the way it has to go").toBeGreaterThan(WAY[name]);
      expect(jump(down, "L").way, next).toBeLessThan(FAST); expect(jump(down, "L").turn, next).toBeLessThan(0.1);
      // On its way at once, never up again, and down for good a sixth of a second later.
      expect(off(down[2].L, up.L), next).toBeGreaterThan(0.005); for (let n = 1; n < down.length; n++) expect(off(down[n].L, rest.L), `${next}, picture ${n}`).toBeLessThanOrEqual(off(down[n - 1].L, rest.L) + 1e-9);
      for (const f of down.slice(10)) same(f.L, rest.L, next);
      // The tool that made way for it comes back with it.
      if (next === "idle") { expect(off(up.R, rest.R)).toBeGreaterThan(0.03); expect(jump(down, "R").way).toBeLessThan(0.015); expect(jump(down, "R").turn).toBeLessThan(0.04); same(down.at(-1)!.R, rest.R, "the tool"); }
    }
  });
  it("comes down in the right hand as well, and from half way up", async () => {
    for (const name of ["wide", "tall"] as const) {
      const p = new Player(await real(), VIEWS[name], { held: "shield" }), rest = p.frame("idle", 1), up = p.play("block", 20).at(-1)!, down = [up, ...p.play("idle", 14)];
      expect(off(up.R, rest.R)).toBeGreaterThan(WAY[name]); expect(jump(down, "R").way).toBeLessThan(FAST); same(down.at(-1)!.R, rest.R, "the shield");
      const half = p.play("block", 5), back = [half.at(-1)!, ...p.play("idle", 3)], again = [back.at(-1)!, ...p.play("block", 10)];
      expect(jump(back, "R").way).toBeLessThan(FAST); expect(jump(again, "R").way).toBeLessThan(FAST); same(again.at(-1)!.R, up.R, "up again");
    }
  });
  it("goes up by the clock of the rules, to the point, also right after a blow of its own", async () => {
    const model = await real();
    for (const view of Object.values(VIEWS)) for (const wears of [{ held: "iron_sword", offhand: "shield" }, { held: "shield" }]) for (const first of ["idle", "strike", "dig"] as const) {
      const p = new Player(model, view, wears), side = wears.held === "shield" ? "R" : "L"; p.play(first, Math.floor(STRIKE_SECONDS / DT) + 1);
      // Whoever looks for the first time sees what the rules say and nothing else.
      for (const [n, f] of p.play("block", 14).entries()) same(f[side], new Player(model, view, wears).frame("block", n * DT)[side], `${wears.held} after ${first}, picture ${n}`);
    }
  });
  it("does not move when it stops a blow, and the tool beside it does not either", async () => {
    for (const view of Object.values(VIEWS)) for (const wears of [{ held: "iron_sword", offhand: "shield" }, { held: "shield" }]) {
      const p = new Player(await real(), view, wears), up = p.play("block", 20).at(-1)!;
      // The rules start the gesture again, and twice so if two blows come one after the other.
      for (const f of [...p.play("block", 9), ...p.play("block", 20)]) for (const side of SIDES) if (up[side]) same(f[side], up[side], `${wears.held}, ${side}`);
    }
  });
  it("takes nothing from a blow that comes out of the guard: it lands where and when it always did", async () => {
    for (const view of Object.values(VIEWS)) for (const wears of [{ held: "iron_sword", offhand: "shield" }, { held: "iron_axe", offhand: "shield" }, { held: "shield" }]) {
      const model = await real(), p = new Player(model, view, wears), q = new Player(model, view, wears); p.play("idle", 3); const idle = q.play("idle", 23).at(-1)!;
      const up = p.play("block", 20).at(-1)!, now = p.play("strike", 21), was = q.play("strike", 21);
      same(now[HIT].R, was[HIT].R, `${wears.held} at contact`); for (const n of [HIT + 1, HIT + 2, 12, 20]) same(now[n].R, was[n].R, `${wears.held}, picture ${n}`, 0.003);
      // A broad head turns to its edge in the first picture of every blow.
      expect(off(now[0].R, up.R), "the first picture").toBeLessThan(off(was[0].R, idle.R) + 0.012); expect(jump([up, ...now], "R").way).toBeLessThan(jump(was, "R").way + 0.012);
    }
  });
  it("lets the hands sway again only as it comes down", async () => {
    const run = { held: "iron_sword", offhand: "shield", more: { vx: 1.7, stride: 0.3 } }, model = await real(), p = new Player(model, VIEWS.wide, run, false), up = p.play("block", 20).at(-1)!, down = [up, ...p.play("walk", 14)];
    expect(jump(down, "R").way).toBeLessThan(0.016); expect(jump(down, "L").way).toBeLessThan(FAST);
    same(down.at(-1)!.L, new Player(model, VIEWS.wide, run, false).frame("walk", 13 * DT).L, "the sway itself");
  });
});

describe("nothing of the guard stays", () => {
  it("when the shield is put away or something else is taken in hand", async () => {
    const model = await real();
    for (const [name, wears, side] of [["torch", { held: "iron_sword", offhand: "torch" }, "L"], ["nothing", { held: "iron_sword" }, "R"], ["pickaxe", { held: "iron_pickaxe", offhand: "shield" }, "R"], ["apple", { held: "apple" }, "R"]] as const) {
      const p = new Player(model), q = new Player(model); p.play("block", 20); q.play("idle", 20);
      for (const [n, f] of p.play("idle", 12, wears).entries()) same(f[side], q.frame("idle", n * DT, wears)[side], `${name}, picture ${n}`);
    }
    const p = new Player(model), rest = p.frame("idle", 1); p.play("block", 20); p.frame("idle", 0, { held: "iron_sword" }); same(p.frame("idle", DT).L, rest.L, "the shield, taken again");
  });
  it("when nobody looked for a while", async () => {
    const p = new Player(await real()), rest = p.frame("idle", 1); p.play("block", 20); p.arms.fresh(); same(p.frame("idle", 0).L, rest.L, "the shield");
    p.play("strike", 8); p.arms.fresh(); const home = p.frame("hurt", 0).R!, there = new Player(await real()).frame("hurt", 0).R!; expect(home.at.distanceTo(there.at)).toBeLessThan(0.06);
  });
});

/** The far end of what a fist holds, on a haft of common length. The eye looks along -Z. */
const tip = ({ at, turn }: One): THREE.Vector3 => new THREE.Vector3(0, 0, 0.6).applyQuaternion(turn).add(at);
describe("a hit in the middle of a swing", () => {
  it.each(["wide", "tall"] as const)("takes the tool home in one movement, in a %s picture", async (name) => {
    const model = await real(); let far = 0;
    for (const [held, act] of [["iron_sword", "strike"], ["iron_pickaxe", "strike"], [null, "strike"], ["stone", "strike"], ["shield", "strike"], ["iron_pickaxe", "dig"]] as const) for (const hit of ["hurt", "block"] as const) for (const at of [3, HIT, 8, 11, 15]) {
      if (hit === "block" && held !== "shield" && held !== "iron_sword") continue;
      const wears = { held, offhand: hit === "block" && held !== "shield" ? "shield" : null }, p = new Player(model, VIEWS[name], wears), what = `${held} ${act}, ${hit} at ${at}`; p.play("idle", 3);
      const swing = p.play(act, at + 1), last = swing.at(-1)!, home = [last, ...p.play(hit, 40)], end = home.at(-1)!; far = Math.max(far, off(last.R, end.R));
      expect(off(home[1].R, last.R), `${what}: the first picture`).toBeLessThan(0.04); expect(jump(home, "R").way, what).toBeLessThan(Math.max(FAST, off(last.R, end.R) * 0.3));
      // A blow turns the fist by up to 1.2 in one frame. On its way home a blade rises in an arc, and never tips over the fist toward the eye.
      expect(jump(home, "R").turn, what).toBeLessThan(0.65); for (const [n, f] of home.entries()) expect(tip(f.R!).z, `${what}: the far end, picture ${n}`).toBeLessThan(Math.max(tip(last.R!).z, tip(end.R!).z, f.R!.at.z) + 0.02);
      // An empty hand opens slowly, and a haft turns slowly to the eye, as after every blow. Apart from that it is home.
      if (hit === "hurt") { expect(off(home[24].R, end.R), `${what}: home`).toBeLessThan(held ? 0.003 : 0.02); expect(turned(home[24].R, end.R), `${what}: home`).toBeLessThan(held ? 0.03 : 0.1); }
    }
    // What used to be one frame.
    expect(far).toBeGreaterThan(name === "wide" ? 0.25 : 0.15);
  });
  it("does not hold up what is taken in hand meanwhile", async () => {
    const model = await real(), p = new Player(model, VIEWS.wide, { held: "iron_sword" }), q = new Player(model, VIEWS.wide, { held: "iron_sword" }); p.play("strike", 9); q.play("strike", 9); q.play("idle", 1);
    const now = p.frame("hurt", 0, { held: "apple" }), was = q.frame("idle", DT, { held: "apple" }); same(now.R, was.R, "the apple");
  });
});

/** The corners at the open end of a sleeve. */
function rim(model: PersonModel, side: Side): number[] {
  const own = model.mesh.own!, from = firstOfSleeve({ model } as Posed), { position: p } = own.attributes, index = side === "R" ? own.index.array.slice(0, own.rightCount) : own.index.array.slice(own.rightCount);
  const all = [...new Set(index as unknown as Iterable<number>)].filter((i) => i >= from), end = Math.min(...all.map((i) => Math.abs(p.array[i * 3]))) + 0.012; expect(all.length).toBeGreaterThan(200); return all.filter((i) => Math.abs(p.array[i * 3]) < end);
}
/** How many of them lie in the picture. */
function cut(model: PersonModel, m: Float32Array, corners: readonly number[], view: View): number {
  const { position: p, bones, pull } = model.mesh.own!.attributes, half = Math.tan((view.fov * Math.PI) / 360);
  return corners.filter((i) => {
    const at = [0, 0, 0]; for (let k = 0; k < 4; k++) { const w = pull.array[i * 4 + k] / 255, o = bones.array[i * 4 + k] * 12; if (w) for (let r = 0; r < 3; r++) at[r] += w * (m[o + r * 4] * p.array[i * 3] + m[o + r * 4 + 1] * p.array[i * 3 + 1] + m[o + r * 4 + 2] * p.array[i * 3 + 2] + m[o + r * 4 + 3]); }
    return -at[2] > 0.02 && Math.abs(at[0] / at[2]) < half * view.aspect && Math.abs(at[1] / at[2]) < half;
  }).length;
}
/** How far a hand leans over against its forearm, degrees. */
function lean(model: PersonModel, bones: Float32Array, side: Side): number {
  const p = { model, bones } as Posed, hand = boneAt(p, `hand${side}`), fore = hand.clone().sub(boneAt(p, `forearm${side}`)), o = model.bones.findIndex((b) => b.name === `hand${side}`) * 12;
  return (fore.angleTo(new THREE.Vector3(bones[o], bones[o + 4], bones[o + 8]).multiplyScalar(side === "L" ? 1 : -1)) * 180) / Math.PI;
}
it("keeps every wrist straight and every shoulder out of the picture on the way", async () => {
  const model = await real(), ends = { R: rim(model, "R"), L: rim(model, "L") };
  for (const [name, view] of Object.entries(VIEWS)) for (const wears of [{ held: "iron_sword", offhand: "shield" }, { held: "iron_pickaxe", offhand: "shield" }, { held: "shield" }, { held: null, offhand: "shield" }, { held: "stone" }] as Wears[]) {
    const p = new Player(model, view, wears), film = [...p.play("block", 14), ...p.play("block", 6), ...p.play("idle", 12), ...p.play("block", 14), ...[4, HIT + 1, 9, 12, 16].flatMap((n) => [...p.play("strike", n), ...p.play("hurt", 12), ...p.play("strike", n), ...p.play("block", 12)])];
    for (const [n, f] of film.entries()) for (const side of SIDES) if (f[side]) { expect(cut(model, f.bones, ends[side], view), `${name}, ${wears.held}, ${side}, picture ${n}`).toBe(0); expect(lean(model, f.bones, side), `${name}, ${wears.held}, ${side}, picture ${n}`).toBeLessThan(47); }
  }
});

it("leaves the other looks as they were: there the shield is up or it is not", async () => {
  for (const level of [1, 3, 4]) {
    const model = await modelFor("player", level), p = new Player(model); p.play("block", 20);
    for (const act of ["idle", "strike", "block"] as const) { const now = p.frame(act, 0), was = new Player(model).frame(act, 0); for (const side of SIDES) if (was[side]) same(now[side], was[side], `level ${level}, ${act}, ${side}`); p.play("block", 20); }
  }
});
