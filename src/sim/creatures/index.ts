/** All creatures: the registry, the shared 20 Hz update, care and riding, and who settles where. */
import { stateId, type CreatureKind } from "../../contract";
import { blockDef } from "../../content/blocks";
import { CREATURES, CREATURE_KINDS } from "../../content/creatures";
import type { Sim } from "../sim";
import type { Maker } from "../maker";
import { blocked, liquidAt } from "../body";
import { isNight, sunIsUp } from "../clock";
import { isDark, nearWaylamp, skyLight } from "../hush";
import { cos, len2, sin } from "../num";
import { FIRST, SDT, SPAWN } from "../tuning";
import { inPeace } from "../peace";
import { WATER, isLiquid } from "../variants";
import { boxOf, createCreature, elbow, far, type Behaviour, type Creature } from "./brain";
import { kept, ripen } from "./brood";
import { care, chicken, cow, fish, horse, pig, sheep, tend, wolf } from "./gentle";
import { emberwisp, fades, hushling, skeleton, spider, zombie } from "./hostile";
import { dimming } from "./dimming";

export const BEHAVIOUR: Readonly<Record<CreatureKind, Behaviour>> =
  { cow, pig, sheep, chicken, horse, wolf, fish, zombie, skeleton, spider, emberwisp, hushling, dimming };

export function updateCreatures(sim: Sim): void {
  const p = sim.player, gone = new Set<number>();
  for (const c of [...sim.creatures]) {
    if (c.id === p.ride) { c.age += SDT; continue; }
    if (!sim.creatures.includes(c)) continue;
    const d = len2(c.x - p.x, c.z - p.z);
    if (!stays(sim, c, d)) { gone.add(c.id); continue; }
    if (sim.world.isLoaded(Math.floor(c.x), Math.floor(c.z))) live(sim, c, d);
  }
  if (gone.size) sim.dismiss((c) => gone.has(c.id));
}
/** Notes where it was and lets its clocks run. False when it is time for it to go: too far off, below the world, or fading with the night. */
export function stays(sim: Sim, c: Creature, d: number): boolean {
  c.px = c.x; c.py = c.y; c.pz = c.z; c.pyaw = c.yaw; c.ppitch = c.pitch;
  c.clock -= SDT; c.cool = Math.max(0, c.cool - SDT); c.hurt = Math.max(0, c.hurt - SDT * 3); c.age += SDT;
  if (kept(c)) return true;
  if (!sim.world.isLoaded(Math.floor(c.x), Math.floor(c.z))) return d <= (CREATURES[c.kind].hostile ? SPAWN.lost : SPAWN.gone);
  if (c.y < -6) return false;
  if (c.kind === "dimming") return true;
  const beat = (sim.tick / 3 + c.id) % 80 < 1;
  if (d > SPAWN.gone || (fades(sim, c) && (d > 24 || beat))) return false;
  // Something hostile that has lost its maker makes room for others after a while.
  return !(CREATURES[c.kind].hostile && d > SPAWN.lost && beat && c.age > 30 && sim.rng.chance(0.2));
}
/** One step of its life: fire, thorns, and then whatever it has in mind. */
export function live(sim: Sim, c: Creature, d: number): void {
  if (!CREATURES[c.kind].flies) { suffer(sim, c); if (c.health <= 0) return; if (c.kind !== "fish") elbow(sim, c); }
  if (c.fond > 0 || c.rest > 0 || c.young > 0) ripen(sim, c);
  BEHAVIOUR[c.kind].think(sim, c, d);
}
/** Seconds that something burns on, and the points it costs each second. */
const BURN = { sun: 1.5, lava: 8, harm: 2 };
function suffer(sim: Sim, c: Creature): void {
  const def = CREATURES[c.kind], w = sim.world, x = Math.floor(c.x), z = Math.floor(c.z), wet = liquidAt(w, c.x, c.y + 0.3, c.z);
  if (wet === 1 || wet === 2) c.fire = 0;
  else if (wet === 3) c.fire = BURN.lava;
  else if (def.burns && sunIsUp(sim.phase) && sim.daylight > 0.5 && skyLight(sim, c.x, c.y + boxOf(c).height, c.z) >= 14) c.fire = Math.max(c.fire, BURN.sun);
  // Once in half a second, each at its own time.
  const beat = (sim.tick / 3 + c.id) % 10 < 1;
  if (c.fire > 0) { c.fire = Math.max(0, c.fire - SDT); if (beat) sim.wound(c, wet === 3 ? 4 : BURN.harm / 2); }
  if (!beat || c.health <= 0) return;
  for (const [a, b, e] of [[0, 0, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]]) {
    const h = blockDef(w.get(x + a, Math.floor(c.y + 0.1) + b, z + e)).hurts;
    if (h && (!a || Math.abs(c.x - x - 0.5) > 0.4 - def.half) && (!e || Math.abs(c.z - z - 0.5) > 0.4 - def.half)) { sim.wound(c, 1); return; }
  }
}

/** Offers what is held to an animal. One that does not care leaves the press to whatever else it could mean. */
export function befriendOrFeed(sim: Sim, c: Creature, p: Maker, item: string | null): boolean {
  const what = care(sim, c, p, item);
  if (!what || what === "ride") return false;
  sim.gesture(p, "place", 0.25);
  return tend(sim, c, p, what);
}
export const mount = (sim: Sim, c: Creature, p: Maker): boolean => care(sim, c, p, null) === "ride" && tend(sim, c, p, "ride");
/** Whether a press would mean something to it at all. Reads only. */
export const wants = (sim: Sim, c: Creature, p: Maker, item: string | null): boolean => !!care(sim, c, p, item) || care(sim, c, p, null) === "ride";
/** What a blade or an arrow goes through: a body that has already fallen. */
export const untouchable = (c: Creature): boolean => c.health <= 0;

/**
 * Looks at a few spots on a ring around the maker, about once a second, and settles a group where one suits. While a storm is
 * awake it has the night to itself.
 */
export function spawnCreatures(sim: Sim): void {
  if (sim.waylamps.some((s) => s.state === "awake")) return;
  for (let k = 0; k < SPAWN.looks; k++) settleOne(sim, false);
  for (let k = 0; k < SPAWN.dark; k++) if (settleOne(sim, true)) return;
}
/** Under a roof of rock, or at least under something: no light of the sky reaches it. */
const covered = (sim: Sim, x: number, y: number, z: number): boolean => skyLight(sim, x, y + 0.5, z) === 0;
/** Places left for a kind: its own cap and the shared limit both hold, whatever size its groups are. What is hostile is counted under the sky and under the ground apart. */
function roomFor(sim: Sim, kind: CreatureKind, below: boolean): number {
  const { hostile, spawn } = CREATURES[kind];
  let own = 0, all = 0;
  for (const c of sim.creatures) {
    const def = CREATURES[c.kind];
    if (kept(c) || def.hostile !== hostile || !!def.spawn.water !== !!spawn.water || (hostile && covered(sim, c.x, c.y, c.z) !== below)) continue;
    all++; if (c.kind === kind) own++;
  }
  const first = hostile && !below && sim.days === 0;
  const most = hostile ? (below ? SPAWN.below : first ? FIRST.all : SPAWN.open[Math.min(sim.days, SPAWN.open.length) - 1]) : spawn.water ? spawn.cap : SPAWN.gentle;
  return Math.min((first ? FIRST.most[kind] ?? 0 : spawn.cap) - own, most - all);
}
/** The floor of a cave near a height, or -1. */
function caveFloor(sim: Sim, x: number, z: number, near: number): number {
  const w = sim.world, up = sim.rng.chance(0.5) ? 1 : -1, clear = (y: number) => !blockDef(w.get(x, y, z)).solid && !isLiquid(w.get(x, y, z));
  for (let k = 0; k <= 14; k++) for (const s of [up, -up]) {
    const y = near + k * s;
    if (y > 2 && y < w.top(x, z) - 3 && blockDef(w.get(x, y - 1, z)).solid && clear(y) && clear(y + 1)) return y;
  }
  return -1;
}
/** One look at one spot, for gentle or for hostile life. True when something settled. */
function settleOne(sim: Sim, dark: boolean): boolean {
  const r = sim.rng, p = sim.player, w = sim.world;
  // Nothing hostile settles before the first night has begun, and nothing at all in Creative.
  if (dark && sim.calmDays()) return false;
  const a = r.range(0, 6.2831), below = dark && (p.y < w.top(Math.floor(p.x), Math.floor(p.z)) - 5 || !isNight(sim.phase) || r.chance(SPAWN.deep));
  const dist = r.range(below ? SPAWN.near * 0.7 : SPAWN.near, SPAWN.far), x = Math.floor(p.x + sin(a) * dist), z = Math.floor(p.z + cos(a) * dist);
  if (!w.isLoaded(x - 2, z - 2) || !w.isLoaded(x + 2, z + 2) || (dark && inPeace(p, x, z, 4))) return false;
  let y = below ? caveFloor(sim, x, z, Math.floor(p.y) + r.int(-6, 6)) : w.top(x, z) + 1;
  if (!below) while (y > 2 && !blockDef(w.get(x, y - 1, z)).solid && !isLiquid(w.get(x, y - 1, z))) y--;
  if (y < 2) return false;
  const floor = w.get(x, y - 1, z), pool = stateId(floor) === WATER && stateId(w.get(x, y - 2, z)) === WATER;
  if (isLiquid(floor) && !pool) return false;
  // Counted by the place itself: the floor of an open ravine belongs to the night above, however deep it lies.
  const under = covered(sim, x + 0.5, y, z + 0.5), region = w.regionAt?.(x, z, y), ground = blockDef(floor).key;
  const fits = CREATURE_KINDS.filter((k) => {
    const { spawn, hostile } = CREATURES[k], { regions } = spawn;
    if (hostile !== dark || !spawn.weight || !!spawn.water !== pool || (!pool && !spawn.ground.includes(ground))) return false;
    if (below && !spawn.caves) return false;
    if (sim.days < (spawn.after ?? 0) && !under) return false;
    if (regions && region !== undefined && !(below ? regions.includes("caves") : regions.includes(region))) return false;
    if (regions && region === undefined && regions.includes("caves") && !below) return false;
    if (hostile ? !isDark(sim, x, y, z) || nearWaylamp(sim, x, z) : spawn.when === "day" && isNight(sim.phase)) return false;
    return roomFor(sim, k, under) >= 1;
  });
  if (!fits.length) return false;
  let pick = r.range(0, fits.reduce((n, k) => n + CREATURES[k].spawn.weight, 0));
  const kind = fits.find((k) => (pick -= CREATURES[k].spawn.weight) < 0) ?? fits[0], def = CREATURES[kind], half = Math.min(def.half, 0.45);
  // Meadows fill up slowly, or there would be a herd on every hill.
  if (!dark && !pool && !r.chance(0.5)) return false;
  if (dark && !r.chance(SPAWN.fills)) return false;
  const n = Math.min(r.int(def.spawn.group[0], def.spawn.group[1]), roomFor(sim, kind, under)), herd = sim.newId();
  let some = false;
  for (let i = 0; i < n; i++) {
    const gx = x + 0.5 + (i ? r.range(-2.5, 2.5) : 0), gz = z + 0.5 + (i ? r.range(-2.5, 2.5) : 0), bx = Math.floor(gx), bz = Math.floor(gz);
    if (pool) { if (stateId(w.get(bx, y - 2, bz)) === WATER) { sim.creatures.push(createCreature(sim, kind, gx, y - 1.6, gz, herd)); some = true; } continue; }
    let gy = y + 2; while (gy > y - 3 && !blockDef(w.get(bx, gy - 1, bz)).solid) gy--;
    if (!blockDef(w.get(bx, gy - 1, bz)).solid || isLiquid(w.get(bx, gy, bz)) || blocked(w, gx, gy, gz, half, def.height)) continue;
    if (dark && !isDark(sim, gx, gy, gz)) continue;
    sim.creatures.push(createCreature(sim, kind, gx, def.flies ? gy + 1 : gy, gz, herd)); some = true;
  }
  return some;
}
export { boxOf, complete, createCreature, far, mostHealth, type Creature } from "./brain";
export { kept } from "./brood";
export { ridden, roomToRide } from "./gentle";
