/**
 * The storm around the deep lamp. The four above ground taught two things: a flame holds for a moment, and force does not
 * end a storm. Here the braziers stand out of reach and force has its place. The storm bends low over any flame you light,
 * and while it does, hits count: enough of them throw it off and turn that flame to gold for good. Left alone, it puts the
 * flame out and tires, like the others, but the hits it took still count over the next flame. With two flames gold it splits in two. Four gold flames wake the lamp.
 * A storm that has put out many flames wears thin and is easier to throw off, so a slow aim loses time here and not the fight.
 * And every visit that is lost makes the next one kinder, so that nobody is stuck here for good.
 */
import type { Sim } from "../sim";
import type { WaylampSite } from "../waylamps";
import { stormPace, tire } from "../waylamps";
import { clamp, len2, sin, cos, yawTo, turn } from "../num";
import { DEEP_STORM, SAFE_LIGHT, SDT } from "../tuning";
import { gild, mercy, rouse, shedSparks } from "../deep";
import { deepLamp, goldFlames, isGold } from "../ring";
import { isDimmed, isLamp, setDimmed } from "../variants";
import { harm } from "../vitals";
import { CREATURES } from "../../content/creatures";
import { act, feel, flyTo, type Creature } from "./brain";

const burning = (sim: Sim, b: readonly [number, number, number]) => { const s = sim.world.get(b[0], b[1], b[2]); return isLamp(s) && !isDimmed(s); };
/** Fire shelters from a gust. The cold shine of the spring around the island does not, so only warm light counts. */
const warmLight = (sim: Sim, x: number, y: number, z: number) => (sim.world.light(Math.floor(x), Math.floor(y), Math.floor(z)) >> 8) & 15;

/** How thin the storm is worn by the flames it has put out: 0 for practised hands, up to 1. */
const thin = (w: WaylampSite): number => clamp(((w.tired ?? 0) - DEEP_STORM.worn) / DEEP_STORM.wear, 0, 1);

export function deepStorm(sim: Sim, c: Creature, w: WaylampSite): void {
  const p = sim.player, gold = goldFlames(sim, w), pace = stormPace(w) * (1 + gold * 0.06);
  const a = (sim.tick * 0.007 * pace + c.id * 2.1) * (c.id % 2 ? 1 : -1), cx = w.x + 0.5, cz = w.z + 0.5;
  const face = () => { c.yaw = turn(c.yaw, yawTo(p.x - c.x, p.z - c.z), 3 * SDT); };

  if (c.mood === "reel") {
    flyTo(sim, c, cx + sin(a) * 6, w.y + 1, cz + cos(a) * 6, 3, 8, false); act(sim, c, "hurt");
    if (c.clock <= 0) feel(c, "circle", 1.6 / pace);
    return;
  }
  if (c.mood === "gust") {
    act(sim, c, "strike"); flyTo(sim, c, c.tx, c.ty, c.tz, 2, 8, false); face();
    if (c.clock > 0) return;
    // It stops halfway to you and draws breath for a second or so. A few steps back are enough.
    if (len2(p.x - c.x, p.z - c.z) < DEEP_STORM.reach && Math.abs(p.y - c.y) < 10) {
      const l = len2(p.x - c.x, p.z - c.z) || 1, push = p.crouching ? 4 : 11;
      if (warmLight(sim, p.x, p.y + 0.8, p.z) >= SAFE_LIGHT) { p.vx += (p.x - c.x) / l * push * 0.5; p.vz += (p.z - c.z) / l * push * 0.5; } else harm(sim, p, DEEP_STORM.gust, "hit", c.x, c.z, push, "dimming");
      // Small lamps do not last in this wind. A touch wakes them again.
      for (const [x, y, z] of [...sim.lamps.values()]) if (len2(x - p.x, z - p.z) < 6 && Math.abs(y - p.y) < 5 && !sim.isSiteBrazier(x, y, z)) {
        const s = sim.world.get(x, y, z);
        if (isLamp(s) && !isDimmed(s)) sim.setBlock(x, y, z, setDimmed(s, true), c.id);
      }
    }
    feel(c, "circle", 2.2 / pace);
    return;
  }
  if (c.mood === "gather") {                                             // `stuck` holds the brazier, `carried` the hits it took over any flame since the last gold one
    const at = w.braziers[c.stuck];
    if (!at || !burning(sim, at)) { feel(c, "circle", 0.8 / pace); return; }
    // The head of a pillar is wider than its shaft. From below, the way leads out toward the lamp and up, never straight at it.
    const x = at[0] + 0.5, z = at[2] + 0.5, low = c.y < at[1] - 0.2, out = low ? 3.6 : 0;
    const left = flyTo(sim, c, x + Math.sign(cx - x) * out, at[1] + 0.9, z + Math.sign(cz - z) * out, 8 * pace, 18, false) + out;
    act(sim, c, "special");
    if (left > 1.4) { c.clock = Math.max(c.clock, DEEP_STORM.bend * (1 + thin(w) * (DEEP_STORM.slack - 1)) / pace); return; }
    if (c.clock <= 0 && !(w.fresh?.[c.stuck]! > 0)) {
      sim.setBlock(at[0], at[1], at[2], setDimmed(sim.world.get(at[0], at[1], at[2]), true), c.id);
      tire(sim, w, c.id, at);
      shedSparks(sim, w, c.stuck, DEEP_STORM.spits + Math.round(thin(w) * DEEP_STORM.spills));
      if (w.tired === DEEP_STORM.worn + 1) sim.say("storm_worn");
      feel(c, "circle", 1.4 / pace);
    }
    return;
  }
  flyTo(sim, c, cx + sin(a) * 8.5, w.y + 6 - Math.min(2.5, (w.tired ?? 0) * 0.35) + sin(a * 2.3), cz + cos(a) * 8.5, 5.5 * pace, 9, false); face(); act(sim, c, "idle");
  if (c.clock > 0) return;
  // Two storms never bend over the same flame.
  const taken = sim.creatures.filter((o) => o !== c && o.kind === "dimming" && o.herd === c.herd && o.mood === "gather").map((o) => o.stuck);
  const lit = w.braziers.map((b, i) => (burning(sim, b) && !isGold(sim, b) && !taken.includes(i) ? i : -1)).filter((i) => i >= 0);
  // It never dives twice in a row. Between two flames it comes for you, and more often the more flames are gold.
  if (lit.length && c.trust <= 0) { c.trust = gold >= DEEP_STORM.splitAt ? 2 : 1; c.stuck = lit[sim.rng.int(0, lit.length - 1)]; feel(c, "gather", DEEP_STORM.bend / pace); }
  else { c.trust = Math.max(0, c.trust - 1); c.tx = c.x + (p.x - c.x) * 0.5; c.ty = Math.max(w.y + 2, p.y + 2.5); c.tz = c.z + (p.z - c.z) * 0.5; feel(c, "gust", 1.4 / pace); sim.cue({ type: "stormBreath", lamp: w.index, id: c.id, secs: c.clock, x: c.tx, y: c.ty, z: c.tz }); }
}

/** The brazier it bends over right now, or -1. */
function bentOver(c: Creature, w: WaylampSite): number {
  const at = c.mood === "gather" ? w.braziers[c.stuck] : undefined;
  return at && Math.abs(c.x - at[0] - 0.5) + Math.abs(c.z - at[2] - 0.5) < 3 && Math.abs(c.y - at[1]) < 3 ? c.stuck : -1;
}
/** The burning flame nearest to it that is not gold yet, or -1. */
function nearFlame(sim: Sim, c: Creature, w: WaylampSite): number {
  let best = -1, at = Infinity;
  w.braziers.forEach((b, i) => { const d = len2(b[0] + 0.5 - c.x, b[2] + 0.5 - c.z); if (d < at && burning(sim, b) && !isGold(sim, b)) { at = d; best = i; } });
  return best;
}
/**
 * Only a hit while it bends over a flame counts. Nothing wears it down otherwise, so shot is best kept for that moment. For
 * somebody who has lost here before, hits at any other moment count in part as well, as long as a flame burns.
 */
export function strikeDeep(sim: Sim, c: Creature, amount: number, light: boolean): number {
  const w = deepLamp(sim), dealt = amount * (light ? 2 : 0.6);
  let felt = false;
  if (w) {
    const kind = mercy(w), bent = bentOver(c, w), flame = bent >= 0 ? bent : kind.stray && c.mood !== "reel" ? nearFlame(sim, c, w) : -1;
    if (flame >= 0) {
      felt = true; w.vain = 0; rouse(sim, w);
      c.carried += dealt * (bent >= 0 ? 1 : kind.stray); w.away = 0;
      if (c.carried >= DEEP_STORM.need[Math.min(3, goldFlames(sim, w))] * Math.min(kind.need, 1 - thin(w) * (1 - DEEP_STORM.yields))) { c.carried = 0; gild(sim, w, flame); feel(c, "reel", DEEP_STORM.reel); }
    }
  }
  // Whoever keeps shooting at the wrong moment runs out of Glow Arrows and never learns why, unless somebody says so.
  if (w && light && !felt && (w.vain = (w.vain ?? 0) + 1) % DEEP_STORM.vain === 0) sim.say("shot_through");
  c.health = CREATURES.dimming.health + dealt;                             // force alone never ends it
  return dealt;
}
