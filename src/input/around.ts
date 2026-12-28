import type { ActorView, Vec3 } from "../contract";
import { blockDef } from "../content/blocks";
import { CREATURES } from "../content/creatures";
import { BROOD } from "../sim/tuning";
import { isOpen } from "../world/variants";
import type { AimBody } from "./feel";
import { underFinger, type Lens, type Scene } from "./finger";
import type { Surroundings } from "./hub";

interface Me { x: number; y: number; z: number; vx: number; vz: number; ground: boolean; flying: boolean; liquid: number; crouching: boolean }

/** The picture on the glass: where it lies, the camera it was drawn with, and what the arms reach. */
export interface Glass { box(): { left: number; top: number; width: number; height: number }; lens: Lens; reach: number; aim: (Vec3 & { face?: number }) | null; /** What is in hand is meant to be set down. */ sets?: boolean; /** Whether a tap on this block does something there: it opens, or what is in hand is used on it. */ taps?(at: Vec3): boolean }

/** Reads the running game for InputHub.guide(): who can be aimed at, and what the ground does ahead. */
export function surroundings(me: Me, view: { eye: Vec3; actors: readonly ActorView[] }, world: Scene["world"], glass?: Glass): Surroundings {
  const bodies: AimBody[] = [];
  for (const a of view.actors) if (a.kind !== "maker") { const def = CREATURES[a.kind], k = a.young ? BROOD.size : 1; bodies.push({ x: a.x, y: a.y, z: a.z, wide: def.half * 2 * k, tall: def.height * k, foe: def.hostile }); }
  return {
    eye: view.eye, bodies, reach: 7, sets: glass?.sets, taps: glass?.taps,
    under: glass && ((x, y) => {
      const { left, top, width, height } = glass.box();
      return underFinger({ ...glass, eye: view.eye, aspect: width / Math.max(1, height), world, bodies }, ((x - left) / Math.max(1, width)) * 2 - 1, 1 - ((y - top) / Math.max(1, height)) * 2);
    }),
    feet: me.ground && !me.flying && !me.liquid && !me.crouching ? me : null,
    height: (x, y, z) => {
      const state = world.get(x, y, z), def = blockDef(state);
      // Only plain blocks are hopped on. Tables, rails and panes count as walls, half steps and stairs are walked up.
      return !def.solid || def.shape === "flat" ? 0 : def.shape === "cube" ? 1 : def.shape === "half" || def.shape === "stair" ? 0.5 : def.shape === "gate" && isOpen(state) ? 0 : def.shape === "hatch" && !isOpen(state) ? 0.5 : 2;
    },
  };
}
