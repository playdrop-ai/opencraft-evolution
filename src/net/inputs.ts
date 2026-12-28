/**
 * What a maker's hands and feet did, tick by tick. This is the only thing a client reports: never a position, an edit or
 * an item. The room replays it through the same rules, so reach, dig time and packs hold by construction.
 */
import type { Command, PlayerInput } from "../contract";
import { TAU, clamp, wrap } from "../sim/num";
import { ByteReader, ByteWriter } from "./bytes";
import { MAX_BATCH, MAX_ORDERS } from "./limits";

const PITCH = 1.57;
const JUMP = 1, SPRINT = 2, CROUCH = 4, PRIMARY = 8, SECONDARY = 16, FLY = 32;

/** One tick as whole numbers. The client plays these back too, so both ends compute with exactly the same values. */
interface Packed { mx: number; mz: number; yaw: number; pitch: number; buttons: number; slot: number }
const STILL: Packed = { mx: 0, mz: 0, yaw: 0, pitch: 0, buttons: 0, slot: 0 };

const finite = (v: number) => (Number.isFinite(v) ? v : 0);
function pack(i: PlayerInput): Packed {
  return {
    mx: Math.round(clamp(finite(i.moveX), -1, 1) * 127), mz: Math.round(clamp(finite(i.moveZ), -1, 1) * 127),
    yaw: Math.round(wrap(finite(i.yaw)) / TAU * 65536) & 0xffff, pitch: Math.round(clamp(finite(i.pitch), -1.56, 1.56) / PITCH * 32767),
    buttons: (i.jump ? JUMP : 0) | (i.sprint ? SPRINT : 0) | (i.crouch ? CROUCH : 0) | (i.primary ? PRIMARY : 0) | (i.secondary ? SECONDARY : 0) | (i.flyToggle ? FLY : 0),
    slot: clamp(Math.round(finite(i.slot)), 0, 8),
  };
}
const unpack = (p: Packed, tick: number): PlayerInput => ({
  tick, moveX: p.mx / 127, moveZ: p.mz / 127, yaw: wrap(p.yaw / 65536 * TAU), pitch: p.pitch / 32767 * PITCH,
  jump: (p.buttons & JUMP) !== 0, sprint: (p.buttons & SPRINT) !== 0, crouch: (p.buttons & CROUCH) !== 0,
  primary: (p.buttons & PRIMARY) !== 0, secondary: (p.buttons & SECONDARY) !== 0, flyToggle: (p.buttons & FLY) !== 0, slot: p.slot,
});
/** The input as the room will see it. Predict with this, not with the raw one. */
export const quantize = (input: PlayerInput, seq: number): PlayerInput => unpack(pack(input), seq);

export interface InputTick { input: PlayerInput; commands: readonly Command[] }
export interface InputBatch {
  /** Number of the first tick; the others follow it. */
  first: number;
  /** Server tick the other makers and creatures were drawn at, for judging a strike fairly. */
  seen: number;
  ticks: InputTick[];
}

const MOVE = 1, YAW = 2, LOOK = 4, HANDS = 8, REPEAT = 16;

export function encodeInputs(b: InputBatch): Uint8Array {
  const w = new ByteWriter(64);
  w.uint(b.first).uint(b.seen).uint(b.ticks.length);
  let last = STILL, run = 0;
  const flush = () => { if (run) { w.byte(REPEAT).uint(run); run = 0; } };
  for (const t of b.ticks) {
    const p = pack(t.input);
    const mask = (p.mx !== last.mx || p.mz !== last.mz ? MOVE : 0) | (p.yaw !== last.yaw ? YAW : 0) | (p.pitch !== last.pitch ? LOOK : 0)
      | (p.buttons !== last.buttons || p.slot !== last.slot ? HANDS : 0);
    if (!mask) { run++; continue; }
    flush();
    w.byte(mask);
    if (mask & MOVE) w.byte(p.mx & 255).byte(p.mz & 255);
    if (mask & YAW) w.u16(p.yaw);
    if (mask & LOOK) w.u16(p.pitch & 0xffff);
    if (mask & HANDS) w.byte(p.buttons).byte(p.slot);
    last = p;
  }
  flush();
  const orders = b.ticks.flatMap((t, i) => t.commands.map((c) => [i, c] as const));
  w.uint(orders.length);
  for (const [i, c] of orders) w.uint(i).text(JSON.stringify(c));
  return w.done();
}

/** Commands come back unchecked: the room looks at each one before it runs. Throws on anything malformed. */
export function decodeInputs(bytes: Uint8Array): Omit<InputBatch, "ticks"> & { ticks: { input: PlayerInput; commands: unknown[] }[] } {
  const r = new ByteReader(bytes), first = r.uint(), seen = r.uint(), count = r.uint();
  if (count < 1 || count > MAX_BATCH || first < 1 || first > 0xfffff000) throw new Error("input batch is out of range");
  const ticks: { input: PlayerInput; commands: unknown[] }[] = [];
  let p = STILL;
  while (ticks.length < count) {
    const mask = r.byte();
    if (mask === REPEAT) {
      const n = r.uint();
      if (n < 1 || ticks.length + n > count) throw new Error("input batch repeats too often");
      for (let i = 0; i < n; i++) ticks.push({ input: unpack(p, first + ticks.length), commands: [] });
      continue;
    }
    if (mask === 0 || mask > 15) throw new Error("input batch holds an unknown field");
    const q = { ...p };
    if (mask & MOVE) { q.mx = (r.byte() << 24) >> 24; q.mz = (r.byte() << 24) >> 24; }
    if (mask & YAW) q.yaw = r.u16();
    if (mask & LOOK) q.pitch = (r.u16() << 16) >> 16;
    if (mask & HANDS) { q.buttons = r.byte(); q.slot = r.byte(); }
    if (q.mx < -127 || q.mz < -127 || Math.abs(q.pitch) > 32767 || q.buttons > 63 || q.slot > 8) throw new Error("input batch holds a value out of range");
    p = q;
    ticks.push({ input: unpack(p, first + ticks.length), commands: [] });
  }
  const orders = r.uint();
  if (orders > MAX_ORDERS) throw new Error("input batch holds too many commands");
  for (let i = 0; i < orders; i++) {
    const at = r.uint(), text = r.text(200);
    if (at >= count) throw new Error("command belongs to no tick");
    ticks[at].commands.push(JSON.parse(text) as unknown);
  }
  r.end();
  return { first, seen, ticks };
}
