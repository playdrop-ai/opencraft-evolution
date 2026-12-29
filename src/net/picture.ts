/**
 * The moving part of the world, sent ten times a second: your own maker in full, everyone and everything else near you
 * in a few bytes, and only what changed since the last picture.
 */
import { SLOT, type ActionId, type CreatureKind, type FishingLine, type Vec3, type Worn } from "../contract";
import { CREATURES, CREATURE_KINDS } from "../content/creatures";
import { ITEMS, type BoostKind } from "../content/items";
import { TAU, wrap } from "../sim/num";
import { mostHealth, type Creature } from "../sim/creatures/index";
import type { Drop } from "../sim/drops";
import type { Maker } from "../sim/maker";
import { drawn } from "../sim/hands";
import { heldItem, offItem } from "../sim/maker";
import { ByteReader, ByteWriter } from "./bytes";

const ACTIONS: readonly ActionId[] = ["idle", "walk", "run", "sneak", "jump", "fall", "swim", "climb", "glide", "ride", "sit", "dig", "place", "strike", "shoot", "block", "hurt", "eat", "rest", "die", "special"];
const BOOSTS: readonly BoostKind[] = ["mend"];
const itemSlot = new Map(ITEMS.map((d, i) => [d.key, i + 1]));
export const itemNumber = (key: string | null | undefined): number => (key ? itemSlot.get(key) ?? 0 : 0);
export const itemOf = (n: number): string | null => ITEMS[n - 1]?.key ?? null;

/** Positions travel in steps of 1/128 of a block. */
const GRID = 128;
const MAKER = 0, CARRIED = 254, THING = 255;

// ---- your own maker -------------------------------------------------------------------------------------------------

/** Everything movement depends on, so a client can go back to this moment and play its newer inputs again. */
export interface SelfState {
  /** Last input tick the room has played for you. */
  ack: number;
  x: number; y: number; z: number; vx: number; vy: number; vz: number; peak: number;
  bits: number;
  footed: number; aloft: number; coyote: number; jumpBuffer: number;
  /** Hearts, food and breath, as the room counts them. */
  health: number; food: number; lasting: number; effort: number; air: number; fire: number;
  shield: number; calm: number; hurt: number;
  rest: number; ride: number;
  /** Grows whenever the room moved you somewhere else on purpose. */
  moved: number;
  grapple: Vec3 | null;
  fishing?: FishingLine;
  boosts: { kind: BoostKind; left: number }[];
  /** Speed and heading of the creature you ride. */
  mount: { vx: number; vy: number; vz: number; yaw: number; ground: boolean } | null;
}
const FLAGS = ["ground", "crouching", "sprinting", "flying", "gliding", "climbing", "under", "jumpLock", "jumpWas", "flyWas"] as const;
/** Yes-or-no parts of the maker's motion, plus which liquid it is in. */
export const motionBits = (p: Maker): number => FLAGS.reduce((n, f, i) => n | (p[f] ? 1 << i : 0), p.liquid << FLAGS.length);
export function setMotionBits(p: Maker, bits: number): void {
  FLAGS.forEach((f, i) => { p[f] = (bits & (1 << i)) !== 0; });
  p.liquid = ((bits >> FLAGS.length) & 3) as Maker["liquid"];
}
export function selfOf(p: Maker, ack: number, moved: number, mount: Creature | null): SelfState {
  return {
    ack, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz, peak: p.peak, bits: motionBits(p), footed: p.footed, aloft: p.aloft, coyote: p.coyote, jumpBuffer: p.jumpBuffer,
    health: p.health, food: p.food, lasting: p.lasting, effort: p.effort, air: p.air, fire: p.fire, shield: p.shield, calm: p.calm, hurt: p.hurt, rest: p.rest, ride: p.ride, moved,
    grapple: p.grapple, fishing: p.fishing ?? undefined, boosts: p.boosts, mount: mount && { vx: mount.vx, vy: mount.vy, vz: mount.vz, yaw: mount.yaw, ground: mount.ground },
  };
}
// A float sits in the middle of a water cell, so send the cell and restore the same anchor at both ends.
function writeFloat(w: ByteWriter, f: FishingLine): void {
  w.int(Math.floor(f.x)).int(Math.floor(f.y)).int(Math.floor(f.z)).uint(f.age).uint(f.wait);
}
function readFloat(r: ByteReader): FishingLine {
  return { x: r.int() + 0.5, y: r.int() + 0.9, z: r.int() + 0.5, age: r.uint(), wait: r.uint() };
}
function writeSelf(w: ByteWriter, s: SelfState): void {
  w.uint(s.ack).f64(s.x).f64(s.y).f64(s.z).f64(s.vx).f64(s.vy).f64(s.vz).f64(s.peak).uint(s.bits).byte(s.footed).uint(s.aloft).byte(s.coyote).byte(s.jumpBuffer);
  w.f32(s.health).f32(s.food).f32(s.lasting).f32(s.effort).f32(s.air).uint(s.fire).uint(s.shield).uint(s.calm).byte(Math.round(s.hurt * 255)).uint(s.rest).uint(s.ride).uint(s.moved);
  w.byte((s.grapple ? 1 : 0) | (s.mount ? 2 : 0) | (s.boosts.length << 2) | (s.fishing ? 128 : 0));
  if (s.fishing) writeFloat(w, s.fishing);
  if (s.grapple) w.f64(s.grapple.x).f64(s.grapple.y).f64(s.grapple.z);
  if (s.mount) w.f64(s.mount.vx).f64(s.mount.vy).f64(s.mount.vz).f64(s.mount.yaw).byte(s.mount.ground ? 1 : 0);
  for (const b of s.boosts) w.byte(BOOSTS.indexOf(b.kind)).uint(b.left);
}
function readSelf(r: ByteReader): SelfState {
  const s: SelfState = {
    ack: r.uint(), x: r.f64(), y: r.f64(), z: r.f64(), vx: r.f64(), vy: r.f64(), vz: r.f64(), peak: r.f64(), bits: r.uint(), footed: r.byte(), aloft: r.uint(), coyote: r.byte(), jumpBuffer: r.byte(),
    health: r.f32(), food: r.f32(), lasting: r.f32(), effort: r.f32(), air: r.f32(), fire: r.uint(), shield: r.uint(), calm: r.uint(), hurt: r.byte() / 255, rest: r.uint(), ride: r.uint(), moved: r.uint(),
    grapple: null, boosts: [], mount: null,
  };
  const more = r.byte();
  if (more & 128) s.fishing = readFloat(r);
  if (more & 1) s.grapple = { x: r.f64(), y: r.f64(), z: r.f64() };
  if (more & 2) s.mount = { vx: r.f64(), vy: r.f64(), vz: r.f64(), yaw: r.f64(), ground: r.byte() === 1 };
  for (let i = (more & 127) >> 2; i > 0; i--) s.boosts.push({ kind: BOOSTS[r.byte()] ?? "mend", left: r.uint() });
  return s;
}

// ---- everyone and everything else -----------------------------------------------------------------------------------

export interface ThingState {
  id: number;
  kind: CreatureKind | "maker" | "thing";
  x: number; y: number; z: number; yaw: number; pitch: number;
  action: ActionId; /** Server tick the action, or the life of a dropped item, began. */ since: number;
  stride: number; hurt: number; tint: number;
  item: string | null; count: number;
  /** A shot still in the air, taken from the same stream as dropped items. */
  inFlight?: boolean;
  /** A drop travelling with this wolf. Free drops keep their original packet size. */
  carrier?: number;
  friend: boolean;
  /** A maker nobody is steering right now. */
  away: boolean;
  /** On fire, and a sheep that has given its wool. */
  burning: boolean; shorn: boolean;
  /** Of a maker: the other hand, what is worn, and how far a bow is drawn, 0 to 1. */
  offhand: string | null; worn: Worn; draw: number; fishing?: FishingLine;
  /** Room-local maker being attacked. Absent for ordinary movement. */
  strikeTarget?: number;
  /** Of a creature: the maker on its back, the one whose friend it is as long as they are here, or 0, and whether food would do it good. */
  rider: number; owner: number; hurting: boolean; young: boolean; fond: boolean; rests: boolean;
}
const BARE: Worn = [null, null, null, null];
const angle = (a: number) => Math.round(wrap(a) / TAU * 65536) & 0xffff;
const place = (w: ByteWriter, v: Vec3) => w.int(Math.round(v.x * GRID)).int(Math.round(v.y * GRID)).int(Math.round(v.z * GRID));
const tilt = (a: number) => Math.round(a / 1.6 * 127) & 255;

export function encodeMaker(p: Maker, away: boolean): Uint8Array {
  const w = new ByteWriter(40), dressed = p.slots.some((s, i) => s && i >= SLOT.armor && i <= SLOT.offhand), draw = Math.round(drawn(p) * 255);
  w.uint(p.id).byte(MAKER); place(w, p);
  // Somebody asleep lies as their bed stands, whichever way they looked.
  w.u16(angle(p.rest > 0 ? p.lie : p.yaw)).byte(tilt(p.pitch)).byte(ACTIONS.indexOf(p.action)).uint(p.actionTick).uint(Math.round(p.stride * 8)).byte(Math.round(p.hurt * 255))
    .uint(itemNumber(heldItem(p))).byte((away ? 1 : 0) | (p.fire > 0 ? 2 : 0) | (dressed ? 4 : 0) | (draw ? 8 : 0) | (p.fishing ? 16 : 0));
  if (dressed) { w.uint(itemNumber(offItem(p))); for (let i = 0; i < 4; i++) w.uint(itemNumber(p.slots[SLOT.armor + i]?.item)); }
  if (draw) w.byte(draw);
  if (p.fishing) writeFloat(w, p.fishing);
  return w.done();
}
export function encodeCreature(c: Creature, rider = 0, owner = 0, strikeTarget = 0): Uint8Array {
  const w = new ByteWriter(32);
  w.uint(c.id).byte(CREATURE_KINDS.indexOf(c.kind) + 1); place(w, c);
  w.u16(angle(c.yaw)).byte(tilt(c.pitch)).byte(ACTIONS.indexOf(c.action)).uint(c.actionTick).uint(Math.round(c.stride * 8)).byte(Math.round(c.hurt * 255))
    .byte((c.friend ? 1 : 0) | (c.fire > 0 ? 2 : 0) | (c.bare > 0 && CREATURES[c.kind].shear ? 4 : 0) | (c.health < mostHealth(c) ? 8 : 0) | (c.young > 0 ? 16 : 0) | (c.fond > 0 ? 32 : 0) | (c.rest > 0 ? 64 : 0) | (strikeTarget ? 128 : 0))
    .byte(Math.round(c.tint * 255)).uint(rider).uint(owner);
  if (strikeTarget) w.uint(strikeTarget);
  return w.done();
}
/** A stack always has at least one item. Zero marks a flying shot without
 * growing the packet. Earlier readers still draw a single copy. */
export function encodeThing(d: Pick<Drop, "id" | "item" | "x" | "y" | "z" | "fetch">, count: number | "flight", born: number): Uint8Array {
  const w = new ByteWriter(24);
  const wolf = d.fetch?.carrying ? d.fetch.wolf : 0;
  w.uint(d.id).byte(wolf ? CARRIED : THING); place(w, d);
  w.uint(itemNumber(d.item)).uint(count === "flight" ? 0 : count).uint(born);
  if (wolf) w.uint(wolf);
  return w.done();
}
function readThing(r: ByteReader): ThingState {
  const id = r.uint(), kind = r.byte(), x = r.int() / GRID, y = r.int() / GRID, z = r.int() / GRID;
  const base: ThingState = {
    id, kind: "thing", x, y, z, yaw: 0, pitch: 0, action: "idle", since: 0, stride: 0, hurt: 0, tint: 0.5, item: null, count: 1, friend: false, away: false, burning: false, shorn: false,
    offhand: null, worn: BARE, draw: 0, rider: 0, owner: 0, hurting: false, young: false, fond: false, rests: false,
  };
  if (kind === THING || kind === CARRIED) {
    base.item = itemOf(r.uint()); base.count = r.uint(); base.since = r.uint();
    if (base.count === 0) { base.inFlight = true; base.count = 1; }
    if (kind === CARRIED) base.carrier = r.uint();
    return base;
  }
  const body = { ...base, yaw: wrap(r.u16() / 65536 * TAU), pitch: ((r.byte() << 24) >> 24) / 127 * 1.6, action: ACTIONS[r.byte()] ?? "idle", since: r.uint(), stride: r.uint() / 8, hurt: r.byte() / 255 };
  if (kind !== MAKER) {
    const flags = r.byte();
    return { ...body, kind: CREATURE_KINDS[kind - 1] ?? "cow", friend: (flags & 1) !== 0, burning: (flags & 2) !== 0, shorn: (flags & 4) !== 0, hurting: (flags & 8) !== 0, young: (flags & 16) !== 0, fond: (flags & 32) !== 0, rests: (flags & 64) !== 0, tint: r.byte() / 255, rider: r.uint(), owner: r.uint(), strikeTarget: flags & 128 ? r.uint() : undefined };
  }
  const item = itemOf(r.uint()), flags = r.byte(), offhand = flags & 4 ? itemOf(r.uint()) : null;
  const worn: Worn = flags & 4 ? [itemOf(r.uint()), itemOf(r.uint()), itemOf(r.uint()), itemOf(r.uint())] : BARE;
  return { ...body, kind: "maker", item, away: (flags & 1) !== 0, burning: (flags & 2) !== 0, offhand, worn, draw: flags & 8 ? r.byte() / 255 : 0, fishing: flags & 16 ? readFloat(r) : undefined };
}

// ---- the whole picture ----------------------------------------------------------------------------------------------

export interface Picture { tick: number; dayTick: number; days: number; self: SelfState; gone: number[]; things: ThingState[] }

/** `things` are already encoded, because the same bytes go to every maker nearby. */
export function encodePicture(head: { tick: number; dayTick: number; days: number; self: SelfState; gone: readonly number[]; things: readonly Uint8Array[] }): Uint8Array {
  const w = new ByteWriter(256 + head.things.length * 24);
  w.uint(head.tick).uint(head.dayTick).uint(head.days);
  writeSelf(w, head.self);
  w.uint(head.gone.length); for (const id of head.gone) w.uint(id);
  w.uint(head.things.length); for (const t of head.things) w.raw(t);
  return w.done();
}
export function decodePicture(bytes: Uint8Array): Picture {
  const r = new ByteReader(bytes), tick = r.uint(), dayTick = r.uint(), days = r.uint(), self = readSelf(r), gone: number[] = [], things: ThingState[] = [];
  for (let n = r.uint(); n > 0; n--) gone.push(r.uint());
  for (let n = r.uint(); n > 0; n--) things.push(readThing(r));
  r.end();
  return { tick, dayTick, days, self, gone, things };
}
