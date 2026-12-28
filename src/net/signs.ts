/**
 * Small signs on the wire: moments the room alone knows of, for makers near enough to see or hear them. A step and a stroke
 * of a friend are not sent, because the pictures of that friend tell them as well, see GuestSim.
 */
import { CREATURE_KINDS } from "../content/creatures";
import type { SimCue } from "../sim";
import { ByteReader, ByteWriter } from "./bytes";

/** A sign in a shared world. `by` is the friend whose body it comes from, by their id in the room; on your own it is missing. */
export type SharedCue = SimCue & { by?: number };
export interface SignBatch { /** Room tick at which they happened. */ tick: number; signs: SharedCue[] }

/** Their numbers on the wire. */
const TYPES = ["flameHolds", "stormTires", "flameGold", "stormBreath", "woken", "befriended", "warmAir", "waycampLit"] as const;
type Sent = (typeof TYPES)[number];
export type SentCue = Extract<SharedCue, { type: Sent }>;
export const isSent = (c: SimCue): c is SentCue => (TYPES as readonly string[]).includes(c.type);

/** Places travel in quarters of a block, seconds and speeds in eighths. */
const GRID = 4, FINE = 8;
const small = (w: ByteWriter, v: number) => w.uint(Math.max(0, Math.round(v * FINE)));

export function encodeSigns(b: { tick: number; signs: readonly SentCue[] }): Uint8Array {
  const w = new ByteWriter(8 + b.signs.length * 16);
  w.uint(b.tick).uint(b.signs.length);
  for (const c of b.signs) {
    w.byte(TYPES.indexOf(c.type)).int(Math.round(c.x * GRID)).int(Math.round(c.y * GRID)).int(Math.round(c.z * GRID)).uint(c.by ?? 0);
    switch (c.type) {
      case "flameHolds": small(w.uint(c.lamp), c.secs); break;
      case "stormTires": w.uint(c.lamp).uint(c.id).uint(c.tired).byte(Math.round(c.pace * 255)); break;
      case "flameGold": w.uint(c.lamp).uint(c.gold); break;
      case "stormBreath": small(w.uint(c.lamp).uint(c.id), c.secs); break;
      case "woken": case "befriended": w.uint(c.id).byte(CREATURE_KINDS.indexOf(c.kind)); break;
      case "warmAir": small(w, c.speed); break;
      case "waycampLit": w.uint(c.lamp); break;
    }
  }
  return w.done();
}
export function decodeSigns(bytes: Uint8Array): SignBatch {
  const r = new ByteReader(bytes), tick = r.uint(), signs: SharedCue[] = [];
  for (let n = r.uint(); n > 0; n--) {
    const type = TYPES[r.byte()], x = r.int() / GRID, y = r.int() / GRID, z = r.int() / GRID, by = r.uint(), at = by ? { x, y, z, by } : { x, y, z };
    const kind = () => { const k = CREATURE_KINDS[r.byte()]; if (!k) throw new Error("sign of an unknown creature"); return k; };
    switch (type) {
      case "flameHolds": signs.push({ ...at, type, lamp: r.uint(), secs: r.uint() / FINE }); break;
      case "stormTires": signs.push({ ...at, type, lamp: r.uint(), id: r.uint(), tired: r.uint(), pace: r.byte() / 255 }); break;
      case "flameGold": signs.push({ ...at, type, lamp: r.uint(), gold: r.uint() }); break;
      case "stormBreath": signs.push({ ...at, type, lamp: r.uint(), id: r.uint(), secs: r.uint() / FINE }); break;
      case "woken": case "befriended": signs.push({ ...at, type, id: r.uint(), kind: kind() }); break;
      case "warmAir": signs.push({ ...at, type, speed: r.uint() / FINE }); break;
      case "waycampLit": signs.push({ ...at, type, lamp: r.uint() }); break;
      default: throw new Error("sign of an unknown kind");
    }
  }
  r.end();
  return { tick, signs };
}
