/**
 * One lesson, given where it helps: on a dry day in the first act, in front of a step in the ground that is deep enough for
 * the glider and too shallow to hurt much, the game says how to open it. Only for somebody who carries one. Whoever has glided once never hears it.
 */
import { CREATURES } from "../content/creatures";
import type { Sim } from "./sim";
import { blocked, liquidAt } from "./body";
import { cos, len2, sin } from "./num";
import { BODY, LESSON, seconds } from "./tuning";

/** How far down it goes from an edge right ahead, or 0 when there is no clear step to glide from. */
export function dropAhead(sim: Sim): number {
  const p = sim.player, w = sim.world, dx = -sin(p.yaw), dz = -cos(p.yaw);
  let least = Infinity, most = 0;
  for (const far of [1.5, 2.5, 4, 6]) {
    const x = p.x + dx * far, z = p.z + dz * far;
    if (!w.isLoaded(Math.floor(x), Math.floor(z)) || blocked(w, x, p.y + 0.1, z, BODY.half, BODY.height)) return 0;
    let d = 0;
    while (d <= LESSON.most + 1 && !blocked(w, x, p.y - d - 1, z, BODY.half, 1) && !liquidAt(w, x, p.y - d - 0.5, z)) d++;
    least = Math.min(least, d); most = Math.max(most, d);
  }
  return least >= LESSON.least && most <= LESSON.most ? least : 0;
}
/** A look ahead a few times a second. The counters are saved, so the lesson comes at the same tick in every run. */
export function teachSail(sim: Sim): void {
  const p = sim.player, s = sim.stats;
  if (sim.mode !== "journey" || s.sails || s.sailTold >= LESSON.tries || sim.tick < s.sailNext) return;
  if (!p.ground || p.rest > 0 || p.ride || p.dig || p.health < 10 || !p.slots.some((k) => k?.item === "glider") || sim.duskStep > 0 || !dropAhead(sim)) return;
  if (sim.creatures.some((c) => CREATURES[c.kind].hostile && len2(c.x - p.x, c.z - p.z) < 20)) return;
  s.sailTold++; s.sailNext = sim.tick + seconds(LESSON.every);
  sim.say("sail");
}
