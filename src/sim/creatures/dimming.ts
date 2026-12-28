/**
 * The Dimming. It cannot be beaten by force: all four braziers must burn at once. It circles, gathers over a lit
 * brazier to snuff it, and throws gusts. Enough harm while it gathers makes it reel, which buys time.
 * Standing in the light of a lit brazier, a gust only pushes.
 *
 * Two rules anybody can see: a flame that has just caught holds for a few seconds, with the storm waiting above it, and
 * every flame it puts out tires it. A tired storm hangs lower, turns slower and takes longer to come back.
 */
import type { Sim } from "../sim";
import { len2, sin, cos, yawTo, turn } from "../num";
import { SAFE_LIGHT, SDT } from "../tuning";
import { lampLight } from "../hush";
import { isDimmed, isLamp, setDimmed } from "../variants";
import { gustHarm, stormHaste, stormPace, tire } from "../waylamps";
import { DEEP } from "../ring";
import { deepStorm, strikeDeep } from "./deepstorm";
import { harm } from "../vitals";
import { CREATURES } from "../../content/creatures";
import { act, feel, flyTo, type Behaviour, type Creature } from "./brain";

const siteOf = (sim: Sim, c: Creature) => sim.allLamps.find((w) => w.index === c.herd);
const isLit = (sim: Sim, b: readonly [number, number, number]) => { const s = sim.world.get(b[0], b[1], b[2]); return isLamp(s) && !isDimmed(s); };

export const dimming: Behaviour = {
  think(sim, c, d) {
    const w = siteOf(sim, c), p = sim.player;
    if (!w) return;
    if (c.herd === DEEP) { deepStorm(sim, c, w); return; }
    // The first storm is slow. Every Waylamp already burning makes the next one quicker and its gusts harder, and so does
    // every proud win, as long as this fight can become one too.
    const tired = w.tired ?? 0, haste = stormHaste(sim, w) * stormPace(w);
    const a = sim.tick * 0.006 * haste + c.id, cx = w.x + 0.5, cz = w.z + 0.5;
    const face = () => { c.yaw = turn(c.yaw, yawTo(p.x - c.x, p.z - c.z), 3 * SDT); };

    if (c.mood === "reel") {                                             // torn low and slow
      flyTo(sim, c, cx + sin(a) * 3, w.y + 0.6, cz + cos(a) * 3, 2, 8, false); act(sim, c, "hurt");
      if (c.clock <= 0) { c.health = Math.max(c.health, CREATURES.dimming.health * 0.5); feel(c, "circle", 2); }
      return;
    }
    if (c.mood === "gust") {
      act(sim, c, "strike"); flyTo(sim, c, c.tx, c.ty, c.tz, 1.5, 8, false); face();
      if (c.clock > 0) return;
      if (d < 9 && Math.abs(p.y - c.y) < 9) {
        const sheltered = lampLight(sim, p.x, p.y + 0.8, p.z) >= SAFE_LIGHT, l = len2(p.x - c.x, p.z - c.z) || 1, push = p.crouching ? 4 : 10;
        if (sheltered) { p.vx += (p.x - c.x) / l * push * 0.6; p.vz += (p.z - c.z) / l * push * 0.6; } else harm(sim, p, gustHarm(sim, w), "hit", c.x, c.z, push, "dimming");
      }
      feel(c, "circle", 1.9 / haste);
      return;
    }
    if (c.mood === "gather") {
      const target = w.braziers[c.stuck];                               // `stuck` is free on a flier: it holds the chosen brazier
      if (!target || !isLit(sim, target)) { feel(c, "circle", 1 / haste); return; }
      const left = flyTo(sim, c, target[0] + 0.5, target[1] + 1.6, target[2] + 0.5, 7.5 * haste, 18, false);
      act(sim, c, "special");
      if (left > 1.4) { c.clock = Math.max(c.clock, 1.9 / haste); return; }           // the count starts once it is overhead
      if (c.clock <= 0 && !(w.fresh?.[c.stuck]! > 0)) {
        sim.setBlock(target[0], target[1], target[2], setDimmed(sim.world.get(target[0], target[1], target[2]), true), c.id);
        tire(sim, w, c.id, target);
        feel(c, "circle", 1.6 / haste);
      }
      return;
    }
    // Circling: pick the next trick when the timer runs out.
    flyTo(sim, c, cx + sin(a) * 7, w.y + 4.5 - Math.min(2, tired * 0.35) + sin(a * 2.3), cz + cos(a) * 7, 5 * stormPace(w), 9, false); face(); act(sim, c, "idle");
    if (c.clock > 0) return;
    const lit = w.braziers.map((b, i) => (isLit(sim, b) ? i : -1)).filter((i) => i >= 0);
    // Two or more flames are a threat, so it stops playing with you and goes for them.
    if (lit.length >= 2 || (lit.length && (c.trust++ % 2 === 0 || d > 9))) { c.stuck = lit[sim.rng.int(0, lit.length - 1)]; feel(c, "gather", 2.4 / haste); }
    else { c.tx = c.x + (p.x - c.x) * 0.4; c.ty = Math.max(w.y + 1.5, p.y + 2); c.tz = c.z + (p.z - c.z) * 0.4; feel(c, "gust", 1.2 / haste); sim.cue({ type: "stormBreath", lamp: w.index, id: c.id, secs: c.clock, x: c.tx, y: c.ty, z: c.tz }); }
  },
  struck(sim, c, amount, _fx, _fz, light) {
    if (c.herd === DEEP) return strikeDeep(sim, c, amount, light);
    const dealt = amount * (light ? 2 : 0.6);
    // Harm builds up while it gathers; past a third of its strength it lets go of the brazier.
    if (c.mood === "gather") { c.carried += dealt; if (c.carried >= 12) { c.carried = 0; feel(c, "reel", light ? 4 : 3); } }
    if (c.health - dealt <= 1) { c.health = 1; c.carried = 0; feel(c, "reel", 7); return 0; }
    return dealt;
  },
};
