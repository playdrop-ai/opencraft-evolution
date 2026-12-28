/** The four Waylamps: where they stand, how a site is raised, and the long way back to light. */
import { MOST, makeState, stateId, type Vec3 } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import type { Sim } from "./sim";
import type { Maker } from "./maker";
import type { SiteHint } from "./world-port";
import { takeItem } from "./inventory";
import { Rng, cos, len2, sin } from "./num";
import { DEEP_STORM, STORM } from "./tuning";
import { DEEP_UMBRITE, dozes, kindleRoad, openWell, reveal, tendDeep, wakeDeep } from "./deep";
import { DEEP, proudWins, ringLit } from "./ring";
import { tendWaycamp, type Waycamp } from "./waycamp";
import { AIR, WAYLAMP_DARK, WAYLAMP_LIT, isDimmed, isLamp, setDimmed } from "./variants";

export interface WaylampSite {
  index: number;
  x: number; y: number; z: number;
  /** dark: waiting. awake: the Dimming is here. lit: done for good. */
  state: "dark" | "awake" | "lit";
  /** Ground, plinth and braziers are in place. */
  raised: boolean;
  /** A Wayspark was spent here, so another try costs nothing. */
  sparked: boolean;
  braziers: [number, number, number][];
  /** Seconds the maker has been away during the encounter. */
  away: number;
  /** Seconds each brazier's fresh flame still holds against the storm, in the order of `braziers`. */
  fresh?: number[];
  /** Flames this storm has put out. Each one tires it, and it does not recover while you are gone. */
  tired?: number;
  /** Lamps alight along its trail once the ring is whole, one bit for each. */
  road?: number;
  /** Somebody has stood in the hall of the deep lamp. */
  met?: boolean;
  /** The deep storm has shaken its bundle of Glow Arrows loose. It does so once. */
  shaken?: boolean;
  /** Shots that went through the deep storm since the last blow it felt. */
  vain?: number;
  /** Won so well that it gave its Wayspark back. */
  proud?: boolean;
  /** A flame has caught during this visit to the deep lamp, so leaving now would be a lost fight and not a look around. */
  tried?: boolean;
  /** Visits to the deep storm that ended without the lamp. Each one makes the next a little kinder; see `mercy` in deep.ts. */
  lost?: number;
  /** The old camp half way along its trail. */
  camp?: Waycamp;
}
/** Brazier spots around the lamp: a square ring, wide enough that the run between two of them matters. */
const RING = [[6, 6], [-6, 6], [-6, -6], [6, -6]] as const;

/** Sites from the generator if it has them, otherwise four spread around the start, each farther than the last. */
export function planWaylamps(seed: number, spawn: Vec3, given?: readonly SiteHint[]): WaylampSite[] {
  const r = new Rng(seed ^ 0x7a11), turn = r.range(0, 6.28), out: WaylampSite[] = [];
  for (let i = 0; i < 4; i++) {
    const g = given?.[i], a = turn + i * 1.5708 + r.range(-0.35, 0.35), d = 90 + i * 55;
    out.push({
      index: i, x: g ? g.x : Math.floor(spawn.x + sin(a) * d), y: g ? g.y : 0, z: g ? g.z : Math.floor(spawn.z + cos(a) * d),
      state: "dark", raised: false, sparked: false, braziers: g?.braziers?.map((b) => [b.x, b.y, b.z]) ?? [], away: 0,
    });
  }
  return out;
}

/** Height of firm ground in a column, skipping plants, leaves, trunks and liquids. */
function firm(sim: Sim, x: number, z: number): number {
  for (let y = sim.world.top(x, z); y > 1; y--) {
    const d = blockDef(sim.world.get(x, y, z));
    if (d.solid && d.family !== "leaf" && d.family !== "wood" && d.family !== "plant" && d.shape !== "lamp") return y;
  }
  return 1;
}
const near = (sim: Sim, x: number, z: number, r: number) =>
  sim.world.isLoaded(x - r, z - r) && sim.world.isLoaded(x + r, z - r) && sim.world.isLoaded(x - r, z + r) && sim.world.isLoaded(x + r, z + r);

/** Builds whatever part of a site the generator left out: a round stone floor, the lamp on its step, four dark braziers. */
function raise(sim: Sim, w: WaylampSite): void {
  const world = sim.world;
  if (stateId(world.get(w.x, w.y, w.z)) !== WAYLAMP_DARK) {
    const floor = Math.min(110, Math.max(2, firm(sim, w.x, w.z)));
    for (let dx = -8; dx <= 8; dx++) for (let dz = -8; dz <= 8; dz++) {
      const q = dx * dx + dz * dz;
      if (q > 74) continue;
      const x = w.x + dx, z = w.z + dz;
      for (let y = floor + 1; y <= floor + 7; y++) if (world.get(x, y, z) !== AIR) sim.setBlock(x, y, z, AIR, 0);
      sim.setBlock(x, floor, z, makeState(q > 58 ? BLOCK.stone_bricks : (dx + dz) % 5 === 0 ? BLOCK.mossy_stone_bricks : BLOCK.sandstone), 0);
      for (let y = floor - 1; y > floor - 4 && y > 1; y--) if (!blockDef(world.get(x, y, z)).solid) sim.setBlock(x, y, z, makeState(BLOCK.limestone), 0);
    }
    sim.setBlock(w.x, floor + 1, w.z, makeState(BLOCK.sandstone), 0);
    w.y = floor + 2;
    sim.setBlock(w.x, w.y, w.z, makeState(WAYLAMP_DARK), 0);
  }
  // The generator leaves four empty plinths; the braziers themselves are ours because the storm keeps changing them.
  if (!w.braziers.length) for (const [dx, dz] of RING) w.braziers.push([w.x + dx, firm(sim, w.x + dx, w.z + dz) + 1, w.z + dz]);
  for (const [x, y, z] of w.braziers) {
    const s = world.get(x, y, z);
    if (!isLamp(s)) sim.setBlock(x, y, z, setDimmed(makeState(BLOCK.brazier), true), 0);
    else if (!isDimmed(s)) sim.setBlock(x, y, z, setDimmed(s, true), 0);
  }
  w.raised = true;
}

export const braziersLit = (sim: Sim, w: WaylampSite) =>
  w.braziers.filter(([x, y, z]) => { const s = sim.world.get(x, y, z); return isLamp(s) && !isDimmed(s); }).length;
export const dimBraziers = (sim: Sim, w: WaylampSite) => {
  for (const [x, y, z] of w.braziers) { const s = sim.world.get(x, y, z); if (isLamp(s) && !isDimmed(s)) sim.setBlock(x, y, z, setDimmed(s, true), 0); }
};

/** A flame that has just caught cannot be put out for a few seconds: time to run on to the next one. */
export function freshen(sim: Sim, x: number, y: number, z: number): void {
  for (const w of sim.waylamps) w.braziers.forEach((b, i) => {
    if (b[0] !== x || b[1] !== y || b[2] !== z) return;
    (w.fresh ??= w.braziers.map(() => 0))[i] = STORM.hold;
    sim.cue({ type: "flameHolds", lamp: w.index, secs: STORM.hold, x: x + 0.5, y: y + 0.5, z: z + 0.5 });
  });
}
/** Speed left in a storm, 1 when it is rested. */
export const stormPace = (w: WaylampSite): number => Math.max(STORM.least, 1 / (1 + STORM.tire * (w.tired ?? 0)));
/** A storm has put out a flame, which tires it. */
export function tire(sim: Sim, w: WaylampSite, id: number, at: readonly [number, number, number]): void {
  w.tired = (w.tired ?? 0) + 1;
  sim.cue({ type: "stormTires", lamp: w.index, id, tired: w.tired, pace: stormPace(w), x: at[0] + 0.5, y: at[1] + 1, z: at[2] + 0.5 });
}
/**
 * Proud wins a storm of the ring has heard of. They count only while this fight can still become one, so slow hands are rid
 * of them after a few flames, whoever won the lamps before.
 */
const fame = (sim: Sim, w: WaylampSite): number => ((w.tired ?? 0) > STORM.spare[Math.min(3, ringLit(sim))] ? 0 : proudWins(sim));
/** How a storm of the ring is hurried by lamps that burn already, and by proud wins before it. */
export const stormHaste = (sim: Sim, w: WaylampSite): number => (0.8 + sim.allLamps.filter((s) => s.state === "lit").length * 0.22) * (1 + STORM.proud * fame(sim, w));
/** Points of harm of a gust above ground. It grows with the lamps that burn, and once more for whoever wins easily. */
export const gustHarm = (sim: Sim, w: WaylampSite): number => (2 + sim.allLamps.filter((s) => s.state === "lit").length * 0.5) * (1 + STORM.bite * fame(sim, w));

/** Touching a Waylamp. A dark one takes a Wayspark and wakes its storm; a lit one gives a little health back. */
export function useWaylamp(sim: Sim, p: Maker, x: number, y: number, z: number): boolean {
  const w = sim.waylamps.find((s) => s.x === x && s.z === z && Math.abs(s.y - y) < 2);
  if (!w) return false;
  if (w.state === "lit") { p.health = Math.max(p.health, 12); sim.gesture(p, "place", 0.3); return true; }
  if (w.state === "awake" || !w.raised) return false;
  if (w.index === DEEP) return wakeDeep(sim, p, w);
  if (!w.sparked && sim.mode === "journey" && !takeItem(p.slots, "wayspark", 1)) { sim.say("lamp_needs"); return true; }
  w.sparked = true; w.state = "awake"; w.away = 0;
  dimBraziers(sim, w);
  const c = sim.addCreature("dimming", x + 0.5, y + 6, z + 0.5);
  c.herd = w.index; c.mood = "circle"; c.clock = 3;
  sim.cue({ type: "woken", id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z });
  sim.gesture(p, "place", 0.5);
  return true;
}

function win(sim: Sim, w: WaylampSite): void {
  w.state = "lit"; delete w.tried;
  sim.setBlock(w.x, w.y, w.z, makeState(WAYLAMP_LIT), sim.player.id);
  for (const c of sim.creatures) if (c.kind === "dimming" && c.herd === w.index) sim.defeat(c);
  for (const c of sim.creatures) if (c.kind === "hushling" && len2(c.x - w.x, c.z - w.z) < 40) sim.defeat(c);
  sim.player.health = Math.min(MOST.health, sim.player.health + 10);
  sim.emit({ type: "waylampLit", index: w.index, x: w.x, y: w.y, z: w.z });
  if (w.index === DEEP) openWell(sim, w); else if (ringLit(sim) === 4 && sim.world.deep) sim.say("ring_whole");
  if ((w.tired ?? 0) <= allowed(sim, w)) giveBack(sim, w);
}
/**
 * Flames a storm may put out before a win stops being a proud one, asked once the lamp burns. The bot's quick hands lose about
 * that many, its slow ones three times as many. Deep down it is one.
 */
export const allowed = (sim: Sim, w: WaylampSite): number => (w.index === DEEP ? DEEP_STORM.proud : STORM.spare[Math.max(0, ringLit(sim) - 1)]);
/** After a proud win the lamp hands back what it was given, and the storms after it hear of it. */
function giveBack(sim: Sim, w: WaylampSite): void {
  const p = sim.player, dx = p.x - w.x - 0.5, dz = p.z - w.z - 0.5, d = len2(dx, dz) || 1, deep = w.index === DEEP;
  w.proud = true;
  // On the side of the maker, clear of the steps.
  if (sim.mode === "journey") sim.toss(deep ? "umbrite" : "wayspark", deep ? DEEP_UMBRITE : 1, w.x + 0.5 + dx / d * 2.2, w.y + 1.2, w.z + 0.5 + dz / d * 2.2, false);
  sim.sayNext(deep ? "proud_deep" : ringLit(sim) === 4 ? "proud_last" : "proud_win");
}
/** Calls the storm off and leaves the lamp ready for another try. */
export function calm(sim: Sim, w: WaylampSite): void {
  if (w.tried) { w.lost = (w.lost ?? 0) + 1; w.tried = false; }
  w.state = "dark"; w.away = 0;
  dimBraziers(sim, w);
  sim.creatures = sim.creatures.filter((c) => !(c.kind === "dimming" && c.herd === w.index));
}

/** Runs once each slow tick. */
export function updateWaylamps(sim: Sim, dt: number): void {
  const p = sim.player;
  for (const w of sim.waylamps) {
    if (w.index === DEEP) {
      if (w.fresh) w.fresh = w.fresh.map((s) => Math.max(0, s - dt));
      if (tendDeep(sim, w, dt)) win(sim, w); else if (w.state === "awake" && (w.away > STORM.leave || dozes(sim, w))) calm(sim, w);
      continue;
    }
    tendWaycamp(sim, w);
    if (w.state === "lit") { if (ringLit(sim) === 4) { reveal(sim); kindleRoad(sim, w); } continue; }
    if (!w.raised) { if (len2(p.x - w.x, p.z - w.z) < 72 && near(sim, w.x, w.z, 9)) raise(sim, w); continue; }
    if (w.state !== "awake") continue;
    if (w.fresh) w.fresh = w.fresh.map((s) => Math.max(0, s - dt));
    if (braziersLit(sim, w) === 4) { win(sim, w); continue; }
    w.away = len2(p.x - w.x, p.z - w.z) > 34 || p.health <= 0 ? w.away + dt : 0;
    if (w.away > STORM.leave) calm(sim, w);
  }
}
