/**
 * The second act. When all four Waylamps burn, lamps come alight along the old trails, one after another, all the way
 * home, and the camp floor starts to glow over a hall nobody has entered for a long time. The lamp down there has its own
 * storm (creatures/deepstorm.ts), and once it burns nothing of the night settles inside the ring again.
 */
import { makeState, stateId } from "../contract";
import { BLOCK, blockDef } from "../content/blocks";
import { itemDef } from "../content/items";
import type { Sim } from "./sim";
import type { Maker } from "./maker";
import type { WaylampSite } from "./waylamps";
import { countOf, takeItem } from "./inventory";
import { len2, len3 } from "./num";
import { DEEP_STORM, MERCY, STORM } from "./tuning";
import { DEEP, deepLamp, goldFlames, isGold, ringLit, warmAir } from "./ring";
import { AIR, WAYLAMP_DARK, WAYLAMP_LIT, isDimmed, isLamp, setDimmed } from "./variants";
import { lampIn, verge } from "./waycamp";

/** Umbrite the deep lamp takes besides a Wayspark. */
export const DEEP_UMBRITE = 3;

/** Lamps come alight beside the trail of a burning Waylamp, one at a time, running ahead of whoever walks home. */
export function kindleRoad(sim: Sim, w: WaylampSite): void {
  const road = sim.world.roads?.[w.index];
  if (!road || sim.tick % 24 !== 0) return;
  for (let i = 0; i < road.length; i++) {
    const { x, y, z } = road[i];
    if (((w.road ?? 0) >> i) & 1 || !sim.world.isLoaded(x, z)) continue;
    w.road = (w.road ?? 0) | (1 << i);
    // A waycamp nobody found stands on one of these spots. Its lamp comes alight with the others.
    const old = lampIn(sim, x, y, z), s = old > 0 ? sim.world.get(x, old, z) : AIR;
    if (old > 0) { if (isDimmed(s)) { sim.setBlock(x, old, z, setDimmed(s, false), 0); return; } continue; }
    const g = verge(sim, x, y, z);
    if (g > 0) { sim.setBlock(x, g + 1, z, makeState(BLOCK.lantern), 0); return; }
  }
}

/** Calls up the deep lamp as soon as the ring is whole and the camp is loaded. Finds it burning if it was lit before. */
export function reveal(sim: Sim): void {
  const d = sim.world.deep, w = sim.world;
  if (!d || deepLamp(sim) || ringLit(sim) < 4 || ![[-12, -12], [12, -12], [-12, 12], [12, 12]].every(([x, z]) => w.isLoaded(d.x + x, d.z + z))) return;
  const lit = stateId(w.get(d.x, d.y, d.z)) === WAYLAMP_LIT;
  const site: WaylampSite = {
    index: DEEP, x: d.x, y: d.y, z: d.z, state: lit ? "lit" : "dark", raised: true, sparked: false,
    braziers: d.braziers.map((b) => [b.x, b.y, b.z]), away: 0,
  };
  sim.allLamps.push(site);
  if (lit) return;
  // An old save may have dug through the hall before it was one.
  if (stateId(w.get(d.x, d.y, d.z)) !== WAYLAMP_DARK) { sim.setBlock(d.x, d.y - 1, d.z, makeState(BLOCK.sandstone), 0); sim.setBlock(d.x, d.y, d.z, makeState(WAYLAMP_DARK), 0); }
  for (const b of site.braziers) if (!isGold(sim, b) && !isLamp(w.get(b[0], b[1], b[2]))) sim.setBlock(b[0], b[1], b[2], setDimmed(makeState(BLOCK.brazier), true), 0);
  // The camp floor glows over every cell of the lid far below it, unless somebody has built there. Wherever it shines, digging works.
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
    if ((x || z) && !isLid(sim, d.x + x, d.lid.high, d.z + z) && !isLid(sim, d.x + x, d.lid.low, d.z + z)) continue;
    const floor = blockDef(w.get(d.plate.x + x, d.plate.y, d.plate.z + z));
    if (floor.family === "earth" && floor.shape === "cube") sim.setBlock(d.plate.x + x, d.plate.y, d.plate.z + z, makeState(BLOCK.glow_crystal), 0);
  }
}

/** Whether a cell belongs to the old lid, which gives way to diamond and nothing softer. */
export function isLid(sim: Sim, x: number, y: number, z: number): boolean {
  const d = sim.world.deep;
  return !!d && y >= d.lid.low && y <= d.lid.high && Math.max(Math.abs(x - d.x), Math.abs(z - d.z)) <= 1 && stateId(sim.world.get(x, y, z)) === BLOCK.umbrite_ore;
}
/** Whether somebody can fall through the lid: one of its columns is dug all the way. Land that is not there says nothing. */
export function lidOpen(sim: Sim): boolean {
  const d = sim.world.deep, w = sim.world;
  if (!d) return false;
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) {
    if (!w.isLoaded(d.x + x, d.z + z)) continue;
    let y = d.lid.low;
    while (y <= d.lid.high && !blockDef(w.get(d.x + x, y, d.z + z)).solid) y++;
    if (y > d.lid.high) return true;
  }
  return false;
}
/** The walls of the hall give way to nothing. Whoever digs at them from outside, once the camp floor glows, is told where the way in is. */
export function besideLid(sim: Sim, p: Maker, x: number, y: number, z: number): boolean {
  const w = deepLamp(sim), d = sim.world.deep;
  return !!w && !!d && w.state !== "lit" && y >= d.y - 2 && y <= d.lid.high && len2(x - d.x, z - d.z) < 21 && stateId(sim.world.get(x, y, z)) === BLOCK.bedrock && !warmAir(sim, p.x, p.y, p.z);
}
export const isBelow = (p: { x: number; y: number; z: number }, w: WaylampSite): boolean => p.y < w.y + 24 && len2(p.x - w.x - 0.5, p.z - w.z - 0.5) < 20;

/** What the storm forgives on this visit. See MERCY. */
export const mercy = (w: WaylampSite): (typeof MERCY)[number] => MERCY[(w.tired ?? 0) > DEEP_STORM.proud ? Math.min(MERCY.length - 1, w.lost ?? 0) : 0];

/** A Wayspark and three umbrite wake the deep lamp. Another try costs nothing. */
export function wakeDeep(sim: Sim, p: Maker, w: WaylampSite): boolean {
  if (!w.sparked && sim.mode === "journey") {
    if (countOf(p.slots, "wayspark") < 1 || countOf(p.slots, "umbrite") < DEEP_UMBRITE) { sim.say("deep_needs"); return true; }
    takeItem(p.slots, "wayspark", 1); takeItem(p.slots, "umbrite", DEEP_UMBRITE);
  }
  w.sparked = true; w.state = "awake"; w.away = 0;
  sim.say(mercy(w).stray ? "deep_again" : "deep_wakes"); sim.gesture(p, "place", 0.5);
  return true;
}
/** One storm at first. It splits in two once half of the flames are gold. */
function gatherStorms(sim: Sim, w: WaylampSite): void {
  const here = sim.creatures.filter((c) => c.kind === "dimming" && c.herd === DEEP).length, want = goldFlames(sim, w) >= DEEP_STORM.splitAt ? 2 : 1;
  if (here >= want) return;
  const c = sim.addCreature("dimming", w.x + 0.5, w.y + 7, w.z + 0.5);
  c.herd = DEEP; c.mood = "circle"; c.clock = here ? 2 : 4;
  sim.cue({ type: "woken", id: c.id, kind: c.kind, x: c.x, y: c.y, z: c.z });
  if (here) splitStorm(sim, w);
}
/** The first time the storm tears, it shakes a bundle of Glow Arrows out of the rafters, down beside the old bed. */
function splitStorm(sim: Sim, w: WaylampSite): void {
  if (w.shaken) { sim.say("storm_splits"); return; }
  const h = sim.world.deep?.hammock ?? { x: w.x - 13, y: w.y - 1, z: w.z };
  w.shaken = true;
  sim.toss("glow_arrow", DEEP_STORM.bundle, h.x + 1.5, h.y + 1.5, h.z + 1.5, false);
  sim.say("storm_sheds");
}
/** One slow tick of the deep lamp. Returns true when its last flame has turned to gold. */
export function tendDeep(sim: Sim, w: WaylampSite, dt: number): boolean {
  const p = sim.player;
  if (!w.met && isBelow(p, w) && w.state !== "lit") {
    // The dark down here is not empty.
    w.met = true;
    for (const [kind, x, z] of [["hushling", 13, 7], ["hushling", 7, -13], ["emberwisp", -7, -13]] as const) {
      const c = sim.addCreature(kind, w.x + x, w.y + 1, w.z + z);
      sim.cue({ type: "woken", id: c.id, kind, x: c.x, y: c.y, z: c.z });
    }
  }
  if (w.state !== "awake") return false;
  if (goldFlames(sim, w) >= 4) return true;
  gatherStorms(sim, w);
  // Up on the surface a friend may stand closer than whoever fights below, so the storm waits a good while longer.
  const gone = p.health <= 0 || len2(p.x - w.x, p.z - w.z) > 34, above = !isBelow(p, w);
  w.away = gone || above ? w.away + (gone ? 1 : 0.15) * dt : 0;
  return false;
}
const stormsOf = (sim: Sim, w: WaylampSite) => sim.creatures.filter((c) => c.kind === "dimming" && c.herd === w.index);
/** A Glow Arrow on its way, or a blow that was felt: the storm stays up. It counts down in `cool`, and the last second of that is when it lies down. */
export function rouse(sim: Sim, w: WaylampSite): void { for (const c of stormsOf(sim, w)) c.cool = DEEP_STORM.patience + 1; }
/**
 * Whether the deep storm has had enough of waiting. Whoever is out of Glow Arrows, or only wants to lie down in the bed of
 * the hall, need not climb out first: a while after the last shot and the last flame the storm goes to rest by itself.
 */
export function dozes(sim: Sim, w: WaylampSite): boolean {
  const here = stormsOf(sim, w);
  if (here.some((c) => c.cool <= 0) || w.braziers.some((b) => { const s = sim.world.get(b[0], b[1], b[2]); return isLamp(s) && !isDimmed(s) && !isGold(sim, b); })) rouse(sim, w);
  if (!here.length || here.some((c) => c.cool > 1)) return false;
  if (isBelow(sim.player, w)) sim.say("deep_rests");
  return true;
}
/** Says at the last Glow Arrow, and at every shot without one, that the deep storm needs more of it and that nothing is lost. */
export function outOfGlow(sim: Sim, p: Maker): void {
  const w = deepLamp(sim);
  if (sim.mode === "journey" && w?.state === "awake" && isBelow(p, w) && countOf(p.slots, "glow_arrow") === 0) sim.say("out_of_glow");
}
/** A Glow Arrow that bursts close to a dark deep brazier sets it alight. */
export function catchGlow(sim: Sim, x: number, y: number, z: number): void {
  const w = deepLamp(sim);
  if (!w || w.state !== "awake") return;
  w.braziers.forEach(([a, b, c], i) => {
    const s = sim.world.get(a, b, c);
    if (!isLamp(s) || !isDimmed(s) || len3(a + 0.5 - x, b + 0.5 - y, c + 0.5 - z) > DEEP_STORM.catches) return;
    sim.setBlock(a, b, c, setDimmed(s, false), sim.player.id);
    w.tried = true;
    (w.fresh ??= w.braziers.map(() => 0))[i] = STORM.hold;
    sim.cue({ type: "flameHolds", lamp: w.index, secs: STORM.hold, x: a + 0.5, y: b + 0.5, z: c + 0.5 });
    sim.stats.rekindled++;
  });
}
/** A flame that dies or turns to gold throws Glow Arrows behind its pillar, so nobody can run out for good. */
export function shedSparks(sim: Sim, w: WaylampSite, i: number, n: number): void {
  const [x, y, z] = w.braziers[i];
  sim.toss("glow_arrow", n, x + 0.5 + Math.sign(x - w.x) * 2, y - 1, z + 0.5 + Math.sign(z - w.z) * 2, false);
  if (countOf(sim.player.slots, "glow_arrow") < 4) sim.say("sparks_fall");
}
/** The storm was struck while it bent over a flame: that flame is out of its reach for good, also after a faint. */
export function gild(sim: Sim, w: WaylampSite, i: number): void {
  const [x, y, z] = w.braziers[i];
  sim.setBlock(x, y, z, makeState(WAYLAMP_LIT), sim.player.id);
  shedSparks(sim, w, i, DEEP_STORM.sheds);
  const gold = goldFlames(sim, w);
  sim.cue({ type: "flameGold", lamp: w.index, gold, x: x + 0.5, y: y + 0.5, z: z + 0.5 });
  if (gold === 1) sim.say("flame_gold");
}
/** The deep lamp burns: the lid falls away and warm air rises through the Well. */
export function openWell(sim: Sim, w: WaylampSite): void {
  const d = sim.world.deep;
  sim.say("ring_burns");
  if (!d) return;
  for (let y = d.lid.high; y >= d.lid.low; y--) for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
    if (x * x + z * z >= 10.2 || sim.world.get(w.x + x, y, w.z + z) === AIR) continue;
    // The corners of the lid are gone without a trace: sixteen umbrite is a goal, not a present.
    if (Math.abs(x) + Math.abs(z) < 2 && isLid(sim, w.x + x, y, w.z + z)) sim.breakBlock(w.x + x, y, w.z + z, 0, itemDef("diamond_pickaxe")!.tool!); else sim.setBlock(w.x + x, y, w.z + z, AIR, 0);
  }
}
