/**
 * What happens in front of the camera: the maker's hands and feet, creatures that keep to their marks, and blocks that
 * appear on cue. Everything goes through the simulation as in play. A maker is steered with the same input a player
 * gives, so walking, digging and placing look, sound and count exactly as they do in the game.
 *
 * All times here are scene seconds: seconds of the simulation since the first frame of the shot. In a shot at normal
 * speed they are the seconds of the film; in slow motion they pass more slowly.
 */
import { BLOCK, blockDef } from "../../../src/content/blocks.ts";
import { makeState } from "../../../src/contract.ts";
import { BODY } from "../../../src/sim/tuning.ts";
import { RIDER } from "../../../src/sim/creatures/gentle.ts";
import { Curve, routed } from "../lib/path.mjs";

const DEG = Math.PI / 180, TICK = 1 / 60, EYE = BODY.eye, SEAT = RIDER.seat, /** Blocks a second at which one who treads a glowspring comes up. */ CALM = 1.8;
/**
 * How a rider and a mount change hands, see Ease below: how stiff the springs are that take them to their places and turn
 * the mount, the most one may push, in blocks a second each second, and pull down, how far a rider may sink below the seat, how stiffly a
 * mount that gave way comes up again, and seconds after which the game alone decides about two who have parted.
 */
const SPRING = 9.5, LEAN = 16, PUSH = 80, DROP = 40, DEEP = 0.168, RISE = 7, SETTLED = 1.2;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** The state of a block from its key and variant bits (see src/world/variants.ts). */
export function blockState(key, variant = 0) {
  if (!(key in BLOCK)) throw new Error(`Unknown block "${key}". Keys are in src/content/blocks.ts`);
  return makeState(BLOCK[key], variant);
}
/** First free height above the ground at a column. */
export const groundAt = (world, x, z) => world.top(Math.floor(x), Math.floor(z)) + 1;
/** A place with `null` for its height stands on the ground. */
export const settle = (world, [x, y, z]) => [x, y ?? groundAt(world, x, z), z];

/**
 * Hands and feet of one maker. `do` is a list of moments, each with a time `at` and whatever changes then:
 *
 *   move: [right, forward]   -1..1 each            route: [[x, z], ...]   walk there, hopping up steps
 *   look: [yaw, pitch]       degrees               aim: [x, y, z]         look at a point; null for the ground there
 *   turn: n                  how fast the head follows, default 7 a second; 0 means at once
 *   dig, place, jump, sprint, crouch: true/false   slot: 0-8              fly: true   one press of the fly key
 *   tread: y                 stay in the glowspring, with the feet at this height, see `diving`; null lets it carry them up again
 *   command: {...}           an order as the interface gives it, for example { type: "craft", recipe, count }
 *   say: "hail"              an emote, ping: ["look", x, y, z] a mark in the land; both only in a shared world
 *   for: seconds             the buttons of this moment are let go again after that long
 *
 * What a moment does not name stays as it was.
 */
export class Hands {
  constructor(spec, sim) {
    this.moments = (spec.do ?? []).map((m, i) => ({ at: 0, ...m, i })).sort((a, b) => a.at - b.at || a.i - b.i);
    this.next = 0; this.ends = [];
    this.keys = { dig: false, place: false, jump: false, sprint: false, crouch: false };
    this.move = [0, 0]; this.route = null; this.tread = null; this.turn = 7; this.slot = sim.player.slot; this.fly = false;
    this.yaw = this.toYaw = (spec.look?.[0] ?? 0) * DEG; this.pitch = this.toPitch = (spec.look?.[1] ?? 0) * DEG;
    this.aim = spec.aim ? settle(sim.world, spec.aim) : null; this.sim = sim; this.commands = []; this.words = []; this.pings = [];
  }
  /** The input of one tick at scene second `t`. */
  input(tick, t) {
    for (const e of this.ends) if (e.at <= t + 1e-9) this.keys[e.key] = false;
    this.ends = this.ends.filter((e) => e.at > t + 1e-9);
    while (this.next < this.moments.length && this.moments[this.next].at <= t + 1e-9) this.begin(this.moments[this.next++]);
    const p = this.sim.player;
    let [x, z] = this.move, sprint = this.keys.sprint, hop = false;
    if (this.route) {
      while (this.route.length && Math.hypot(this.route[0][0] - p.x, this.route[0][1] - p.z) < 0.35) this.route.shift();
      if (!this.route.length) { this.route = null; x = z = 0; } else {
        const dx = this.route[0][0] - p.x, dz = this.route[0][1] - p.z, way = Math.atan2(-dx, -dz);
        if (!this.aim) { this.toYaw = way; if (this.free) this.toPitch = -0.06; }
        // Feet go the straight way while the head still turns, so the path never depends on how fast it does.
        const side = way - this.yaw; x = -Math.sin(side); z = Math.cos(side);
        if (z < 0.2) sprint = false;
        hop = p.ground && this.stepAhead(dx, dz);
      }
    }
    if (this.aim) {
      const dx = this.aim[0] - p.x, dy = this.aim[1] - (p.y + EYE), dz = this.aim[2] - p.z;
      this.toYaw = Math.atan2(-dx, -dz); this.toPitch = Math.atan2(dy, Math.hypot(dx, dz));
    }
    const k = this.turn > 0 ? 1 - Math.exp(-this.turn * TICK) : 1;
    this.yaw = wrap(this.yaw + wrap(this.toYaw - this.yaw) * k); this.pitch += (this.toPitch - this.pitch) * k;
    const flyToggle = this.fly;
    this.fly = false;
    return { tick, moveX: x, moveZ: z, yaw: this.yaw, pitch: this.pitch, jump: this.keys.jump || hop, sprint, crouch: this.keys.crouch || this.diving(), primary: this.keys.dig, secondary: this.keys.place, slot: this.slot, flyToggle };
  }
  /**
   * A glowspring carries everybody up so fast that they shoot out of it, unless they hold the key to dive. Whoever treads it holds that key just
   * often enough: fast where they are far from their height, slowly where they are near, and there they stay.
   */
  diving() { const p = this.sim.player; return this.tread !== null && p.liquid === 2 && p.vy > Math.min(CALM, (this.tread - p.y) * 3); }
  /** A block at the feet with room above it, a little way ahead: a player would press jump now. */
  stepAhead(dx, dz) {
    const p = this.sim.player, l = Math.hypot(dx, dz), { world } = this.sim, solid = (d, y) => { const s = blockDef(world.get(Math.floor(p.x + (dx / l) * d), Math.floor(p.y + y), Math.floor(p.z + (dz / l) * d))); return s.solid && s.shape !== "flat" && s.shape !== "half" && s.shape !== "stair"; };
    return [0.45, 0.75].some((d) => solid(d, 0.1) && !solid(d, 1.1) && !solid(d, 2.1));
  }
  begin(m) {
    for (const key of Object.keys(this.keys)) if (m[key] !== undefined) { this.keys[key] = m[key]; this.ends = this.ends.filter((e) => e.key !== key); if (m[key] && m.for) this.ends.push({ key, at: m.at + m.for }); }
    if (m.move) { this.move = m.move; this.route = null; }
    if (m.route) { this.route = m.route.map((p) => [...p]); this.aim = null; this.free = !m.look; }
    if (m.look) { this.toYaw = m.look[0] * DEG; this.toPitch = m.look[1] * DEG; this.aim = null; }
    if (m.aim) this.aim = settle(this.sim.world, m.aim);
    if (m.turn !== undefined) this.turn = m.turn;
    if (m.slot !== undefined) this.slot = m.slot;
    if (m.tread !== undefined) this.tread = m.tread;
    if (m.fly) this.fly = true;
    if (m.command) this.commands.push(m.command);
    if (m.say) this.words.push(m.say);
    if (m.ping) this.pings.push(m.ping);
  }
}

/** How far a flier leans that rises at `v` blocks a second, as the game has it for one with a rider. */
const lean = (v) => Math.max(-0.5, Math.min(0.5, v * 0.07));
/** The way from one set of places to another: x, y, z, yaw, pitch. Only the fourth goes round in a circle. */
const change = (from, to) => to.map((v, i) => (i === 3 ? wrap(v - from[i]) : v - from[i]));
/** One tick of a spring that does not swing: it takes what is left, `at` with its speed `v`, to nothing and pushes no harder than `most`. */
function calm(left, k, most = Infinity) {
  const push = left.at.map((x, i) => -k * k * x - 2 * k * left.v[i]), size = Math.hypot(...push), soft = size > most ? most / size : 1;
  left.v = left.v.map((v, i) => v + push[i] * soft * TICK); left.at = left.at.map((x, i) => x + left.v[i] * TICK);
}
const OF_MOUNT = ["x", "y", "z", "yaw", "pitch", "px", "py", "pz", "pyaw", "ppitch", "vy"], OF_RIDER = ["x", "y", "z", "px", "py", "pz"], noted = (it, names) => Object.fromEntries(names.map((n) => [n, it[n]]));

/**
 * What one sees of a mount and its rider while they change hands. The game puts a rider into the saddle from one tick to
 * the next, wherever they were, turns the mount at once as fast as it can, and puts both back into the world as suddenly.
 * In a film nothing may begin or end like that. So after every tick both are shown a little beside the place where the
 * game has them, and before the next one they are put back: the game never notices.
 *
 * - A rider goes on as fast as they came and is taken to the seat by a spring. A mount that somebody drops onto gives way
 *   under them, for its half of the blow, and comes up again; so nobody sinks deeper into it than DEEP.
 * - Yaw, pitch and the speed of climbing, from which the game draws how it leans, go after those of the game all the
 *   time, so that no turn of the reins is a jerk either.
 * - Whoever climbs off goes on as fast as they were, and so does the mount, which the game now moves in every third tick
 *   only. After SETTLED seconds nothing is left of all this, as soon as the lean has come to rest too.
 */
class Ease {
  constructor(c, sim, { turn, nod, rise, rises, rider }) {
    const p = sim.player, was = rider?.was ?? [p.px, p.py, p.pz], is = rider?.is ?? [p.x, p.y, p.z], off = [is[0] - c.x, is[1] - c.y - SEAT, is[2] - c.z], fast = [is[0] - was[0] - (c.x - c.px), is[1] - was[1] - (c.y - c.py), is[2] - was[2] - (c.z - c.pz)].map((v) => v / TICK);
    Object.assign(this, { c, sim, rides: true });
    /** The rider beside the seat and above it, how far the mount has given way, and how it leans: yaw, pitch, speed of climbing. */
    this.flat = { at: [off[0], off[2]], v: [fast[0], fast[2]] }; this.high = { at: off[1], v: fast[1] }; this.sunk = { at: 0, v: 0 };
    this.lean = { at: [c.yaw, c.pitch, rise], v: [turn, nod, rises] };
    this.mount = [c.px, c.py, c.pz, c.pyaw, c.ppitch]; this.rider = was;
    this.show([c.x, c.y, c.z, c.yaw, c.pitch], rise, is);
  }
  before() { Object.assign(this.c, this.real.mount); Object.assign(this.sim.player, this.real.rider); }
  /**
   * Notes what the game has and sets both down for the eye. The game shows a creature without a rider between two places
   * that are three ticks apart, so those have to lie on one line with the places of the last tick and of this one.
   */
  show(mount, rise, rider, ticks = 1) {
    const { c, sim } = this, p = sim.player, step = change(this.mount, mount), gone = ticks === 1 ? 0 : sim.tick % ticks, from = this.mount.map((v, i) => v - step[i] * gone);
    this.real = { mount: noted(c, OF_MOUNT), rider: noted(p, OF_RIDER) };
    [c.px, c.py, c.pz, c.pyaw, c.ppitch] = from; [c.x, c.y, c.z, c.yaw, c.pitch] = from.map((v, i) => v + step[i] * ticks);
    this.climbs = [this.rise ?? rise, rise]; this.drawn(1);
    [p.px, p.py, p.pz] = this.rider; [p.x, p.y, p.z] = rider;
    this.went = { mount: step.map((v) => v / TICK), rider: change(this.rider, rider).map((v) => v / TICK), rise: (rise - (this.rise ?? rise)) / TICK };
    this.mount = mount; this.rider = rider; this.rise = rise;
  }
  /**
   * The game blends how fast a body climbs between its own ticks, and after a parting those are three times as long as the ones in
   * which it is set down here. So its speed before and its speed now are both the one of this very picture, and nothing is left to blend.
   */
  drawn(alpha) {
    const { c, sim } = this, [from, to] = this.climbs;
    if (!sim.paces.has(c)) sim.pace(c);
    c.vy = sim.paces.get(c).vy = from + (to - from) * alpha;
  }
  /** Where the rider is seen in the next tick if nothing pushes them. */
  ahead() { return { was: this.rider, is: this.rider.map((v, i) => v + this.went.rider[i] * TICK) }; }
  /** The lean goes after the game's, and is a little late on purpose: then no turn begins or ends in one tick. */
  follow(yaw, pitch, rise) {
    const { lean } = this, aim = [lean.at[0] + wrap(yaw - lean.at[0]), pitch, rise], left = { at: lean.at.map((v, i) => v - aim[i]), v: lean.v };
    calm(left, LEAN); lean.at = aim.map((v, i) => v + left.at[i]); lean.v = left.v;
    this.late = Math.max(...left.at.map(Math.abs));
  }
  ride() {
    const { c, sim, flat, high, sunk, lean } = this;
    calm(flat, SPRING, PUSH);
    // The spring alone takes them to the seat. Whoever comes so fast that it would let them in deeper than DEEP is braked harder, and only
    // they are: a brake for somebody who hardly falls would hold them in the air.
    const falls = high.v < 0 && high.at > -DEEP, gentle = Math.max(-DROP, Math.min(falls ? Infinity : PUSH, -SPRING * SPRING * high.at - 2 * SPRING * high.v));
    const over = high.v + SPRING * high.at, deep = over < 0 ? (-over / SPRING) * Math.exp((SPRING * high.at) / over - 1) : 0, hard = falls ? Math.max(0, Math.min(1, (deep / DEEP - 0.6) / 0.3)) : 0;
    const push = gentle + hard * (Math.max(gentle, high.v ** 2 / (2 * Math.max(0.03, high.at + DEEP))) - gentle);
    const room = Math.max(0, Math.min(1, (c.y + sunk.at - groundAt(sim.world, c.x, c.z) - 0.4) / 0.6)), gives = falls && push > 0 ? 0.48 * room * push : 0;
    high.v += push * TICK; high.at += high.v * TICK;
    sunk.v += (-gives - RISE * RISE * sunk.at - 2 * RISE * sunk.v) * TICK; sunk.at += sunk.v * TICK;
    this.follow(c.yaw, c.pitch, c.vy);
    const y = c.y + sunk.at;
    this.show([c.x, y, c.z, lean.at[0], lean.at[1]], lean.at[2], [c.x + flat.at[0], y + SEAT + high.at, c.z + flat.at[1]]);
  }
  /** They have parted. Returns false when nothing is left to be hidden. */
  part() {
    const { c, sim, went, lean } = this, p = sim.player, slow = sim.tick % 3 === 0, share = ((sim.tick % 3) + 1) / 3, step = change([c.px, c.py, c.pz, c.pyaw, c.ppitch], [c.x, c.y, c.z, c.yaw, c.pitch]), [x, y, z, yaw, pitch] = [c.px, c.py, c.pz, c.pyaw, c.ppitch].map((v, i) => v + step[i] * share), mount = [x, y, z], rider = [p.x, p.y, p.z], begins = this.rides;
    /** What is missing to the place where the game has it, if it goes on as fast as it was seen and the game's goes `fast`. */
    const beside = (shown, v, at, fast) => ({ at: at.map((q, i) => shown[i] + v[i] * TICK - q), v: at.map((_, i) => v[i] - fast[i]) });
    this.rides = false; this.follow(yaw, pitch, c.vy);
    if (begins) { this.ticks = 0; this.own = false; this.lost = beside(this.rider, went.rider, rider, [p.vx, p.vy, p.vz]); } else calm(this.lost, SPRING, PUSH);
    // Until its next own tick the game shows it a third as fast as it is, so until then it just goes on.
    if (this.own) calm(this.left, SPRING, PUSH); else this.left = beside(this.mount, went.mount, mount, slow ? step.map((v) => v / 3 / TICK) : went.mount);
    this.own ||= slow;
    if (++this.ticks * TICK > SETTLED && this.late < 0.01) return false;
    if (p.ground) this.lost.at[1] = Math.max(0, this.lost.at[1]);
    this.show([...mount.map((v, i) => v + this.left.at[i]), lean.at[0], lean.at[1]], lean.at[2], rider.map((v, i) => v + this.lost.at[i]), 3);
    return true;
  }
}

/**
 * A creature in the shot: { kind, at: [x, y, z], yaw?, friend?, dye?, route?, times?, action? }. `dye` is the number of one
 * of its coats, 0 to 3; without it chance decides. Without a route it lives by its own mind, as in the game. With one it walks
 * or flies along a smooth curve through the points and passes point i at second times[i]; `action` is what it does while it
 * stands. A height of null keeps it on the ground. `until` is a second of the scene in which it is taken out of the world. That is for
 * one who has left the picture and would come back into it, like the wolf that follows its friend: nobody may see it go.
 */
export class Performer {
  constructor(spec, sim) {
    const [x, y, z] = settle(sim.world, spec.at ?? spec.route[0]);
    this.spec = spec; this.sim = sim;
    this.body = sim.addCreature(spec.kind, x, y, z);
    // Start in the middle of an encounter. The game still owns damage,
    // contact, knockback, the fall, loot and timing after the first frame.
    if (spec.remaining !== undefined) {
      if (!(spec.remaining > 0 && spec.remaining <= this.body.health)) throw new Error("Invalid starting health for " + spec.kind);
      this.body.health = spec.remaining;
    }
    if (spec.yaw !== undefined) this.body.yaw = this.body.pyaw = spec.yaw * DEG;
    if (spec.dye !== undefined) this.body.tint = (spec.dye + 0.5) / 4;
    if (spec.friend) { this.body.friend = true; this.body.trust = 1; }
    if (spec.route) {
      if (spec.times?.length !== spec.route.length) throw new Error(`${spec.kind}: a route needs one time for every point`);
      this.place = routed(new Curve(spec.route.map((p) => [p[0], p[1] ?? 0, p[2]])), spec.times);
      this.grounded = spec.route.every((p) => p[1] === null);
    }
  }
  /** Before every tick: the game goes on from what it has worked out itself, never from what was only shown. */
  before() { this.ease?.before(); }
  /** After every tick. Creatures move in every third one, and then this one goes to its mark. */
  after(t) {
    const { body: c, sim } = this, ridden = sim.player.ride === c.id;
    if (this.spec.until <= t && !ridden) sim.creatures = sim.creatures.filter((o) => o !== c);
    if (!sim.creatures.includes(c)) { this.ease = null; return; }
    if (ridden) { if (this.ease?.rides) this.ease.ride(); else this.board(); }
    else if (this.ease) { if (!this.ease.part()) this.ease = null; }
    else if (this.place) { if (sim.tick % 3 === 0) this.mark(t); if (!this.grounded) c.vy = this.slope((this.now = t - 2 * TICK)); }
    this.stood = { from: [c.px, c.py, c.pz, c.pyaw, c.ppitch ?? 0], at: [c.x, c.y, c.z, c.yaw, c.pitch ?? 0], rise: c.vy, rose: this.stood?.rise ?? c.vy };
  }
  /**
   * Before every picture, `alpha` of the way from the last tick to this one. The game blends how fast one climbs between its slow ticks, and a
   * route knows it exactly: so the speed before and the speed now are both set to that, and the blend has nothing left to change.
   */
  drawn(alpha) {
    if (this.ease) return this.ease.drawn(alpha);
    if (!this.place || this.grounded || this.now === undefined) return;
    const { body, sim } = this, was = sim.paces.get(body);
    body.vy = this.slope(this.now + (alpha - 1) * TICK); if (was) was.vy = body.vy;
  }
  /** How fast its route climbs at a second, in blocks a second. From this the game draws how a flier leans. */
  slope(t) { const h = 1.5 * TICK; return (this.place(t + h)[1] - this.place(t - h)[1]) / (2 * h); }
  /**
   * Somebody has climbed on. From now on the game moves this creature, in every tick, with the hands of its rider, and it
   * does not go back to its marks any more: two who pull at one body make it judder. The game shows a creature between two
   * ticks of its own kind, a mount between two of the maker's, so in this one tick it is set down where it was last seen
   * and goes on from there as fast as it came, or it would hop.
   */
  board() {
    const { body: c, sim, stood } = this;
    this.place = null;
    if (!stood) return;
    const way = change(stood.from, stood.at), share = (sim.tick % 3 || 3) / 3, now = stood.from.map((v, i) => v + way[i] * share), step = way.map((v) => v / 3), rider = this.ease?.ahead();
    [c.px, c.py, c.pz, c.pyaw, c.ppitch] = now; [c.x, c.y, c.z, c.yaw, c.pitch] = now.map((v, i) => v + step[i]); [c.vx, c.vy, c.vz] = step.map((v) => v / TICK);
    this.ease = new Ease(c, sim, { turn: step[3] / TICK, nod: step[4] / TICK, rise: stood.rise, rises: (stood.rise - stood.rose) / TICK, rider });
  }
  mark(t) {
    // Without a route it lives by its own mind, and the room lets it: also as somebody's mount.
    if (!this.place) return;
    const { body: c, spec, sim } = this;
    // Choreograph the approach only. From the first contact, preserve the
    // simulation's knockback, gravity, pursuit and collisions with the house.
    if (spec.freeOnHit && c.hurt > 0) { this.place = null; return; }
    const [x, y, z] = this.place(t);
    if (this.at === undefined) { this.at = [x, this.grounded ? groundAt(sim.world, x, z) : y, z]; this.yaw = c.yaw; }
    const [ox, oy, oz] = this.at, floor = this.grounded ? groundAt(sim.world, x, z) : y;
    // A step up or down is taken within a few ticks, as legs would.
    const ny = this.grounded ? oy + (floor - oy) * 0.35 : floor, dx = x - ox, dy = ny - oy, dz = z - oz, gone = Math.hypot(dx, dz), speed = gone / (3 * TICK);
    const oldYaw = this.yaw;
    if (gone > 1e-4) this.yaw = wrap(oldYaw + wrap(Math.atan2(-dx, -dz) - oldYaw) * 0.3);
    Object.assign(c, { px: ox, py: oy, pz: oz, x, y: ny, z, pyaw: oldYaw, yaw: this.yaw, ppitch: this.nod ?? 0, pitch: this.nod = this.grounded ? 0 : lean(dy / (3 * TICK)), vx: dx / (3 * TICK), vy: 0, vz: dz / (3 * TICK), stride: this.stride = (this.stride ?? 0) + gone });
    const action = speed > 0.15 ? (speed > 4 ? "run" : "walk") : spec.action ?? "idle";
    if (action !== this.action) { this.action = action; this.since = sim.tick; }
    c.action = action; c.actionTick = this.since;
    this.at = [x, ny, z];
  }
}

/**
 * Blocks on cue, for time-lapse building and set dressing. Each entry has a time `at` (without one it stands before the
 * shot begins) and either `put: [x, y, z]` or a box `fill: [[x, y, z], [x, y, z]]`, a `block` key ("air" takes away) and
 * variant bits `v`. A box may take `over` seconds: "rise" builds from the ground up, "sweep" along its longer side,
 * "scatter" in no order. `hollow` leaves its inside free. A height of null means on the ground there. Blocks that come by
 * themselves are silent; `heard: true` lets each one sound as if somebody had set it down.
 */
export function blockCues(list, world) {
  const cues = [];
  for (const b of list ?? []) {
    const state = blockState(b.block, b.v ?? 0), at = b.at ?? -Infinity, by = b.heard ? 1 : 0;
    if (b.put) { const [x, y, z] = settle(world, b.put); cues.push({ at, x, y, z, state, by }); continue; }
    const [p, q] = b.fill.map((c) => settle(world, c)), lo = p.map((v, i) => Math.min(v, q[i])), hi = p.map((v, i) => Math.max(v, q[i])), cells = [];
    for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) for (let x = lo[0]; x <= hi[0]; x++) {
      if (b.hollow && x > lo[0] && x < hi[0] && z > lo[2] && z < hi[2]) continue;
      const noise = ((Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 0) % 1009 / 1009, long = hi[0] - lo[0] >= hi[2] - lo[2] ? x : z;
      cells.push({ x, y, z, state, by, rank: b.order === "scatter" ? noise : b.order === "sweep" ? long + noise * 0.9 : y + noise * 0.9 });
    }
    cells.sort((a, c) => a.rank - c.rank);
    cells.forEach((c, i) => cues.push({ ...c, at: at + (b.over ? (b.over * i) / cells.length : 0) }));
  }
  return cues.map((c, i) => ({ ...c, i })).sort((a, b) => (a.at === b.at ? a.i - b.i : a.at - b.at));
}
