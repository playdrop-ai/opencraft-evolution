/** The hall under the camp for tests: brings makers down there and lets bots fight its storm with the inputs a person has. */
import { NO_INPUT, type SimCue } from "../../src/sim";
import type { SimEvent } from "../../src/contract";
import { atan2, cos, len2, yawTo } from "../../src/sim/num";
import { deepLamp, isGold } from "../../src/sim/ring";
import { freeSpot } from "../../src/sim/movement";
import { BODY, BOW, seconds } from "../../src/sim/tuning";
import { isDimmed } from "../../src/sim/variants";
import type { Member } from "../member";
import type { WorldRoom } from "../room";
import { until, type Bot } from "./bots";

export const memberOf = (room: WorldRoom, name: string): Member => [...room.sim.members].find((m) => m.name === name)!;
/** Sets a maker down somewhere, as the rules do when they move one. */
export function put(room: WorldRoom, m: Member, x: number, y: number, z: number): void {
  room.sim.land.ground(x, z);
  Object.assign(m.maker, { x, y: freeSpot(room.sim, x, y, z), z, vx: 0, vy: 0, vz: 0, grapple: null, rest: 0, ride: 0 });
  m.maker.peak = m.maker.y; m.moved++;
}
/** Lets a bot look at a chest, furnace or table within reach and touch it, and waits until it is open on both ends. */
export async function openBox(room: WorldRoom, b: Bot, x: number, y: number, z: number): Promise<void> {
  const p = b.sim.player, dx = x + 0.5 - p.x, dy = y + 0.45 - p.y - BODY.eye, dz = z + 0.5 - p.z, m = memberOf(room, b.name), at = (o: { x: number; y: number; z: number } | null) => !!o && o.x === x && o.y === y && o.z === z;
  b.hold({ ...NO_INPUT, slot: p.slot, yaw: yawTo(dx, dz), pitch: atan2(dy, len2(dx, dz)), secondary: true });
  await until("the box to open", () => at(b.sim.open) && at(m.open));
  b.hold({ secondary: false });
}
/** Spots on the island around the lamp, one for each maker. */
const AROUND = [[4, 0], [-4, 0], [0, 4], [0, -4]] as const;
/** Brings the makers of these bots down to the lamp and waits until they stand there on both ends. */
export async function goBelow(room: WorldRoom, bots: readonly Bot[]): Promise<void> {
  const { deep } = room.sim.land;
  bots.forEach((b, i) => { const [x, z] = AROUND[i % 4]; put(room, memberOf(room, b.name), deep.x + 0.5 + x, deep.y - 1, deep.z + 0.5 + z); });
  await until("everybody in the hall", () => bots.every((b) => { const p = b.sim.player, q = memberOf(room, b.name).maker; return p.y < deep.y + 4 && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < 0.5 && b.world.isLoaded(p.x, p.z); }));
}
/** Yaw and pitch that drop an arrow from a bow drawn all the way onto a point. */
export function aim(p: { x: number; y: number; z: number }, x: number, y: number, z: number): { yaw: number; pitch: number } {
  const { speed, weight } = BOW, dx = x - p.x, dz = z - p.z, flat = len2(dx, dz) || 0.01, dy = y - (p.y + BODY.eye - 0.1);
  let pitch = atan2(dy, flat);
  for (let i = 0; i < 6; i++) { const t = Math.max(0, flat - 0.5 * cos(pitch)) / (speed * Math.max(0.05, cos(pitch))); pitch = atan2(dy + weight / 2 * t * (t + 0.05), flat); }
  return { yaw: yawTo(dx, dz), pitch };
}
/**
 * One way to fight, for Bot.plan. `strike` hits a storm that bends over a flame, `light` lights a dark brazier when none
 * burns, `waste` shoots at a storm that hangs in the air. The bow is in the first slot. It is kept drawn and let go at the moment that counts.
 */
export function fighter(does: { strike?: boolean; light?: boolean; waste?: boolean; circle?: boolean }): (b: Bot) => void {
  let wait = 0, t = 0;
  return (b) => {
    const { sim, world } = b, p = sim.player, w = deepLamp(sim);
    t++;
    const walk = does.circle && w ? { yaw: yawTo(w.x + 0.5 - p.x, w.z + 0.5 - p.z), moveX: t % 240 < 120 ? 0.7 : -0.7 } : {};
    const ready = p.draw >= seconds(BOW.full);
    b.input = { ...NO_INPUT, ...walk, slot: 0, secondary: w?.state === "awake" && wait-- <= 0 };
    if (!w || w.state !== "awake" || !ready) return;
    const cold = w.braziers.filter((c) => !isGold(sim, c)), lit = cold.filter((c) => !isDimmed(world.get(...c)));
    const storms = sim.creatures.filter((c) => c.kind === "dimming"), bent = storms.find((c) => c.action === "special" && cold.some((f) => len2(c.x - f[0] - 0.5, c.z - f[2] - 0.5) < 1.6 && Math.abs(c.y - f[1]) < 2.5));
    const idle = storms.find((c) => c.action === "idle");
    let at: { yaw: number; pitch: number } | null = null;
    if (does.strike && bent) at = aim(p, bent.x, bent.y + 2, bent.z);
    else if (does.waste && idle) at = aim(p, idle.x, idle.y + 1.5, idle.z);
    else if (does.light && !lit.length && cold.length && !sim.shots.length) { const c = [...cold].sort((a, o) => len2(a[0] - p.x, a[2] - p.z) - len2(o[0] - p.x, o[2] - p.z))[0]; at = aim(p, c[0] + 0.5, c[1] + 0.5, c[2] + 0.5); }
    if (!at) return;
    wait = 20;
    b.input = { ...NO_INPUT, ...at, slot: 0 };
  };
}
/** Takes everything a bot's game gives out, in the way the app does it: one list each of lines, signs and events. */
export class Ear {
  readonly lines: string[] = []; readonly cues: (SimCue & { by?: number })[] = []; readonly events: SimEvent[] = [];
  /** Every step the guide took, as places in its list. */
  readonly goals: number[] = [];
  private last: Bot["sim"]["notice"] = null;
  private readonly timer: ReturnType<typeof setInterval>;
  constructor(private readonly bot: Bot) { this.last = bot.sim.notice; this.timer = setInterval(() => this.listen(), 4); }
  private listen(): void {
    const { sim } = this.bot;
    // Hands that go on say the same in every tick. That is one line.
    const n = sim.notice, l = this.last;
    if (n !== l) { this.last = n; if (n && !(l && l.id === n.id && n.tick - l.tick <= 8)) this.lines.push(n.id); }
    if (sim.goal !== this.goals.at(-1)) this.goals.push(sim.goal);
    this.cues.push(...sim.drainCues()); this.events.push(...sim.drain());
  }
  heard(id: string): number { return this.lines.filter((l) => l === id).length; }
  signs(type: SimCue["type"]): (SimCue & { by?: number })[] { return this.cues.filter((c) => c.type === type); }
  stop(): void { clearInterval(this.timer); }
}
